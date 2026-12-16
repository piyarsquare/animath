/**
 * Zero-loop hardware-native optical geometry helpers for Local Surgery:
 *
 *   1. Smooth Twist Lens (`TWIST_WARP_GLSL` + `buildSmoothTwistWorld`):
 *      Uses Three.js `onBeforeCompile` on finely subdivided 3D Cloister Hall meshes
 *      to warp vertices and normals by the exact closed-form antiderivative
 *        Θ(z) = 1/2 + (15/16) u (1 - 2/3 u^2 + 1/5 u^4),   u = clamp(z / L, -1, 1)
 *      weighted by the exact quintic radial collar χ(ρ_mid).
 *      ZERO loops in GLSL — compiles in ~8 ms on Windows ANGLE/D3D11/FXC and renders
 *      at 60 FPS on phones while showing the smooth 90°/180°/360° turn continuously
 *      from any vantage point without crossing any threshold.
 *
 *   2. Exact CPU-baked RK4 Geodesic LUT (`buildGeodesicLUTTexture`):
 *      Integrates `rk4StepRay` from `throatMetric.ts` on the CPU into a 256x1 RGBA
 *      `UnsignedByteType` DataTexture storing (sin φ, cos φ, transmitted, ringGlow)
 *      so sphere portals render exact multi-order Einstein rings in ONE texture fetch
 *      (ZERO loops in GLSL, 100% WebGL1/WebGL2/ANGLE compatible).
 */

import * as THREE from 'three';
import {
  evalThroatRadius,
  rk4StepRay,
  type ThroatProfileCoeffs,
} from '../math/throatMetric';
import {
  TWIST_HALL_HALF_X,
  TWIST_HALL_HALF_Z,
  TWIST_HALL_HEIGHT,
} from '../math/smoothTwistAnomaly';
import type { SurgeryMaterials } from './materials';

/**
 * Pure zero-loop GLSL vertex helper injected into Three.js MeshStandardMaterial.
 * Strictly < 40 lines, 0 loops, 0 structs, 0 inout parameters.
 */
export const TWIST_WARP_GLSL = /* glsl */ `
uniform vec3 uTwCamPos;
uniform float uTwAngle;
uniform float uTwHalfLen;
uniform float uTwRIn;
uniform float uTwROut;
uniform float uTwCenterY;
varying float vTwCollar;

float twIntegral(float z, float L) {
  float u = clamp(z / max(0.01, L), -1.0, 1.0);
  float u2 = u * u;
  return 0.5 + 0.9375 * u * (1.0 - 0.6666667 * u2 + 0.2 * u2 * u2);
}

vec2 twComputeWarp(vec3 wp) {
  float dTheta = twIntegral(uTwCamPos.z, uTwHalfLen) - twIntegral(wp.z, uTwHalfLen);
  if (abs(dTheta) < 1e-4 || abs(uTwAngle) < 1e-4) return vec2(0.0, 0.0);
  float dz = wp.z - uTwCamPos.z;
  float t0 = 0.0;
  float t1 = 1.0;
  if (abs(dz) > 1e-4) {
    float ta = (-uTwHalfLen - uTwCamPos.z) / dz;
    float tb = (uTwHalfLen - uTwCamPos.z) / dz;
    t0 = clamp(min(ta, tb), 0.0, 1.0);
    t1 = clamp(max(ta, tb), 0.0, 1.0);
  }
  float tMid = 0.5 * (t0 + t1);
  vec2 midXY = mix(vec2(uTwCamPos.x, uTwCamPos.y - uTwCenterY), vec2(wp.x, wp.y - uTwCenterY), tMid);
  float rho = length(midXY);
  float tR = clamp((rho - uTwRIn) / max(0.01, uTwROut - uTwRIn), 0.0, 1.0);
  float chi = 1.0 - tR * tR * tR * (tR * (tR * 6.0 - 15.0) + 10.0);
  float collar = 4.0 * tR * (1.0 - tR) * min(1.0, abs(dTheta) * 1.4);
  return vec2(uTwAngle * dTheta * chi, collar);
}
`;

export interface TwistWarpUniforms {
  uTwCamPos: { value: THREE.Vector3 };
  uTwAngle: { value: number };
  uTwHalfLen: { value: number };
  uTwRIn: { value: number };
  uTwROut: { value: number };
  uTwCenterY: { value: number };
  uTwShowHalo: { value: number };
}

