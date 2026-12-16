/**
 * Real-time Three.js 3D Mesh + Portal-Camera + Spherical-Lens Renderer
 * for Local Surgery (all 12 anomalies + 56 m 7-specimen Grand Portal Arboretum).
 *
 * Key architecture guarantees:
 *  - ZERO fullscreen ray-tracing megashaders (all custom shaders < 65 lines, zero loops)
 *    -> compiles in ~15-25 ms on Windows ANGLE/D3D11/FXC and never triggers GPU TDR.
 *  - Exact flat portals via shared WebGLRenderTarget pool + Eric Lengyel oblique
 *    near-plane frustum clipping + exact virtual camera transforms (mirror reflection,
 *    Sim(3) scale, 90-deg Escher roll, S_3 sheet swaps, cosmic string rotation,
 *    saddle excess wedge, and screw Burgers-vector elevation shift).
 *  - Exact det = -1 mirror-world rendering via a right-handed Three.js camera paired
 *    with a 15-line horizontal mirror blit quad so normals, shadows, and triangle
 *    winding stay 100% native CCW with zero culling bugs.
 *  - Spherical portals (Wormhole, RP^3, Bag of Gold) use pre-captured lazy CubeMaps
 *    updated ONLY on scene/sheet/look/marker changes (0 CubeCamera passes while walking).
 */

import * as THREE from 'three';
import { applyTwinHoopMonodromy, type Sheet3 } from '../math/twinHoopsAnomaly';
import { rotateAroundYTheta } from '../math/pillarAnomaly';
import { rollZ90 } from '../math/quarterTurnAnomaly';
import { screwStoryIndex } from '../math/screwAnomaly';
import { EYE_HEIGHT, type AnomalyKind, type LocalSurgeryWorld } from '../math/worldEngine';
import type { PlacedMarker, Vec3 } from '../math/types';
import { SHEET_SKY_THEMES, SURGERY_LOOKS, type SurgeryLookId } from './looks';
import { createSurgeryMaterials, type SurgeryMaterials } from './materials';
import {
  BAG_EXIT_SKY_FS,
  BAG_EXIT_SKY_VS,
  BAG_SPHERE_FS,
  MIRROR_BLIT_FS,
  MIRROR_BLIT_VS,
  NAKED_THROAT_SKY_FS,
  PORTAL_WINDOW_FS,
  PORTAL_WINDOW_VS,
  SKY_DOME_FS,
  SKY_DOME_VS,
  SPHERE_PORTAL_FS,
  SPHERE_PORTAL_VS,
  THROAT_CAP_FS,
  THROAT_CAP_VS,
} from './portalShaders';
import {
  buildArboretumWorld,
  buildBagInteriorScene,
  buildCourtyardWorld,
  buildQuarterTurnWorld,
  buildScrewCloisterWorld,
  buildThroatInteriorScene,
  disposeGroupGeometries,
  type MultiSheetWorldGroups,
} from './worldBuilder';

const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _plane = new THREE.Plane();
const _clipV4 = new THREE.Vector4();
const _qV4 = new THREE.Vector4();
const _frustum = new THREE.Frustum();
const _projScreen = new THREE.Matrix4();
const _sphere = new THREE.Sphere();

/** Lengyel (2001) oblique near-plane clipping on a PerspectiveCamera projection matrix. */
function applyObliqueNearPlane(
  camera: THREE.PerspectiveCamera,
  planePointWorld: THREE.Vector3,
  planeNormalWorld: THREE.Vector3,
): void {
  // Check signed distance from camera to exit plane along planeNormalWorld (which points INTO destination)
  const signedDist = _v0.subVectors(camera.position, planePointWorld).dot(planeNormalWorld);
  // Keep oblique clip active right down to 3 mm from the boundary so objects behind the exit never flash!
  if (signedDist >= -0.003) return;

  _plane.setFromNormalAndCoplanarPoint(planeNormalWorld, planePointWorld);
  _plane.applyMatrix4(camera.matrixWorldInverse);
  if (_plane.constant >= -0.002) return;

  _clipV4.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
  const proj = camera.projectionMatrix;
  const e = proj.elements;
  _qV4.set(
    (Math.sign(_clipV4.x) + e[8]) / e[0],
    (Math.sign(_clipV4.y) + e[9]) / e[5],
    -1.0,
    (1.0 + e[10]) / e[14],
  );
  const dot = _clipV4.dot(_qV4);
  if (Math.abs(dot) < 1e-5) return;

  const scale = 2.0 / dot;
  e[2] = _clipV4.x * scale;
  e[6] = _clipV4.y * scale;
  e[10] = _clipV4.z * scale + 1.0;
  e[14] = _clipV4.w * scale;
}

/** Set a PerspectiveCamera's world transform from an orthonormal basis (returns true if det < 0 mirror-flipped!). */
function setCameraFromBasis(
  cam: THREE.PerspectiveCamera,
  pos: THREE.Vector3,
  R: THREE.Vector3,
  U: THREE.Vector3,
  B: THREE.Vector3,
): boolean {
  const det = _v0.crossVectors(U, B).dot(R);
  const flipped = det < 0;
  if (flipped) {
    _v1.copy(R).negate();
  } else {
    _v1.copy(R);
  }
  cam.position.copy(pos);
  cam.matrixAutoUpdate = false;
  cam.matrixWorld.makeBasis(_v1, U, B);
  cam.matrixWorld.setPosition(pos);
  cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
  return flipped;
}

function lensMmToFovDeg(mm: number, aspect: number): number {
  const portraitBoost = aspect < 0.85 ? 1.0 + (0.85 - aspect) * 0.52 : 1.0;
  const tanHalf = (12 / Math.max(16, Math.min(85, mm))) * portraitBoost;
  return (2 * Math.atan(tanHalf) * 180) / Math.PI;
}

/**
 * Open-front hollow rectangular portal sleeve (back cap at local z = -1 plus 4 side walls
 * from z = 0 to z = -1). Scaling `mesh.scale.z = sideSign * depth` pushes the portal cap
 * cleanly past `camera.near` as the walker crosses the doorway plane, eliminating near-plane
 * flicker completely without shifting screen-space portal UVs.
 */
function makeRectPortalSleeveGeo(w: number, h: number): THREE.BufferGeometry {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const pos: number[] = [];
  const uv: number[] = [];
  const pushQuad = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    ua: [number, number],
    ub: [number, number],
    uc: [number, number],
    ud: [number, number],
  ) => {
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    uv.push(...ua, ...ub, ...uc, ...ua, ...uc, ...ud);
  };
  // Back cap at z = -1 (full 0..1 UVs for rim glow when far away)
  pushQuad([-hw, -hh, -1], [hw, -hh, -1], [hw, hh, -1], [-hw, hh, -1], [0, 0], [1, 0], [1, 1], [0, 1]);
  // 4 inner sleeve walls from z = 0 to z = -1 (interior UV = 0.5 so rim stays clean on crossing)
  pushQuad([-hw, -hh, 0], [-hw, -hh, -1], [-hw, hh, -1], [-hw, hh, 0], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5]);
  pushQuad([hw, -hh, -1], [hw, -hh, 0], [hw, hh, 0], [hw, hh, -1], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5]);
  pushQuad([-hw, hh, 0], [hw, hh, 0], [hw, hh, -1], [-hw, hh, -1], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5]);
  pushQuad([-hw, -hh, -1], [hw, -hh, -1], [hw, -hh, 0], [-hw, -hh, 0], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeBoundingSphere();
  return geo;
}

/** Open-front hollow circular portal sleeve (back disk at local z = -1 + cylindrical skirt 0..-1). */
function makeDiskPortalSleeveGeo(r: number, segs = 44): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    // Back disk triangle at z = -1
    pos.push(0, 0, -1, r * c0, r * s0, -1, r * c1, r * s1, -1);
    uv.push(0.5, 0.5, 0.5 + 0.5 * c0, 0.5 + 0.5 * s0, 0.5 + 0.5 * c1, 0.5 + 0.5 * s1);
    // Cylindrical sleeve wall from z = 0 to z = -1
    pos.push(
      r * c0, r * s0, 0,
      r * c0, r * s0, -1,
      r * c1, r * s1, -1,
      r * c0, r * s0, 0,
      r * c1, r * s1, -1,
      r * c1, r * s1, 0,
    );
    uv.push(0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeBoundingSphere();
  return geo;
}

interface FlatPortalSpec {
  id: string;
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  center: THREE.Vector3;
  normal: THREE.Vector3;
  radius: number;
  twoSided: boolean;
  isMirror: boolean;
  geomKind: 'sleeve' | 'cut';
  baseRimStrength: number;
  targetSheet: Sheet3;
  active: boolean;
  computeVirtual: (
    camPos: THREE.Vector3,
    camR: THREE.Vector3,
    camU: THREE.Vector3,
    camB: THREE.Vector3,
    sideSign: 1 | -1,
  ) => {
    pos: THREE.Vector3;
    R: THREE.Vector3;
    U: THREE.Vector3;
    B: THREE.Vector3;
    exitPoint: THREE.Vector3;
    exitNormal: THREE.Vector3;
  };
}

interface SpherePortalSpec {
  id: string;
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  center: THREE.Vector3;
  innerCapturePos: THREE.Vector3;
  radius: number;
  mode: 0 | 1 | 2; // 0 = wormhole, 1 = rp3, 2 = bag
  outerRT: THREE.WebGLCubeRenderTarget;
  innerRT: THREE.WebGLCubeRenderTarget;
  ownsInnerRT: boolean;
}

