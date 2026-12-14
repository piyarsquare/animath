import * as THREE from 'three';
import {
  EngineDeps3, FrameInput3, SolidEngine, ChiralityState, SolidMapState, TravelMode, DecorMode, QualityLevel,
} from './engineTypes';
import { AXES, Axis, axisIndex, M3, SolidWorldSpec, detM3, I3 } from './solidSchema';
import { findLook, type SolidLook } from './looks';
import { footprintTexture, faceLabelTexture } from './textures';
import {
  buildRoomsDecor,
  buildDiagnosticDecor,
  getRoomPalette,
  type RoomDecorResult,
  type DiagPalette,
} from './decor/rooms';
import {
  CraftMeshBuilder,
  SURF_METAL,
  SURF_GLAZE,
  SURF_WOOD,
  SURF_STONE,
} from './geometry/meshBuilder';
import {
  createCraftUniforms,
  createCraftMaterial,
  createGlassMaterial,
  createShadowDepthMaterial,
  createFlameMaterial,
  buildFlamesGeometry,
  makeFallbackTexture,
  MAX_ORBIT_LIGHTS,
} from './shaders/craftShader';

/**
 * Solid Worlds — the flat (κ = 0) cover engine. The 3D port of Topology Walk's
 * seamless universal-cover tiling: render the fundamental cube room and a
 * bounded shell of its **deck-translates**, walking inside by a developing map.
 *
 * The walker carries a body frame (`bodyLinear`, an orthogonal 3×3). Crossing a
 * face applies that pairing's linear part to the frame — so a glide-reflection
 * pairing makes the frame **improper** (det −1). There is no normal to absorb
 * that flip (codimension 0), so the reversal lands on the body: the camera's
 * world matrix becomes left-handed and the whole view — room, sign, and the
 * walker's own footprints — renders mirror-reversed. `loopSign = det(bodyLinear)`
 * is the gauge-invariant certificate; the continuous step is always proper
 * (`perStepDet = +1`), the engine's proof that nothing *local* happened.
 *
 * Visual craft pipeline (menorah-generator techniques adapted to tiled 3-manifolds):
 *  - All opaque parts merge into ONE `InstancedMesh` across all `N` copies; walls,
 *    floor/ceiling shell, flames, and refractive glass each add 1 draw call (~8 total).
 *  - Pre-baked cell-space 24-bit PCF shadow maps (chandelier + fireplace hearth)
 *    are rendered ONCE per room build (0 ms per frame) and shade every copy identically.
 *  - Local lights (hearth, chandelier, desk lamp, mantel candle), procedural wood grain,
 *    conductor metals, clearcoat glazes, and reflections evaluate in fundamental-cell
 *    coordinates so they are 100% holonomy-invariant across translations, turns, screws,
 *    and mirror reflections.
 *  - Refractive glass (Klein bottle, blown desk decanter, Diagnostic crystal orb) bends
 *    and tints a screen copy (`FramebufferTexture`) in a depth-resolved second pass.
 */

interface Gen { g: THREE.Matrix4; gInv: THREE.Matrix4; gLin: THREE.Matrix4; gLinInv: THREE.Matrix4; }

export interface CoverEngineOpts {
  roomSize: number;
  coverDepth: number;
  cameraDistance: number;
  lookId: string;
  fogAmount: number;
  cutFrac: number;
  wallOpacity: number;
  showFloor: boolean;
  showLabels: boolean;
  showCorners: boolean;
  showSeams: boolean;
  decorMode: DecorMode;
  lensMm: number;
  quality: QualityLevel;
  shadowStrength: number;
  flameBrightness: number;
  exposure: number;
}

/** Furniture reference scale — props, footprints, avatars and eye height stay constant
 *  in meters when the user grows or shrinks the room cube. */
const U = 9;

function mat4From(m: M3, tx: number, ty: number, tz: number): THREE.Matrix4 {
  return new THREE.Matrix4().set(
    m[0], m[1], m[2], tx,
    m[3], m[4], m[5], ty,
    m[6], m[7], m[8], tz,
    0, 0, 0, 1,
  );
}

/** Convert an sRGB hex color to linear RGB Vector3 for shader uniforms. */
function hexToLinearVec(hex: number, out: THREE.Vector3, scale = 1): THREE.Vector3 {
  const c = new THREE.Color(hex).convertSRGBToLinear();
  return out.set(c.r * scale, c.g * scale, c.b * scale);
}

/** Three.js r163 vs r165+ swapped the argument order of copyFramebufferToTexture. */
const COPY_ORIGIN = new THREE.Vector2(0, 0);
const THREE_REV = parseInt(THREE.REVISION, 10) || 163;
function copyScreenToTexture(renderer: THREE.WebGLRenderer, tex: THREE.FramebufferTexture): void {
  const fn = renderer.copyFramebufferToTexture as unknown as (...args: unknown[]) => void;
  if (THREE_REV < 165) fn.call(renderer, COPY_ORIGIN, tex, 0);
  else fn.call(renderer, tex, COPY_ORIGIN, 0);
}

const TRAIL_CAP = 480;
const VPER = 6; // two triangles per flat footprint decal