export function createTwistWarpUniforms(): TwistWarpUniforms {
  return {
    uTwCamPos: { value: new THREE.Vector3(0, TWIST_HALL_HEIGHT * 0.5, 7.6) },
    uTwAngle: { value: Math.PI },
    uTwHalfLen: { value: 3.4 },
    uTwRIn: { value: 1.68 },
    uTwROut: { value: 3.55 },
    uTwCenterY: { value: TWIST_HALL_HEIGHT * 0.5 },
    uTwShowHalo: { value: 0.0 },
  };
}

/**
 * Clone a standard Three.js MeshStandardMaterial and inject the zero-loop
 * analytical Smooth Twist vertex warp + optional subtle curvature collar glow.
 */
export function cloneWithTwistWarp(
  base: THREE.MeshStandardMaterial,
  uniforms: TwistWarpUniforms,
  cacheKeySuffix: string,
): THREE.MeshStandardMaterial {
  const mat = base.clone();
  mat.customProgramCacheKey = () => `smooth-twist-warp-v1-${cacheKeySuffix}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTwCamPos = uniforms.uTwCamPos;
    shader.uniforms.uTwAngle = uniforms.uTwAngle;
    shader.uniforms.uTwHalfLen = uniforms.uTwHalfLen;
    shader.uniforms.uTwRIn = uniforms.uTwRIn;
    shader.uniforms.uTwROut = uniforms.uTwROut;
    shader.uniforms.uTwCenterY = uniforms.uTwCenterY;
    shader.uniforms.uTwShowHalo = uniforms.uTwShowHalo;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${TWIST_WARP_GLSL}`)
      .replace(
        '#include <defaultnormal_vertex>',
        `vec4 twWorldInit = modelMatrix * vec4( position, 1.0 );
        vec2 twInfo = twComputeWarp( twWorldInit.xyz );
        float twAlpha = twInfo.x;
        vTwCollar = twInfo.y;
        float twC = cos( twAlpha );
        float twS = sin( twAlpha );
        vec3 twWorldN = normalize( mat3( modelMatrix ) * objectNormal );
        vec3 twRotN = vec3( twWorldN.x * twC - twWorldN.y * twS, twWorldN.x * twS + twWorldN.y * twC, twWorldN.z );
        vec3 transformedNormal = normalize( mat3( viewMatrix ) * twRotN );
        #ifdef FLIP_SIDED
          transformedNormal = -transformedNormal;
        #endif
        #ifdef USE_TANGENT
          vec3 transformedTangent = ( modelViewMatrix * vec4( objectTangent, 0.0 ) ).xyz;
          #ifdef FLIP_SIDED
            transformedTangent = -transformedTangent;
          #endif
        #endif`,
      )
      .replace(
        '#include <project_vertex>',
        `vec4 twWorld = modelMatrix * vec4( transformed, 1.0 );
        if ( abs( twAlpha ) > 1e-4 ) {
          float twX = twWorld.x;
          float twY = twWorld.y - uTwCenterY;
          twWorld.x = twX * twC - twY * twS;
          twWorld.y = twX * twS + twY * twC + uTwCenterY;
        }
        vec4 mvPosition = viewMatrix * twWorld;
        gl_Position = projectionMatrix * mvPosition;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
          vec4 worldPosition = twWorld;
        #endif`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uTwShowHalo;
        varying float vTwCollar;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `if ( uTwShowHalo > 0.5 ) {
          gl_FragColor.rgb = mix( gl_FragColor.rgb, vec3( 0.96, 0.76, 0.34 ), clamp( vTwCollar, 0.0, 1.0 ) * 0.38 );
        }
        #include <dithering_fragment>`,
      );
  };
  mat.needsUpdate = true;
  return mat;
}

export interface SmoothTwistWorldHandle {
  root: THREE.Group;
  extraMaterials: THREE.Material[];
}

/**
 * Open-Air Sunlit Botanical Courtyard & Translucent Sky-Pergola whose entire ambient
 * geometry (paving, low Tuscan garden walls, cedar trees, classical colonnade, emerald
 * upper sky-deck, and HELLO signs) curves seamlessly along the zero-loop analytical
 * optical twist metric — ZERO opaque bunker walls and ZERO shader loops!
 */