interface MarkerMeshSlot {
  group: THREE.Group;
  sheet: Sheet3;
  active: boolean;
}

const MAX_FLAT_PORTAL_RTS = 8;

export class LocalSurgeryRenderer {
  readonly renderer: THREE.WebGLRenderer;
  private mats: SurgeryMaterials;

  // Main exterior Three.js scene + sky + lighting
  private extScene: THREE.Scene;
  private skyMesh: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private worldContainer: THREE.Group;
  private multiSheet: MultiSheetWorldGroups | null = null;
  private screwExtraTextures: THREE.Texture[] = [];
  private screwExtraMaterials: THREE.Material[] = [];

  // Dynamic portal meshes & markers inside extScene
  private portalGroup: THREE.Group;
  private flatPortals: FlatPortalSpec[] = [];
  private spherePortals: SpherePortalSpec[] = [];
  private markerGroup: THREE.Group;
  private markerSlots: MarkerMeshSlot[] = [];

  // Shared cameras
  private mainCam: THREE.PerspectiveCamera;
  private portalCam: THREE.PerspectiveCamera;
  private cubeCam: THREE.CubeCamera;

  // Render targets (reused across frames, zero per-frame allocation)
  private portalRTs: THREE.WebGLRenderTarget[] = [];
  private bagPortalRT: THREE.WebGLRenderTarget;
  private mirrorRT: THREE.WebGLRenderTarget;
  private blitScene: THREE.Scene;
  private blitCam: THREE.OrthographicCamera;
  private blitMat: THREE.ShaderMaterial;
  private blitQuad: THREE.Mesh;

  // Interior 3D scenes for Bag of Gold & Wormhole/RP^3 throats
  private bagScene: THREE.Scene | null = null;
  private bagExitSkyMat: THREE.ShaderMaterial | null = null;
  private bagExitRadius = 12.0;
  private bagSig = '';
  private throatScene: THREE.Scene | null = null;
  private throatFarCapMat: THREE.ShaderMaterial | null = null;
  private throatNearCapMat: THREE.ShaderMaterial | null = null;
  private throatNakedSkyMat: THREE.ShaderMaterial | null = null;
  private throatSig = '';

  // Caching signatures so we rebuild scenes / CubeMaps ONLY when needed
  private sceneSig = '';
  private cubeSig = '';
  private lastViewportW = 1;
  private lastViewportH = 1;
  private lastDpr = 1;
  private lastQuality: 0 | 1 | 2 | 3 = 1;
  private cubeRes = 512;
  private rtType: THREE.TextureDataType = THREE.UnsignedByteType;
  private disposed = false;

  constructor(canvasHost: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = false; // toggled cleanly on High/Ultra
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    canvasHost.appendChild(this.renderer.domElement);

    const hasHalfFloat =
      this.renderer.capabilities.isWebGL2 &&
      (this.renderer.extensions.has('EXT_color_buffer_half_float') ||
        this.renderer.extensions.has('EXT_color_buffer_float'));
    this.rtType = hasHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;

    this.mats = createSurgeryMaterials();

    this.extScene = new THREE.Scene();
    this.extScene.fog = new THREE.Fog(0xcbd9e8, 42, 130);

    // Sky dome (follows camera position each render)
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_DOME_VS,
      fragmentShader: SKY_DOME_FS,
      uniforms: {
        uZenith: { value: new THREE.Vector3(0.16, 0.39, 0.78) },
        uHorizon: { value: new THREE.Vector3(0.72, 0.82, 0.91) },
        uSunDir: { value: new THREE.Vector3(0.48, 0.72, 0.50).normalize() },
        uSunCol: { value: new THREE.Vector3(1.0, 0.96, 0.88) },
        uStarGain: { value: 0.0 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: true,
    });
    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(120, 24, 16), this.skyMat);
    this.skyMesh.renderOrder = -100;
    this.extScene.add(this.skyMesh);

