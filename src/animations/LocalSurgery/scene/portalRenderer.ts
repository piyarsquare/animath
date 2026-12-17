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
import { evalThroatRadius, type ThroatProfileCoeffs } from '../math/throatMetric';
import { applyTwinHoopMonodromy, type Sheet3 } from '../math/twinHoopsAnomaly';
import { rotateAroundYTheta } from '../math/pillarAnomaly';
import {
  lateralPortalCenterAndNormal,
  mapLateralPortalPoint,
  rollZ90,
  wallUpVec,
} from '../math/quarterTurnAnomaly';
import { screwStoryIndex } from '../math/screwAnomaly';
import { EYE_HEIGHT, type AnomalyKind, type LocalSurgeryWorld } from '../math/worldEngine';
import type { PlacedMarker, Vec3 } from '../math/types';
import { SURGERY_LOOKS, SHEET_SKY_THEMES, type SurgeryLookId } from './looks';
import { createSurgeryMaterials, type SurgeryMaterials } from './materials';
import {
  buildGeodesicLUTTexture,
  buildSmoothTwistWorld,
  createTwistWarpUniforms,
  type TwistWarpUniforms,
} from './smoothTwistWarp';
import { traceThirdPersonTwistCamera } from '../math/smoothTwistAnomaly';
import {
  BAG_EXIT_SKY_FS,
  BAG_EXIT_SKY_VS,
  BAG_SPHERE_FS,
  LIVE_THROAT_CAP_FS,
  MIRROR_BLIT_FS,
  MIRROR_BLIT_VS,
  NAKED_THROAT_SKY_FS,
  PORTAL_WINDOW_FS,
  PORTAL_WINDOW_VS,
  SKY_DOME_FS,
  SKY_DOME_VS,
  SPHERE_PORTAL_VS,
  THROAT_CAP_VS,
  THROAT_SPHERE_FS,
} from './portalShaders';
import {
  buildArboretumWorld,
  buildBagInteriorScene,
  buildChiralAvatar,
  buildCourtyardWorld,
  buildQuarterTurnWorld,
  buildRP3TwinDeckWorld,
  buildScrewCloisterWorld,
  buildThroatInteriorScene,
  disposeGroupGeometries,
  type ChiralAvatarHandle,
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
  /** Optional key for portals that share an identical plane & virtual camera transform (e.g. Escher Z rings). */
  renderGroup?: string;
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
  gluing: Vec3;
  radius: number;
  mode: 0 | 1 | 2; // 0 = wormhole, 1 = rp3, 2 = bag
  outerRTs: THREE.WebGLCubeRenderTarget[];
  innerRTs: THREE.WebGLCubeRenderTarget[];
  ownsInnerRT: boolean;
}

interface ThroatSceneCache {
  sig: string;
  scene: THREE.Scene;
  farCapMat: THREE.ShaderMaterial;
  nearCapMat: THREE.ShaderMaterial;
  ambientSkyMat: THREE.ShaderMaterial | null;
  farCapMesh: THREE.Mesh;
  nearCapMesh: THREE.Mesh;
  avatar: ChiralAvatarHandle;
  extraMaterials: THREE.Material[];
  visualHalfLen: number;
}

type CamLagState =
  | { kind: 'sheet'; portalId: string; prevSheet: Sheet3 }
  | { kind: 'paired'; exitPortalId: string; entryPortalId: string }
  | {
      kind: 'sphere-exit';
      anomalyId: string;
      isBag: boolean;
      isRP3: boolean;
      isArb: boolean;
      exitedAtFarEnd: boolean;
      u: THREE.Vector3;
      mouthACenter: THREE.Vector3;
      mouthBCenter: THREE.Vector3;
      gluing: Vec3;
      rOut: number;
      visualHalfLen: number;
    };

interface InSphereAvatarPose {
  isBag: boolean;
  isRP3: boolean;
  spId: string;
  pos: THREE.Vector3;
  R: THREE.Vector3;
  U: THREE.Vector3;
  B: THREE.Vector3;
  scale: number;
}

function findPairedPartnerId(id: string): string | null {
  if (id.endsWith(':A')) return `${id.slice(0, -2)}:B`;
  if (id.endsWith(':B')) return `${id.slice(0, -2)}:A`;
  if (id.startsWith('qt:')) {
    const parts = id.split(':');
    const tag = parts[1];
    const side = Number(parts[2]);
    if (tag === 'S') return `qt:N:${(side + 1) % 4}`;
    if (tag === 'N') return `qt:S:${(side + 3) % 4}`;
    if (tag === 'N2') return `qt:S2:${(side + 1) % 4}`;
    if (tag === 'S2') return `qt:N2:${(side + 3) % 4}`;
    if (tag === 'E') return `qt:W:${(side + 1) % 4}`;
    if (tag === 'W') return `qt:E:${(side + 3) % 4}`;
  }
  return null;
}