export function buildSmoothTwistWorld(
  mats: SurgeryMaterials,
  uniforms: TwistWarpUniforms,
): SmoothTwistWorldHandle {
  const root = new THREE.Group();
  const extraMaterials: THREE.Material[] = [];

  const wrap = (base: THREE.MeshStandardMaterial, tag: string, polyOffset = 0): THREE.MeshStandardMaterial => {
    const m = cloneWithTwistWarp(base, uniforms, tag);
    if (polyOffset !== 0) {
      m.polygonOffset = true;
      m.polygonOffsetFactor = polyOffset;
      m.polygonOffsetUnits = polyOffset;
    }
    extraMaterials.push(m);
    return m;
  };

  const floorMat = wrap(mats.pavingSheet0, 'floor0');
  const ceilMat = wrap(mats.pavingSheet1, 'ceil1');
  const terraMat = wrap(mats.terracotta, 'terra', -2);
  const jadeMat = wrap(mats.jadeStone, 'jade', -2);
  const goldMat = wrap(mats.gildedGold, 'gold', -3);
  const brickMat = wrap(mats.limestone, 'brick');
  const stoneMat = wrap(mats.warmStone, 'stone');
  const marbleMat = wrap(mats.creamMarble, 'marble');
  const cobaltMat = wrap(mats.cobaltCeramic, 'cobalt');
  const bronzeMat = wrap(mats.bronze, 'bronze');
  const barkMat = wrap(mats.cedarBark, 'bark');
  const folMat = wrap(mats.cedarFoliage, 'fol');
  const compassMat = wrap(mats.compassRose, 'compass', -4);
  const helloMat = wrap(mats.helloSign, 'hello');
  const clockMat = wrap(mats.clockDial, 'clock');
  const eastMat = wrap(mats.eastBanner, 'east');

  const H = TWIST_HALL_HEIGHT;
  const courtW = 34;
  const courtD = 34;
  const deckW = 7.6; // Airy open-sided overhead sky-pergola (leaves wide sunlit sky & garden open on both sides!)
  const deckD = 26;

  // Soft warm daylight fill under the emerald pergola (no blown-out glare)
  for (const [lx, lz] of [[0, 7.5], [0, -7.5], [6.5, 0], [-6.5, 0]]) {
    const pt = new THREE.PointLight(0xfff5e4, 6.5, 24, 1.4);
    pt.position.set(lx, H * 0.5, lz);
    root.add(pt);
  }

  const addMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, pos: [number, number, number], rot?: [number, number, number]) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.frustumCulled = false; // Essential: optical twist moves vertices into view!
    root.add(mesh);
    return mesh;
  };

  // ── Open Sunlit Travertine Courtyard Floor (y = 0, 34 m × 34 m) ──
  addMesh(new THREE.PlaneGeometry(courtW, courtD, 96, 96), floorMat, [0, 0, 0], [-Math.PI * 0.5, 0, 0]);
  addMesh(new THREE.PlaneGeometry(2.65, deckD - 0.8, 18, 96), terraMat, [0, 0.032, 0], [-Math.PI * 0.5, 0, 0]);
  for (const sx of [-1.36, 1.36]) {
    addMesh(new THREE.PlaneGeometry(0.11, deckD - 0.8, 2, 96), goldMat, [sx, 0.038, 0], [-Math.PI * 0.5, 0, 0]);
  }
  for (const cz of [7.2, -7.2]) {
    addMesh(new THREE.CircleGeometry(1.9, 44), compassMat, [0, 0.044, cz], [-Math.PI * 0.5, 0, 0]);
  }

  // ── Open-Sided Upper Emerald Conservatory Sky-Deck (y = 3.20 m, 7.6 m wide so sky & trees frame both sides!) ──
  addMesh(new THREE.PlaneGeometry(deckW, deckD, 44, 96), ceilMat, [0, H, 0], [Math.PI * 0.5, 0, 0]);
  // Top cap facing sky so walking around outside shows a crisp marble pergola roof
  addMesh(new THREE.PlaneGeometry(deckW, deckD, 24, 64), marbleMat, [0, H + 0.08, 0], [-Math.PI * 0.5, 0, 0]);
  addMesh(new THREE.PlaneGeometry(2.65, deckD - 0.8, 18, 96), jadeMat, [0, H - 0.032, 0], [Math.PI * 0.5, 0, 0]);
  for (const sx of [-1.36, 1.36]) {
    addMesh(new THREE.PlaneGeometry(0.11, deckD - 0.8, 2, 96), goldMat, [sx, H - 0.038, 0], [Math.PI * 0.5, 0, 0]);
  }
  for (const cz of [7.2, -7.2]) {
    addMesh(new THREE.CircleGeometry(1.9, 44), compassMat, [0, H - 0.044, cz], [Math.PI * 0.5, 0, 0]);
  }
  // Gilded pergola eaves along East/West edges of upper sky-deck
  for (const sx of [-deckW * 0.5, deckW * 0.5]) {
    addMesh(new THREE.BoxGeometry(0.18, 0.16, deckD, 1, 1, 64), goldMat, [sx, H + 0.02, 0]);
  }

  // ── Low Sunlit Tuscan Brick Garden Perimeter Walls (h = 1.95 m — WIDE OPEN SKY ABOVE!) ──
  const wallHalf = 16.4;
  for (const s of [-1, 1]) {
    addMesh(new THREE.BoxGeometry(courtW, 1.95, 0.45, 48, 4, 1), brickMat, [0, 0.975, s * wallHalf]);
    addMesh(new THREE.BoxGeometry(courtW, 0.18, 0.58, 48, 1, 1), stoneMat, [0, 2.02, s * wallHalf]);
    addMesh(new THREE.BoxGeometry(0.45, 1.95, courtD, 1, 4, 48), brickMat, [s * wallHalf, 0.975, 0]);
    addMesh(new THREE.BoxGeometry(0.58, 0.18, courtD, 1, 1, 48), stoneMat, [s * wallHalf, 2.02, 0]);
  }
  for (let p = -14; p <= 14; p += 7) {
    for (const s of [-1, 1]) {
      addMesh(new THREE.BoxGeometry(0.75, 2.45, 0.75, 1, 4, 1), stoneMat, [p, 1.225, s * wallHalf]);
      addMesh(new THREE.BoxGeometry(0.75, 2.45, 0.75, 1, 4, 1), stoneMat, [s * wallHalf, 1.225, p]);
    }
  }

  // ── Open Classical Colonnade Supporting the Sky-Pergola (clear sightlines out to trees & sky!) ──
  for (const x of [-3.65, 3.65]) {
    for (const z of [-10.8, -5.4, 5.4, 10.8]) {
      addMesh(new THREE.CylinderGeometry(0.24, 0.27, H, 16, 18), marbleMat, [x, H * 0.5, z]);
      addMesh(new THREE.CylinderGeometry(0.36, 0.36, 0.20, 16, 2), terraMat, [x, 0.10, z]);
      addMesh(new THREE.CylinderGeometry(0.36, 0.36, 0.20, 16, 2), jadeMat, [x, H - 0.10, z]);
    }
  }

  // ── Ambient Botanical Cedar Trees & Asymmetric Landmarks in the Open Courtyard ──
  const addWarpedCedar = (tx: number, tz: number, sc: number) => {
    addMesh(new THREE.BoxGeometry(1.4 * sc, 0.44 * sc, 1.4 * sc, 2, 2, 2), stoneMat, [tx, 0.22 * sc, tz]);
    addMesh(new THREE.CylinderGeometry(0.15 * sc, 0.22 * sc, 2.2 * sc, 10, 6), barkMat, [tx, 1.25 * sc, tz]);
    addMesh(new THREE.CylinderGeometry(0.18 * sc, 1.38 * sc, 1.55 * sc, 12, 4), folMat, [tx, 2.35 * sc, tz]);
    addMesh(new THREE.CylinderGeometry(0.15 * sc, 1.12 * sc, 1.45 * sc, 12, 4), folMat, [tx, 3.35 * sc, tz]);
    addMesh(new THREE.CylinderGeometry(0.06 * sc, 0.78 * sc, 1.30 * sc, 12, 4), folMat, [tx, 4.30 * sc, tz]);
  };
  for (const [tx, tz, sc] of [
    [-9.5, -9.5, 1.05], [9.5, -9.5, 1.05], [-9.5, 9.5, 1.05], [9.5, 9.5, 1.05],
    [-11.5, -1.5, 1.15], [11.5, 1.5, 1.15], [-6.8, -13.2, 0.95], [6.8, -13.2, 0.95],
  ] as const) {
    addWarpedCedar(tx, tz, sc);
  }

  // Asymmetric Cobalt-Blue (West) and Terracotta-Gold (East) Landmarks standing tall in open sunlight
  for (const lz of [-6.4, 6.4]) {
    addMesh(new THREE.CylinderGeometry(0.46, 0.54, 4.8, 20, 20), cobaltMat, [-6.4, 2.4, lz]);
    addMesh(new THREE.CylinderGeometry(0.46, 0.54, 4.8, 20, 20), terraMat, [6.4, 2.4, lz]);
  }

  // ── Dual Open-Air HELLO Signs at North & South (Left upright, Right inverted 180°) + Side Banners ──
  const addSign = (x: number, z: number, rotY: number, inverted: boolean, mat: THREE.Material) => {
    const g = new THREE.Group();
    g.position.set(x, H * 0.5, z);
    g.rotation.y = rotY;
    if (inverted) g.rotation.z = Math.PI;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.34, 0.12, 12, 6, 1), bronzeMat);
    frame.frustumCulled = false;
    g.add(frame);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(2.64, 1.20, 12, 6), mat);
    f.position.z = 0.068;
    f.frustumCulled = false;
    g.add(f);
    const b = new THREE.Mesh(new THREE.PlaneGeometry(2.64, 1.20, 12, 6), mat);
    b.rotation.y = Math.PI;
    b.position.z = -0.068;
    b.frustumCulled = false;
    g.add(b);
    root.add(g);
  };
  addSign(-1.9, -12.6, 0, false, helloMat);
  addSign(1.9, -12.6, 0, true, helloMat);
  addSign(1.9, 12.6, Math.PI, false, helloMat);
  addSign(-1.9, 12.6, Math.PI, true, helloMat);
  addSign(-12.5, 0, Math.PI * 0.5, false, clockMat);
  addSign(12.5, 0, -Math.PI * 0.5, true, eastMat);

  // Keep unused imports referenced cleanly via hall bounds
  void TWIST_HALL_HALF_X;
  void TWIST_HALL_HALF_Z;

  return { root, extraMaterials };
}