export function makeCoverEngine(deps: EngineDeps3, spec: SolidWorldSpec, opts: CoverEngineOpts): SolidEngine {
  const { scene, camera, renderer } = deps;
  const prevToneMapping = renderer.toneMapping;
  renderer.localClippingEnabled = true;
  // Custom craft shaders perform exact analytical filmic tone mapping (invertible for glass refraction).
  renderer.toneMapping = THREE.NoToneMapping;

  let size = opts.roomSize;
  let depth = opts.coverDepth;
  let camDist = opts.cameraDistance;
  let lookId = opts.lookId;
  let fogAmount = opts.fogAmount;
  let cutFrac = opts.cutFrac;
  let wallOpacity = opts.wallOpacity;
  let showFloor = opts.showFloor;
  let showLabels = opts.showLabels;
  let showCorners = opts.showCorners;
  let showSeams = opts.showSeams;
  let decorMode = opts.decorMode;
  let lensMm = opts.lensMm;
  let quality: QualityLevel = opts.quality;
  let shadowStrength = opts.shadowStrength;
  let flameBrightness = opts.flameBrightness;
  let exposureMul = opts.exposure;

  // ── pose (developing map) ──────────────────────────────────────────────
  const pos = new THREE.Vector3();
  const bodyLinear = new THREE.Matrix4(); // orthogonal, translation 0
  const cell: Record<Axis, number> = { x: 0, y: 0, z: 0 };
  let yaw = 0, pitch = 0;
  let elapsed = 0;

  // ── disposal bookkeeping ───────────────────────────────────────────────
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(o: T): T => { disposables.push(o); return o; };

  const fallbackWhite = track(makeFallbackTexture(255, 255, 255, 255));
  const sharedUniforms = createCraftUniforms(fallbackWhite);
  sharedUniforms.uQuality.value = quality;
  sharedUniforms.uShadowStr.value = shadowStrength;
  sharedUniforms.uFlameStr.value = flameBrightness;
  sharedUniforms.uWallOpacity.value = wallOpacity;
  sharedUniforms.uHalfSize.value = size * 0.5;

  // Keep lightweight standard lights only for the optional RGB corner-marker spheres
  const cornerAmbient = new THREE.AmbientLight(0xffffff, 0.7);
  const cornerHemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.6);
  scene.add(cornerAmbient, cornerHemi);

  // ── holonomy-symmetrized directional light orbit ───────────────────────
  const KEY_DIR = new THREE.Vector3(0.42, 0.96, 0.34).normalize();
  const FILL_DIR = new THREE.Vector3(-0.32, -0.88, -0.24).normalize();
  let pointGroup: THREE.Matrix4[] = [new THREE.Matrix4()];
  let upFixed = true;
  let activeLook: SolidLook = findLook(lookId);

  function computePointGroup() {
    const seen = new Map<string, THREE.Matrix4>();
    const keyOf = (m: THREE.Matrix4) => m.elements.map((e) => Math.round(e)).join(',');
    const id = new THREE.Matrix4();
    seen.set(keyOf(id), id);
    const generators = AXES.flatMap((a) => [gens[a].gLin, gens[a].gLinInv]);
    let frontier = [id];
    while (frontier.length) {
      const next: THREE.Matrix4[] = [];
      for (const m of frontier) for (const gA of generators) {
        const prod = m.clone().multiply(gA);
        const k = keyOf(prod);
        if (!seen.has(k)) { seen.set(k, prod); next.push(prod); }
      }
      frontier = next;
      if (seen.size > 64) break;
    }
    pointGroup = [...seen.values()];
    const upY = new THREE.Vector3();
    upFixed = pointGroup.every((m) => { upY.set(0, 1, 0).transformDirection(m); return upY.y > 0.999; });
  }

  function applyLightSymmetry() {
    const n = Math.min(pointGroup.length, MAX_ORBIT_LIGHTS);
    sharedUniforms.uOrbitN.value = n;
    for (let i = 0; i < n; i++) {
      sharedUniforms.uKeyDirs.value[i].copy(KEY_DIR).transformDirection(pointGroup[i]).normalize();
      sharedUniforms.uFillDirs.value[i].copy(FILL_DIR).transformDirection(pointGroup[i]).normalize();
    }
    sharedUniforms.uUpFixed.value = upFixed ? 1 : 0;

    const L = activeLook;
    hexToLinearVec(L.keyColor, sharedUniforms.uKeyCol.value, L.key);
    hexToLinearVec(L.fillColor, sharedUniforms.uFillCol.value, L.fill);
    hexToLinearVec(L.hemiSky, sharedUniforms.uHemiSky.value, L.hemi);
    hexToLinearVec(upFixed ? L.hemiGround : L.hemiSky, sharedUniforms.uHemiGround.value, L.hemi);
    sharedUniforms.uAmbient.value = L.ambient;
    sharedUniforms.uEnvTop.value.set(...L.envTop);
    sharedUniforms.uEnvBot.value.set(...L.envBot);
    sharedUniforms.uEnvWin.value.set(...L.envWin);
    sharedUniforms.uShoulderFill.value = L.shoulderFill;
  }

  function applyLook(id: string) {
    activeLook = findLook(id);
    const L = activeLook;
    const R = (Math.max(depth, 3) + 0.55) * size;
    const skyCol = new THREE.Color(L.sky);
    scene.background = skyCol;
    // Exact sRGB sky color for seamless fog-to-sky transition
    sharedUniforms.uSkySRGB.value.set(skyCol.r, skyCol.g, skyCol.b);
    if (fogAmount <= 0.001) {
      scene.fog = null;
      sharedUniforms.uFogNear.value = 0;
      sharedUniforms.uFogFar.value = 0;
    } else {
      const near = Math.max(0.1, R * (1.05 - 0.95 * fogAmount));
      const far = Math.max(near + 1, R * (1.30 - 0.85 * fogAmount));
      scene.fog = new THREE.Fog(L.sky, near, far);
      sharedUniforms.uFogNear.value = near;
      sharedUniforms.uFogFar.value = far;
    }
    sharedUniforms.uExposure.value = L.exposure * exposureMul;
    applyLightSymmetry();
  }

  // ── lens / FOV (35mm focal length with gentle portrait-phone compensation) ──
  let lastAspect = -1;
  function applyLens(force = false) {
    const asp = camera.aspect || 1;
    if (!force && Math.abs(asp - lastAspect) < 1e-4) return;
    lastAspect = asp;
    const baseHalfH = 16.0 / Math.max(16, Math.min(70, lensMm));
    // On tall portrait phones (aspect < 1), widen vertical FOV gently so the room stays framed
    const portComp = asp < 1 ? Math.pow(Math.max(0.54, asp), -0.42) : 1.0;
    const vFov = Math.min(82, Math.max(24, (2 * Math.atan(baseHalfH * portComp) * 180) / Math.PI));
    camera.fov = vFov;
    camera.updateProjectionMatrix();
  }

  function applyDpr() {
    const maxDpr = quality === 0 ? 1.0 : quality === 1 ? 1.5 : 2.0;
    const target = Math.min(window.devicePixelRatio || 1, maxDpr);
    if (Math.abs(renderer.getPixelRatio() - target) > 0.01) {
      renderer.setPixelRatio(target);
    }
  }

  // ── pre-baked cell-space shadow maps (0 ms/frame during walking!) ──────
  const shadowDepthMat = track(createShadowDepthMaterial());
  const shadowScene = new THREE.Scene();
  let shChandelierRT: THREE.WebGLRenderTarget | null = null;
  let shHearthRT: THREE.WebGLRenderTarget | null = null;
  let bakedShadowRes = 0;

  function ensureShadowTargets(res: number) {
    if (res === bakedShadowRes && shChandelierRT && shHearthRT) return;
    shChandelierRT?.dispose();
    shHearthRT?.dispose();
    shChandelierRT = null;
    shHearthRT = null;
    bakedShadowRes = res;
    if (res <= 0) {
      sharedUniforms.uShChandelier.value = fallbackWhite;
      sharedUniforms.uShHearth.value = fallbackWhite;
      return;
    }
    const rtOpts: THREE.RenderTargetOptions = {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
    };
    shChandelierRT = new THREE.WebGLRenderTarget(res, res, rtOpts);
    shHearthRT = new THREE.WebGLRenderTarget(res, res, rtOpts);
    sharedUniforms.uShChandelier.value = shChandelierRT.texture;
    sharedUniforms.uShHearth.value = shHearthRT.texture;
    sharedUniforms.uShTexel.value = 1 / res;
  }

  function bakeCellShadows(decor: RoomDecorResult | null) {
    const res = quality === 0 ? 0 : quality === 1 ? 512 : 1024;
    ensureShadowTargets(res);
    if (!decor?.shadowCasterGeo || !shChandelierRT || !shHearthRT) return;

    while (shadowScene.children.length) shadowScene.remove(shadowScene.children[0]);
    const casterMesh = new THREE.Mesh(decor.shadowCasterGeo, shadowDepthMat);
    shadowScene.add(casterMesh);

    const prevClear = new THREE.Color();
    renderer.getClearColor(prevClear);
    const prevAlpha = renderer.getClearAlpha();
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = true;
    renderer.setClearColor(0xffffff, 1);

    // 1. Chandelier / overhead candle shadow map
    const cCam = new THREE.PerspectiveCamera(decor.chandelierShadowCam.fov, 1, 0.25, size * 1.9);
    cCam.position.set(...decor.chandelierShadowCam.pos);
    cCam.up.set(0, 0, -1);
    cCam.lookAt(...decor.chandelierShadowCam.target);
    cCam.updateMatrixWorld();
    cCam.updateProjectionMatrix();
    sharedUniforms.uChandelierLVP.value.multiplyMatrices(cCam.projectionMatrix, cCam.matrixWorldInverse);
    renderer.setRenderTarget(shChandelierRT);
    renderer.render(shadowScene, cCam);

    // 2. Fireplace hearth shadow map
    const hCam = new THREE.PerspectiveCamera(decor.hearthShadowCam.fov, 1, 0.55, size * 2.0);
    hCam.position.set(...decor.hearthShadowCam.pos);
    hCam.up.set(0, 1, 0);
    hCam.lookAt(...decor.hearthShadowCam.target);
    hCam.updateMatrixWorld();
    hCam.updateProjectionMatrix();
    sharedUniforms.uHearthLVP.value.multiplyMatrices(hCam.projectionMatrix, hCam.matrixWorldInverse);
    renderer.setRenderTarget(shHearthRT);
    renderer.render(shadowScene, hCam);

    renderer.setRenderTarget(null);
    renderer.setClearColor(prevClear, prevAlpha);
    renderer.autoClear = prevAutoClear;
    shadowScene.remove(casterMesh);
  }

  // ── refractive glass screen copy buffer ────────────────────────────────
  const glassScene = new THREE.Scene();
  let fbTex: THREE.FramebufferTexture | null = null;
  let fbW = 0, fbH = 0;
  const dbSize = new THREE.Vector2();

  function ensureFramebufferTexture(): THREE.FramebufferTexture | null {
    renderer.getDrawingBufferSize(dbSize);
    const w = Math.max(1, Math.floor(dbSize.x));
    const hPx = Math.max(1, Math.floor(dbSize.y));
    if (!fbTex || w !== fbW || hPx !== fbH) {
      fbTex?.dispose();
      fbTex = new THREE.FramebufferTexture(w, hPx);
      fbTex.minFilter = THREE.LinearFilter;
      fbTex.magFilter = THREE.LinearFilter;
      fbW = w;
      fbH = hPx;
      sharedUniforms.uScreenTex.value = fbTex;
    }
    return fbTex;
  }

  // ── footprint trail (stored once, in fundamental coordinates) ──────────
  const trailPos = new Float32Array(TRAIL_CAP * VPER * 3);
  const trailUv = new Float32Array(TRAIL_CAP * VPER * 2);
  const trailGeo = track(new THREE.BufferGeometry());
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
  trailGeo.setAttribute('uv', new THREE.BufferAttribute(trailUv, 2));
  trailGeo.setDrawRange(0, 0);
  const footTex = track(footprintTexture());
  const trailMat = track(new THREE.MeshBasicMaterial({
    map: footTex, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide, depthWrite: true,
  }));
  let trailN = 0;
  let trailOn = false;
  const lastStamp = new THREE.Vector3();
  let hasStamp = false;

  function writeStamp(p: THREE.Vector3, fwdV: THREE.Vector3, leftV: THREE.Vector3, nrmV: THREE.Vector3) {
    if (trailN >= TRAIL_CAP) {
      trailPos.copyWithin(0, VPER * 3, trailN * VPER * 3);
      trailUv.copyWithin(0, VPER * 2, trailN * VPER * 2);
      trailN--;
    }
    const i = trailN;
    const aBack = -U * 0.07, aTip = U * 0.12, hw = U * 0.075, lift = U * 0.025;
    // [along, left, u, v]; left=+hw ↔ u=0 (cyan) so a right-handed frame reads cyan-left
    const C: [number, number, number, number][] = [
      [aBack, -hw, 1, 0], [aTip, -hw, 1, 1], [aTip, hw, 0, 1],
      [aBack, -hw, 1, 0], [aTip, hw, 0, 1], [aBack, hw, 0, 0],
    ];
    let op = i * VPER * 3, ou = i * VPER * 2;
    for (const [along, lt, uC, vC] of C) {
      trailPos[op] = p.x + along * fwdV.x + lt * leftV.x + lift * nrmV.x;
      trailPos[op + 1] = p.y + along * fwdV.y + lt * leftV.y + lift * nrmV.y;
      trailPos[op + 2] = p.z + along * fwdV.z + lt * leftV.z + lift * nrmV.z;
      trailUv[ou] = uC; trailUv[ou + 1] = vC;
      op += 3; ou += 2;
    }
    trailN++;
    (trailGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (trailGeo.getAttribute('uv') as THREE.BufferAttribute).needsUpdate = true;
    trailGeo.setDrawRange(0, trailN * VPER);
  }

  // ── fundamental room resources (rebuilt on size / decor / quality change) ──
  let activeDecor: RoomDecorResult | null = null;
  let opaqueMat: THREE.ShaderMaterial | null = null;
  let wallMat: THREE.ShaderMaterial | null = null;
  let floorShellMat: THREE.ShaderMaterial | null = null;
  let glassDepthMat: THREE.ShaderMaterial | null = null;
  let glassColorMat: THREE.ShaderMaterial | null = null;
  let flameMat: THREE.ShaderMaterial | null = null;
  let flamesGeo: THREE.BufferGeometry | null = null;
  let texturedEntries: { geo: THREE.BufferGeometry; mat: THREE.ShaderMaterial; floor?: boolean }[] = [];
  let diagFloorGeo: THREE.BufferGeometry | null = null;
  let diagFloorMat: THREE.MeshBasicMaterial | null = null;
  let lineParts: { geo: THREE.BufferGeometry; mat: THREE.LineBasicMaterial; matrix: THREE.Matrix4; floor?: boolean }[] = [];
  let labelMats: THREE.Material[] = [];
  let labelPlaneGeo: THREE.BufferGeometry | null = null;
  let cornerGeo: THREE.BufferGeometry | null = null;
  let cornerMat: THREE.Material | null = null;
  const roomDisposables: { dispose: () => void }[] = [];

  const readDiagPalette = (): DiagPalette => {
    const cs = getComputedStyle(document.documentElement);
    const c = (n: string, f: number) => { const v = cs.getPropertyValue(n).trim(); return v ? new THREE.Color(v).getHex() : f; };
    return {
      prop1: c('--data-4', 0xe5b84b), prop2: c('--data-2', 0x3ec5ad), prop3: c('--data-6', 0xf05d94),
      post: c('--dim', 0x9a9aa4), slab: c('--panel-solid', 0xcbbf9a),
      floor: c('--dim-2', 0x2a3c54), grid: c('--dim-2', 0x6f93b8), frame: c('--dim', 0x9fc0e0),
    };
  };

  function buildRoom() {
    roomDisposables.forEach((d) => d.dispose());
    roomDisposables.length = 0;
    lineParts = [];
    texturedEntries = [];
    flamesGeo = null;
    diagFloorGeo = null;
    diagFloorMat = null;

    const half = size * 0.5;
    sharedUniforms.uHalfSize.value = half;
    sharedUniforms.uIsRooms.value = decorMode === 'rooms' ? 1 : 0;

    // Sync architectural wood/ceiling/Y-axis tint uniforms
    const rp = getRoomPalette();
    hexToLinearVec(rp.wallY, sharedUniforms.uWallTintY.value, 1.0);
    hexToLinearVec(0x6e4222, sharedUniforms.uFloorWood.value, 1.0);
    hexToLinearVec(0xbab5a4, sharedUniforms.uCeilingTint.value, 1.0);

    const dp = readDiagPalette();

    // Cube edge seams (subtle in Rooms mode, bright in Diagnostic)
    const boxGeo = new THREE.BoxGeometry(size, size, size);
    const edges = new THREE.EdgesGeometry(boxGeo);
    boxGeo.dispose();
    roomDisposables.push(edges);
    const frameMat = new THREE.LineBasicMaterial({
      color: decorMode === 'rooms' ? 0x5c5349 : dp.frame,
      transparent: decorMode === 'rooms',
      opacity: decorMode === 'rooms' ? 0.32 : 0.85,
    });
    roomDisposables.push(frameMat);
    lineParts.push({ geo: edges, mat: frameMat, matrix: new THREE.Matrix4() });

    // Diagnostic mode keeps the classic translucent floor plane + reference grid
    if (decorMode === 'diagnostic') {
      diagFloorGeo = new THREE.PlaneGeometry(size, size);
      roomDisposables.push(diagFloorGeo);
      diagFloorMat = new THREE.MeshBasicMaterial({
        color: dp.floor, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false,
      });
      roomDisposables.push(diagFloorMat);

      const gp: number[] = [];
      const n = Math.max(4, Math.round(size / (U * 0.5))), step = size / n;
      for (let i = 0; i <= n; i++) { const t = -half + i * step; gp.push(-half, 0, t, half, 0, t, t, 0, -half, t, 0, half); }
      const gridGeo = new THREE.BufferGeometry();
      gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3));
      roomDisposables.push(gridGeo);
      const gridMat = new THREE.LineBasicMaterial({ color: dp.grid });
      roomDisposables.push(gridMat);
      lineParts.push({
        geo: gridGeo,
        mat: gridMat,
        matrix: new THREE.Matrix4().makeTranslation(0, -half + 0.02, 0),
        floor: true,
      });
    }

    // Build crafted decor buckets (Rooms or Diagnostic)
    const decor = decorMode === 'rooms'
      ? buildRoomsDecor({ spec, size, U, h: half, quality })
      : buildDiagnosticDecor({ spec, size, U, h: half, quality }, dp);
    activeDecor = decor;

    if (decor.opaqueGeo) roomDisposables.push(decor.opaqueGeo);
    if (decor.shadowCasterGeo) roomDisposables.push(decor.shadowCasterGeo);
    if (decor.wallsGeo) roomDisposables.push(decor.wallsGeo);
    if (decor.floorShellGeo) roomDisposables.push(decor.floorShellGeo);
    if (decor.glassGeo) roomDisposables.push(decor.glassGeo);

    opaqueMat = createCraftMaterial(sharedUniforms, { isWall: false, skipCut: false });
    roomDisposables.push(opaqueMat);

    wallMat = createCraftMaterial(sharedUniforms, { isWall: true, skipCut: false });
    wallMat.transparent = wallOpacity < 0.999;
    roomDisposables.push(wallMat);

    floorShellMat = createCraftMaterial(sharedUniforms, { isWall: true, skipCut: true });
    floorShellMat.transparent = wallOpacity < 0.999;
    roomDisposables.push(floorShellMat);

    glassDepthMat = createGlassMaterial(sharedUniforms, true);
    glassColorMat = createGlassMaterial(sharedUniforms, false);
    roomDisposables.push(glassDepthMat, glassColorMat);

    for (const tp of decor.texturedParts) {
      roomDisposables.push(tp.geo, tp.texture);
      const m = createCraftMaterial(sharedUniforms, {
        map: tp.texture,
        skipCut: !!tp.floor,
        signBoost: tp.signBoost ?? 0,
      });
      roomDisposables.push(m);
      texturedEntries.push({ geo: tp.geo, mat: m, floor: tp.floor });
    }

    if (decor.flames.length > 0) {
      flamesGeo = buildFlamesGeometry(decor.flames);
      flameMat = createFlameMaterial(sharedUniforms);
      roomDisposables.push(flamesGeo, flameMat);
    }

    // Seed local cell-space light anchors
    for (let i = 0; i < 4; i++) {
      const lp = decor.lightPositions[i];
      sharedUniforms.uLights.value[i].set(lp[0], lp[1], lp[2], 1.0);
    }

    // Face-label resources (X/Y/Z with pairing glyph)
    const KIND_COLOR: Record<string, string> = { translation: '#7fa8d8', rotation: '#ffcf5a', glide: '#ff5aa6' };
    const KIND_GLYPH: Record<string, string> = { translation: '↔', rotation: '↻', glide: '⇋' };
    labelMats = AXES.map((axis) => {
      const p = spec.pairings.find((q) => q.axis === axis)!;
      const isId = p.linear.every((v, k) => v === I3[k]);
      const kind = detM3(p.linear) < 0 ? 'glide' : isId ? 'translation' : 'rotation';
      const tex = faceLabelTexture(axis.toUpperCase(), KIND_GLYPH[kind], KIND_COLOR[kind]);
      roomDisposables.push(tex);
      const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, depthWrite: false });
      roomDisposables.push(m);
      return m;
    });
    labelPlaneGeo = new THREE.PlaneGeometry(U * 0.45, U * 0.45);
    roomDisposables.push(labelPlaneGeo);

    // Corner-marker resources (8 RGB-cube vertex spheres)
    cornerGeo = new THREE.SphereGeometry(U * 0.04, 12, 9);
    roomDisposables.push(cornerGeo);
    cornerMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.15 });
    roomDisposables.push(cornerMat);

    // Pre-bake cell-space candle & hearth shadow maps once!
    bakeCellShadows(decor);
  }

  // ── deck generators + the cover shell ──────────────────────────────────
  const gens: Record<Axis, Gen> = { x: blankGen(), y: blankGen(), z: blankGen() };
  function blankGen(): Gen {
    return { g: new THREE.Matrix4(), gInv: new THREE.Matrix4(), gLin: new THREE.Matrix4(), gLinInv: new THREE.Matrix4() };
  }
  function buildGenerators() {
    for (const axis of AXES) {
      const p = spec.pairings.find((q) => q.axis === axis)!;
      const o = p.offset ?? [0, 0, 0];
      const t = [o[0] * size, o[1] * size, o[2] * size]; t[axisIndex(axis)] += size;
      const g = mat4From(p.linear, t[0], t[1], t[2]);
      const gLin = mat4From(p.linear, 0, 0, 0);
      gens[axis] = { g, gInv: g.clone().invert(), gLin, gLinInv: gLin.clone().invert() };
    }
    computePointGroup();
  }

  const coverRoot = new THREE.Group();
  scene.add(coverRoot);
  const coverDisposables: THREE.BufferGeometry[] = [];
  let floorObjs: THREE.Object3D[] = [];
  let seamObjs: THREE.Object3D[] = [];
  let glassDepthInst: THREE.InstancedMesh | null = null;
  let glassColorInst: THREE.InstancedMesh | null = null;
  // Camera-frustum culling & front-to-back sorting over cover cells (massive phone speedup!)
  let allCells: { m: THREE.Matrix4; center: THREE.Vector3 }[] = [];
  let cellInsts: THREE.InstancedMesh[] = [];
  let lastVisKey = '';
  const frustum = new THREE.Frustum();
  const cellSphere = new THREE.Sphere();
  const visList: { idx: number; d2: number }[] = [];

  // ── third-person cutaway ───────────────────────────────────────────────
  const cutPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 1e6);
  const cutPlanes: THREE.Plane[] = [];
  const _clipV = new THREE.Vector3(), _clipP = new THREE.Vector3();

  function applyClipping() {
    const floorSet = new Set(floorObjs);
    coverRoot.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (!m || floorSet.has(o)) return;
      (Array.isArray(m) ? m : [m]).forEach((mm) => {
        if (!(mm instanceof THREE.ShaderMaterial)) mm.clippingPlanes = cutPlanes;
      });
    });
  }

  function buildCover() {
    while (coverRoot.children.length) coverRoot.remove(coverRoot.children[0]);
    while (glassScene.children.length) glassScene.remove(glassScene.children[0]);
    coverDisposables.forEach((g) => g.dispose());
    coverDisposables.length = 0;
    floorObjs = [];
    seamObjs = [];
    glassDepthInst = null;
    glassColorInst = null;
    allCells = [];
    cellInsts = [];
    lastVisKey = '';

    // BFS the deck group out to radius R; dedupe by matrix key
    const genList: THREE.Matrix4[] = [];
    for (const axis of AXES) genList.push(gens[axis].g, gens[axis].gInv);
    const R = (depth + 0.55) * size, cap = 6000;
    const seen = new Set<string>();
    const key = (m: THREE.Matrix4) => m.elements.map((e) => Math.round(e * 1000)).join(',');
    const cells: THREE.Matrix4[] = [];
    const queue: THREE.Matrix4[] = [new THREE.Matrix4()];
    seen.add(key(queue[0]));
    const c = new THREE.Vector3();
    while (queue.length && cells.length < cap) {
      const cur = queue.shift()!;
      c.setFromMatrixPosition(cur);
      if (c.length() > R) continue;
      cells.push(cur);
      for (const gen of genList) {
        const cand = cur.clone().multiply(gen);
        const k = key(cand);
        if (!seen.has(k)) { seen.add(k); queue.push(cand); }
      }
    }
    const N = cells.length;
    allCells = cells.map((m) => ({ m, center: new THREE.Vector3().setFromMatrixPosition(m) }));
    const tmp = new THREE.Matrix4();

    const addInst = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      target: THREE.Object3D = coverRoot,
      order = 0,
    ): THREE.InstancedMesh => {
      const inst = new THREE.InstancedMesh(geo, mat, N);
      inst.frustumCulled = false;
      inst.renderOrder = order;
      for (let i = 0; i < N; i++) inst.setMatrixAt(i, cells[i]);
      inst.instanceMatrix.needsUpdate = true;
      target.add(inst);
      cellInsts.push(inst);
      return inst;
    };

    // 1. Rooms walls & floor shell FIRST when opaque (renderOrder -2/-1) so hardware Early-Z
    // rejects behind-wall neighbor furniture! When Wall opacity < 1 they become transparent and draw after opaque.
    if (activeDecor?.floorShellGeo && floorShellMat) {
      const inst = addInst(activeDecor.floorShellGeo, floorShellMat, coverRoot, -2);
      inst.visible = showFloor;
      floorObjs.push(inst);
    }
    if (activeDecor?.wallsGeo && wallMat) {
      addInst(activeDecor.wallsGeo, wallMat, coverRoot, -1);
    }

    // 2. Merged opaque furniture & moldings (1 draw call for all visible cells!)
    if (activeDecor?.opaqueGeo && opaqueMat) {
      addInst(activeDecor.opaqueGeo, opaqueMat, coverRoot, 0);
    }

    // 3. Textured surfaces (rug, framed painting, Hello / FRONT / BACK plaques)
    for (const te of texturedEntries) {
      const inst = addInst(te.geo, te.mat, coverRoot, 1);
      if (te.floor) { inst.visible = showFloor; floorObjs.push(inst); }
    }

    // Diagnostic see-through floor plane
    if (diagFloorGeo && diagFloorMat) {
      const inst = new THREE.InstancedMesh(diagFloorGeo, diagFloorMat, N);
      inst.frustumCulled = false;
      const fm = new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, -size * 0.5, 0);
      for (let i = 0; i < N; i++) inst.setMatrixAt(i, tmp.multiplyMatrices(cells[i], fm));
      inst.instanceMatrix.needsUpdate = true;
      inst.visible = showFloor;
      floorObjs.push(inst);
      coverRoot.add(inst);
    }

    // 5. Merged line parts (cell edge seams + diagnostic floor grid)
    const v = new THREE.Vector3();
    for (const part of lineParts) {
      const src = part.geo.getAttribute('position');
      const arr = new Float32Array(src.count * 3 * N);
      let o = 0;
      for (let i = 0; i < N; i++) {
        tmp.multiplyMatrices(cells[i], part.matrix);
        for (let j = 0; j < src.count; j++) {
          v.fromBufferAttribute(src as THREE.BufferAttribute, j).applyMatrix4(tmp);
          arr[o++] = v.x; arr[o++] = v.y; arr[o++] = v.z;
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      coverDisposables.push(g);
      const ls = new THREE.LineSegments(g, part.mat);
      ls.frustumCulled = false;
      if (part.floor) { ls.visible = showFloor; floorObjs.push(ls); }
      else { ls.visible = showSeams; seamObjs.push(ls); }
      coverRoot.add(ls);
    }

    // 6. Footprint trail (1 InstancedMesh over all cells)
    const trailInst = addInst(trailGeo, trailMat, coverRoot, 4);
    void trailInst;

    // 7. Animated flames (1 InstancedMesh additive pass over all cells)
    if (flamesGeo && flameMat) {
      addInst(flamesGeo, flameMat, coverRoot, 6);
    }

    // 8. Refractive glass layer (separate scene rendered after screen copy — near cells only!)
    if (activeDecor?.glassGeo && glassDepthMat && glassColorMat) {
      glassDepthInst = new THREE.InstancedMesh(activeDecor.glassGeo, glassDepthMat, N);
      glassDepthInst.frustumCulled = false;
      glassDepthInst.renderOrder = 1;
      glassColorInst = new THREE.InstancedMesh(activeDecor.glassGeo, glassColorMat, N);
      glassColorInst.frustumCulled = false;
      glassColorInst.renderOrder = 2;
      for (let i = 0; i < N; i++) {
        glassDepthInst.setMatrixAt(i, cells[i]);
        glassColorInst.setMatrixAt(i, cells[i]);
      }
      glassDepthInst.instanceMatrix.needsUpdate = true;
      glassColorInst.instanceMatrix.needsUpdate = true;
      glassScene.add(glassDepthInst, glassColorInst);
    }

    // 9. Optional corner markers
    if (showCorners && cornerGeo && cornerMat) {
      const inset = U * 0.06;
      const inst = new THREE.InstancedMesh(cornerGeo, cornerMat, N * 8);
      inst.frustumCulled = false;
      const col = new THREE.Color();
      const off = new THREE.Matrix4();
      let idx = 0;
      for (let i = 0; i < N; i++) {
        for (let b = 0; b < 8; b++) {
          const sx = (b & 1) ? 1 : -1, sy = (b & 2) ? 1 : -1, sz = (b & 4) ? 1 : -1;
          off.setPosition(sx * (size / 2 - inset), sy * (size / 2 - inset), sz * (size / 2 - inset));
          inst.setMatrixAt(idx, tmp.multiplyMatrices(cells[i], off));
          inst.setColorAt(idx, col.setRGB(sx > 0 ? 1 : 0.22, sy > 0 ? 1 : 0.22, sz > 0 ? 1 : 0.22));
          idx++;
        }
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      coverRoot.add(inst);
    }

    // 10. Optional face labels
    if (showLabels && labelPlaneGeo) {
      const faceMat4 = (axis: number, s: number): THREE.Matrix4 => {
        const m = new THREE.Matrix4();
        if (axis === 0) m.makeRotationY(s > 0 ? -Math.PI / 2 : Math.PI / 2);
        else if (axis === 1) m.makeRotationX(s > 0 ? Math.PI / 2 : -Math.PI / 2);
        else m.makeRotationY(s > 0 ? Math.PI : 0);
        const t = [0, 0, 0]; t[axis] = s * (size / 2) * 0.97;
        return m.setPosition(t[0], t[1], t[2]);
      };
      for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) {
        const inst = new THREE.InstancedMesh(labelPlaneGeo, labelMats[axis], N);
        inst.frustumCulled = false;
        const fm = faceMat4(axis, s);
        for (let i = 0; i < N; i++) inst.setMatrixAt(i, tmp.multiplyMatrices(cells[i], fm));
        inst.instanceMatrix.needsUpdate = true;
        coverRoot.add(inst);
      }
    }

    applyClipping();
  }

  // ── crafted third-person avatars (chiral: cyan LEFT, magenta RIGHT) ────
  const ac = (n: string, f: number) => {
    const v = getComputedStyle(document.documentElement).getPropertyValue(n).trim();
    return v ? new THREE.Color(v).getHex() : f;
  };
  const CYAN = ac('--data-1', 0x33d6ff);
  const MAGENTA = ac('--data-6', 0xff4fa3);
  const avatarMat = track(createCraftMaterial(sharedUniforms, { isAvatar: true, skipCut: true }));

  function makeAvatarMesh(builder: CraftMeshBuilder): THREE.Group {
    const g = new THREE.Group();
    const geo = track(builder.build());
    const m = new THREE.Mesh(geo, avatarMat);
    g.add(m);
    return g;
  }

  function buildPerson(): THREE.Group {
    const b = new CraftMeshBuilder();
    const brass = { color: 0xd9a84a, surf: SURF_METAL, metal: 0.92, gloss: 0.78 };
    const collar = { color: 0x5c361c, surf: SURF_WOOD, metal: 0, gloss: 0.45 };
    const ivory = { color: 0xf4ead6, surf: SURF_GLAZE, metal: 0, gloss: 0.88 };
    const leftC = { color: CYAN, surf: SURF_GLAZE, metal: 0, gloss: 0.92 };
    const rightC = { color: MAGENTA, surf: SURF_GLAZE, metal: 0, gloss: 0.92 };
    // Turned brass pawn-like figure (non-overlapping collar + connected neck → zero z-fighting!)
    b.addLathe([
      [0.001, -U * 0.14], [U * 0.068, -U * 0.14], [U * 0.064, -U * 0.12],
      [U * 0.048, -U * 0.06], [U * 0.041, U * 0.088], [U * 0.025, U * 0.135],
    ], 0, 0, 0, brass, 20);
    // Raised walnut collar ring proud of the brass body
    b.addLathe([
      [U * 0.043, U * 0.086], [U * 0.056, U * 0.098], [U * 0.054, U * 0.114], [U * 0.032, U * 0.126],
    ], 0, 0, 0, collar, 20);
    b.addSphere(U * 0.050, brass, 0, U * 0.172, 0, 18, 14);
    // Directional glazed ivory nose pointer toward −z (forward)
    const noseGeo = new THREE.ConeGeometry(U * 0.022, U * 0.085, 14);
    b.addGeometry(noseGeo, ivory, new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, U * 0.172, -U * 0.070), [0, 1, 0], 1);
    noseGeo.dispose();
    // Unmistakable chiral shoulder orbs: cyan LEFT (−x), magenta RIGHT (+x)
    b.addSphere(U * 0.028, leftC, -U * 0.078, U * 0.03, 0, 14, 10);
    b.addSphere(U * 0.028, rightC, U * 0.078, U * 0.03, 0, 14, 10);
    return makeAvatarMesh(b);
  }

  function buildAirplane(): THREE.Group {
    const b = new CraftMeshBuilder();
    const silver = { color: 0xd8dee6, surf: SURF_METAL, metal: 0.92, gloss: 0.84 };
    const brass = { color: 0xd9a74a, surf: SURF_METAL, metal: 0.95, gloss: 0.80 };
    const leftC = { color: CYAN, surf: SURF_GLAZE, metal: 0, gloss: 0.92 };
    const rightC = { color: MAGENTA, surf: SURF_GLAZE, metal: 0, gloss: 0.92 };
    b.addCylinder(U * 0.048, U * 0.032, U * 0.50, silver, 0, 0, 0, 16, Math.PI / 2, 0, 0, 1);
    const noseGeo = new THREE.ConeGeometry(U * 0.048, U * 0.15, 16);
    b.addGeometry(noseGeo, brass, new THREE.Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, 0, -U * 0.32), [0, 1, 0], 1);
    noseGeo.dispose();
    b.addBox(U * 0.62, U * 0.018, U * 0.14, silver, 0, 0, 0);
    b.addBox(U * 0.018, U * 0.12, U * 0.10, silver, 0, U * 0.06, U * 0.22);
    b.addBox(U * 0.24, U * 0.018, U * 0.08, silver, 0, 0, U * 0.22);
    b.addBox(U * 0.065, U * 0.028, U * 0.145, leftC, -U * 0.31, 0, 0);
    b.addBox(U * 0.065, U * 0.028, U * 0.145, rightC, U * 0.31, 0, 0);
    return makeAvatarMesh(b);
  }

  function buildCar(): THREE.Group {
    const b = new CraftMeshBuilder();
    const paint = { color: 0xb83c2c, surf: SURF_GLAZE, metal: 0, gloss: 0.90 };
    const roof = { color: 0xf2e8d4, surf: SURF_GLAZE, metal: 0, gloss: 0.88 };
    const tire = { color: 0x222328, surf: SURF_STONE, metal: 0, gloss: 0.15 };
    const leftC = { color: CYAN, surf: SURF_GLAZE, metal: 0, gloss: 0.92 };
    const rightC = { color: MAGENTA, surf: SURF_GLAZE, metal: 0, gloss: 0.92 };
    b.addBox(U * 0.30, U * 0.10, U * 0.50, paint, 0, U * 0.06, 0);
    b.addBox(U * 0.24, U * 0.10, U * 0.24, roof, 0, U * 0.15, U * 0.02);
    for (const [wx, wz] of [[-0.16, -0.16], [0.16, -0.16], [-0.16, 0.16], [0.16, 0.16]] as const) {
      b.addCylinder(U * 0.05, U * 0.05, U * 0.04, tire, wx * U, U * 0.02, wz * U, 14, 0, 0, Math.PI / 2, 1);
    }
    b.addBox(U * 0.022, U * 0.062, U * 0.40, leftC, -U * 0.155, U * 0.06, 0);
    b.addBox(U * 0.022, U * 0.062, U * 0.40, rightC, U * 0.155, U * 0.06, 0);
    return makeAvatarMesh(b);
  }

  const avatars: Record<TravelMode, THREE.Group> = { walk: buildPerson(), fly: buildAirplane(), drive: buildCar() };
  for (const m of Object.keys(avatars) as TravelMode[]) {
    avatars[m].matrixAutoUpdate = false;
    avatars[m].visible = false;
    scene.add(avatars[m]);
  }

  // ── helpers ────────────────────────────────────────────────────────────
  const Rview = new THREE.Matrix4();
  const camLinear = new THREE.Matrix4();
  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
  const fwdFlat = new THREE.Vector3(), rightFlat = new THREE.Vector3(), upDir = new THREE.Vector3();
  const disp = new THREE.Vector3();
  const camWorld = new THREE.Matrix4();
  const avatarLinear = new THREE.Matrix4(), yawMat = new THREE.Matrix4();
  const camPos = new THREE.Vector3(), stampPos = new THREE.Vector3();
  const h = () => size * 0.5;
  const floorEye = () => -h() + U * 0.16;

  function recompFrame() {
    Rview.makeRotationY(yaw).multiply(new THREE.Matrix4().makeRotationX(pitch));
    camLinear.copy(bodyLinear).multiply(Rview);
    fwd.set(0, 0, -1).applyMatrix4(camLinear).normalize();
    right.set(1, 0, 0).applyMatrix4(camLinear).normalize();
    up.set(0, 1, 0).applyMatrix4(camLinear).normalize();
  }

  // ── init ───────────────────────────────────────────────────────────────
  camera.matrixAutoUpdate = false;
  applyDpr();
  applyLens(true);
  buildGenerators();
  buildRoom();
  buildCover();
  applyLook(opts.lookId);

  function frame(input: FrameInput3): void {
    const { dt } = input;
    elapsed += dt;
    sharedUniforms.uTime.value = elapsed;
    applyLens(false);

    // Live organic flame & candle flicker (adapted from menorah-generator)
    if (decorMode === 'rooms' && activeDecor) {
      const L = activeLook;
      const fl = flameBrightness;
      const fHearth = 0.88 + 0.08 * Math.sin(elapsed * 7.8) + 0.05 * Math.sin(elapsed * 14.3 + 1.1);
      const fChan = 0.93 + 0.04 * Math.sin(elapsed * 6.4 + 0.5) + 0.03 * Math.sin(elapsed * 11.7 + 2.3);
      const fMantel = 0.90 + 0.06 * Math.sin(elapsed * 8.9 + 3.1) + 0.04 * Math.sin(elapsed * 15.1);
      const lp0 = activeDecor.lightPositions[0];
      // Subtle breathing hearth fire position
      sharedUniforms.uLights.value[0].set(
        lp0[0] + Math.sin(elapsed * 5.3) * 0.03,
        lp0[1] + Math.cos(elapsed * 7.1) * 0.025,
        lp0[2],
        2.35 * L.hearthScale * fl * fHearth,
      );
      sharedUniforms.uLights.value[1].w = 1.85 * L.candleScale * fl * fChan;
      sharedUniforms.uLights.value[2].w = 1.65 * L.lampScale * Math.max(0.35, fl * 0.75 + 0.25);
      sharedUniforms.uLights.value[3].w = 0.95 * L.candleScale * fl * fMantel;
      sharedUniforms.uFlameStr.value = fl * Math.max(0.45, L.candleScale);
    } else {
      // Diagnostic mode: clean studio overhead + soft side light (no fire flicker)
      sharedUniforms.uLights.value[0].w = 0.55;
      sharedUniforms.uLights.value[1].w = 1.35;
      sharedUniforms.uLights.value[2].w = 0.40;
      sharedUniforms.uLights.value[3].w = 0.0;
      sharedUniforms.uFlameStr.value = 0.0;
    }

    yaw = input.yaw; pitch = input.pitch;
    recompFrame();

    const grounded = input.mode !== 'fly';
    if (!grounded) {
      disp.set(0, 0, 0)
        .addScaledVector(fwd, input.fwd)
        .addScaledVector(right, input.strafe)
        .addScaledVector(up, input.rise);
      if (disp.lengthSq() > 1) disp.normalize();
      pos.addScaledVector(disp, input.moveSpeed * dt);
    } else {
      upDir.set(0, 1, 0).applyMatrix4(bodyLinear).normalize();
      fwdFlat.copy(fwd).addScaledVector(upDir, -fwd.dot(upDir));
      if (fwdFlat.lengthSq() < 1e-4) fwdFlat.copy(right).addScaledVector(upDir, -right.dot(upDir));
      fwdFlat.normalize();
      rightFlat.copy(right).addScaledVector(upDir, -right.dot(upDir)).normalize();
      disp.set(0, 0, 0).addScaledVector(fwdFlat, input.fwd).addScaledVector(rightFlat, input.strafe);
      if (disp.lengthSq() > 1) disp.normalize();
      pos.addScaledVector(disp, input.moveSpeed * dt);
      pos.addScaledVector(upDir, floorEye() - pos.dot(upDir));
    }

    // Wrap each axis back into the fundamental cube via the deck generators
    let wrapped = false;
    for (const axis of AXES) {
      const i = axisIndex(axis);
      const comp = () => (i === 0 ? pos.x : i === 1 ? pos.y : pos.z);
      let guard = 0;
      while (comp() > h() && guard++ < 4) {
        pos.applyMatrix4(gens[axis].gInv); bodyLinear.premultiply(gens[axis].gLinInv);
        cell[axis] += 1; wrapped = true;
      }
      while (comp() < -h() && guard++ < 8) {
        pos.applyMatrix4(gens[axis].g); bodyLinear.premultiply(gens[axis].gLin);
        cell[axis] -= 1; wrapped = true;
      }
    }
    if (wrapped) { recompFrame(); hasStamp = false; }

    // Footprint trail stamps
    if (!trailOn) { hasStamp = false; }
    else if (!hasStamp) { lastStamp.copy(pos); hasStamp = true; }
    else {
      const d = pos.distanceTo(lastStamp);
      if (d > U * 0.55 && d < size * 0.7) {
        const upS = new THREE.Vector3(0, 1, 0).applyMatrix4(bodyLinear).normalize();
        const fwdS = fwd.clone().addScaledVector(upS, -fwd.dot(upS));
        if (fwdS.lengthSq() < 1e-4) fwdS.copy(right);
        fwdS.normalize();
        const leftS = new THREE.Vector3().crossVectors(upS, fwdS).normalize();
        let sp = pos;
        if (grounded) sp = stampPos.copy(pos).addScaledVector(upS, (-h() + size * 0.014) - pos.dot(upS));
        writeStamp(sp, fwdS, leftS, upS);
        lastStamp.copy(pos);
      }
    }

    // Place camera (carries holonomy — left-handed after odd glide-reflections)
    camWorld.copy(camLinear);
    if (input.thirdPerson) {
      camPos.copy(pos).addScaledVector(fwd, -camDist).addScaledVector(up, camDist * 0.25);
    } else {
      camPos.copy(pos);
    }
    camWorld.setPosition(camPos);
    camera.matrix.copy(camWorld);
    camera.matrixWorld.copy(camWorld);
    camera.matrixWorldInverse.copy(camWorld).invert();
    camera.matrixWorldNeedsUpdate = false;
    sharedUniforms.uViewProj.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

    // Camera-frustum cull & front-to-back sort cover cells (keeps cell 0 first for hardware early-Z;
    // cuts rendered rooms by ~3-5× on phones & deep cover depths!).
    if (allCells.length > 1 && cellInsts.length > 0) {
      frustum.setFromProjectionMatrix(sharedUniforms.uViewProj.value);
      const cellRad = size * 0.89;
      visList.length = 0;
      for (let i = 0; i < allCells.length; i++) {
        const entry = allCells[i];
        if (i === 0) {
          visList.push({ idx: 0, d2: -1 });
          continue;
        }
        cellSphere.set(entry.center, cellRad);
        if (frustum.intersectsSphere(cellSphere)) {
          visList.push({ idx: i, d2: entry.center.distanceToSquared(camPos) });
        }
      }
      visList.sort((a, b) => a.d2 - b.d2);
      let visKey = '';
      for (let i = 0; i < visList.length; i++) visKey += `${visList[i].idx},`;
      if (visKey !== lastVisKey) {
        lastVisKey = visKey;
        const visN = visList.length;
        for (const inst of cellInsts) {
          inst.count = visN;
          for (let i = 0; i < visN; i++) inst.setMatrixAt(i, allCells[visList[i].idx].m);
          inst.instanceMatrix.needsUpdate = true;
        }
        // Only refract glass in nearby visible cells (within ~2.2 rooms) so deep covers stay fast on phones!
        if (glassDepthInst && glassColorInst) {
          const maxGlassD2 = (size * 2.25) * (size * 2.25);
          let gN = 0;
          for (let i = 0; i < visN; i++) {
            const vEntry = visList[i];
            if (vEntry.idx === 0 || vEntry.d2 <= maxGlassD2) {
              glassDepthInst.setMatrixAt(gN, allCells[vEntry.idx].m);
              glassColorInst.setMatrixAt(gN, allCells[vEntry.idx].m);
              gN++;
            }
          }
          glassDepthInst.count = gN;
          glassColorInst.count = gN;
          glassDepthInst.instanceMatrix.needsUpdate = true;
          glassColorInst.instanceMatrix.needsUpdate = true;
        }
      }
    }

    // Show active third-person avatar + soft floor contact shadow
    for (const m of Object.keys(avatars) as TravelMode[]) avatars[m].visible = false;
    if (input.thirdPerson) {
      const av = avatars[input.mode];
      av.visible = true;
      if (input.mode === 'fly') avatarLinear.copy(camLinear);
      else avatarLinear.copy(bodyLinear).multiply(yawMat.makeRotationY(yaw));
      avatarLinear.setPosition(pos);
      av.matrix.copy(avatarLinear);
      av.matrixWorldNeedsUpdate = true;
      sharedUniforms.uAvatarShadow.value.set(pos.x, -h(), pos.z, input.mode === 'drive' ? U * 0.24 : U * 0.14);
    } else {
      sharedUniforms.uAvatarShadow.value.set(0, 0, 0, 0);
    }

    // Third-person cutaway plane (shared by built-in materials & custom shaders)
    if (input.thirdPerson) {
      _clipV.subVectors(pos, camPos);
      const len = _clipV.length() || 1;
      _clipV.divideScalar(len);
      const gap = len * Math.min(cutFrac, 0.95);
      _clipP.copy(camPos).addScaledVector(_clipV, gap);
      cutPlane.setFromNormalAndCoplanarPoint(_clipV, _clipP);
      sharedUniforms.uCutPlane.value.set(cutPlane.normal.x, cutPlane.normal.y, cutPlane.normal.z, cutPlane.constant);
      if (cutPlanes.length === 0) cutPlanes.push(cutPlane);
    } else {
      sharedUniforms.uCutPlane.value.set(0, 0, 1, 1e6);
      if (cutPlanes.length) cutPlanes.length = 0;
    }

    // Pass 1: opaque room, walls, floor, textured art, footprints, avatars, and additive flames
    renderer.autoClear = true;
    renderer.render(scene, camera);

    // Pass 2: refractive glass (Klein bottle, blown decanter, Diagnostic crystal orb)
    if (glassColorInst) {
      const useRefract = quality >= 1;
      if (useRefract) {
        const tex = ensureFramebufferTexture();
        if (tex) {
          copyScreenToTexture(renderer, tex);
          sharedUniforms.uHasScreenTex.value = 1;
        } else {
          sharedUniforms.uHasScreenTex.value = 0;
        }
        if (glassDepthInst) glassDepthInst.visible = true;
      } else {
        sharedUniforms.uHasScreenTex.value = 0;
        if (glassDepthInst) glassDepthInst.visible = false;
      }
      renderer.autoClear = false;
      renderer.render(glassScene, camera);
      renderer.autoClear = true;
    }
  }

  return {
    frame,
    clearTrail() { trailN = 0; trailGeo.setDrawRange(0, 0); hasStamp = false; },
    setTrailEnabled(on) { trailOn = on; if (!on) { trailN = 0; trailGeo.setDrawRange(0, 0); hasStamp = false; } },
    setCoverDepth(n) { const v = Math.max(0, Math.round(n)); if (v === depth) return; depth = v; applyLook(lookId); buildCover(); },
    setRoomSize(s) { if (s === size) return; size = s; buildGenerators(); buildRoom(); buildCover(); applyLook(lookId); },
    setCameraDistance(d) { camDist = d; },
    setLook(id) { if (id === lookId) return; lookId = id; applyLook(id); },
    setFog(amount) { if (amount === fogAmount) return; fogAmount = amount; applyLook(lookId); },
    setCutFrac(f) { cutFrac = f; },
    setWallOpacity(o) {
      if (Math.abs(o - wallOpacity) < 1e-4) return;
      wallOpacity = o;
      sharedUniforms.uWallOpacity.value = o;
      if (wallMat) { wallMat.transparent = o < 0.999; wallMat.needsUpdate = true; }
      if (floorShellMat) { floorShellMat.transparent = o < 0.999; floorShellMat.needsUpdate = true; }
    },
    setFloor(on) { showFloor = on; for (const o of floorObjs) o.visible = on; },
    setSeams(on) { showSeams = on; for (const o of seamObjs) o.visible = on; },
    setLabels(on) { if (on === showLabels) return; showLabels = on; buildCover(); },
    setCorners(on) { if (on === showCorners) return; showCorners = on; buildCover(); },
    setDecorMode(mode) { if (mode === decorMode) return; decorMode = mode; buildRoom(); buildCover(); applyLook(lookId); },
    setLensMm(mm) { if (mm === lensMm) return; lensMm = mm; applyLens(true); },
    setQuality(q) {
      if (q === quality) return;
      quality = q;
      sharedUniforms.uQuality.value = q;
      applyDpr();
      buildRoom();
      buildCover();
    },
    setShadowStrength(s) { shadowStrength = s; sharedUniforms.uShadowStr.value = s; },
    setFlameBrightness(f) { flameBrightness = f; },
    setExposure(e) { exposureMul = e; sharedUniforms.uExposure.value = activeLook.exposure * exposureMul; },
    recenter() {
      pos.set(0, 0, 0); bodyLinear.identity();
      cell.x = 0; cell.y = 0; cell.z = 0; hasStamp = false;
    },
    setPose(p: { u?: number; v?: number; w?: number }) {
      if (p.u != null) pos.x = p.u * h();
      if (p.v != null) pos.y = p.v * h();
      if (p.w != null) pos.z = p.w * h();
      bodyLinear.identity();
      cell.x = 0; cell.y = 0; cell.z = 0; hasStamp = false;
    },
    getChirality(): ChiralityState {
      const e = bodyLinear.elements;
      const trace = e[0] + e[5] + e[10];
      const rotationDeg = Math.acos(Math.max(-1, Math.min(1, (trace - 1) / 2))) * 180 / Math.PI;
      return {
        perStepDet: 1,
        loopSign: bodyLinear.determinant() < 0 ? -1 : 1,
        rotationDeg,
        crossings: { x: cell.x, y: cell.y, z: cell.z },
      };
    },
    getMapState(): SolidMapState {
      return {
        u: pos.x / h(), v: pos.y / h(), w: pos.z / h(),
        fwd: [fwd.x, fwd.y, fwd.z],
        cell: { x: cell.x, y: cell.y, z: cell.z },
        mirrored: bodyLinear.determinant() < 0,
      };
    },
    dispose() {
      renderer.toneMapping = prevToneMapping;
      scene.remove(coverRoot, avatars.fly, avatars.walk, avatars.drive, cornerAmbient, cornerHemi);
      while (coverRoot.children.length) coverRoot.remove(coverRoot.children[0]);
      while (glassScene.children.length) glassScene.remove(glassScene.children[0]);
      shChandelierRT?.dispose();
      shHearthRT?.dispose();
      fbTex?.dispose();
      coverDisposables.forEach((g) => g.dispose());
      roomDisposables.forEach((d) => d.dispose());
      disposables.forEach((d) => d.dispose());
    },
  };
}