function quinticSmooth(u: number): number {
  const t = Math.max(0, Math.min(1, u));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

interface MarkerMeshSlot {
  group: THREE.Group;
  sheet: Sheet3;
  active: boolean;
}

const MAX_FLAT_PORTAL_RTS = 12;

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

  // Dynamic portal meshes, markers & third-person chiral avatars
  private portalGroup: THREE.Group;
  private flatPortals: FlatPortalSpec[] = [];
  private spherePortals: SpherePortalSpec[] = [];
  private markerGroup: THREE.Group;
  private markerSlots: MarkerMeshSlot[] = [];
  private extAvatar: ChiralAvatarHandle;
  private bagAvatar: ChiralAvatarHandle | null = null;

  // Shared cameras
  private mainCam: THREE.PerspectiveCamera;
  private portalCam: THREE.PerspectiveCamera;
  private cubeCam: THREE.CubeCamera;

  // Render targets (reused across frames, zero per-frame allocation)
  private portalRTs: THREE.WebGLRenderTarget[] = [];
  private bagPortalRT: THREE.WebGLRenderTarget;
  private throatFarRT: THREE.WebGLRenderTarget;
  private throatNearRT: THREE.WebGLRenderTarget;
  private sphereThroatRTs: THREE.WebGLRenderTarget[] = [];
  private mirrorRT: THREE.WebGLRenderTarget;
  private blitScene: THREE.Scene;
  private blitCam: THREE.OrthographicCamera;
  private blitMat: THREE.ShaderMaterial;
  private blitQuad: THREE.Mesh;
  private twistUniforms: TwistWarpUniforms;
  private geoLutCache = new Map<string, THREE.DataTexture>();
  private defaultGeoLut: THREE.DataTexture;

  // Interior 3D scenes for Bag of Gold & cached RP^3 / Wormhole "Space Between" galleries
  private bagScene: THREE.Scene | null = null;
  private bagExitSkyMat: THREE.ShaderMaterial | null = null;
  private bagExitRadius = 12.0;
  private bagSig = '';
  private rp3ThroatCache: ThroatSceneCache | null = null;
  private whThroatCache: ThroatSceneCache | null = null;
  private smoothCamDist = 4.3;

  // Third-person camera-crossing lag state (keeps camera on entry side until the CAMERA crosses!)
  private camLag: CamLagState | null = null;
  private prevCrossings = 0;
  private prevSheet: Sheet3 = 0;
  private prevKind: AnomalyKind | null = null;
  private prevChartKind: 'exterior' | 'throat' = 'exterior';
  private prevThroatId = '';
  private prevThroatEll = 0;
  private prevThroatU = new THREE.Vector3(0, 0, 1);
  private prevAvatarPos = new THREE.Vector3();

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
    this.extAvatar = buildChiralAvatar(this.mats);
    this.extAvatar.group.visible = false;
    this.extAvatar.group.matrixAutoUpdate = false;
    this.extScene.add(this.worldContainer, this.portalGroup, this.markerGroup, this.extAvatar.group);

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
    this.throatFarRT = new THREE.WebGLRenderTarget(512, 512, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      type: this.rtType,
    });
    this.throatNearRT = new THREE.WebGLRenderTarget(512, 512, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      type: this.rtType,
    });
    for (let i = 0; i < 3; i++) {
      this.sphereThroatRTs.push(new THREE.WebGLRenderTarget(512, 512, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        type: this.rtType,
      }));
    }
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
    this.twistUniforms = createTwistWarpUniforms();
    this.defaultGeoLut = new THREE.DataTexture(new Uint8Array([128, 255, 255, 0]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.defaultGeoLut.needsUpdate = true;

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
    this.throatFarRT.setSize(pW, pH);
    this.throatNearRT.setSize(pW, pH);
    for (const rt of this.sphereThroatRTs) rt.setSize(pW, pH);
    this.mirrorRT.setSize(drawW, drawH);

    const nextCubeRes = quality === 0 ? 256 : 512;
    if (nextCubeRes !== this.cubeRes) {
      this.cubeRes = nextCubeRes;
      this.cubeSig = ''; // refresh CubeMaps lazily at new resolution
      for (const sp of this.spherePortals) {
        const isBag = sp.mode === 2;
        for (let s = 0; s < sp.outerRTs.length; s++) {
          const res = isBag
            ? (s === 0 ? this.cubeRes : Math.min(256, this.cubeRes))
            : (s === 0 ? Math.min(256, this.cubeRes) : Math.min(192, this.cubeRes));
          sp.outerRTs[s].setSize(res, res);
          if (sp.ownsInnerRT) sp.innerRTs[s].setSize(res, res);
        }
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
      for (const rt of sp.outerRTs) rt.dispose();
      if (sp.ownsInnerRT) {
        for (const rt of sp.innerRTs) rt.dispose();
      }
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
    sheetCount?: 1 | 3;
  }): void {
    const isBag = opts.mode === 2;
    const sheetCount = opts.sheetCount ?? 1;
    const ownsInnerRT = !opts.shareOuterAsInner && !isBag;
    const outerRTs: THREE.WebGLCubeRenderTarget[] = [];
    const innerRTs: THREE.WebGLCubeRenderTarget[] = [];
    for (let s = 0; s < sheetCount; s++) {
      const rtRes = isBag
        ? (s === 0 ? this.cubeRes : Math.min(256, this.cubeRes))
        : (s === 0 ? Math.min(256, this.cubeRes) : Math.min(192, this.cubeRes));
      const oRT = new THREE.WebGLCubeRenderTarget(rtRes, {
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        type: this.rtType,
      });
      outerRTs.push(oRT);
      innerRTs.push(
        ownsInnerRT
          ? new THREE.WebGLCubeRenderTarget(rtRes, {
              generateMipmaps: true,
              minFilter: THREE.LinearMipmapLinearFilter,
              type: this.rtType,
            })
          : oRT,
      );
    }

    const mat = isBag
      ? new THREE.ShaderMaterial({
          vertexShader: SPHERE_PORTAL_VS,
          fragmentShader: BAG_SPHERE_FS,
          uniforms: {
            uBagTex: { value: this.bagPortalRT.texture },
            uOuterCube: { value: outerRTs[0].texture },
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
          fragmentShader: THROAT_SPHERE_FS,
          uniforms: {
            uLiveTex: { value: this.sphereThroatRTs[0].texture },
            uGeoLut: { value: this.defaultGeoLut },
            uInnerCube: { value: innerRTs[0].texture },
            uOuterCube: { value: outerRTs[0].texture },
            uViewport: { value: new THREE.Vector2(this.lastViewportW, this.lastViewportH) },
            uCamPos: { value: new THREE.Vector3() },
            uSphereCenter: { value: new THREE.Vector3(opts.center[0], opts.center[1], opts.center[2]) },
            uGluing: { value: new THREE.Vector3(opts.gluing[0], opts.gluing[1], opts.gluing[2]) },
            uAccent: { value: new THREE.Vector3(opts.accent[0], opts.accent[1], opts.accent[2]) },
            uRadius: { value: opts.radius },
            uCritRatio: { value: opts.critRatio },
            uShowCritRing: { value: 0.0 },
            uUseLive: { value: 0.0 },
            uFlipX: { value: 0.0 },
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
      gluing: [...opts.gluing],
      radius: opts.radius,
      mode: opts.mode,
      outerRTs,
      innerRTs,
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

      // Spherical Specimens V (RP^3), VI (Bag of Gold), VII (Mirror Wormhole) — per-sheet cubemaps for all 3 sheets!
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
        sheetCount: 3,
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
        sheetCount: 3,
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
        sheetCount: 3,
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
        sheetCount: 3,
      });
      return;
    }

    if (kind === 'smooth-twist') {
      const built = buildSmoothTwistWorld(this.mats, this.twistUniforms);
      this.worldContainer.add(built.root);
      this.screwExtraMaterials = built.extraMaterials;
      return;
    }

    if (kind === 'rp3') {
      // Enclosed Twin-Deck Classical Cloister Hall (y = 0 lower travertine deck, y = 3.12 m emerald upper deck!)
      const rp = world.rp3;
      const g = buildRP3TwinDeckWorld(rp.config.center, rp.config.rOut, this.mats);
      this.worldContainer.add(g);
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
      return;
    }

    if (kind === 'quarter-turn') {
      const qt = world.quarterTurn;
      const built = buildQuarterTurnWorld(qt, this.mats);
      this.worldContainer.add(built.root);
      this.screwExtraMaterials = built.extraMaterials;

      // 16 Z-plane 90° doorway portals (inner S/N + outer N2/S2 across all 4 gravity decks).
      // All 4 doorways on a shared Z plane share the exact same virtual camera & oblique clip
      // plane, so `renderGroup` renders all 4 in ONE single WebGL pass (4x faster, zero dropouts)!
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
        ['N2', qt.zOuterNorth, qt.zOuterSouth, 1],
        ['S2', qt.zOuterSouth, qt.zOuterNorth, -1],
      ];
      for (const [planeTag, zSrc, zDst, sgn] of qtPlanes) {
        const sharedExitPt = new THREE.Vector3(0, 0, zDst);
        for (let side = 0; side < 4; side++) {
          const mat = this.createFlatPortalMat(false, false, [0.92, 0.78, 0.44], 0.28);
          const mesh = new THREE.Mesh(makeRectPortalSleeveGeo(ds, ds), mat);
          const c = wallCenters[side];
          mesh.position.set(c[0], c[1], zSrc);
          this.portalGroup.add(mesh);

          this.flatPortals.push({
            id: `qt:${planeTag}:${side}`,
            renderGroup: `qt-plane:${planeTag}`,
            mesh,
            mat,
            center: new THREE.Vector3(c[0], c[1], zSrc),
            normal: new THREE.Vector3(0, 0, 1),
            radius: ds * 0.72,
            twoSided: true,
            isMirror: false,
            geomKind: 'sleeve',
            baseRimStrength: 0.28,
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
                exitPoint: sharedExitPt.clone(),
                exitNormal: new THREE.Vector3(0, 0, -sideSign),
              };
            },
          });
        }
      }

      // 8 Lateral East/West corner-turn 90° portals at local u = ±lateralU, z = 0 on all 4 decks
      for (let side = 0; side < 4; side++) {
        const sIdx = side as 0 | 1 | 2 | 3;
        const upV = wallUpVec(sIdx);
        const localY = new THREE.Vector3(upV[0], upV[1], upV[2]);
        for (const tag of ['E', 'W'] as const) {
          const sgn: 1 | -1 = tag === 'E' ? 1 : -1;
          const dstSide = ((side + (sgn > 0 ? 1 : 3)) % 4) as 0 | 1 | 2 | 3;
          const dstTag: 'E' | 'W' = tag === 'E' ? 'W' : 'E';
          const src = lateralPortalCenterAndNormal(qt, sIdx, tag);
          const dst = lateralPortalCenterAndNormal(qt, dstSide, dstTag);

          const mat = this.createFlatPortalMat(false, false, [0.92, 0.78, 0.44], 0.28);
          const mesh = new THREE.Mesh(makeRectPortalSleeveGeo(ds, ds), mat);
          const localZ = new THREE.Vector3(src.normal[0], src.normal[1], src.normal[2]);
          const localX = new THREE.Vector3().crossVectors(localY, localZ).normalize();
          mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(localX, localY, localZ));
          mesh.position.set(src.center[0], src.center[1], src.center[2]);
          this.portalGroup.add(mesh);

          const dstCenterVec = new THREE.Vector3(dst.center[0], dst.center[1], dst.center[2]);
          const dstNormalVec = new THREE.Vector3(dst.normal[0], dst.normal[1], dst.normal[2]);
          this.flatPortals.push({
            id: `qt:${tag}:${side}`,
            mesh,
            mat,
            center: new THREE.Vector3(src.center[0], src.center[1], src.center[2]),
            normal: localZ.clone(),
            radius: ds * 0.72,
            twoSided: true,
            isMirror: false,
            geomKind: 'sleeve',
            baseRimStrength: 0.28,
            targetSheet: 0,
            active: true,
            computeVirtual: (camPos, camR, camU, camB, sideSign) => {
              const rp = mapLateralPortalPoint(qt, [camPos.x, camPos.y, camPos.z], sIdx, tag);
              const rr = rollZ90([camR.x, camR.y, camR.z], sgn);
              const ru = rollZ90([camU.x, camU.y, camU.z], sgn);
              const rb = rollZ90([camB.x, camB.y, camB.z], sgn);
              return {
                pos: new THREE.Vector3(rp[0], rp[1], rp[2]),
                R: new THREE.Vector3(rr[0], rr[1], rr[2]),
                U: new THREE.Vector3(ru[0], ru[1], ru[2]),
                B: new THREE.Vector3(rb[0], rb[1], rb[2]),
                exitPoint: dstCenterVec.clone(),
                exitNormal: dstNormalVec.clone().multiplyScalar(-sideSign),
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
      if (this.bagAvatar) {
        for (const m of this.bagAvatar.extraMaterials) m.dispose();
        this.bagAvatar = null;
      }
      this.bagScene = null;
      this.bagExitSkyMat = null;
    }
    const sc = buildBagInteriorScene(co, this.mats);
    this.bagAvatar = buildChiralAvatar(this.mats);
    this.bagAvatar.group.visible = false;
    this.bagAvatar.group.matrixAutoUpdate = false;
    sc.add(this.bagAvatar.group);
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

  private disposeThroatCache(cache: ThroatSceneCache | null): void {
    if (!cache) return;
    disposeGroupGeometries(cache.scene);
    cache.farCapMat.dispose();
    cache.nearCapMat.dispose();
    cache.ambientSkyMat?.dispose();
    for (const m of cache.extraMaterials) m.dispose();
    for (const m of cache.avatar.extraMaterials) m.dispose();
  }

  private ensureThroatCache(world: LocalSurgeryWorld, isRP3: boolean, isArb: boolean): ThroatSceneCache {
    const co = isRP3
      ? (isArb ? world.arbRp3.coeffs : world.rp3.coeffs)
      : (isArb ? world.arbWormhole.coeffs : world.wormhole.coeffs);
    const pavilionWalls = !isRP3 && !isArb && world.wormhole.config.pavilionWalls;
    const sig = `${isRP3 ? 'rp3' : 'wh'}:${pavilionWalls ? 1 : 0}:${co.rOut.toFixed(2)}:${co.rMin.toFixed(2)}:${co.halfLength.toFixed(2)}`;
    const existing = isRP3 ? this.rp3ThroatCache : this.whThroatCache;
    if (existing && existing.sig === sig) return existing;

    this.disposeThroatCache(existing);
    const built = buildThroatInteriorScene(co, isRP3, pavilionWalls, this.mats);
    const rim = isRP3 ? new THREE.Vector3(0.68, 0.44, 0.95) : new THREE.Vector3(0.38, 0.70, 0.96);

    const makeLiveCapMat = () =>
      new THREE.ShaderMaterial({
        vertexShader: PORTAL_WINDOW_VS,
        fragmentShader: LIVE_THROAT_CAP_FS,
        uniforms: {
          uPortalTex: { value: this.throatFarRT.texture },
          uViewport: { value: new THREE.Vector2(this.lastViewportW, this.lastViewportH) },
          uFlipX: { value: 0.0 },
          uDistort: { value: 0.0 },
          uRimTint: { value: rim.clone() },
          uRimStrength: { value: 0.25 },
        },
        side: THREE.DoubleSide,
        toneMapped: true,
      });

    const farCapMat = makeLiveCapMat();
    const nearCapMat = makeLiveCapMat();
    const farCapMesh = built.scene.getObjectByName('throat-far-cap') as THREE.Mesh;
    const nearCapMesh = built.scene.getObjectByName('throat-near-cap') as THREE.Mesh;
    built.farPortalMat.dispose();
    built.nearPortalMat.dispose();
    farCapMesh.material = farCapMat;
    nearCapMesh.material = nearCapMat;

    let ambientSkyMat: THREE.ShaderMaterial | null = null;
    const skyShell = built.scene.getObjectByName('throat-ambient-sky') as THREE.Mesh | undefined;
    if (skyShell && built.nakedSkyMat) {
      built.nakedSkyMat.dispose();
      ambientSkyMat = new THREE.ShaderMaterial({
        vertexShader: THROAT_CAP_VS,
        fragmentShader: NAKED_THROAT_SKY_FS,
        uniforms: {
          uNearCube: { value: null },
          uFarCube: { value: null },
          uThroatToWorld: { value: new THREE.Matrix3() },
          uGluing: { value: new THREE.Vector3(isRP3 ? -1 : -1, isRP3 ? -1 : 1, isRP3 ? -1 : 1) },
          uProgress: { value: 0.5 },
          uAccent: { value: rim.clone() },
        },
        side: THREE.BackSide,
        depthWrite: false,
        toneMapped: true,
      });
      skyShell.material = ambientSkyMat;
    }

    const avatar = buildChiralAvatar(this.mats);
    avatar.group.visible = false;
    avatar.group.matrixAutoUpdate = false;
    built.scene.add(avatar.group);

    const next: ThroatSceneCache = {
      sig,
      scene: built.scene,
      farCapMat,
      nearCapMat,
      ambientSkyMat,
      farCapMesh,
      nearCapMesh,
      avatar,
      extraMaterials: built.extraMaterials,
      visualHalfLen: built.visualHalfLen,
    };
    if (isRP3) this.rp3ThroatCache = next;
    else this.whThroatCache = next;
    return next;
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

    // Bind each spherical portal's cubemap to the sheet currently being rendered!
    for (const sp of this.spherePortals) {
      const idx = Math.min(sheet, sp.outerRTs.length - 1);
      sp.mat.uniforms.uOuterCube.value = sp.outerRTs[idx].texture;
      if (sp.mode !== 2 && sp.mat.uniforms.uInnerCube) {
        sp.mat.uniforms.uInnerCube.value = sp.innerRTs[idx].texture;
      }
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

  /** Lazily capture CubeMaps for spherical portals across ALL active sheets (only on scene/look/marker/res change). */
  private ensureCubeMaps(
    _world: LocalSurgeryWorld,
    lookId: SurgeryLookId,
    markerCount: number,
  ): void {
    if (this.spherePortals.length === 0) return;
    const sig = `${this.sceneSig}|${lookId}|m${markerCount}|r${this.cubeRes}`;
    if (sig === this.cubeSig) return;
    this.cubeSig = sig;

    // Hide portal meshes & avatar during clean park CubeCamera capture
    const prevAvatarVis = this.extAvatar.group.visible;
    this.extAvatar.group.visible = false;
    this.portalGroup.visible = false;

    const maxSheets = this.spherePortals.reduce((m, sp) => Math.max(m, sp.outerRTs.length), 1);
    for (let s = 0; s < maxSheets; s++) {
      this.applyLookAndSheet(lookId, s as Sheet3);
      for (const sp of this.spherePortals) {
        if (s >= sp.outerRTs.length) continue;
        // 1. Capture outer park environment on sheet `s` at sphere center
        this.skyMesh.position.copy(sp.center);
        this.cubeCam.renderTarget = sp.outerRTs[s];
        this.cubeCam.position.copy(sp.center);
        this.cubeCam.update(this.renderer, this.extScene);

        // 2. Capture inner destination environment on sheet `s` (Wormhole opposite mouth; Bag renders live!)
        if (sp.ownsInnerRT && sp.mode !== 2) {
          this.skyMesh.position.copy(sp.innerCapturePos);
          this.cubeCam.renderTarget = sp.innerRTs[s];
          this.cubeCam.position.copy(sp.innerCapturePos);
          this.cubeCam.update(this.renderer, this.extScene);
        }
      }
    }

    this.portalGroup.visible = true;
    this.extAvatar.group.visible = prevAvatarVis;
  }

  /** Position & orient a chiral avatar handle without ever producing a negative-determinant Three.js matrix. */
  private placeAvatar(
    avatar: ChiralAvatarHandle,
    pos: THREE.Vector3,
    R: THREE.Vector3,
    U: THREE.Vector3,
    B: THREE.Vector3,
    scale: number,
  ): void {
    const det = _v0.crossVectors(U, B).dot(R);
    const flipped = det < 0;
    if (flipped) {
      _v1.copy(R).negate();
    } else {
      _v1.copy(R);
    }
    avatar.setChiralFlip(flipped);
    avatar.group.matrix.makeBasis(_v1, U, B);
    if (Math.abs(scale - 1.0) > 1e-4) {
      avatar.group.matrix.scale(_v2.set(scale, scale, scale));
    }
    avatar.group.matrix.setPosition(pos);
    avatar.group.matrixWorldNeedsUpdate = true;
  }

  /** Pull a third-person camera along the ray `avatarPos -> desiredPos` so it never clips outside walls, decks, or spheres. */
  private clampThirdPersonCam(
    avatarPos: THREE.Vector3,
    desiredPos: THREE.Vector3,
    kind: AnomalyKind,
    world: LocalSurgeryWorld,
  ): THREE.Vector3 {
    const dir = _v0.subVectors(desiredPos, avatarPos);
    let tMax = 1.0;

    const clipPlane = (coord: number, d: number, limit: number, isMax: boolean) => {
      if (isMax ? coord + d * tMax > limit : coord + d * tMax < limit) {
        if (Math.abs(d) > 1e-6) {
          const t = (limit - coord) / d;
          if (t >= 0 && t < tMax) tMax = Math.max(0.16, t);
        }
      }
    };

    if (kind === 'quarter-turn') {
      const H = world.quarterTurn.atriumHalf - 0.25;
      const L = world.quarterTurn.atriumHalfZ - 0.25;
      clipPlane(avatarPos.x, dir.x, H, true);
      clipPlane(avatarPos.x, dir.x, -H, false);
      clipPlane(avatarPos.y, dir.y, H, true);
      clipPlane(avatarPos.y, dir.y, -H, false);
      clipPlane(avatarPos.z, dir.z, L, true);
      clipPlane(avatarPos.z, dir.z, -L, false);
    } else if (kind === 'screw') {
      const maxR = world.screw.outerRadius - 0.38;
      const candX = avatarPos.x + dir.x * tMax;
      const candZ = avatarPos.z + dir.z * tMax;
      const candR = Math.hypot(candX, candZ);
      if (candR > maxR) {
        let lo = 0.16;
        let hi = tMax;
        for (let k = 0; k < 7; k++) {
          const mid = 0.5 * (lo + hi);
          if (Math.hypot(avatarPos.x + dir.x * mid, avatarPos.z + dir.z * mid) <= maxR) lo = mid;
          else hi = mid;
        }
        tMax = lo;
      }
    } else {
      const halfB = kind === 'arboretum' ? 26.8 : kind === 'rp3' ? 15.8 : 16.3;
      clipPlane(avatarPos.x, dir.x, halfB, true);
      clipPlane(avatarPos.x, dir.x, -halfB, false);
      clipPlane(avatarPos.z, dir.z, halfB, true);
      clipPlane(avatarPos.z, dir.z, -halfB, false);
      clipPlane(avatarPos.y, dir.y, 0.22, false);
      if (kind === 'rp3') {
        clipPlane(avatarPos.y, dir.y, 2.90, true);
      } else if (kind === 'arboretum') {
        // Keep trailing camera cleanly beneath the Crystal-and-Gold Conservatory Skywalk (y = 3.12 m)
        if (Math.abs(avatarPos.x) < 24.0 && avatarPos.z > -22.0 && avatarPos.z < 20.5 && avatarPos.y < 3.0) {
          clipPlane(avatarPos.y, dir.y, 2.94, true);
        }
      }
    }

    // Keep trailing camera out of one-sided excised wedges (Cosmic String / Saddle Pillar)
    for (const fp of this.flatPortals) {
      if (!fp.active || fp.geomKind !== 'cut' || fp.twoSided) continue;
      const s0 = _v1.subVectors(avatarPos, fp.center).dot(fp.normal);
      const s1 = _v1.copy(avatarPos).addScaledVector(dir, tMax).sub(fp.center).dot(fp.normal);
      if (s0 > 0.05 && s1 < 0.12) {
        const denom = s0 - s1;
        if (denom > 1e-5) {
          const frac = Math.max(0.16, (s0 - 0.12) / denom);
          tMax = Math.min(tMax, tMax * frac);
        }
      }
    }

    // Keep trailing camera just outside any spherical portal surface so it never clips inside a sphere mesh
    for (const sp of this.spherePortals) {
      const safeR = sp.radius + 0.14;
      const cand = _v1.copy(avatarPos).addScaledVector(dir, tMax);
      if (cand.distanceTo(sp.center) < safeR && avatarPos.distanceTo(sp.center) >= sp.radius) {
        let lo = 0.08;
        let hi = tMax;
        for (let k = 0; k < 7; k++) {
          const mid = 0.5 * (lo + hi);
          const pMid = _v2.copy(avatarPos).addScaledVector(dir, mid);
          if (pMid.distanceTo(sp.center) >= safeR) lo = mid;
          else hi = mid;
        }
        tMax = Math.min(tMax, lo);
      }
    }

    return avatarPos.clone().addScaledVector(dir, tMax);
  }

  /** Render one complete frame of Local Surgery (exterior, flat portals, spherical portals, or throat/Bag interior). */
  render(
    world: LocalSurgeryWorld,
    lookId: SurgeryLookId,
    lensMm: number,
    showCritRing: boolean,
    thirdPerson = false,
    camDist = 3.2,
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

    // Ensure scene geometry & per-sheet CubeMaps exist before handling any chart or lag transition
    this.ensureSceneBuilt(world);
    this.syncMarkers(state.markers);
    this.ensureCubeMaps(world, lookId, state.markers.length);

    // Smooth Twist Lens: native Three.js 3D Cloister Hall + zero-loop analytical optical-twist vertex warp!
    if (kind === 'smooth-twist') {
      const cfg = world.smoothTwist;
      const avPos: Vec3 = state.chart.kind === 'exterior' ? state.chart.pos : basis.pos;
      const avFrame = state.chart.kind === 'exterior'
        ? state.chart.frame
        : {
            right: basis.extRight,
            up: basis.extUp,
            back: [-basis.extFwd[0], -basis.extFwd[1], -basis.extFwd[2]] as Vec3,
          };
      const pitchedFrame = {
        right: basis.extRight,
        up: basis.extUp,
        back: [-basis.extFwd[0], -basis.extFwd[1], -basis.extFwd[2]] as Vec3,
      };
      const cam = thirdPerson
        ? traceThirdPersonTwistCamera(cfg, avPos, pitchedFrame, Math.min(camDist, 4.0))
        : { pos: avPos, frame: pitchedFrame };

      this.twistUniforms.uTwCamPos.value.set(cam.pos[0], cam.pos[1], cam.pos[2]);
      this.twistUniforms.uTwAngle.value = cfg.twistRad;
      this.twistUniforms.uTwHalfLen.value = cfg.halfLength;
      this.twistUniforms.uTwRIn.value = cfg.rIn;
      this.twistUniforms.uTwROut.value = cfg.rOut;
      this.twistUniforms.uTwCenterY.value = cfg.centerY;
      this.twistUniforms.uTwShowHalo.value = showCritRing ? 1.0 : 0.0;

      // Apply matching optical twist angle to avatar pose so it stays locked onto the warped floor
      const twInt = (z: number): number => {
        const u = Math.max(-1, Math.min(1, z / Math.max(0.01, cfg.halfLength)));
        const u2 = u * u;
        return 0.5 + 0.9375 * u * (1 - (2 / 3) * u2 + 0.2 * u2 * u2);
      };
      const dTh = twInt(cam.pos[2]) - twInt(avPos[2]);
      const dz = avPos[2] - cam.pos[2];
      let t0 = 0;
      let t1 = 1;
      if (Math.abs(dz) > 1e-4) {
        const ta = (-cfg.halfLength - cam.pos[2]) / dz;
        const tb = (cfg.halfLength - cam.pos[2]) / dz;
        t0 = Math.max(0, Math.min(1, Math.min(ta, tb)));
        t1 = Math.max(0, Math.min(1, Math.max(ta, tb)));
      }
      const tMid = 0.5 * (t0 + t1);
      const midX = cam.pos[0] + (avPos[0] - cam.pos[0]) * tMid;
      const midY = (cam.pos[1] - cfg.centerY) + (avPos[1] - cam.pos[1]) * tMid;
      const rho = Math.hypot(midX, midY);
      const tR = Math.max(0, Math.min(1, (rho - cfg.rIn) / Math.max(0.01, cfg.rOut - cfg.rIn)));
      const chi = 1 - tR * tR * tR * (tR * (tR * 6 - 15) + 10);
      const avAlpha = cfg.twistRad * dTh * chi;

      const rotZ = (v: THREE.Vector3, a: number) => {
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const vx = v.x;
        const vy = v.y;
        v.x = vx * ca - vy * sa;
        v.y = vx * sa + vy * ca;
      };
      const avPosV = new THREE.Vector3(avPos[0], avPos[1] - cfg.centerY, avPos[2]);
      rotZ(avPosV, avAlpha);
      avPosV.y += cfg.centerY;
      const avR = new THREE.Vector3(avFrame.right[0], avFrame.right[1], avFrame.right[2]);
      const avU = new THREE.Vector3(avFrame.up[0], avFrame.up[1], avFrame.up[2]);
      const avB = new THREE.Vector3(avFrame.back[0], avFrame.back[1], avFrame.back[2]);
      rotZ(avR, avAlpha);
      rotZ(avU, avAlpha);
      rotZ(avB, avAlpha);

      this.placeAvatar(this.extAvatar, avPosV, avR, avU, avB, 1.0);
      this.extAvatar.group.visible = thirdPerson;
      this.portalGroup.visible = false;
      this.applyLookAndSheet(lookId, 0);
      this.skyMesh.position.set(cam.pos[0], cam.pos[1], cam.pos[2]);

      const cPos = new THREE.Vector3(cam.pos[0], cam.pos[1], cam.pos[2]);
      const cR = new THREE.Vector3(cam.frame.right[0], cam.frame.right[1], cam.frame.right[2]);
      const cU = new THREE.Vector3(cam.frame.up[0], cam.frame.up[1], cam.frame.up[2]);
      const cB = new THREE.Vector3(cam.frame.back[0], cam.frame.back[1], cam.frame.back[2]);
      const isMir = setCameraFromBasis(this.mainCam, cPos, cR, cU, cB);
      this.renderSceneWithOptionalMirrorFlip(this.extScene, this.mainCam, isMir);
      this.portalGroup.visible = true;
      return;
    }

    const getGeoLut = (co: ThroatProfileCoeffs): THREE.DataTexture => {
      const k = `${co.rOut.toFixed(3)}:${co.rMin.toFixed(3)}:${co.halfLength.toFixed(3)}`;
      let tex = this.geoLutCache.get(k);
      if (!tex) {
        if (this.geoLutCache.size > 24) {
          const oldestKey = this.geoLutCache.keys().next().value;
          if (oldestKey) {
            this.geoLutCache.get(oldestKey)?.dispose();
            this.geoLutCache.delete(oldestKey);
          }
        }
        tex = buildGeodesicLUTTexture(co);
        this.geoLutCache.set(k, tex);
      }
      return tex;
    };

    // Helper: update flat portal sheet routing for a given camera sheet
    const updateFlatPortalRouting = (viewSheet: Sheet3) => {
      for (const fp of this.flatPortals) {
        if (fp.id === 'arb:ring' || fp.id === 'twin:A') {
          fp.targetSheet = applyTwinHoopMonodromy(viewSheet, 'A');
          fp.active = fp.targetSheet !== viewSheet;
        } else if (fp.id === 'arb:twin' || fp.id === 'twin:B') {
          fp.targetSheet = applyTwinHoopMonodromy(viewSheet, 'B');
          fp.active = fp.targetSheet !== viewSheet;
        } else if (fp.id === 'ring:main' || fp.id === 'pillar:branch') {
          fp.targetSheet = viewSheet === 0 ? 1 : 0;
          fp.active = true;
        } else if (fp.id === 'saddle:north') {
          fp.targetSheet = 1;
          fp.active = viewSheet === 0;
        } else if (fp.id === 'saddle:wedge:E' || fp.id === 'saddle:wedge:W') {
          fp.targetSheet = 0;
          fp.active = viewSheet === 1;
        } else if (fp.id.startsWith('arb:mirror') || fp.id.startsWith('arb:scale') || fp.id.startsWith('fm') || fp.id.startsWith('sp')) {
          fp.targetSheet = viewSheet;
          fp.active = true;
        }
        fp.mesh.visible = fp.active;
        fp.mat.uniforms.uViewport.value.set(this.lastViewportW, this.lastViewportH);
      }
      for (const sp of this.spherePortals) {
        if (kind === 'wormhole') {
          sp.mat.uniforms.uCritRatio.value = world.wormhole.coeffs.rMin / world.wormhole.coeffs.rOut;
          const g = world.wormhole.gluingSign;
          sp.gluing = [...g];
          sp.mat.uniforms.uGluing.value.set(g[0], g[1], g[2]);
          if (sp.mat.uniforms.uGeoLut) sp.mat.uniforms.uGeoLut.value = getGeoLut(world.wormhole.coeffs);
        } else if (kind === 'rp3') {
          sp.mat.uniforms.uCritRatio.value = world.rp3.coeffs.rMin / world.rp3.coeffs.rOut;
          if (sp.mat.uniforms.uGeoLut) sp.mat.uniforms.uGeoLut.value = getGeoLut(world.rp3.coeffs);
        } else if (kind === 'arboretum' && sp.mode !== 2 && sp.mat.uniforms.uGeoLut) {
          sp.mat.uniforms.uGeoLut.value = getGeoLut(sp.mode === 1 ? world.arbRp3.coeffs : world.arbWormhole.coeffs);
        } else if (kind === 'bag') {
          sp.mat.uniforms.uCritRatio.value = world.bag.coeffs.rNeck / world.bag.coeffs.rOut;
        }
        sp.mat.uniforms.uShowCritRing.value = showCritRing ? 1.0 : 0.0;
        if (sp.mode !== 2 && sp.mat.uniforms.uUseLive) {
          sp.mat.uniforms.uUseLive.value = 0.0;
        }
      }
    };

    // Helper: render exterior scene + flat portals + live Bag/Throat spheres from a given camera pose & sheet
    const renderExteriorFrame = (opts: {
      camPos: THREE.Vector3;
      camR: THREE.Vector3;
      camU: THREE.Vector3;
      camB: THREE.Vector3;
      camSheet: Sheet3;
      avatarSheet: Sheet3;
      avatarPosForStraddle: THREE.Vector3 | null;
      showAvatarOnMain: boolean;
      showAvatarInPortalId: string | null;
      keepPortalVisibleId: string | null;
      inSphereAvatar: InSphereAvatarPose | null;
    }) => {
      const {
        camPos,
        camR,
        camU,
        camB,
        camSheet,
        avatarSheet,
        avatarPosForStraddle,
        showAvatarOnMain,
        showAvatarInPortalId,
        keepPortalVisibleId,
        inSphereAvatar,
      } = opts;
      const camFwd = camB.clone().negate();

      updateFlatPortalRouting(camSheet);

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

      _projScreen.multiplyMatrices(this.mainCam.projectionMatrix, this.mainCam.matrixWorldInverse);
      _frustum.setFromProjectionMatrix(_projScreen);

      const spBag = this.spherePortals.find((sp) => sp.mode === 2);
      const renderBagForView = (
        viewPos: THREE.Vector3,
        viewR: THREE.Vector3,
        viewU: THREE.Vector3,
        viewB: THREE.Vector3,
        vpW: number,
        vpH: number,
        sheet: Sheet3,
        allowBagAvatar: boolean,
      ) => {
        if (!spBag) return;
        const bagSc = this.ensureBagScene(world);
        if (this.bagAvatar) {
          if (allowBagAvatar && inSphereAvatar && inSphereAvatar.isBag) {
            this.placeAvatar(this.bagAvatar, inSphereAvatar.pos, inSphereAvatar.R, inSphereAvatar.U, inSphereAvatar.B, inSphereAvatar.scale);
            this.bagAvatar.group.visible = true;
          } else {
            this.bagAvatar.group.visible = false;
          }
        }
        const dirA = _v0.subVectors(viewPos, spBag.center);
        const d = dirA.length();
        if (d > 1e-4) dirA.multiplyScalar(1 / d);
        else dirA.set(0, 0, 1);
        const approachOffset = Math.max(0, d - spBag.radius);
        const bagCamPos = dirA.clone().multiplyScalar(this.bagExitRadius + approachOffset);

        if (this.bagExitSkyMat) {
          const idx = Math.min(sheet, spBag.outerRTs.length - 1);
          this.bagExitSkyMat.uniforms.uOuterCube.value = spBag.outerRTs[idx].texture;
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

        // Only hide a straddled portal when NOT purposefully watching the avatar through it!
        if (thirdPerson && avatarPosForStraddle && fp.id !== keepPortalVisibleId) {
          const avSigned = _v1.subVectors(avatarPosForStraddle, fp.center).dot(fp.normal);
          if (signed * avSigned < 0) {
            const denom = signed - avSigned;
            if (Math.abs(denom) > 1e-5) {
              const hitT = signed / denom;
              const hitPt = _v2.lerpVectors(camPos, avatarPosForStraddle, hitT);
              if (hitPt.distanceTo(fp.center) < fp.radius + 0.45) {
                fp.mesh.visible = false;
                continue;
              }
            }
          }
        }

        const sideSign: 1 | -1 = signed > 1e-5
          ? 1
          : signed < -1e-5
            ? -1
            : (camFwd.dot(fp.normal) <= 0 ? 1 : -1);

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

      // Group portals that share a plane & exact virtual transform (e.g. Escher Z-plane rings)
      // so 4 coplanar doorways render in ONE single RT pass instead of 4!
      const renderPasses: Array<{
        rep: typeof visiblePortals[number];
        members: Array<typeof visiblePortals[number]>;
      }> = [];
      const passMap = new Map<string, typeof renderPasses[number]>();
      for (const entry of visiblePortals) {
        const key = entry.fp.renderGroup ?? entry.fp.id;
        const existing = passMap.get(key);
        if (existing) {
          existing.members.push(entry);
        } else {
          const pass = { rep: entry, members: [entry] };
          passMap.set(key, pass);
          renderPasses.push(pass);
        }
      }

      // Pass 1: Render each unique visible portal group into its own reusable WebGLRenderTarget.
      // For flat-portal worlds (e.g. Escher Relativity Courtyard), run a true back-to-front
      // ping-pong recursive portal chain using the 2 unused throat RTs so cells repeat cleanly
      // through multiple full 360° Order-4 cycles with zero self-blacklisting or depth-2 cutoff!
      const maxPasses = Math.min(renderPasses.length, this.portalRTs.length);
      const passDepthLimit = new Array<number>(maxPasses).fill(1);
      if (this.spherePortals.length === 0 && maxPasses > 0) {
        const primaryMaxDepth = this.lastQuality === 0 ? 6 : this.lastQuality === 1 ? 8 : 10;
        const secondaryMaxDepth = this.lastQuality === 0 ? 3 : 5;
        const ranked: Array<{ idx: number; score: number }> = [];
        for (let i = 0; i < maxPasses; i++) {
          if (keepPortalVisibleId !== null && renderPasses[i].members.some((m) => m.fp.id === keepPortalVisibleId)) {
            ranked.push({ idx: i, score: -1 });
            continue;
          }
          let bestS = Infinity;
          for (const m of renderPasses[i].members) {
            const toP = _v0.subVectors(m.fp.center, camPos);
            const d = toP.length();
            if (d < 0.1) continue;
            toP.multiplyScalar(1 / d);
            const align = toP.dot(camFwd);
            const face = Math.abs(toP.dot(m.fp.normal));
            if (align < 0.35 || face < 0.22) continue;
            const s = d / (align * face);
            if (s < bestS) bestS = s;
          }
          if (Number.isFinite(bestS)) ranked.push({ idx: i, score: bestS });
        }
        ranked.sort((a, b) => a.score - b.score);
        if (ranked.length > 0) passDepthLimit[ranked[0].idx] = primaryMaxDepth;
        for (let r = 1; r < Math.min(4, ranked.length); r++) {
          passDepthLimit[ranked[r].idx] = secondaryMaxDepth;
        }
      }

      const pingRTs = [this.throatFarRT, this.throatNearRT];
      for (let i = 0; i < maxPasses; i++) {
        const pass = renderPasses[i];
        const { fp, signed, sideSign } = pass.rep;
        const rt = this.portalRTs[i];
        const maxDepth = passDepthLimit[i];

        // Forward chain discovery: walk portal -> next portal strictly past each exit plane
        interface ChainStep {
          virt: ReturnType<FlatPortalSpec['computeVirtual']>;
          signed: number;
          sideSign: 1 | -1;
          targetSheet: Sheet3;
          nextMembers: FlatPortalSpec[];
          nextSigned: number;
          nextSideSign: 1 | -1;
        }
        const v0 = fp.computeVirtual(camPos, camR, camU, camB, sideSign);
        const chain: ChainStep[] = [{
          virt: v0,
          signed,
          sideSign,
          targetSheet: fp.targetSheet,
          nextMembers: [],
          nextSigned: 1,
          nextSideSign: 1,
        }];

        for (let depth = 1; depth < maxDepth; depth++) {
          const cur = chain[chain.length - 1];
          const cv = cur.virt;
          this.portalCam.fov = fov;
          this.portalCam.aspect = aspect;
          this.portalCam.near = 0.05;
          this.portalCam.far = 220;
          this.portalCam.updateProjectionMatrix();
          setCameraFromBasis(this.portalCam, cv.pos, cv.R, cv.U, cv.B);
          _projScreen.multiplyMatrices(this.portalCam.projectionMatrix, this.portalCam.matrixWorldInverse);
          _frustum.setFromProjectionMatrix(_projScreen);

          const cvFwd = cv.B.clone().negate();
          let bestNext: FlatPortalSpec | null = null;
          let bestNextScore = Infinity;
          for (const cand of this.flatPortals) {
            if (!cand.active) continue;
            if (!cand.twoSided && _v0.subVectors(cv.pos, cand.center).dot(cand.normal) <= 0.005) continue;
            // Strictly ahead of current exit plane (automatically excludes the exit doorway itself
            // while allowing periodic loops like N->N, S->S, E->E, W->W, and S->N2->S!)
            const aheadOfExit = _v0.subVectors(cand.center, cv.exitPoint).dot(cv.exitNormal);
            if (aheadOfExit < 0.5) continue;
            const toC = _v1.subVectors(cand.center, cv.pos);
            const dNext = toC.length();
            if (dNext < 0.2 || dNext > 135) continue;
            toC.multiplyScalar(1 / dNext);
            const alignN = toC.dot(cvFwd);
            const faceN = Math.abs(toC.dot(cand.normal));
            if (alignN < 0.45 || faceN < 0.28) continue;
            _sphere.set(cand.center, cand.radius + 0.45);
            if (!_frustum.intersectsSphere(_sphere)) continue;
            const scoreN = dNext / (alignN * faceN);
            if (scoreN < bestNextScore) {
              bestNextScore = scoreN;
              bestNext = cand;
            }
          }
          if (!bestNext) break;

          const signedN = _v0.subVectors(cv.pos, bestNext.center).dot(bestNext.normal);
          const sideSignN: 1 | -1 = signedN > 1e-5
            ? 1
            : signedN < -1e-5
              ? -1
              : (cvFwd.dot(bestNext.normal) <= 0 ? 1 : -1);
          cur.nextMembers = bestNext.renderGroup
            ? this.flatPortals.filter((p) => p.active && p.renderGroup === bestNext!.renderGroup)
            : [bestNext];
          cur.nextSigned = signedN;
          cur.nextSideSign = sideSignN;

          const vNext = bestNext.computeVirtual(cv.pos, cv.R, cv.U, cv.B, sideSignN);
          chain.push({
            virt: vNext,
            signed: signedN,
            sideSign: sideSignN,
            targetSheet: bestNext.targetSheet,
            nextMembers: [],
            nextSigned: 1,
            nextSideSign: 1,
          });
        }

        // Back-to-front ping-pong render from deepest cell back to targetRT
        const savedMap = new Map<FlatPortalSpec, {
          pos: THREE.Vector3;
          scale: THREE.Vector3;
          rim: number;
          tex: THREE.Texture;
          vpX: number;
          vpY: number;
        }>();
        let prevChildRT: THREE.WebGLRenderTarget | null = null;
        for (let k = chain.length - 1; k >= 0; k--) {
          const step = chain[k];
          const destRT = k === 0 ? rt : pingRTs[k & 1];

          if (k === 0 && spBag && step.virt.pos.distanceTo(spBag.center) < 34) {
            renderBagForView(
              step.virt.pos,
              step.virt.R,
              step.virt.U,
              step.virt.B,
              destRT.width,
              destRT.height,
              step.targetSheet,
              false,
            );
          }

          for (const other of this.flatPortals) other.mesh.visible = false;
          if (prevChildRT && step.nextMembers.length > 0) {
            const absSN = Math.abs(step.nextSigned);
            const closeTN = Math.max(0, Math.min(1, (0.65 - absSN) / 0.55));
            const sleeveDepthN = 0.002 + closeTN * 0.28;
            const rimFadeN = Math.max(0, Math.min(1, (absSN - 0.18) / 0.72));
            for (const mN of step.nextMembers) {
              const vpVec = mN.mat.uniforms.uViewport.value as THREE.Vector2;
              if (!savedMap.has(mN)) {
                savedMap.set(mN, {
                  pos: mN.mesh.position.clone(),
                  scale: mN.mesh.scale.clone(),
                  rim: mN.mat.uniforms.uRimStrength.value as number,
                  tex: mN.mat.uniforms.uPortalTex.value as THREE.Texture,
                  vpX: vpVec.x,
                  vpY: vpVec.y,
                });
              }
              mN.mesh.position.copy(mN.center);
              if (mN.geomKind === 'sleeve') {
                mN.mesh.scale.set(1, 1, step.nextSideSign * sleeveDepthN);
              }
              mN.mat.uniforms.uPortalTex.value = prevChildRT.texture;
              mN.mat.uniforms.uRimStrength.value = mN.baseRimStrength * rimFadeN;
              vpVec.set(destRT.width, destRT.height);
              mN.mesh.visible = true;
            }
          }

          this.portalCam.fov = fov;
          this.portalCam.aspect = aspect;
          this.portalCam.near = Math.abs(step.signed) < 0.25 ? 0.008 : 0.05;
          this.portalCam.far = 220;
          this.portalCam.updateProjectionMatrix();
          setCameraFromBasis(this.portalCam, step.virt.pos, step.virt.R, step.virt.U, step.virt.B);
          applyObliqueNearPlane(this.portalCam, step.virt.exitPoint, step.virt.exitNormal);

          const showAvHere = k === 0
            ? thirdPerson && (
                pass.members.some((m) => m.fp.id === showAvatarInPortalId) ||
                (showAvatarInPortalId === null && step.targetSheet === avatarSheet && !inSphereAvatar)
              )
            : thirdPerson && step.targetSheet === avatarSheet && !inSphereAvatar && step.virt.pos.distanceTo(avatarPos) > 1.2;
          this.extAvatar.group.visible = showAvHere;
          this.applyLookAndSheet(lookId, step.targetSheet);
          this.skyMesh.position.copy(step.virt.pos);
          for (const sp of this.spherePortals) sp.mat.uniforms.uCamPos.value.copy(step.virt.pos);

          this.renderer.setRenderTarget(destRT);
          this.renderer.clear();
          this.renderer.render(this.extScene, this.portalCam);
          prevChildRT = destRT;
        }

        for (const [mSaved, prev] of savedMap.entries()) {
          mSaved.mesh.visible = false;
          mSaved.mesh.position.copy(prev.pos);
          mSaved.mesh.scale.copy(prev.scale);
          mSaved.mat.uniforms.uRimStrength.value = prev.rim;
          mSaved.mat.uniforms.uPortalTex.value = prev.tex;
          (mSaved.mat.uniforms.uViewport.value as THREE.Vector2).set(prev.vpX, prev.vpY);
        }

        for (const m of pass.members) {
          m.fp.mat.uniforms.uPortalTex.value = rt.texture;
        }
      }

      // Live entry-matched Bag of Gold portal pass for mainCam
      if (spBag) {
        _sphere.set(spBag.center, spBag.radius + 0.25);
        if (_frustum.intersectsSphere(_sphere)) {
          renderBagForView(camPos, camR, camU, camB, this.lastViewportW, this.lastViewportH, camSheet, true);
        }
      }

      // Live 3D "Space Between" throat portal pass for visible RP^3 & Mirror Wormhole spheres in main view!
      let throatSlot = 0;
      for (const sp of this.spherePortals) {
        if (sp.mode === 2) continue;
        if (throatSlot >= this.sphereThroatRTs.length) break;
        const distSp = camPos.distanceTo(sp.center);
        if (distSp > 26) continue;
        _sphere.set(sp.center, sp.radius + 0.35);
        if (!_frustum.intersectsSphere(_sphere)) continue;

        const isRP3Sp = sp.mode === 1;
        const isArbSp = kind === 'arboretum';
        const cache = this.ensureThroatCache(world, isRP3Sp, isArbSp);
        const Lvis = cache.visualHalfLen;
        const targetThroatRT = this.sphereThroatRTs[throatSlot++];

        const u = _v0.subVectors(camPos, sp.center);
        const dC = u.length();
        if (dC > 1e-4) u.multiplyScalar(1 / dC);
        else u.set(0, 0, 1);
        const uDir = u.clone();
        const refUp = Math.abs(uDir.y) < 0.92 ? _v1.set(0, 1, 0) : _v1.set(0, 0, 1);
        const eUp = refUp.clone().addScaledVector(uDir, -refUp.dot(uDir)).normalize();
        const eRight = _v2.crossVectors(eUp, uDir).normalize().clone();

        const dOut = Math.max(0.005, dC - sp.radius);
        const thCamPos = new THREE.Vector3(0, 0, Lvis + dOut);
        const toThroat = (v: THREE.Vector3) => new THREE.Vector3(v.dot(eRight), v.dot(eUp), v.dot(uDir)).normalize();
        const thR = toThroat(camR);
        const thU = toThroat(camU);
        const thB = toThroat(camB);

        const [gx, gy, gz] = sp.gluing;
        const nB = new THREE.Vector3(gx * uDir.x, gy * uDir.y, gz * uDir.z).normalize();
        const toExitExt = (v: THREE.Vector3) => {
          const perpX = v.x * eRight.x + v.y * eUp.x;
          const perpY = v.x * eRight.y + v.y * eUp.y;
          const perpZ = v.x * eRight.z + v.y * eUp.z;
          return new THREE.Vector3(
            -v.z * nB.x + gx * perpX,
            -v.z * nB.y + gy * perpY,
            -v.z * nB.z + gz * perpZ,
          ).normalize();
        };
        const dExit = 2 * Lvis + dOut;
        const farPos = sp.innerCapturePos.clone().addScaledVector(nB, sp.radius - dExit);
        const exitPt = sp.innerCapturePos.clone().addScaledVector(nB, sp.radius);
        const farR = toExitExt(thR);
        const farU = toExitExt(thU);
        const farB = toExitExt(thB);

        this.portalCam.fov = fov;
        this.portalCam.aspect = aspect;
        this.portalCam.near = 0.05;
        this.portalCam.far = 175;
        this.portalCam.updateProjectionMatrix();
        const isFarMirrored = setCameraFromBasis(this.portalCam, farPos, farR, farU, farB);
        applyObliqueNearPlane(this.portalCam, exitPt, nB);

        this.portalGroup.visible = false;
        this.extAvatar.group.visible = false;
        this.applyLookAndSheet(lookId, camSheet);
        this.skyMesh.position.copy(farPos);

        this.renderer.setRenderTarget(this.throatFarRT);
        this.renderer.clear();
        this.renderer.render(this.extScene, this.portalCam);
        this.portalGroup.visible = true;

        // If avatar just stepped INTO this sphere while camera is still outside, show avatar walking into the gallery!
        if (inSphereAvatar && !inSphereAvatar.isBag && inSphereAvatar.spId === sp.id) {
          this.placeAvatar(cache.avatar, inSphereAvatar.pos, inSphereAvatar.R, inSphereAvatar.U, inSphereAvatar.B, inSphereAvatar.scale);
          cache.avatar.group.visible = true;
        } else {
          cache.avatar.group.visible = false;
        }
        cache.nearCapMesh.visible = false;
        cache.farCapMesh.visible = true;
        cache.farCapMesh.scale.set(1, 1, 0.04);

        this.portalCam.fov = fov;
        this.portalCam.aspect = aspect;
        this.portalCam.near = Math.max(0.02, Math.min(0.08, dOut * 0.4));
        this.portalCam.far = 175;
        this.portalCam.updateProjectionMatrix();
        const isThMirrored = setCameraFromBasis(this.portalCam, thCamPos, thR, thU, thB);

        cache.farCapMat.uniforms.uPortalTex.value = this.throatFarRT.texture;
        cache.farCapMat.uniforms.uViewport.value.set(targetThroatRT.width, targetThroatRT.height);
        cache.farCapMat.uniforms.uFlipX.value = isFarMirrored !== isThMirrored ? 1.0 : 0.0;
        cache.farCapMat.uniforms.uDistort.value = 0.14 * (1 - sp.mat.uniforms.uCritRatio.value);
        cache.farCapMat.uniforms.uRimStrength.value = 0.24;
        if (cache.ambientSkyMat) {
          const sIdx = Math.min(camSheet, sp.outerRTs.length - 1);
          cache.ambientSkyMat.uniforms.uNearCube.value = sp.outerRTs[sIdx].texture;
          cache.ambientSkyMat.uniforms.uFarCube.value = sp.innerRTs[sIdx].texture;
          cache.ambientSkyMat.uniforms.uThroatToWorld.value.set(
            eRight.x, eUp.x, uDir.x,
            eRight.y, eUp.y, uDir.y,
            eRight.z, eUp.z, uDir.z,
          );
          cache.ambientSkyMat.uniforms.uGluing.value.set(gx, gy, gz);
          cache.ambientSkyMat.uniforms.uProgress.value = 0.18;
        }

        this.renderer.setRenderTarget(targetThroatRT);
        this.renderer.clear();
        this.renderer.render(cache.scene, this.portalCam);

        sp.mat.uniforms.uLiveTex.value = targetThroatRT.texture;
        sp.mat.uniforms.uViewport.value.set(this.lastViewportW, this.lastViewportH);
        sp.mat.uniforms.uUseLive.value = 1.0;
        sp.mat.uniforms.uFlipX.value = 0.0;
      }

      // Restore visible flat portals, avatar & main sheet/lighting
      for (const fp of this.flatPortals) fp.mesh.visible = false;
      for (let i = 0; i < maxPasses; i++) {
        for (const m of renderPasses[i].members) m.fp.mesh.visible = true;
      }
      this.extAvatar.group.visible = showAvatarOnMain;

      this.applyLookAndSheet(lookId, camSheet);
      this.skyMesh.position.copy(camPos);
      for (const sp of this.spherePortals) sp.mat.uniforms.uCamPos.value.copy(camPos);

      this.renderSceneWithOptionalMirrorFlip(this.extScene, this.mainCam, isMainMirrored);
    };

    // Helper: render inside the 7.2 m Space-Between throat gallery with live 3D exit & entry portals
    const renderThroatFrame = (opts: {
      cache: ThroatSceneCache;
      coTh: ThroatProfileCoeffs;
      mouthACenter: Vec3;
      mouthBCenter: Vec3;
      gDiag: Vec3;
      u: THREE.Vector3;
      eRight: THREE.Vector3;
      eUp: THREE.Vector3;
      camPosTh: THREE.Vector3;
      R: THREE.Vector3;
      U: THREE.Vector3;
      B: THREE.Vector3;
      showExtAvatarAtFar: boolean;
      showExtAvatarAtNear: boolean;
    }) => {
      const {
        cache, coTh, mouthACenter, mouthBCenter, gDiag, u, eRight, eUp,
        camPosTh, R, U, B, showExtAvatarAtFar, showExtAvatarAtNear,
      } = opts;
      const Lvis = cache.visualHalfLen;

      const isThroatMirrored = setCameraFromBasis(this.mainCam, camPosTh, R, U, B);
      const nearDistToCap = Math.min(Math.abs(camPosTh.z + Lvis), Math.abs(camPosTh.z - Lvis));
      if (nearDistToCap < 0.45) {
        this.mainCam.near = Math.max(0.008, Math.min(0.06, nearDistToCap * 0.35));
        this.mainCam.updateProjectionMatrix();
      }

      const renderEndPortal = (
        isFarEnd: boolean,
        targetRT: THREE.WebGLRenderTarget,
        capMat: THREE.ShaderMaterial,
        capMesh: THREE.Mesh,
        showExtAv: boolean,
      ) => {
        const zCap = isFarEnd ? -Lvis : Lvis;
        const signed = isFarEnd ? (camPosTh.z - zCap) : (zCap - camPosTh.z);
        if (signed <= 0.02) {
          capMesh.visible = false;
          return;
        }
        capMesh.visible = true;
        const closeT = Math.max(0, Math.min(1, (0.75 - signed) / 0.65));
        const sleeveDepth = 0.004 + closeT * 0.34;
        capMesh.scale.set(1, 1, (isFarEnd ? 1 : -1) * sleeveDepth);

        const cExt = isFarEnd ? mouthBCenter : mouthACenter;
        const gx = isFarEnd ? gDiag[0] : 1;
        const gy = isFarEnd ? gDiag[1] : 1;
        const gz = isFarEnd ? gDiag[2] : 1;
        const nOut = new THREE.Vector3(gx * u.x, gy * u.y, gz * u.z).normalize();
        const mapExtVec = (v: THREE.Vector3) => {
          const perpX = v.x * eRight.x + v.y * eUp.x;
          const perpY = v.x * eRight.y + v.y * eUp.y;
          const perpZ = v.x * eRight.z + v.y * eUp.z;
          const radSign = isFarEnd ? -v.z : v.z;
          return new THREE.Vector3(
            radSign * nOut.x + gx * perpX,
            radSign * nOut.y + gy * perpY,
            radSign * nOut.z + gz * perpZ,
          ).normalize();
        };
        const extR = mapExtVec(R);
        const extU = mapExtVec(U);
        const extB = mapExtVec(B);
        const perpPosX = camPosTh.x * eRight.x + camPosTh.y * eUp.x;
        const perpPosY = camPosTh.x * eRight.y + camPosTh.y * eUp.y;
        const perpPosZ = camPosTh.x * eRight.z + camPosTh.y * eUp.z;
        const extPos = new THREE.Vector3(
          cExt[0] + nOut.x * (coTh.rOut - signed) + gx * perpPosX,
          cExt[1] + nOut.y * (coTh.rOut - signed) + gy * perpPosY,
          cExt[2] + nOut.z * (coTh.rOut - signed) + gz * perpPosZ,
        );
        const exitPt = new THREE.Vector3(
          cExt[0] + nOut.x * coTh.rOut,
          cExt[1] + nOut.y * coTh.rOut,
          cExt[2] + nOut.z * coTh.rOut,
        );

        this.portalCam.fov = fov;
        this.portalCam.aspect = aspect;
        this.portalCam.near = signed < 0.35 ? 0.008 : 0.05;
        this.portalCam.far = 175;
        this.portalCam.updateProjectionMatrix();
        const isExtMirrored = setCameraFromBasis(this.portalCam, extPos, extR, extU, extB);
        applyObliqueNearPlane(this.portalCam, exitPt, nOut);

        const prevPortalVis = this.portalGroup.visible;
        const prevAvatarVis = this.extAvatar.group.visible;
        this.portalGroup.visible = false;
        this.extAvatar.group.visible = showExtAv;
        this.applyLookAndSheet(lookId, currentSheet);
        this.skyMesh.position.copy(extPos);

        this.renderer.setRenderTarget(targetRT);
        this.renderer.clear();
        this.renderer.render(this.extScene, this.portalCam);

        this.portalGroup.visible = prevPortalVis;
        this.extAvatar.group.visible = prevAvatarVis;

        const distFrac = Math.max(0, Math.min(1, (signed - 0.35) / Math.max(1.0, Lvis)));
        capMat.uniforms.uPortalTex.value = targetRT.texture;
        capMat.uniforms.uViewport.value.set(this.lastViewportW, this.lastViewportH);
        capMat.uniforms.uFlipX.value = isExtMirrored !== isThroatMirrored ? 1.0 : 0.0;
        capMat.uniforms.uDistort.value = distFrac * (1 - coTh.rMin / coTh.rOut) * 0.24;
        capMat.uniforms.uRimStrength.value = Math.max(0, Math.min(1, (signed - 0.18) / 0.85)) * 0.26;
      };

      renderEndPortal(true, this.throatFarRT, cache.farCapMat, cache.farCapMesh, showExtAvatarAtFar);
      renderEndPortal(false, this.throatNearRT, cache.nearCapMat, cache.nearCapMesh, showExtAvatarAtNear);
      if (cache.ambientSkyMat) {
        const spMatch = this.spherePortals.find((sp) =>
          sp.mode !== 2 &&
          sp.center.distanceToSquared(new THREE.Vector3(mouthACenter[0], mouthACenter[1], mouthACenter[2])) < 0.35,
        );
        if (spMatch) {
          const sIdx = Math.min(currentSheet, spMatch.outerRTs.length - 1);
          cache.ambientSkyMat.uniforms.uNearCube.value = spMatch.outerRTs[sIdx].texture;
          cache.ambientSkyMat.uniforms.uFarCube.value = spMatch.innerRTs[sIdx].texture;
          cache.ambientSkyMat.uniforms.uThroatToWorld.value.set(
            eRight.x, eUp.x, u.x,
            eRight.y, eUp.y, u.y,
            eRight.z, eUp.z, u.z,
          );
          cache.ambientSkyMat.uniforms.uGluing.value.set(gDiag[0], gDiag[1], gDiag[2]);
          cache.ambientSkyMat.uniforms.uProgress.value = Math.max(0, Math.min(1, (Lvis - camPosTh.z) / Math.max(0.01, 2 * Lvis)));
        }
      }
      this.renderSceneWithOptionalMirrorFlip(cache.scene, this.mainCam, isThroatMirrored);
    };

    // Track state transitions for Third-Person Camera-Crossing Lag (zero foreground floor jump!)
    const curAvatarPos = new THREE.Vector3(basis.pos[0], basis.pos[1], basis.pos[2]);
    if (!thirdPerson || kind !== this.prevKind) {
      this.camLag = null;
    } else if (this.prevChartKind === 'throat' && state.chart.kind === 'exterior') {
      // Avatar just exited a spherical portal back into exterior R^3 — keep camera inside throat/Bag until camera exits!
      const isBagEx = this.prevThroatId.includes('bag');
      const isRP3Ex = this.prevThroatId.includes('rp3');
      const isArbEx = this.prevThroatId.startsWith('arb');
      const exitedAtFarEnd = !isBagEx && this.prevThroatEll >= 0;
      const mA = isBagEx
        ? (isArbEx ? world.arboretum.bagCenter : world.bag.config.center)
        : isRP3Ex
          ? (isArbEx ? world.arboretum.rp3Center : world.rp3.config.center)
          : (isArbEx ? world.arboretum.wormholeA : world.wormhole.config.mouthACenter);
      const mB = isBagEx || isRP3Ex
        ? mA
        : (isArbEx ? world.arboretum.wormholeB : world.wormhole.config.mouthBCenter);
      const gEx: Vec3 = isBagEx
        ? [1, 1, 1]
        : isRP3Ex
          ? [-1, -1, -1]
          : (isArbEx ? world.arbWormhole.gluingSign : world.wormhole.gluingSign);
      const rOutEx = isBagEx
        ? (isArbEx ? world.arbBag.coeffs.rOut : world.bag.coeffs.rOut)
        : isRP3Ex
          ? (isArbEx ? world.arbRp3.coeffs.rOut : world.rp3.coeffs.rOut)
          : (isArbEx ? world.arbWormhole.coeffs.rOut : world.wormhole.coeffs.rOut);
      const vHalf = isBagEx
        ? this.bagExitRadius
        : this.ensureThroatCache(world, isRP3Ex, isArbEx).visualHalfLen;
      this.camLag = {
        kind: 'sphere-exit',
        anomalyId: this.prevThroatId,
        isBag: isBagEx,
        isRP3: isRP3Ex,
        isArb: isArbEx,
        exitedAtFarEnd,
        u: this.prevThroatU.clone(),
        mouthACenter: new THREE.Vector3(mA[0], mA[1], mA[2]),
        mouthBCenter: new THREE.Vector3(mB[0], mB[1], mB[2]),
        gluing: [...gEx],
        rOut: rOutEx,
        visualHalfLen: vHalf,
      };
    } else if (this.prevChartKind === 'exterior' && state.chart.kind === 'exterior') {
      if (state.crossings > this.prevCrossings) {
        updateFlatPortalRouting(this.prevSheet);
        if (currentSheet !== this.prevSheet) {
          // Crossed a flat sheet-switching portal (Ring I, S_3 Hoop IV, Twin Hoops, Pillar Branch, Saddle)
          let bestFp: FlatPortalSpec | null = null;
          let bestD = Infinity;
          for (const fp of this.flatPortals) {
            if (!fp.active || fp.targetSheet !== currentSheet) continue;
            const d = curAvatarPos.distanceTo(fp.center);
            if (d < bestD && d < fp.radius + 3.0) {
              bestD = d;
              bestFp = fp;
            }
          }
          if (bestFp) {
            this.camLag = { kind: 'sheet', portalId: bestFp.id, prevSheet: this.prevSheet };
          }
        } else {
          // Crossed a same-sheet paired doorway (Mirror Doorway, Scale-Shift, Quarter-Turn)
          let bestExit: FlatPortalSpec | null = null;
          let bestD = Infinity;
          for (const fp of this.flatPortals) {
            if (!fp.active || !findPairedPartnerId(fp.id)) continue;
            const d = curAvatarPos.distanceTo(fp.center);
            if (d < bestD && d < fp.radius + 2.8) {
              bestD = d;
              bestExit = fp;
            }
          }
          const partnerId = bestExit ? findPairedPartnerId(bestExit.id) : null;
          if (bestExit && partnerId) {
            this.camLag = { kind: 'paired', exitPortalId: bestExit.id, entryPortalId: partnerId };
          }
        }
      } else if (curAvatarPos.distanceTo(this.prevAvatarPos) > 3.5) {
        // Explicit jump / recenter
        this.camLag = null;
      }
    } else if (state.chart.kind === 'throat') {
      this.camLag = null;
    }

    const commitHistory = () => {
      this.prevKind = kind;
      this.prevCrossings = state.crossings;
      this.prevSheet = currentSheet;
      this.prevChartKind = state.chart.kind;
      if (state.chart.kind === 'throat') {
        this.prevThroatId = state.chart.anomalyId;
        this.prevThroatEll = basis.ell;
        this.prevThroatU.set(basis.u[0], basis.u[1], basis.u[2]).normalize();
      } else {
        this.prevAvatarPos.copy(curAvatarPos);
      }
    };

    // ── CASE 1: Inside a Spherical Interior (Bag of Gold 3D Rotunda OR Curved Throat Tunnel) ──
    if (basis.inThroat && state.chart.kind === 'throat') {
      const anomalyId = state.chart.anomalyId;
      const isBag = anomalyId.includes('bag');

      if (isBag) {
        const bagSc = this.ensureBagScene(world);
        const co = kind === 'arboretum' ? world.arbBag.coeffs : world.bag.coeffs;
        const spBag = this.spherePortals.find((sp) => sp.mode === 2);
        const sheetIdx = spBag ? Math.min(currentSheet, spBag.outerRTs.length - 1) : 0;
        const u = basis.u;
        const frac = Math.max(0, Math.min(1, basis.ell / Math.max(1e-4, co.lTotal)));
        const r3d = frac * this.bagExitRadius;
        const avatarPos = new THREE.Vector3(u[0] * r3d, u[1] * r3d, u[2] * r3d);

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

        if (thirdPerson && this.bagAvatar && spBag) {
          const tf = state.chart.frame;
          const avR = toVec(tf.right.vEll, tf.right.vPerp);
          const avU = toVec(tf.up.vEll, tf.up.vPerp);
          const avB = toVec(tf.back.vEll, tf.back.vPerp);
          const desired = avatarPos.clone()
            .addScaledVector(F, -Math.min(camDist, 4.2))
            .addScaledVector(avU, 0.52);

          // Third-person entry lag: if camera is still OUTSIDE the golden sphere, keep rendering exterior floor smoothly!
          if (desired.length() > this.bagExitRadius + 0.02) {
            const dOut = desired.length() - this.bagExitRadius;
            const dirC = desired.clone().normalize();
            const extCamPos = spBag.center.clone().addScaledVector(dirC, spBag.radius + dOut);
            const ct = Math.cos(0.15);
            const st = Math.sin(0.15);
            const u0 = U.clone();
            const b0 = B.clone();
            B.copy(b0).multiplyScalar(ct).addScaledVector(u0, st).normalize();
            U.copy(u0).multiplyScalar(ct).addScaledVector(b0, -st).normalize();
            renderExteriorFrame({
              camPos: extCamPos,
              camR: R,
              camU: U,
              camB: B,
              camSheet: currentSheet,
              avatarSheet: currentSheet,
              avatarPosForStraddle: null,
              showAvatarOnMain: false,
              showAvatarInPortalId: null,
              keepPortalVisibleId: null,
              inSphereAvatar: {
                isBag: true,
                isRP3: false,
                spId: spBag.id,
                pos: avatarPos,
                R: avR,
                U: avU,
                B: avB,
                scale: 1.0,
              },
            });
            commitHistory();
            return;
          }

          this.placeAvatar(this.bagAvatar, avatarPos, avR, avU, avB, 1.0);
          desired.y = Math.max(-1.32, desired.y);
          const maxCamR = this.bagExitRadius - 0.14;
          if (desired.length() > maxCamR) desired.multiplyScalar(maxCamR / desired.length());
          this.bagAvatar.group.visible = desired.distanceTo(avatarPos) > 1.0;
          const ct = Math.cos(0.15);
          const st = Math.sin(0.15);
          const u0 = U.clone();
          const b0 = B.clone();
          B.copy(b0).multiplyScalar(ct).addScaledVector(u0, st).normalize();
          U.copy(u0).multiplyScalar(ct).addScaledVector(b0, -st).normalize();

          if (this.bagExitSkyMat) {
            this.bagExitSkyMat.uniforms.uOuterCube.value = spBag.outerRTs[sheetIdx].texture;
            this.bagExitSkyMat.uniforms.uCamPos.value.copy(desired);
            this.bagExitSkyMat.uniforms.uExitRadius.value = this.bagExitRadius;
          }
          const isMirrored = setCameraFromBasis(this.mainCam, desired, R, U, B);
          this.renderSceneWithOptionalMirrorFlip(bagSc, this.mainCam, isMirrored);
          commitHistory();
          return;
        }

        if (this.bagAvatar) this.bagAvatar.group.visible = false;
        if (this.bagExitSkyMat && spBag) {
          this.bagExitSkyMat.uniforms.uOuterCube.value = spBag.outerRTs[sheetIdx].texture;
          this.bagExitSkyMat.uniforms.uCamPos.value.copy(avatarPos);
          this.bagExitSkyMat.uniforms.uExitRadius.value = this.bagExitRadius;
        }
        const isMirrored = setCameraFromBasis(this.mainCam, avatarPos, R, U, B);
        this.renderSceneWithOptionalMirrorFlip(bagSc, this.mainCam, isMirrored);
        commitHistory();
        return;
      }

      // Wormhole or RP^3 spacious 7.2 m 3D "Space Between" gallery with LIVE 3D entry & exit portals!
      const isRP3Throat = anomalyId.includes('rp3');
      const isArbThroat = anomalyId.startsWith('arb');
      const cache = this.ensureThroatCache(world, isRP3Throat, isArbThroat);
      const coTh: ThroatProfileCoeffs = isRP3Throat
        ? (isArbThroat ? world.arbRp3.coeffs : world.rp3.coeffs)
        : (isArbThroat ? world.arbWormhole.coeffs : world.wormhole.coeffs);
      const Lvis = cache.visualHalfLen;

      const mouthACenter = isRP3Throat
        ? (isArbThroat ? world.arboretum.rp3Center : world.rp3.config.center)
        : (isArbThroat ? world.arboretum.wormholeA : world.wormhole.config.mouthACenter);
      const mouthBCenter = isRP3Throat
        ? mouthACenter
        : (isArbThroat ? world.arboretum.wormholeB : world.wormhole.config.mouthBCenter);
      const gDiag: Vec3 = isRP3Throat
        ? [-1, -1, -1]
        : (isArbThroat ? world.arbWormhole.gluingSign : world.wormhole.gluingSign);

      const u = _v2.set(basis.u[0], basis.u[1], basis.u[2]).normalize().clone();
      const refUp = Math.abs(u.y) < 0.92 ? _v3.set(0, 1, 0) : _v3.set(0, 0, 1);
      const eUp = refUp.clone().addScaledVector(u, -refUp.dot(u)).normalize();
      const eRight = _v4.crossVectors(eUp, u).normalize().clone();

      const mapDir = (vEll: number, vPerp: Vec3) => {
        const vp = _v0.set(vPerp[0], vPerp[1], vPerp[2]);
        return new THREE.Vector3(vp.dot(eRight), vp.dot(eUp), -vEll).normalize();
      };

      const zAvatar = -(basis.ell / Math.max(1e-4, coTh.halfLength)) * Lvis;
      const avatarPosTh = new THREE.Vector3(0, 0, zAvatar);

      const R = mapDir(basis.thRightEll, basis.thRightPerp);
      const U = mapDir(basis.thUpEll, basis.thUpPerp);
      const F = mapDir(basis.thFwdEll, basis.thFwdPerp);
      const B = F.clone().negate();

      let camPosTh = avatarPosTh.clone();
      if (thirdPerson) {
        const tf = state.chart.frame;
        const avR = mapDir(tf.right.vEll, tf.right.vPerp);
        const avU = mapDir(tf.up.vEll, tf.up.vPerp);
        const avB = mapDir(tf.back.vEll, tf.back.vPerp);
        const rHere = Math.max(0.50, evalThroatRadius(coTh, basis.ell).r);
        const avScale = Math.min(0.92, Math.max(0.32, (rHere - 0.08) / 1.56));

        const targetTrail = Math.min(camDist, 1.85);
        this.smoothCamDist += (targetTrail - this.smoothCamDist) * 0.22;
        const desired = avatarPosTh.clone()
          .addScaledVector(F, -this.smoothCamDist)
          .addScaledVector(avU, 0.20 * avScale);

        // Third-person entry lag: while camera is still OUTSIDE Mouth A (+Lvis) or Mouth B (-Lvis),
        // keep rendering the real exterior floor seamlessly while watching your avatar walk INTO the sphere!
        if (desired.z > Lvis + 0.015 || desired.z < -Lvis - 0.015) {
          const atFarEntry = desired.z < -Lvis - 0.015;
          const dOut = atFarEntry ? (-Lvis - desired.z) : (desired.z - Lvis);
          const cExt = atFarEntry ? mouthBCenter : mouthACenter;
          const gx = atFarEntry ? gDiag[0] : 1;
          const gy = atFarEntry ? gDiag[1] : 1;
          const gz = atFarEntry ? gDiag[2] : 1;
          const nOut = new THREE.Vector3(gx * u.x, gy * u.y, gz * u.z).normalize();
          const mapToExt = (v: THREE.Vector3) => {
            const px = v.x * eRight.x + v.y * eUp.x;
            const py = v.x * eRight.y + v.y * eUp.y;
            const pz = v.x * eRight.z + v.y * eUp.z;
            const rs = atFarEntry ? -v.z : v.z;
            return new THREE.Vector3(rs * nOut.x + gx * px, rs * nOut.y + gy * py, rs * nOut.z + gz * pz).normalize();
          };
          const px = desired.x * eRight.x + desired.y * eUp.x;
          const py = desired.x * eRight.y + desired.y * eUp.y;
          const pz = desired.x * eRight.z + desired.y * eUp.z;
          const extCamPos = new THREE.Vector3(
            cExt[0] + nOut.x * (coTh.rOut + dOut) + gx * px,
            cExt[1] + nOut.y * (coTh.rOut + dOut) + gy * py,
            cExt[2] + nOut.z * (coTh.rOut + dOut) + gz * pz,
          );
          const extCamR = mapToExt(R);
          const extCamU = mapToExt(U);
          const extCamB = mapToExt(B);
          const spMatch = this.spherePortals.find((sp) =>
            sp.mode === (isRP3Throat ? 1 : 0) &&
            sp.center.distanceToSquared(new THREE.Vector3(cExt[0], cExt[1], cExt[2])) < 0.25,
          );
          // For Mouth B entry, mirror avatar position into Mouth B's local (+Lvis -> -Lvis) throat view
          const avPosInView = atFarEntry
            ? new THREE.Vector3(avatarPosTh.x, avatarPosTh.y, -avatarPosTh.z)
            : avatarPosTh;
          renderExteriorFrame({
            camPos: extCamPos,
            camR: extCamR,
            camU: extCamU,
            camB: extCamB,
            camSheet: currentSheet,
            avatarSheet: currentSheet,
            avatarPosForStraddle: null,
            showAvatarOnMain: false,
            showAvatarInPortalId: null,
            keepPortalVisibleId: null,
            inSphereAvatar: spMatch
              ? {
                  isBag: false,
                  isRP3: isRP3Throat,
                  spId: spMatch.id,
                  pos: avPosInView,
                  R: avR,
                  U: avU,
                  B: avB,
                  scale: avScale,
                }
              : null,
          });
          commitHistory();
          return;
        }

        this.placeAvatar(cache.avatar, avatarPosTh, avR, avU, avB, avScale);
        const ellCam = Math.max(-coTh.halfLength, Math.min(coTh.halfLength, (-desired.z / Lvis) * coTh.halfLength));
        const rLim = Math.max(0.35, evalThroatRadius(coTh, ellCam).r - 0.14);
        const radXY = Math.hypot(desired.x, desired.y);
        if (radXY > rLim) {
          desired.x *= rLim / radXY;
          desired.y *= rLim / radXY;
        }
        camPosTh = desired;
        cache.avatar.group.visible = camPosTh.distanceTo(avatarPosTh) > 0.65;
      } else {
        cache.avatar.group.visible = false;
      }

      renderThroatFrame({
        cache,
        coTh,
        mouthACenter,
        mouthBCenter,
        gDiag,
        u,
        eRight,
        eUp,
        camPosTh,
        R,
        U,
        B,
        showExtAvatarAtFar: false,
        showExtAvatarAtNear: false,
      });
      commitHistory();
      return;
    }

    // ── CASE 2: Exterior Flat R^3 + Live Flat Portal Cameras + Spherical Lensed Portals ──
    const avatarPos = curAvatarPos.clone();
    const camR = new THREE.Vector3(basis.extRight[0], basis.extRight[1], basis.extRight[2]);
    const camU = new THREE.Vector3(basis.extUp[0], basis.extUp[1], basis.extUp[2]);
    const camB = new THREE.Vector3(-basis.extFwd[0], -basis.extFwd[1], -basis.extFwd[2]);
    const camFwd = camB.clone().negate();

    const baseWalkerScale = kind === 'scale-portal' || kind === 'arboretum' ? state.walkerScale : 1.0;

    // Place exterior chiral avatar at true walker pose
    if (thirdPerson && state.chart.kind === 'exterior') {
      const f = state.chart.frame;
      const avR = new THREE.Vector3(f.right[0], f.right[1], f.right[2]);
      const avU = new THREE.Vector3(f.up[0], f.up[1], f.up[2]);
      const avB = new THREE.Vector3(f.back[0], f.back[1], f.back[2]);
      this.placeAvatar(this.extAvatar, avatarPos, avR, avU, avB, baseWalkerScale);
    }

    // Check Third-Person SPHERE-EXIT lag (avatar just exited RP^3/Wormhole/Bag, camera still inside throat!)
    if (thirdPerson && this.camLag && this.camLag.kind === 'sphere-exit') {
      const lag = this.camLag;
      const cExit = lag.exitedAtFarEnd ? lag.mouthBCenter : lag.mouthACenter;
      const gx = lag.exitedAtFarEnd ? lag.gluing[0] : 1;
      const gy = lag.exitedAtFarEnd ? lag.gluing[1] : 1;
      const gz = lag.exitedAtFarEnd ? lag.gluing[2] : 1;
      const nExit = new THREE.Vector3(gx * lag.u.x, gy * lag.u.y, gz * lag.u.z).normalize();
      const dAvOut = _v0.subVectors(avatarPos, cExit).dot(nExit) - lag.rOut;
      const trail = lag.isBag ? Math.min(camDist, 4.2) : Math.min(this.smoothCamDist, 1.85);
      if (dAvOut >= -0.05 && dAvOut < trail - 0.02) {
        const signed = trail - Math.max(0, dAvOut);
        if (lag.isBag) {
          const bagSc = this.ensureBagScene(world);
          const spBag = this.spherePortals.find((sp) => sp.mode === 2);
          const sheetIdx = spBag ? Math.min(currentSheet, spBag.outerRTs.length - 1) : 0;
          if (this.bagAvatar) this.bagAvatar.group.visible = false;
          const bagCamPos = nExit.clone()
            .multiplyScalar(Math.max(0.2, this.bagExitRadius - signed))
            .addScaledVector(camU, 0.52);
          bagCamPos.y = Math.max(-1.32, bagCamPos.y);
          const maxBagR = this.bagExitRadius - 0.14;
          if (bagCamPos.length() > maxBagR) bagCamPos.multiplyScalar(maxBagR / bagCamPos.length());
          const bagCamU = camU.clone();
          const bagCamB = camB.clone();
          const ct = Math.cos(0.15);
          const st = Math.sin(0.15);
          const u0 = bagCamU.clone();
          const b0 = bagCamB.clone();
          bagCamB.copy(b0).multiplyScalar(ct).addScaledVector(u0, st).normalize();
          bagCamU.copy(u0).multiplyScalar(ct).addScaledVector(b0, -st).normalize();
          if (this.bagExitSkyMat && spBag) {
            this.bagExitSkyMat.uniforms.uOuterCube.value = spBag.outerRTs[sheetIdx].texture;
            this.bagExitSkyMat.uniforms.uCamPos.value.copy(bagCamPos);
            this.bagExitSkyMat.uniforms.uExitRadius.value = this.bagExitRadius;
          }
          const isMirrored = setCameraFromBasis(this.mainCam, bagCamPos, camR, bagCamU, bagCamB);
          this.renderSceneWithOptionalMirrorFlip(bagSc, this.mainCam, isMirrored);
          commitHistory();
          return;
        }
        const cache = this.ensureThroatCache(world, lag.isRP3, lag.isArb);
        const coTh = lag.isRP3
          ? (lag.isArb ? world.arbRp3.coeffs : world.rp3.coeffs)
          : (lag.isArb ? world.arbWormhole.coeffs : world.wormhole.coeffs);
        const Lvis = cache.visualHalfLen;
        const refUp = Math.abs(lag.u.y) < 0.92 ? _v1.set(0, 1, 0) : _v1.set(0, 0, 1);
        const eUp = refUp.clone().addScaledVector(lag.u, -refUp.dot(lag.u)).normalize();
        const eRight = _v2.crossVectors(eUp, lag.u).normalize().clone();

        // Inverse of mapExtVec: map exterior camera frame back into throat-local (eRight, eUp, -ell)
        const extToThroat = (v: THREE.Vector3) => {
          const rad = v.dot(nExit);
          const tx = v.x - rad * nExit.x;
          const ty = v.y - rad * nExit.y;
          const tz = v.z - rad * nExit.z;
          const unx = gx * tx;
          const uny = gy * ty;
          const unz = gz * tz;
          const vx = unx * eRight.x + uny * eRight.y + unz * eRight.z;
          const vy = unx * eUp.x + uny * eUp.y + unz * eUp.z;
          const vz = lag.exitedAtFarEnd ? -rad : rad;
          return new THREE.Vector3(vx, vy, vz).normalize();
        };
        const camPosTh = new THREE.Vector3(0, 0, lag.exitedAtFarEnd ? (-Lvis + signed) : (Lvis - signed));
        cache.avatar.group.visible = false;
        renderThroatFrame({
          cache,
          coTh,
          mouthACenter: [lag.mouthACenter.x, lag.mouthACenter.y, lag.mouthACenter.z],
          mouthBCenter: [lag.mouthBCenter.x, lag.mouthBCenter.y, lag.mouthBCenter.z],
          gDiag: lag.gluing,
          u: lag.u,
          eRight,
          eUp,
          camPosTh,
          R: extToThroat(camR),
          U: extToThroat(camU),
          B: extToThroat(camB),
          showExtAvatarAtFar: lag.exitedAtFarEnd,
          showExtAvatarAtNear: !lag.exitedAtFarEnd,
        });
        commitHistory();
        return;
      }
      this.camLag = null;
    }

    // Check proximity to any curved throat sphere so third-person distance glides smoothly inward before entry!
    let avSphereClearance = Infinity;
    for (const sp of this.spherePortals) {
      if (sp.mode === 2) continue;
      const cl = avatarPos.distanceTo(sp.center) - sp.radius;
      if (cl < avSphereClearance) avSphereClearance = cl;
    }

    let camPos = avatarPos.clone();
    let camSheet: Sheet3 = currentSheet;
    let showAvatarOnMain = thirdPerson;
    let showAvatarInPortalId: string | null = null;
    let keepPortalVisibleId: string | null = null;

    if (thirdPerson && state.chart.kind === 'exterior') {
      const f = state.chart.frame;
      const avU = new THREE.Vector3(f.up[0], f.up[1], f.up[2]);
      const baseTarget = kind === 'quarter-turn' ? Math.min(camDist, 3.4) : camDist;
      const sphereBlend = avSphereClearance < 2.6 ? quinticSmooth(avSphereClearance / 2.6) : 1.0;
      const targetDist = 1.85 + (baseTarget - 1.85) * sphereBlend;
      this.smoothCamDist += (targetDist - this.smoothCamDist) * 0.22;

      const effDist = this.smoothCamDist * baseWalkerScale;
      const upLift = (kind === 'rp3' ? 0.34 : 0.52) * baseWalkerScale * (0.4 + 0.6 * sphereBlend);
      const desired = avatarPos.clone()
        .addScaledVector(camFwd, -effDist)
        .addScaledVector(avU, upLift);
      const tiltRad = (kind === 'rp3' ? 0.135 : 0.165) * (0.45 + 0.55 * sphereBlend);
      if (tiltRad > 1e-4) {
        const ct = Math.cos(tiltRad);
        const st = Math.sin(tiltRad);
        const u0 = camU.clone();
        const b0 = camB.clone();
        camB.copy(b0).multiplyScalar(ct).addScaledVector(u0, st).normalize();
        camU.copy(u0).multiplyScalar(ct).addScaledVector(b0, -st).normalize();
        camFwd.copy(camB).negate();
      }

      // Resolve paired-portal camera lag BEFORE clamping on the exit side so lateral/near-wall
      // portals (like Escher E<->W) transform cleanly onto the entry deck with zero distance bump!
      let resolvedPairedLag = false;
      if (this.camLag && this.camLag.kind === 'paired') {
        const lag = this.camLag;
        const fpExit = this.flatPortals.find((p) => p.id === lag.exitPortalId);
        if (fpExit) {
          const sDes = _v0.subVectors(desired, fpExit.center).dot(fpExit.normal);
          const sAv = _v1.subVectors(avatarPos, fpExit.center).dot(fpExit.normal);
          if (sDes * sAv < 0 && avatarPos.distanceTo(fpExit.center) < effDist + fpExit.radius + 2.5) {
            const sideSign: 1 | -1 = sDes >= 0 ? 1 : -1;
            const virtCam = fpExit.computeVirtual(desired, camR, camU, camB, sideSign);
            const fpEntry = this.flatPortals.find((p) => p.id === lag.entryPortalId);
            camPos = fpEntry
              ? this.clampThirdPersonCam(fpEntry.center, virtCam.pos, kind, world)
              : virtCam.pos.clone();
            camR.copy(virtCam.R);
            camU.copy(virtCam.U);
            camB.copy(virtCam.B);
            showAvatarOnMain = false;
            showAvatarInPortalId = lag.entryPortalId;
            keepPortalVisibleId = lag.entryPortalId;
            resolvedPairedLag = true;
          } else {
            this.camLag = null;
          }
        } else {
          this.camLag = null;
        }
      }

      if (!resolvedPairedLag) {
        camPos = this.clampThirdPersonCam(avatarPos, desired, kind, world);
      }
    }

    // Resolve Third-Person SHEET-PORTAL camera lag (keeps foreground on entry sheet until camera crosses!)
    if (thirdPerson && this.camLag && this.camLag.kind === 'sheet') {
      const lag = this.camLag;
      const fpLag = this.flatPortals.find((p) => p.id === lag.portalId);
      if (fpLag) {
        const sCam = _v0.subVectors(camPos, fpLag.center).dot(fpLag.normal);
        const sAv = _v1.subVectors(avatarPos, fpLag.center).dot(fpLag.normal);
        if (sCam * sAv < 0 && avatarPos.distanceTo(fpLag.center) < this.smoothCamDist * baseWalkerScale + fpLag.radius + 2.5) {
          camSheet = lag.prevSheet;
          showAvatarOnMain = false;
          showAvatarInPortalId = fpLag.id;
          keepPortalVisibleId = fpLag.id;
        } else {
          this.camLag = null;
        }
      } else {
        this.camLag = null;
      }
    }

    // Smooth continuous spatial height scaling across Scale-Shift doorways evaluated AT THE CAMERA'S OWN POSITION!
    if (!thirdPerson && (kind === 'scale-portal' || kind === 'arboretum')) {
      const cx = kind === 'arboretum' ? world.arboretum.scaleCenterX : 0;
      const zA = kind === 'arboretum' ? world.arboretum.scaleZA : world.scalePortal.zA;
      const zB = kind === 'arboretum' ? world.arboretum.scaleZB : world.scalePortal.zB;
      const hwA = kind === 'arboretum' ? world.arboretum.scaleHalfWA : world.scalePortal.halfWA;
      const lam = kind === 'arboretum' ? world.arboretum.scaleFactor : world.scalePortal.scaleFactor;
      const halfBand = 1.9;
      if (Math.abs(camPos.x - cx) < hwA * 1.15) {
        const dzA = camPos.z - zA;
        const dzB = camPos.z - zB;
        let mul = 1.0;
        if (Math.abs(dzA) < halfBand) {
          const w = quinticSmooth(1 - Math.abs(dzA) / halfBand);
          mul = dzA >= 0 ? Math.pow(lam, -0.5 * w) : Math.pow(lam, 0.5 * w);
        } else if (Math.abs(dzB) < halfBand) {
          const w = quinticSmooth(1 - Math.abs(dzB) / halfBand);
          mul = dzB >= 0 ? Math.pow(lam, 0.5 * w) : Math.pow(lam, -0.5 * w);
        }
        if (Math.abs(mul - 1.0) > 1e-4 && Math.abs(camPos.y - EYE_HEIGHT * baseWalkerScale) < 0.08) {
          camPos.y = EYE_HEIGHT * baseWalkerScale * mul;
        }
      }
    }

    renderExteriorFrame({
      camPos,
      camR,
      camU,
      camB,
      camSheet,
      avatarSheet: currentSheet,
      avatarPosForStraddle: showAvatarOnMain ? avatarPos : null,
      showAvatarOnMain,
      showAvatarInPortalId,
      keepPortalVisibleId,
      inSphereAvatar: null,
    });
    commitHistory();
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
      if (this.bagAvatar) {
        for (const m of this.bagAvatar.extraMaterials) m.dispose();
        this.bagAvatar = null;
      }
      this.bagScene = null;
      this.bagExitSkyMat = null;
    }
    disposeGroupGeometries(this.extAvatar.group);
    for (const m of this.extAvatar.extraMaterials) m.dispose();
    this.disposeThroatCache(this.rp3ThroatCache);
    this.disposeThroatCache(this.whThroatCache);
    this.rp3ThroatCache = null;
    this.whThroatCache = null;
    disposeGroupGeometries(this.markerGroup);
    this.skyMesh.geometry.dispose();
    this.skyMat.dispose();
    this.blitQuad.geometry.dispose();
    this.blitMat.dispose();
    for (const tex of this.geoLutCache.values()) tex.dispose();
    this.geoLutCache.clear();
    this.defaultGeoLut.dispose();
    for (const rt of this.portalRTs) rt.dispose();
    this.bagPortalRT.dispose();
    this.throatFarRT.dispose();
    this.throatNearRT.dispose();
    for (const rt of this.sphereThroatRTs) rt.dispose();
    this.mirrorRT.dispose();
    this.mats.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