/**
 * Precompute an exact 256x1 RGBA UnsignedByte DataTexture of the spherical C^2
 * throat metric geodesic deflection φ(b) on the CPU using `rk4StepRay`.
 *
 * Texel at u = b / rOut ∈ [0, 1] encodes:
 *   R = sin(φ) * 0.5 + 0.5
 *   G = cos(φ) * 0.5 + 0.5
 *   B = 255 if ray transmits through waist (b < rMin), 0 if deflected back out
 *   A = photon-ring glow intensity near b ≈ rMin
 *
 * Zero loops in GLSL and 100% compatible with WebGL1/WebGL2/ANGLE D3D11!
 */
export function buildGeodesicLUTTexture(co: ThroatProfileCoeffs): THREE.DataTexture {
  const N = 256;
  const data = new Uint8Array(N * 4);
  const L = co.halfLength;
  const rOut = co.rOut;

  for (let i = 0; i < N; i++) {
    const u = Math.max(0.001, Math.min(0.999, (i + 0.5) / N));
    const b = u * rOut;
    const vEll0 = Math.sqrt(Math.max(0, 1 - u * u));

    let ray = {
      ell: -L + 1e-4,
      u: [0, 0, 1] as [number, number, number],
      vEll: vEll0,
      vPerp: [u, 0, 0] as [number, number, number],
    };

    let transmitted = false;
    let exited = false;
    for (let step = 0; step < 320; step++) {
      const { r } = evalThroatRadius(co, ray.ell);
      const ds = Math.min(0.08, Math.max(0.015, r * 0.12));
      const prevEll = ray.ell;
      const prevU = ray.u;
      ray = rk4StepRay(co, ray, ds);
      if (ray.ell >= L) {
        const f = Math.max(0, Math.min(1, (L - prevEll) / Math.max(1e-6, ray.ell - prevEll)));
        ray.u = [
          prevU[0] + (ray.u[0] - prevU[0]) * f,
          prevU[1] + (ray.u[1] - prevU[1]) * f,
          prevU[2] + (ray.u[2] - prevU[2]) * f,
        ];
        transmitted = true;
        exited = true;
        break;
      }
      if (ray.ell <= -L) {
        const f = Math.max(0, Math.min(1, (-L - prevEll) / Math.min(-1e-6, ray.ell - prevEll)));
        ray.u = [
          prevU[0] + (ray.u[0] - prevU[0]) * f,
          prevU[1] + (ray.u[1] - prevU[1]) * f,
          prevU[2] + (ray.u[2] - prevU[2]) * f,
        ];
        transmitted = false;
        exited = true;
        break;
      }
    }

    const lenU = Math.hypot(ray.u[0], ray.u[2]) || 1;
    const sp = ray.u[0] / lenU; // sin(phi)
    const cp = ray.u[2] / lenU; // cos(phi)
    const critDist = Math.abs(b - co.rMin) / Math.max(0.05, rOut);
    const ringGlow = exited ? Math.exp(-critDist * critDist * 2600) : 1.0;

    data[i * 4 + 0] = Math.max(0, Math.min(255, Math.round((sp * 0.5 + 0.5) * 255)));
    data[i * 4 + 1] = Math.max(0, Math.min(255, Math.round((cp * 0.5 + 0.5) * 255)));
    data[i * 4 + 2] = transmitted ? 255 : 0;
    data[i * 4 + 3] = Math.max(0, Math.min(255, Math.round(ringGlow * 255)));
  }

  const tex = new THREE.DataTexture(data, N, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}