    this.hemiLight = new THREE.HemisphereLight(0xbfd8f5, 0x8e7c63, 0.95);
    this.extScene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff4e0, 2.0);
    this.sunLight.position.set(24, 36, 25);
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 110;
    const sBound = 32;
    this.sunLight.shadow.camera.left = -sBound;
    this.sunLight.shadow.camera.right = sBound;
    this.sunLight.shadow.camera.top = sBound;
    this.sunLight.shadow.camera.bottom = -sBound;
    this.sunLight.shadow.bias = -0.0006;
    this.extScene.add(this.sunLight);

    this.worldContainer = new THREE.Group();
    this.portalGroup = new THREE.Group();
    this.markerGroup = new THREE.Group();
    this.extScene.add(this.worldContainer, this.portalGroup, this.markerGroup);

    this.mainCam = new THREE.PerspectiveCamera(58, 1, 0.06, 175);
    this.portalCam = new THREE.PerspectiveCamera(58, 1, 0.06, 175);
    const dummyCubeRT = new THREE.WebGLCubeRenderTarget(64);
    this.cubeCam = new THREE.CubeCamera(0.15, 160, dummyCubeRT);
    dummyCubeRT.dispose();

    for (let i = 0; i < MAX_FLAT_PORTAL_RTS; i++) {
      this.portalRTs.push(new THREE.WebGLRenderTarget(512, 512, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        type: this.rtType,
      }));
    }
    this.bagPortalRT = new THREE.WebGLRenderTarget(512, 512, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      type: this.rtType,
    });
    this.mirrorRT = new THREE.WebGLRenderTarget(512, 512, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      type: this.rtType,
    });

    this.blitMat = new THREE.ShaderMaterial({
      vertexShader: MIRROR_BLIT_VS,
      fragmentShader: MIRROR_BLIT_FS,
      uniforms: {
        uTex: { value: this.mirrorRT.texture },
        uFlipX: { value: 1.0 },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: true,
    });
    this.blitQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blitMat);
    this.blitScene = new THREE.Scene();
    this.blitScene.add(this.blitQuad);
    this.blitCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    // Pre-allocate 8 standing chiral F-marker meshes
    const flagGeo = new THREE.PlaneGeometry(0.68, 0.84);
    const poleGeo = new THREE.CylinderGeometry(0.025, 0.032, 0.96, 8);
    const baseGeo = new THREE.CylinderGeometry(0.18, 0.22, 0.06, 12);
    for (let i = 0; i < 8; i++) {
      const g = new THREE.Group();
      const base = new THREE.Mesh(baseGeo, this.mats.bronze);
      base.position.y = 0.03;
      const pole = new THREE.Mesh(poleGeo, this.mats.bronze);
      pole.position.set(-0.34, 0.48, 0);
      const flag = new THREE.Mesh(flagGeo, this.mats.markerF);
      flag.position.set(0.02, 0.54, 0);
      g.add(base, pole, flag);
      g.visible = false;
      this.markerGroup.add(g);
      this.markerSlots.push({ group: g, sheet: 0, active: false });
    }
  }

  resize(cssW: number, cssH: number, dpr: number, quality: 0 | 1 | 2 | 3): void {
    if (this.disposed || cssW < 2 || cssH < 2) return;
    const drawW = Math.max(2, Math.round(cssW * dpr));
    const drawH = Math.max(2, Math.round(cssH * dpr));
    const qualityChanged = quality !== this.lastQuality;
    if (drawW === this.lastViewportW && drawH === this.lastViewportH && Math.abs(dpr - this.lastDpr) < 0.01 && !qualityChanged) {
      return;
    }

    this.lastViewportW = drawW;
    this.lastViewportH = drawH;
    this.lastDpr = dpr;
    this.lastQuality = quality;

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(cssW, cssH, false);
    this.renderer.shadowMap.enabled = quality >= 2;
    this.sunLight.castShadow = quality >= 2;

    // Portal render-target resolution scales cleanly with quality tier (full-res from Std up for invisible cuts!)
    const portalScale = quality === 0 ? 0.65 : 1.0;
    const pW = Math.max(64, Math.round(drawW * portalScale));
    const pH = Math.max(64, Math.round(drawH * portalScale));
    for (const rt of this.portalRTs) {
      rt.setSize(pW, pH);
    }
    this.bagPortalRT.setSize(pW, pH);
    this.mirrorRT.setSize(drawW, drawH);

    const nextCubeRes = quality === 0 ? 256 : 512;
    if (nextCubeRes !== this.cubeRes) {
      this.cubeRes = nextCubeRes;
      this.cubeSig = ''; // refresh CubeMaps lazily at new resolution
      for (const sp of this.spherePortals) {
        sp.outerRT.setSize(this.cubeRes, this.cubeRes);
        if (sp.ownsInnerRT) sp.innerRT.setSize(this.cubeRes, this.cubeRes);
      }
    }
  }

  private clearWorld(): void {
    disposeGroupGeometries(this.worldContainer);
    this.worldContainer.clear();
    this.multiSheet = null;

    for (const t of this.screwExtraTextures) t.dispose();
    for (const m of this.screwExtraMaterials) m.dispose();
    this.screwExtraTextures = [];
    this.screwExtraMaterials = [];

    for (const fp of this.flatPortals) {
      fp.mesh.geometry.dispose();
      fp.mat.dispose();
    }
    this.flatPortals = [];

    for (const sp of this.spherePortals) {
      sp.mesh.geometry.dispose();
      sp.mat.dispose();
      sp.outerRT.dispose();
      if (sp.ownsInnerRT) sp.innerRT.dispose();
    }
    this.spherePortals = [];
    this.portalGroup.clear();
    this.cubeSig = '';
  }

  private createFlatPortalMat(
    isMirror: boolean,
    isDisk: boolean,
    rimTint: [number, number, number],
    rimStrength: number,
  ): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      vertexShader: PORTAL_WINDOW_VS,
      fragmentShader: PORTAL_WINDOW_FS,
      uniforms: {
        uPortalTex: { value: this.portalRTs[0].texture },
        uViewport: { value: new THREE.Vector2(this.lastViewportW, this.lastViewportH) },
        uFlipX: { value: isMirror ? 1.0 : 0.0 },
        uRimTint: { value: new THREE.Vector3(rimTint[0], rimTint[1], rimTint[2]) },
        uRimStrength: { value: rimStrength },
        uIsDisk: { value: isDisk ? 1.0 : 0.0 },
      },
      side: THREE.DoubleSide,
      toneMapped: true,
    });
  }

  private addSpherePortal(opts: {
    id: string;
    center: Vec3;
    innerCapturePos: Vec3;
    radius: number;
    mode: 0 | 1 | 2;
    gluing: Vec3;
    accent: [number, number, number];
    critRatio: number;
    shareOuterAsInner?: boolean;
  }): void {
    const isBag = opts.mode === 2;
    const rtRes = isBag ? this.cubeRes : Math.min(256, this.cubeRes);
    const outerRT = new THREE.WebGLCubeRenderTarget(rtRes, {
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      type: this.rtType,
    });
    const ownsInnerRT = !opts.shareOuterAsInner && !isBag;
    const innerRT = ownsInnerRT
      ? new THREE.WebGLCubeRenderTarget(rtRes, {
          generateMipmaps: true,
          minFilter: THREE.LinearMipmapLinearFilter,
          type: this.rtType,
        })
      : outerRT;

    const mat = isBag
      ? new THREE.ShaderMaterial({
          vertexShader: SPHERE_PORTAL_VS,
          fragmentShader: BAG_SPHERE_FS,
          uniforms: {
            uBagTex: { value: this.bagPortalRT.texture },
            uOuterCube: { value: outerRT.texture },
            uViewport: { value: new THREE.Vector2(this.lastViewportW, this.lastViewportH) },
            uCamPos: { value: new THREE.Vector3() },
            uSphereCenter: { value: new THREE.Vector3(opts.center[0], opts.center[1], opts.center[2]) },
            uAccent: { value: new THREE.Vector3(opts.accent[0], opts.accent[1], opts.accent[2]) },
            uRadius: { value: opts.radius },
            uCritRatio: { value: opts.critRatio },
            uShowCritRing: { value: 0.0 },
          },
          toneMapped: true,
        })
      : new THREE.ShaderMaterial({
          vertexShader: SPHERE_PORTAL_VS,
          fragmentShader: SPHERE_PORTAL_FS,
          uniforms: {
            uInnerCube: { value: innerRT.texture },
            uOuterCube: { value: outerRT.texture },
            uCamPos: { value: new THREE.Vector3() },
            uSphereCenter: { value: new THREE.Vector3(opts.center[0], opts.center[1], opts.center[2]) },
            uGluing: { value: new THREE.Vector3(opts.gluing[0], opts.gluing[1], opts.gluing[2]) },
            uAccent: { value: new THREE.Vector3(opts.accent[0], opts.accent[1], opts.accent[2]) },
            uCritRatio: { value: opts.critRatio },
            uMode: { value: opts.mode },
            uShowCritRing: { value: 0.0 },
          },
          toneMapped: true,
        });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(opts.radius, 40, 28), mat);
    mesh.position.set(opts.center[0], opts.center[1], opts.center[2]);
    this.portalGroup.add(mesh);

    this.spherePortals.push({
      id: opts.id,
      mesh,
      mat,
      center: new THREE.Vector3(opts.center[0], opts.center[1], opts.center[2]),
      innerCapturePos: new THREE.Vector3(opts.innerCapturePos[0], opts.innerCapturePos[1], opts.innerCapturePos[2]),
      radius: opts.radius,
      mode: opts.mode,
      outerRT,
      innerRT,
      ownsInnerRT,
    });
  }

  private addHoopPortal(
    id: string,
    center: Vec3,
    radius: number,
    rimTint: [number, number, number],
  ): void {
    const mat = this.createFlatPortalMat(false, true, rimTint, 0.42);
    const mesh = new THREE.Mesh(makeDiskPortalSleeveGeo(radius, 44), mat);
    mesh.position.set(center[0], center[1], center[2]);
    this.portalGroup.add(mesh);

    const cVec = new THREE.Vector3(center[0], center[1], center[2]);
    this.flatPortals.push({
      id,
      mesh,
      mat,
      center: cVec,
      normal: new THREE.Vector3(0, 0, 1),
      radius,
      twoSided: true,
      isMirror: false,
      geomKind: 'sleeve',
      baseRimStrength: 0.42,
      targetSheet: 1,
      active: true,
      computeVirtual: (camPos, camR, camU, camB, sideSign) => ({
        pos: camPos.clone(),
        R: camR.clone(),
        U: camU.clone(),
        B: camB.clone(),
        exitPoint: cVec.clone(),
        exitNormal: new THREE.Vector3(0, 0, -sideSign),
      }),
    });
  }

  private addMirrorDoorPair(
    idPrefix: string,
    cx: number,
    zA: number,
    zB: number,
    halfW: number,
    height: number,
    nonOrientable: boolean,
  ): void {
    const pairs: Array<[string, number, number]> = [
      [`${idPrefix}:A`, zA, zB],
      [`${idPrefix}:B`, zB, zA],
    ];
    for (const [id, zSrc, zDst] of pairs) {
      const mat = this.createFlatPortalMat(nonOrientable, false, [0.95, 0.78, 0.42], 0.32);
      const mesh = new THREE.Mesh(makeRectPortalSleeveGeo(halfW * 2, height), mat);
      mesh.position.set(cx, height * 0.5, zSrc);
      this.portalGroup.add(mesh);

      const s = nonOrientable ? -1 : 1;
      const cVec = new THREE.Vector3(cx, height * 0.5, zSrc);
      this.flatPortals.push({
        id,
        mesh,
        mat,
        center: cVec,
        normal: new THREE.Vector3(0, 0, 1),
        radius: Math.hypot(halfW, height * 0.5),
        twoSided: true,
        isMirror: nonOrientable,
        geomKind: 'sleeve',
        baseRimStrength: 0.32,
        targetSheet: 0,
        active: true,
        computeVirtual: (camPos, camR, camU, camB, sideSign) => ({
          pos: new THREE.Vector3(cx + s * (camPos.x - cx), camPos.y, zDst + (camPos.z - zSrc)),
          R: new THREE.Vector3(s * camR.x, camR.y, camR.z),
          U: new THREE.Vector3(s * camU.x, camU.y, camU.z),
          B: new THREE.Vector3(s * camB.x, camB.y, camB.z),
          exitPoint: new THREE.Vector3(cx, height * 0.5, zDst),
          exitNormal: new THREE.Vector3(0, 0, -sideSign),
        }),
      });
    }
  }

  private addScaleDoorPair(
    idPrefix: string,
    cx: number,
    zA: number,
    zB: number,
    halfWA: number,
    heightA: number,
    scaleFactor: number,
  ): void {
    const lam = Math.max(1.25, Math.min(3.5, scaleFactor));
    const halfWB = halfWA / lam;
    const heightB = heightA / lam;

    const specs: Array<[string, number, number, number, number, number, number]> = [
      [`${idPrefix}:A`, zA, zB, halfWA, heightA, heightB, 1 / lam],
      [`${idPrefix}:B`, zB, zA, halfWB, heightB, heightA, lam],
    ];
    for (const [id, zSrc, zDst, hw, hSrc, hDst, mult] of specs) {
      const mat = this.createFlatPortalMat(false, false, [0.95, 0.72, 0.30], 0.34);
      const mesh = new THREE.Mesh(makeRectPortalSleeveGeo(hw * 2, hSrc), mat);
      mesh.position.set(cx, hSrc * 0.5, zSrc);
      this.portalGroup.add(mesh);

      const cVec = new THREE.Vector3(cx, hSrc * 0.5, zSrc);
      this.flatPortals.push({
        id,
        mesh,
        mat,
        center: cVec,
        normal: new THREE.Vector3(0, 0, 1),
        radius: Math.hypot(hw, hSrc * 0.5),
        twoSided: true,
        isMirror: false,
        geomKind: 'sleeve',
        baseRimStrength: 0.34,
        targetSheet: 0,
        active: true,
        computeVirtual: (camPos, camR, camU, camB, sideSign) => ({
          pos: new THREE.Vector3(
            cx + (camPos.x - cx) * mult,
            camPos.y * mult,
            zDst + (camPos.z - zSrc) * mult,
          ),
          R: camR.clone(),
          U: camU.clone(),
          B: camB.clone(),
          exitPoint: new THREE.Vector3(cx, hDst * 0.5, zDst),
          exitNormal: new THREE.Vector3(0, 0, -sideSign),
        }),
      });
    }
  }

  /** Add an invisible vertical radial half-plane portal extending outward from rCore along azimuth `theta`. */
  private addRadialCutPortal(opts: {
    id: string;
    theta: number;
    rCore: number;
    rMax: number;
    yMin: number;
    yMax: number;
    twoSided: boolean;
    normalSign: 1 | -1; // +1 -> (cos(theta), 0, -sin(theta)), -1 -> opposite
    rotRadPos: number;  // Y-rotation when camera is on +normal side
    rotRadNeg?: number; // Y-rotation when camera is on -normal side (defaults to -rotRadPos)
    deltaYPos?: number; // vertical shift (Screw Dislocation) on +normal side
    targetSheet: Sheet3;
  }): void {
    const mat = this.createFlatPortalMat(false, false, [0, 0, 0], 0.0);
    const width = opts.rMax - opts.rCore;
    const height = opts.yMax - opts.yMin;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);

    const dirX = Math.sin(opts.theta);
    const dirZ = Math.cos(opts.theta);
    const midR = opts.rCore + width * 0.5;
    const midY = (opts.yMin + opts.yMax) * 0.5;
    const center = new THREE.Vector3(dirX * midR, midY, dirZ * midR);

    // Local PlaneGeometry spans +X; rotate around Y so local +X aligns with (dirX, 0, dirZ)
    // In Three.js rotation.y = a maps local +X (1,0,0) -> (cos a, 0, -sin a),
    // local +Z (0,0,1) -> (sin a, 0, cos a).
    // We want local +X = (dirX, 0, dirZ) => cos a = dirX, -sin a = dirZ => a = atan2(-dirZ, dirX).
    mesh.position.copy(center);
    mesh.rotation.y = Math.atan2(-dirZ, dirX);
    this.portalGroup.add(mesh);

    const normal = new THREE.Vector3(
      opts.normalSign * dirZ,
      0,
      -opts.normalSign * dirX,
    ).normalize();

    const rotPos = opts.rotRadPos;
    const rotNeg = opts.rotRadNeg ?? -rotPos;
    const dyPos = opts.deltaYPos ?? 0;

    this.flatPortals.push({
      id: opts.id,
      mesh,
      mat,
      center,
      normal,
      radius: Math.hypot(width * 0.5, height * 0.5),
      twoSided: opts.twoSided,
      isMirror: false,
      geomKind: 'cut',
      baseRimStrength: 0.0,
      targetSheet: opts.targetSheet,
      active: true,
      computeVirtual: (camPos, camR, camU, camB, sideSign) => {
        const rot = sideSign > 0 ? rotPos : rotNeg;
        const dy = sideSign > 0 ? dyPos : -dyPos;
        const rotV = (v: THREE.Vector3): THREE.Vector3 => {
          if (Math.abs(rot) < 1e-8) return v.clone();
          const out = rotateAroundYTheta([v.x, v.y, v.z], rot);
          return new THREE.Vector3(out[0], out[1], out[2]);
        };
        const pRot = rotV(camPos);
        pRot.y += dy;
        const ep = rotV(center);
        ep.y += dy;
        const inNorm = normal.clone().multiplyScalar(-sideSign);
        const en = rotV(inNorm).normalize();
        return {
          pos: pRot,
          R: rotV(camR),
          U: rotV(camU),
          B: rotV(camB),
          exitPoint: ep,
          exitNormal: en,
        };
      },
    });
  }

  private ensureSceneBuilt(world: LocalSurgeryWorld): void {
    const kind = world.anomalyKind;
    const st = world.getState();
    const centerStory = kind === 'screw' && st.chart.kind === 'exterior'
      ? screwStoryIndex(st.chart.pos[1], EYE_HEIGHT, world.screw.burgersH)
      : 0;

    let sig = `${kind}`;
    if (kind === 'wormhole') {
      const wh = world.wormhole.config;
      sig += `:${wh.pavilionWalls ? 1 : 0}:${wh.gluing}:${wh.rOut.toFixed(2)}`;
    } else if (kind === 'flat-mirror') {
      sig += `:${world.flatMirror.gluing}`;
    } else if (kind === 'scale-portal') {
      sig += `:${world.scalePortal.scaleFactor.toFixed(2)}`;
    } else if (kind === 'pillar') {
      sig += `:${world.pillar.mode}:${world.pillar.deficitDeg.toFixed(1)}`;
    } else if (kind === 'saddle-pillar') {
      // Do NOT include currentSheet in sceneSig so crossing Chart 0 <-> Chart 1 never rebuilds the courtyard!
      sig += `:${world.saddlePillar.excessDeg.toFixed(1)}`;
    } else if (kind === 'screw') {
      sig += `:${world.screw.burgersH.toFixed(2)}:${centerStory}`;
    } else if (kind === 'bag') {
      sig += `:${world.bag.coeffs.bellyR.toFixed(2)}`;
    }

    if (sig === this.sceneSig) return;
    this.sceneSig = sig;
    this.clearWorld();

    if (kind === 'arboretum') {
      const arb = world.arboretum;
      this.multiSheet = buildArboretumWorld(arb, this.mats);
      this.worldContainer.add(this.multiSheet.root);

      // Flat Specimens I, II, III, IV
      this.addHoopPortal('arb:ring', arb.ringCenter, arb.ringRadius, [0.35, 0.92, 0.72]);
      this.addMirrorDoorPair('arb:mirror', arb.doorCenterX, arb.doorZA, arb.doorZB, arb.doorHalfW, arb.doorHeight, true);
      this.addScaleDoorPair('arb:scale', arb.scaleCenterX, arb.scaleZA, arb.scaleZB, arb.scaleHalfWA, arb.scaleHeightA, arb.scaleFactor);
      this.addHoopPortal('arb:twin', arb.twinCenter, arb.twinRadius, [0.95, 0.55, 0.65]);

      // Spherical Specimens V (RP^3), VI (Bag of Gold), VII (Mirror Wormhole)
      this.addSpherePortal({
        id: 'arb:rp3',
        center: arb.rp3Center,
        innerCapturePos: arb.rp3Center,
        radius: arb.sphereRadius,
        mode: 1,
        gluing: [-1, -1, -1],
        accent: [0.68, 0.44, 0.95],
        critRatio: world.arbRp3.coeffs.rMin / world.arbRp3.coeffs.rOut,
        shareOuterAsInner: true,
      });
      this.addSpherePortal({
        id: 'arb:bag',
        center: arb.bagCenter,
        innerCapturePos: [0, 0, 0],
        radius: arb.sphereRadius,
        mode: 2,
        gluing: [1, 1, 1],
        accent: [0.95, 0.76, 0.34],
        critRatio: world.arbBag.coeffs.rNeck / world.arbBag.coeffs.rOut,
      });
      this.addSpherePortal({
        id: 'arb:whA',
        center: arb.wormholeA,
        innerCapturePos: arb.wormholeB,
        radius: arb.sphereRadius,
        mode: 0,
        gluing: world.arbWormhole.gluingSign,
        accent: [0.34, 0.66, 0.96],
        critRatio: world.arbWormhole.coeffs.rMin / world.arbWormhole.coeffs.rOut,
      });
      this.addSpherePortal({
        id: 'arb:whB',
        center: arb.wormholeB,
        innerCapturePos: arb.wormholeA,
        radius: arb.sphereRadius,
        mode: 0,
        gluing: world.arbWormhole.gluingSign,
        accent: [0.34, 0.66, 0.96],
        critRatio: world.arbWormhole.coeffs.rMin / world.arbWormhole.coeffs.rOut,
      });
      return;
    }

    if (kind === 'quarter-turn') {
      const qt = world.quarterTurn;
      const g = buildQuarterTurnWorld(qt, this.mats);
      this.worldContainer.add(g);

      // 8 square bronze doorway portals (4 walls at zSouth -> +90°, 4 walls at zNorth -> -90°)
      const H = qt.atriumHalf;
      const ds = qt.doorSize;
      const wallCenters: Vec3[] = [
        [0, -H + ds * 0.5, 0],
        [H - ds * 0.5, 0, 0],
        [0, H - ds * 0.5, 0],
        [-H + ds * 0.5, 0, 0],
      ];
      const qtPlanes: Array<[string, number, number, 1 | -1]> = [
        ['S', qt.zSouth, qt.zNorth, 1],
        ['N', qt.zNorth, qt.zSouth, -1],
      ];
      for (const [planeTag, zSrc, zDst, sgn] of qtPlanes) {
        for (let side = 0; side < 4; side++) {
          const mat = this.createFlatPortalMat(false, false, [0.92, 0.78, 0.44], 0.30);
          const mesh = new THREE.Mesh(makeRectPortalSleeveGeo(ds, ds), mat);
          const c = wallCenters[side];
          mesh.position.set(c[0], c[1], zSrc);
          this.portalGroup.add(mesh);

          const cVec = new THREE.Vector3(c[0], c[1], zSrc);
          const rolledCenter = rollZ90([c[0], c[1], zDst], sgn);
          this.flatPortals.push({
            id: `qt:${planeTag}:${side}`,
            mesh,
            mat,
            center: cVec,
            normal: new THREE.Vector3(0, 0, 1),
            radius: ds * 0.72,
            twoSided: true,
            isMirror: false,
            geomKind: 'sleeve',
            baseRimStrength: 0.30,
            targetSheet: 0,
            active: true,
            computeVirtual: (camPos, camR, camU, camB, sideSign) => {
              const rp = rollZ90([camPos.x, camPos.y, zDst + (camPos.z - zSrc)], sgn);
              const rr = rollZ90([camR.x, camR.y, camR.z], sgn);
              const ru = rollZ90([camU.x, camU.y, camU.z], sgn);
              const rb = rollZ90([camB.x, camB.y, camB.z], sgn);
              return {
                pos: new THREE.Vector3(rp[0], rp[1], rp[2]),
                R: new THREE.Vector3(rr[0], rr[1], rr[2]),
                U: new THREE.Vector3(ru[0], ru[1], ru[2]),
                B: new THREE.Vector3(rb[0], rb[1], rb[2]),
                exitPoint: new THREE.Vector3(rolledCenter[0], rolledCenter[1], zDst),
                exitNormal: new THREE.Vector3(0, 0, -sideSign),
              };
            },
          });
        }
      }
      return;
    }

    if (kind === 'screw') {
      const sc = world.screw;
      const built = buildScrewCloisterWorld(sc, centerStory, this.mats);
      this.worldContainer.add(built.root);
      this.screwExtraTextures = built.extraTextures;
      this.screwExtraMaterials = built.extraMaterials;

      // Invisible vertical North radial half-plane (theta = pi => x = 0, z < -coreRadius)
      // East (+x, sideSign = +1) looking West climbs +burgersH; West looking East descends -burgersH!
      const H = sc.burgersH;
      this.addRadialCutPortal({
        id: 'screw:cut',
        theta: Math.PI,
        rCore: sc.coreRadius + 0.02,
        rMax: sc.outerRadius + 2.0,
        yMin: (centerStory - 2.6) * H,
        yMax: (centerStory + 2.6) * H,
        twoSided: true,
        normalSign: -1, // at theta=pi: dir=(0,0,-1), normalSign=-1 -> normal = (+1, 0, 0) (East!)
        rotRadPos: 0,
        deltaYPos: H,
        targetSheet: 0,
      });
      return;
    }

    // All remaining 9 worlds live in the 34m x 34m Standard Courtyard!
    const sphereCenters: Array<{ pos: Vec3; radius: number; accent: THREE.Material }> = [];
    if (kind === 'wormhole') {
      const wh = world.wormhole.config;
      sphereCenters.push(
        { pos: wh.mouthACenter, radius: wh.rOut, accent: this.mats.cobaltCeramic },
        { pos: wh.mouthBCenter, radius: wh.rOut, accent: this.mats.cobaltCeramic },
      );
    } else if (kind === 'rp3') {
      sphereCenters.push({ pos: world.rp3.config.center, radius: world.rp3.config.rOut, accent: this.mats.amethystTrim });
    } else if (kind === 'bag') {
      sphereCenters.push({ pos: world.bag.config.center, radius: world.bag.config.rOut, accent: this.mats.gildedGold });
    }

    this.multiSheet = buildCourtyardWorld({
      anomaly: kind,
      mats: this.mats,
      pavilionWalls: kind === 'wormhole' ? world.wormhole.config.pavilionWalls : false,
      ringCfg: kind === 'ring' ? world.ring : undefined,
      twinHoopsCfg: kind === 'twin-hoops' ? world.twinHoops : undefined,
      flatMirrorCfg: kind === 'flat-mirror' ? world.flatMirror : undefined,
      scalePortalCfg: kind === 'scale-portal' ? world.scalePortal : undefined,
      pillarCfg: kind === 'pillar' ? world.pillar : undefined,
      saddlePillarCfg: kind === 'saddle-pillar' ? world.saddlePillar : undefined,
      sphereCenters,
    });
    this.worldContainer.add(this.multiSheet.root);

    if (kind === 'wormhole') {
      const wh = world.wormhole;
      const crit = wh.coeffs.rMin / wh.coeffs.rOut;
      this.addSpherePortal({
        id: 'wh:A',
        center: wh.config.mouthACenter,
        innerCapturePos: wh.config.mouthBCenter,
        radius: wh.config.rOut,
        mode: 0,
        gluing: wh.gluingSign,
        accent: [0.34, 0.66, 0.96],
        critRatio: crit,
      });
      this.addSpherePortal({
        id: 'wh:B',
        center: wh.config.mouthBCenter,
        innerCapturePos: wh.config.mouthACenter,
        radius: wh.config.rOut,
        mode: 0,
        gluing: wh.gluingSign,
        accent: [0.34, 0.66, 0.96],
        critRatio: crit,
      });
    } else if (kind === 'rp3') {
      const rp = world.rp3;
      this.addSpherePortal({
        id: 'rp3:S',
        center: rp.config.center,
        innerCapturePos: rp.config.center,
        radius: rp.config.rOut,
        mode: 1,
        gluing: [-1, -1, -1],
        accent: [0.68, 0.44, 0.95],
        critRatio: rp.coeffs.rMin / rp.coeffs.rOut,
        shareOuterAsInner: true,
      });
    } else if (kind === 'bag') {
      const bg = world.bag;
      this.addSpherePortal({
        id: 'bag:M',
        center: bg.config.center,
        innerCapturePos: [0, 0, 0],
        radius: bg.config.rOut,
        mode: 2,
        gluing: [1, 1, 1],
        accent: [0.95, 0.76, 0.34],
        critRatio: bg.coeffs.rNeck / bg.coeffs.rOut,
      });
    } else if (kind === 'ring') {
      this.addHoopPortal('ring:main', world.ring.center, world.ring.radius, [0.35, 0.92, 0.72]);
    } else if (kind === 'twin-hoops') {
      const th = world.twinHoops;
      this.addHoopPortal('twin:A', th.centerA, th.radius, [0.96, 0.80, 0.35]);
      this.addHoopPortal('twin:B', th.centerB, th.radius, [0.95, 0.55, 0.65]);
    } else if (kind === 'flat-mirror') {
      const fm = world.flatMirror;
      this.addMirrorDoorPair('fm', 0, fm.zA, fm.zB, fm.halfW, fm.height, fm.gluing === 'non-orientable');
    } else if (kind === 'scale-portal') {
      const sp = world.scalePortal;
      this.addScaleDoorPair('sp', 0, sp.zA, sp.zB, sp.halfWA, sp.heightA, sp.scaleFactor);
    } else if (kind === 'pillar') {
      const pil = world.pillar;
      if (pil.mode === 'branch') {
        this.addRadialCutPortal({
          id: 'pillar:branch',
          theta: Math.PI,
          rCore: pil.coreRadius + 0.02,
          rMax: 24.0,
          yMin: -0.08,
          yMax: 16.0,
          twoSided: true,
          normalSign: -1,
          rotRadPos: 0,
          targetSheet: 1,
        });
      } else {
        const deficitRad = (Math.max(15, Math.min(120, pil.deficitDeg)) * Math.PI) / 180;
        const thetaLim = Math.PI - 0.5 * deficitRad;
        // East wedge wall (+thetaLim): normal points South-East into valid space; looking into it rotates +deficitRad
        this.addRadialCutPortal({
          id: 'pillar:cs:E',
          theta: thetaLim,
          rCore: pil.coreRadius + 0.02,
          rMax: 24.0,
          yMin: -0.08,
          yMax: 16.0,
          twoSided: false,
          normalSign: -1, // for theta in (pi/2, pi), dir=(+, -), (-dirZ, 0, +dirX) = (+, +) SE!
          rotRadPos: deficitRad,
          targetSheet: 0,
        });
        // West wedge wall (-thetaLim): normal points South-West into valid space; looking into it rotates -deficitRad
        this.addRadialCutPortal({
          id: 'pillar:cs:W',
          theta: -thetaLim,
          rCore: pil.coreRadius + 0.02,
          rMax: 24.0,
          yMin: -0.08,
          yMax: 16.0,
          twoSided: false,
          normalSign: 1, // for -thetaLim: dir=(-, -), (dirZ, 0, -dirX) = (-, +) SW!
          rotRadPos: -deficitRad,
          targetSheet: 0,
        });
      }
    } else if (kind === 'saddle-pillar') {
      const sp = world.saddlePillar;
      const E = (Math.max(30, Math.min(180, sp.excessDeg)) * Math.PI) / 180;
      const halfE = 0.5 * E;
      const rot = Math.PI - halfE;
      // Pre-build ALL 3 saddle portals once and simply toggle `active` per sheet (zero rebuild on crossing!)
      this.addRadialCutPortal({
        id: 'saddle:north',
        theta: Math.PI,
        rCore: sp.coreRadius + 0.02,
        rMax: 24.0,
        yMin: -0.08,
        yMax: 16.0,
        twoSided: true,
        normalSign: -1,
        rotRadPos: rot,
        rotRadNeg: -rot,
        targetSheet: 1,
      });
      this.addRadialCutPortal({
        id: 'saddle:wedge:E',
        theta: halfE,
        rCore: sp.coreRadius + 0.02,
        rMax: 24.0,
        yMin: -0.08,
        yMax: 16.0,
        twoSided: false,
        normalSign: -1,
        rotRadPos: rot,
        targetSheet: 0,
      });
      this.addRadialCutPortal({
        id: 'saddle:wedge:W',
        theta: -halfE,
        rCore: sp.coreRadius + 0.02,
        rMax: 24.0,
        yMin: -0.08,
        yMax: 16.0,
        twoSided: false,
        normalSign: 1,
        rotRadPos: -rot,
        targetSheet: 0,
      });
    }
  }

  private ensureBagScene(world: LocalSurgeryWorld): THREE.Scene {
    const co = world.anomalyKind === 'arboretum' ? world.arbBag.coeffs : world.bag.coeffs;
    const sig = `${co.bellyR.toFixed(2)}:${co.rNeck.toFixed(2)}:${co.lTotal.toFixed(2)}`;
    if (this.bagScene && this.bagSig === sig) return this.bagScene;
    if (this.bagScene) {
      disposeGroupGeometries(this.bagScene);
      this.bagExitSkyMat?.dispose();
      this.bagScene = null;
      this.bagExitSkyMat = null;
    }
    const sc = buildBagInteriorScene(co, this.mats);
    const colR = Math.max(4.2, co.ell1);
    this.bagExitRadius = Math.max(colR + 2.8, co.lTotal);
    this.bagExitSkyMat = new THREE.ShaderMaterial({
      vertexShader: BAG_EXIT_SKY_VS,
      fragmentShader: BAG_EXIT_SKY_FS,
      uniforms: {
        uOuterCube: { value: null },
        uCamPos: { value: new THREE.Vector3() },
        uExitRadius: { value: this.bagExitRadius },
      },
      side: THREE.BackSide,
      toneMapped: true,
    });
    const exitSkyMesh = sc.getObjectByName('bag-exit-sky');
    if (exitSkyMesh instanceof THREE.Mesh) {
      if (exitSkyMesh.material instanceof THREE.Material) exitSkyMesh.material.dispose();
      exitSkyMesh.material = this.bagExitSkyMat;
    }
    this.bagScene = sc;
    this.bagSig = sig;
    return this.bagScene;
  }

  private ensureThroatScene(world: LocalSurgeryWorld, anomalyId: string): THREE.Scene {
    const isRP3 = anomalyId.includes('rp3');
    const co = isRP3
      ? (anomalyId.startsWith('arb') ? world.arbRp3.coeffs : world.rp3.coeffs)
      : (anomalyId.startsWith('arb') ? world.arbWormhole.coeffs : world.wormhole.coeffs);
    const pavilionWalls = !isRP3 && !anomalyId.startsWith('arb') && world.wormhole.config.pavilionWalls;
    const sig = `${isRP3 ? 'rp3' : 'wh'}:${pavilionWalls ? 1 : 0}:${co.rOut.toFixed(2)}:${co.rMin.toFixed(2)}:${co.halfLength.toFixed(2)}`;
    if (this.throatScene && this.throatSig === sig) return this.throatScene;
    if (this.throatScene) {
      disposeGroupGeometries(this.throatScene);
      this.throatFarCapMat?.dispose();
      this.throatNearCapMat?.dispose();
      this.throatNakedSkyMat?.dispose();
      this.throatScene = null;
      this.throatFarCapMat = null;
      this.throatNearCapMat = null;
      this.throatNakedSkyMat = null;
    }
    const built = buildThroatInteriorScene(co, isRP3, pavilionWalls, this.mats);
    this.throatScene = built.scene;
    const gSign = isRP3
      ? new THREE.Vector3(-1, -1, 1)
      : (() => {
          const g = anomalyId.startsWith('arb') ? world.arbWormhole.gluingSign : world.wormhole.gluingSign;
          return new THREE.Vector3(g[0], g[1], 1);
        })();
    const rim = isRP3 ? new THREE.Vector3(0.68, 0.44, 0.95) : new THREE.Vector3(0.38, 0.70, 0.96);

    if (!pavilionWalls) {
      built.farPortalMat.dispose();
      built.nearPortalMat.dispose();
      this.throatNakedSkyMat = new THREE.ShaderMaterial({
        vertexShader: THROAT_CAP_VS,
        fragmentShader: NAKED_THROAT_SKY_FS,
        uniforms: {
          uNearCube: { value: null },
          uFarCube: { value: null },
          uGluing: { value: gSign },
          uProgress: { value: 0.5 },
          uAccent: { value: rim },
        },
        side: THREE.BackSide,
        toneMapped: true,
      });
      const skyMesh = built.scene.getObjectByName('naked-throat-sky');
      if (skyMesh instanceof THREE.Mesh) {
        built.nakedSkyMat?.dispose();
        skyMesh.material = this.throatNakedSkyMat;
      }
    } else {
      const makeCapMat = (gluingVec: THREE.Vector3) =>
        new THREE.ShaderMaterial({
          vertexShader: THROAT_CAP_VS,
          fragmentShader: THROAT_CAP_FS,
          uniforms: {
            uCube: { value: null },
            uCamPos: { value: new THREE.Vector3() },
            uGluing: { value: gluingVec },
            uRimTint: { value: rim },
          },
          side: THREE.DoubleSide,
          toneMapped: true,
        });
      this.throatFarCapMat = makeCapMat(gSign);
      this.throatNearCapMat = makeCapMat(new THREE.Vector3(1, 1, 1));
      const farMesh = built.scene.getObjectByName('throat-far-cap');
      const nearMesh = built.scene.getObjectByName('throat-near-cap');
      if (farMesh instanceof THREE.Mesh) {
        built.farPortalMat.dispose();
        farMesh.material = this.throatFarCapMat;
      }
      if (nearMesh instanceof THREE.Mesh) {
        built.nearPortalMat.dispose();
        nearMesh.material = this.throatNearCapMat;
      }
    }
    this.throatSig = sig;
    return this.throatScene;
  }

  private applyLookAndSheet(lookId: SurgeryLookId, sheet: Sheet3): void {
    const look = SURGERY_LOOKS[lookId];
    const theme = SHEET_SKY_THEMES[sheet];

    const zR = look.skyZenith[0] * theme.zenithMul[0];
    const zG = look.skyZenith[1] * theme.zenithMul[1];
    const zB = look.skyZenith[2] * theme.zenithMul[2];

    const hR = look.skyHorizon[0] * (1 - theme.horizonMix) + theme.horizonTint[0] * theme.horizonMix;
    const hG = look.skyHorizon[1] * (1 - theme.horizonMix) + theme.horizonTint[1] * theme.horizonMix;
    const hB = look.skyHorizon[2] * (1 - theme.horizonMix) + theme.horizonTint[2] * theme.horizonMix;

    this.skyMat.uniforms.uZenith.value.set(zR, zG, zB);
    this.skyMat.uniforms.uHorizon.value.set(hR, hG, hB);
    this.skyMat.uniforms.uSunDir.value.set(look.sunDir[0], look.sunDir[1], look.sunDir[2]).normalize();
    this.skyMat.uniforms.uSunCol.value.set(
      look.sunCol[0] * theme.sunMul[0],
      look.sunCol[1] * theme.sunMul[1],
      look.sunCol[2] * theme.sunMul[2],
    );
    this.skyMat.uniforms.uStarGain.value = Math.max(lookId === 'twilight' ? 0.75 : 0.0, theme.starGain);

    this.sunLight.position.set(look.sunDir[0] * 48, look.sunDir[1] * 48, look.sunDir[2] * 48);
    this.sunLight.color.setRGB(
      look.sunCol[0] * theme.sunMul[0],
      look.sunCol[1] * theme.sunMul[1],
      look.sunCol[2] * theme.sunMul[2],
    );
    this.sunLight.intensity = look.sunIntensity * (sheet === 0 ? 1.0 : 0.85);
    this.hemiLight.color.setHex(sheet === 0 ? look.hemiSky : sheet === 1 ? 0x62b8a4 : 0x7c68b8);
    this.hemiLight.groundColor.setHex(sheet === 0 ? look.hemiGround : sheet === 1 ? 0x203b38 : 0x2a1b30);
    this.hemiLight.intensity = look.hemiIntensity;
    this.renderer.toneMappingExposure = look.exposure;

    if (this.extScene.fog instanceof THREE.Fog) {
      this.extScene.fog.color.setRGB(hR, hG, hB);
    }

    if (this.multiSheet) {
      this.multiSheet.sheetGroups[0].visible = sheet === 0;
      this.multiSheet.sheetGroups[1].visible = sheet === 1;
      this.multiSheet.sheetGroups[2].visible = sheet === 2;
    }

    for (const slot of this.markerSlots) {
      slot.group.visible = slot.active && slot.sheet === sheet;
    }
  }

  private syncMarkers(markers: ReadonlyArray<PlacedMarker>): void {
    for (let i = 0; i < this.markerSlots.length; i++) {
      const slot = this.markerSlots[i];
      if (i < markers.length) {
        const m = markers[i];
        slot.active = true;
        slot.sheet = m.sheet;
        const up = _v0.set(m.up[0], m.up[1], m.up[2]).normalize();
        const right = _v1.set(m.right[0], m.right[1], m.right[2]).normalize();
        const back = _v2.set(-m.fwd[0], -m.fwd[1], -m.fwd[2]).normalize();
        const mat4 = new THREE.Matrix4().makeBasis(right, up, back);
        slot.group.position.set(m.pos[0], m.pos[1], m.pos[2]);
        slot.group.quaternion.setFromRotationMatrix(mat4);
        slot.group.scale.setScalar(m.scale);
      } else {
        slot.active = false;
        slot.group.visible = false;
      }
    }
  }

  /** Lazily update CubeMaps for spherical portals ONLY when scene/sheet/look/markers change! */
  private ensureCubeMaps(
    world: LocalSurgeryWorld,
    lookId: SurgeryLookId,
    currentSheet: Sheet3,
    markerCount: number,
  ): void {
    if (this.spherePortals.length === 0) return;
    const sig = `${this.sceneSig}|${lookId}|${currentSheet}|m${markerCount}|r${this.cubeRes}`;
    if (sig === this.cubeSig) return;
    this.cubeSig = sig;

    // Hide all portal meshes during park CubeCamera capture so spheres reflect clean architecture
    this.portalGroup.visible = false;
    this.applyLookAndSheet(lookId, currentSheet);

    for (const sp of this.spherePortals) {
      // 1. Capture outer park environment at sphere center
      this.skyMesh.position.copy(sp.center);
      this.cubeCam.renderTarget = sp.outerRT;
      this.cubeCam.position.copy(sp.center);
      this.cubeCam.update(this.renderer, this.extScene);

      // 2. Capture inner destination environment (Wormhole opposite mouth; Bag renders live via bagPortalRT!)
      if (sp.ownsInnerRT && sp.mode !== 2) {
        this.skyMesh.position.copy(sp.innerCapturePos);
        this.cubeCam.renderTarget = sp.innerRT;
        this.cubeCam.position.copy(sp.innerCapturePos);
        this.cubeCam.update(this.renderer, this.extScene);
      }
    }

    this.portalGroup.visible = true;
  }

  /** Render one complete frame of Local Surgery (exterior, flat portals, spherical portals, or throat/Bag interior). */
  render(
    world: LocalSurgeryWorld,
    lookId: SurgeryLookId,
    lensMm: number,
    showCritRing: boolean,
  ): void {
    if (this.disposed) return;

    const basis = world.cameraBasis();
    const state = world.getState();
    const kind: AnomalyKind = state.anomalyKind;
    const currentSheet: Sheet3 = state.sheet;
    const aspect = this.lastViewportW / Math.max(1, this.lastViewportH);
    const fov = lensMmToFovDeg(lensMm, aspect);

    this.mainCam.fov = fov;
    this.mainCam.aspect = aspect;
    this.mainCam.near = 0.06;
    this.mainCam.far = 175;
    this.mainCam.updateProjectionMatrix();

    // ── CASE 1: Inside a Spherical Interior (Bag of Gold 3D Rotunda OR Curved Throat Tunnel) ──
    if (basis.inThroat && state.chart.kind === 'throat') {
      const anomalyId = state.chart.anomalyId;
      const isBag = anomalyId.includes('bag');

      if (isBag) {
        // Ensure exterior park & Bag outer cubemap are up to date so the 360° open exit horizon shows the real park!
        this.ensureSceneBuilt(world);
        this.syncMarkers(state.markers);
        this.ensureCubeMaps(world, lookId, currentSheet, state.markers.length);

        const bagSc = this.ensureBagScene(world);
        const co = kind === 'arboretum' ? world.arbBag.coeffs : world.bag.coeffs;
        const spBag = this.spherePortals.find((sp) => sp.mode === 2);
        const u = basis.u;
        // Exact 1:1 smooth proper radial coordinate (0 at center astrolabe -> bagExitRadius at golden exit ring — ZERO clamping!)
        const frac = Math.max(0, Math.min(1, basis.ell / Math.max(1e-4, co.lTotal)));
        const r3d = frac * this.bagExitRadius;
        const pos = new THREE.Vector3(u[0] * r3d, u[1] * r3d, u[2] * r3d);

        if (this.bagExitSkyMat && spBag) {
          this.bagExitSkyMat.uniforms.uOuterCube.value = spBag.outerRT.texture;
          this.bagExitSkyMat.uniforms.uCamPos.value.copy(pos);
          this.bagExitSkyMat.uniforms.uExitRadius.value = this.bagExitRadius;
        }

        const toVec = (vEll: number, vPerp: Vec3) =>
          new THREE.Vector3(
            vEll * u[0] + vPerp[0],
            vEll * u[1] + vPerp[1],
            vEll * u[2] + vPerp[2],
          ).normalize();

        const R = toVec(basis.thRightEll, basis.thRightPerp);
        const U = toVec(basis.thUpEll, basis.thUpPerp);
        const F = toVec(basis.thFwdEll, basis.thFwdPerp);
        const B = F.clone().negate();

        const isMirrored = setCameraFromBasis(this.mainCam, pos, R, U, B);
        this.renderSceneWithOptionalMirrorFlip(bagSc, this.mainCam, isMirrored);
        return;
      }

      // Wormhole or RP^3 curved Ellis-throat tunnel (or open-air naked sphere throat!)
      this.ensureSceneBuilt(world);
      this.syncMarkers(state.markers);
      this.ensureCubeMaps(world, lookId, currentSheet, state.markers.length);

      const thSc = this.ensureThroatScene(world, anomalyId);
      const isRP3Throat = anomalyId.includes('rp3');
      const spTarget = this.spherePortals.find((sp) =>
        isRP3Throat ? sp.mode === 1 : sp.mode === 0,
      );
      const coTh = isRP3Throat
        ? (anomalyId.startsWith('arb') ? world.arbRp3.coeffs : world.rp3.coeffs)
        : (anomalyId.startsWith('arb') ? world.arbWormhole.coeffs : world.wormhole.coeffs);
      if (spTarget) {
        if (this.throatFarCapMat && this.throatNearCapMat) {
          this.throatFarCapMat.uniforms.uCube.value = spTarget.innerRT.texture;
          this.throatNearCapMat.uniforms.uCube.value = spTarget.outerRT.texture;
        }
        if (this.throatNakedSkyMat) {
          this.throatNakedSkyMat.uniforms.uNearCube.value = spTarget.outerRT.texture;
          this.throatNakedSkyMat.uniforms.uFarCube.value = spTarget.innerRT.texture;
          this.throatNakedSkyMat.uniforms.uProgress.value = Math.max(
            0,
            Math.min(1, (basis.ell + coTh.halfLength) / Math.max(1e-4, 2 * coTh.halfLength)),
          );
        }
      }

      const u = _v2.set(basis.u[0], basis.u[1], basis.u[2]).normalize();
      // Local tangent basis on S^2 around u
      const refUp = Math.abs(u.y) < 0.92 ? _v3.set(0, 1, 0) : _v3.set(0, 0, 1);
      const eUp = refUp.clone().addScaledVector(u, -refUp.dot(u)).normalize();
      const eRight = _v4.crossVectors(eUp, u).normalize();

      const mapDir = (vEll: number, vPerp: Vec3) => {
        const vp = _v0.set(vPerp[0], vPerp[1], vPerp[2]);
        return new THREE.Vector3(vp.dot(eRight), vp.dot(eUp), -vEll).normalize();
      };

      const pos = new THREE.Vector3(0, 0, -basis.ell);
      if (this.throatFarCapMat && this.throatNearCapMat) {
        this.throatFarCapMat.uniforms.uCamPos.value.copy(pos);
        this.throatNearCapMat.uniforms.uCamPos.value.copy(pos);
      }
      const R = mapDir(basis.thRightEll, basis.thRightPerp);
      const U = mapDir(basis.thUpEll, basis.thUpPerp);
      const F = mapDir(basis.thFwdEll, basis.thFwdPerp);
      const B = F.clone().negate();

      const isMirrored = setCameraFromBasis(this.mainCam, pos, R, U, B);
      this.renderSceneWithOptionalMirrorFlip(thSc, this.mainCam, isMirrored);
      return;
    }

    // ── CASE 2: Exterior Flat R^3 + Live Flat Portal Cameras + Spherical Lensed Portals ──
    this.ensureSceneBuilt(world);
    this.syncMarkers(state.markers);

    // Update dynamic sheet targets & live sphere parameters
    for (const fp of this.flatPortals) {
      if (fp.id === 'arb:ring' || fp.id === 'twin:A') {
        fp.targetSheet = applyTwinHoopMonodromy(currentSheet, 'A');
        fp.active = fp.targetSheet !== currentSheet;
      } else if (fp.id === 'arb:twin' || fp.id === 'twin:B') {
        fp.targetSheet = applyTwinHoopMonodromy(currentSheet, 'B');
        fp.active = fp.targetSheet !== currentSheet;
      } else if (fp.id === 'ring:main' || fp.id === 'pillar:branch') {
        fp.targetSheet = currentSheet === 0 ? 1 : 0;
        fp.active = true;
      } else if (fp.id === 'saddle:north') {
        fp.targetSheet = 1;
        fp.active = currentSheet === 0;
      } else if (fp.id === 'saddle:wedge:E' || fp.id === 'saddle:wedge:W') {
        fp.targetSheet = 0;
        fp.active = currentSheet === 1;
      } else if (fp.id.startsWith('arb:mirror') || fp.id.startsWith('arb:scale') || fp.id.startsWith('fm') || fp.id.startsWith('sp')) {
        fp.targetSheet = currentSheet;
        fp.active = true;
      }
      fp.mesh.visible = fp.active;
      fp.mat.uniforms.uViewport.value.set(this.lastViewportW, this.lastViewportH);
    }

    for (const sp of this.spherePortals) {
      if (kind === 'wormhole') {
        sp.mat.uniforms.uCritRatio.value = world.wormhole.coeffs.rMin / world.wormhole.coeffs.rOut;
        const g = world.wormhole.gluingSign;
        sp.mat.uniforms.uGluing.value.set(g[0], g[1], g[2]);
      } else if (kind === 'rp3') {
        sp.mat.uniforms.uCritRatio.value = world.rp3.coeffs.rMin / world.rp3.coeffs.rOut;
      } else if (kind === 'bag') {
        sp.mat.uniforms.uCritRatio.value = world.bag.coeffs.rNeck / world.bag.coeffs.rOut;
      }
      sp.mat.uniforms.uShowCritRing.value = showCritRing ? 1.0 : 0.0;
    }

    // Lazily capture CubeMaps for any spherical portals if scene/sheet/look/markers changed
    this.ensureCubeMaps(world, lookId, currentSheet, state.markers.length);

    // Build main camera from world's exact orthonormal frame
    const camPos = new THREE.Vector3(basis.pos[0], basis.pos[1], basis.pos[2]);
    const camR = new THREE.Vector3(basis.extRight[0], basis.extRight[1], basis.extRight[2]);
    const camU = new THREE.Vector3(basis.extUp[0], basis.extUp[1], basis.extUp[2]);
    const camB = new THREE.Vector3(-basis.extFwd[0], -basis.extFwd[1], -basis.extFwd[2]);

    // Tighten near plane right before crossing any spherical portal surface so the front cap never clips!
    let minSphereClearance = Infinity;
    for (const sp of this.spherePortals) {
      const clear = camPos.distanceTo(sp.center) - sp.radius;
      if (clear < minSphereClearance) minSphereClearance = clear;
    }
    if (minSphereClearance < 0.55) {
      this.mainCam.near = Math.max(0.008, Math.min(0.06, minSphereClearance * 0.35));
      this.mainCam.updateProjectionMatrix();
    }

    const isMainMirrored = setCameraFromBasis(this.mainCam, camPos, camR, camU, camB);

    for (const sp of this.spherePortals) {
      sp.mat.uniforms.uCamPos.value.copy(camPos);
      if (sp.mode === 2) {
        sp.mat.uniforms.uViewport.value.set(this.lastViewportW, this.lastViewportH);
      }
    }

    // Frustum culling: render ONLY active flat portals actually inside the camera frustum!
    _projScreen.multiplyMatrices(this.mainCam.projectionMatrix, this.mainCam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_projScreen);

    // Helper to render the live Bag of Gold rotunda portal from any viewpoint (mainCam OR flat portalCam!)
    const spBag = this.spherePortals.find((sp) => sp.mode === 2);
    const renderBagForView = (
      viewPos: THREE.Vector3,
      viewR: THREE.Vector3,
      viewU: THREE.Vector3,
      viewB: THREE.Vector3,
      vpW: number,
      vpH: number,
    ) => {
      if (!spBag) return;
      const bagSc = this.ensureBagScene(world);
      const dirA = _v0.subVectors(viewPos, spBag.center);
      const d = dirA.length();
      if (d > 1e-4) dirA.multiplyScalar(1 / d);
      else dirA.set(0, 0, 1);
      const approachOffset = Math.max(0, d - spBag.radius);
      const bagCamPos = dirA.clone().multiplyScalar(this.bagExitRadius + approachOffset);

      if (this.bagExitSkyMat) {
        this.bagExitSkyMat.uniforms.uOuterCube.value = spBag.outerRT.texture;
        this.bagExitSkyMat.uniforms.uCamPos.value.copy(bagCamPos);
        this.bagExitSkyMat.uniforms.uExitRadius.value = this.bagExitRadius;
      }

      this.portalCam.fov = fov;
      this.portalCam.aspect = aspect;
      this.portalCam.near = 0.05;
      this.portalCam.far = 175;
      this.portalCam.updateProjectionMatrix();
      setCameraFromBasis(this.portalCam, bagCamPos, viewR, viewU, viewB);

      this.renderer.setRenderTarget(this.bagPortalRT);
      this.renderer.clear();
      this.renderer.render(bagSc, this.portalCam);
      spBag.mat.uniforms.uBagTex.value = this.bagPortalRT.texture;
      spBag.mat.uniforms.uViewport.value.set(vpW, vpH);
    };

    // Sort visible portals by distance so nearest portals always get RT slots first
    const camFwd = camB.clone().negate();
    const visiblePortals: Array<{ fp: FlatPortalSpec; dist: number; signed: number; sideSign: 1 | -1 }> = [];
    for (const fp of this.flatPortals) {
      if (!fp.active) continue;
      const dist = camPos.distanceTo(fp.center);
      if (dist > 54) continue;
      const signed = _v0.subVectors(camPos, fp.center).dot(fp.normal);
      if (!fp.twoSided && signed <= 0.0005) {
        fp.mesh.visible = false;
        continue;
      }
      // NEVER hide a two-sided portal at |signed| ~ 0 — choose sideSign cleanly from camera forward!
      const sideSign: 1 | -1 = signed > 1e-5
        ? 1
        : signed < -1e-5
          ? -1
          : (camFwd.dot(fp.normal) <= 0 ? 1 : -1);

      // Anti-clip portal sleeve / cut push-back so `mainCam.near` NEVER slices through the portal on crossing!
      const absSigned = Math.abs(signed);
      if (fp.geomKind === 'sleeve') {
        const closeT = Math.max(0, Math.min(1, (0.65 - absSigned) / 0.55));
        const sleeveDepth = 0.002 + closeT * 0.28;
        fp.mesh.position.copy(fp.center);
        fp.mesh.scale.set(1, 1, sideSign * sleeveDepth);
      } else {
        const pushBack = absSigned < 0.35 ? Math.max(0, 0.24 - absSigned) : 0;
        fp.mesh.position.copy(fp.center).addScaledVector(fp.normal, -sideSign * pushBack);
        fp.mesh.scale.set(1, 1, 1);
      }

      // Smoothly fade edge shimmer to zero before crossing so no glowing rim snaps off
      const rimFade = Math.max(0, Math.min(1, (absSigned - 0.18) / 0.72));
      fp.mat.uniforms.uRimStrength.value = fp.baseRimStrength * rimFade;

      _sphere.set(fp.center, fp.radius + 0.45);
      if (!_frustum.intersectsSphere(_sphere)) {
        fp.mesh.visible = false;
        continue;
      }
      visiblePortals.push({ fp, dist, signed, sideSign });
    }
    visiblePortals.sort((a, b) => a.dist - b.dist);

    // Pass 1: Render each visible flat portal into its own reusable WebGLRenderTarget
    const maxPortals = Math.min(visiblePortals.length, this.portalRTs.length);
    for (let i = 0; i < maxPortals; i++) {
      const { fp, signed, sideSign } = visiblePortals[i];
      const rt = this.portalRTs[i];
      const virt = fp.computeVirtual(camPos, camR, camU, camB, sideSign);

      // If this flat portal views the Bag of Gold sphere (e.g. Mirror Doorway II looking at Specimen VI),
      // render the Bag rotunda from the virtual portal camera so crossing the Mirror Doorway has ZERO Bag pop!
      if (spBag && fp.targetSheet === currentSheet && virt.pos.distanceTo(spBag.center) < 28) {
        renderBagForView(virt.pos, virt.R, virt.U, virt.B, rt.width, rt.height);
      }

      this.portalCam.fov = fov;
      this.portalCam.aspect = aspect;
      this.portalCam.near = Math.abs(signed) < 0.25 ? 0.008 : 0.05;
      this.portalCam.far = 175;
      this.portalCam.updateProjectionMatrix();
      setCameraFromBasis(this.portalCam, virt.pos, virt.R, virt.U, virt.B);
      applyObliqueNearPlane(this.portalCam, virt.exitPoint, virt.exitNormal);

      // Hide flat portals during depth-1 portal capture (avoids self-occlusion & feedback loops)
      for (const other of this.flatPortals) other.mesh.visible = false;
      this.applyLookAndSheet(lookId, fp.targetSheet);
      this.skyMesh.position.copy(virt.pos);
      for (const sp of this.spherePortals) sp.mat.uniforms.uCamPos.value.copy(virt.pos);

      this.renderer.setRenderTarget(rt);
      this.renderer.clear();
      this.renderer.render(this.extScene, this.portalCam);

      fp.mat.uniforms.uPortalTex.value = rt.texture;
    }

    // Live entry-matched Bag of Gold portal pass for mainCam (after flat portals so uBagTex matches mainCam!)
    if (spBag) {
      _sphere.set(spBag.center, spBag.radius + 0.25);
      if (_frustum.intersectsSphere(_sphere)) {
        renderBagForView(camPos, camR, camU, camB, this.lastViewportW, this.lastViewportH);
      }
    }

    // Restore visible flat portals & main sheet/lighting
    for (const fp of this.flatPortals) fp.mesh.visible = false;
    for (let i = 0; i < maxPortals; i++) visiblePortals[i].fp.mesh.visible = true;

    this.applyLookAndSheet(lookId, currentSheet);
    this.skyMesh.position.copy(camPos);
    for (const sp of this.spherePortals) sp.mat.uniforms.uCamPos.value.copy(camPos);

    // Pass 2: Render main scene (directly to canvas when det = +1, or via horizontal mirror blit when det = -1!)
    this.renderSceneWithOptionalMirrorFlip(this.extScene, this.mainCam, isMainMirrored);
  }

  private renderSceneWithOptionalMirrorFlip(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    isMirrored: boolean,
  ): void {
    if (!isMirrored) {
      this.renderer.setRenderTarget(null);
      this.renderer.clear();
      this.renderer.render(scene, camera);
      return;
    }
    this.renderer.setRenderTarget(this.mirrorRT);
    this.renderer.clear();
    this.renderer.render(scene, camera);

    this.blitMat.uniforms.uTex.value = this.mirrorRT.texture;
    this.blitMat.uniforms.uFlipX.value = 1.0;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.blitScene, this.blitCam);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearWorld();
    if (this.bagScene) {
      disposeGroupGeometries(this.bagScene);
      this.bagExitSkyMat?.dispose();
      this.bagScene = null;
      this.bagExitSkyMat = null;
    }
    if (this.throatScene) {
      disposeGroupGeometries(this.throatScene);
      this.throatFarCapMat?.dispose();
      this.throatNearCapMat?.dispose();
      this.throatNakedSkyMat?.dispose();
      this.throatScene = null;
      this.throatFarCapMat = null;
      this.throatNearCapMat = null;
      this.throatNakedSkyMat = null;
    }
    disposeGroupGeometries(this.markerGroup);
    this.skyMesh.geometry.dispose();
    this.skyMat.dispose();
    this.blitQuad.geometry.dispose();
    this.blitMat.dispose();
    for (const rt of this.portalRTs) rt.dispose();
    this.bagPortalRT.dispose();
    this.mirrorRT.dispose();
    this.mats.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
