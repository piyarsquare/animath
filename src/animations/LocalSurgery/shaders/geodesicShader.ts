/**
 * WebGL2 exact-metric geodesic ray-tracing shader for Local Surgery.
 *
 * Every pixel traces a null geodesic governed by the EXACT SAME C^2 throat
 * metric ds^2 = d(ell)^2 + r(ell)^2 dOmega^2 and boundary gluing map G as
 * `math/throatMetric.ts` and `math/wormholeAnomaly.ts`.
 *
 * - Exterior flat R^3 uses 100% analytic ray-primitive intersections
 *   (courtyard paving + compass rose, colonnade perimeter walls, central stone
 *   pavilion with arched portals, terracotta Clock Tower with readable dials,
 *   brass Armillary Spire, cobalt ceramic obelisk, HELLO sign arch, cedar tree,
 *   and up to 8 user-placed chiral F-markers) plus crisp analytic sun shadows.
 * - Throat interior integrates the pole-free RK4 geodesic ODE in (ell, u, vEll, vPerp),
 *   rendering either the constricting vaulted stone chamber with physical-scale
 *   ashlar courses, bronze distance ribs, gilded waist ring (ell = 0), and warm
 *   sconce light (when uPavilionWalls > 0.5), or bare transparent spherical mouths
 *   with full 360-degree wormhole lensing (when uPavilionWalls < 0.5).
 */

import * as THREE from 'three';

export type SurgeryLookId = 'afternoon' | 'golden' | 'twilight';

export interface SurgeryLookPreset {
  id: SurgeryLookId;
  label: string;
  sunDir: [number, number, number];
  sunCol: [number, number, number];
  skyZenith: [number, number, number];
  skyHorizon: [number, number, number];
  ambientCol: [number, number, number];
  sconceGain: number;
  exposure: number;
  /** Scene-matched page chrome palette (set on .ls-root CSS vars matching theme.css). */
  chrome: {
    scheme: 'light' | 'dark';
    bg: string;
    vizBg: string;
    panel: string;
    panelSolid: string;
    panel2: string;
    fg: string;
    dim: string;
    dim2: string;
    accent: string;
    accentFg: string;
    accentSoft: string;
    border: string;
    borderStrong: string;
    hover: string;
    active: string;
    track: string;
  };
}

export const SURGERY_LOOKS: Record<SurgeryLookId, SurgeryLookPreset> = {
  afternoon: {
    id: 'afternoon',
    label: 'Afternoon',
    sunDir: [0.48, 0.72, 0.50],
    sunCol: [1.38, 1.24, 1.02],
    skyZenith: [0.16, 0.38, 0.76],
    skyHorizon: [0.68, 0.78, 0.88],
    ambientCol: [0.22, 0.27, 0.35],
    sconceGain: 1.15,
    exposure: 0.96,
    chrome: {
      scheme: 'light',
      bg: '#ece5d7',
      vizBg: '#d8cfc0',
      panel: 'rgba(246, 241, 231, 0.93)',
      panelSolid: '#f4efe4',
      panel2: 'rgba(235, 227, 212, 0.95)',
      fg: '#211a12',
      dim: '#584b3b',
      dim2: '#82735e',
      accent: '#9a5818',
      accentFg: '#fffaf2',
      accentSoft: 'rgba(154, 88, 24, 0.14)',
      border: 'rgba(92, 74, 48, 0.24)',
      borderStrong: 'rgba(92, 74, 48, 0.38)',
      hover: 'rgba(92, 74, 48, 0.09)',
      active: 'rgba(154, 88, 24, 0.18)',
      track: 'rgba(92, 74, 48, 0.18)',
    },
  },
  golden: {
    id: 'golden',
    label: 'Golden Hour',
    sunDir: [0.76, 0.34, 0.55],
    sunCol: [1.55, 0.94, 0.52],
    skyZenith: [0.14, 0.23, 0.48],
    skyHorizon: [0.86, 0.54, 0.32],
    ambientCol: [0.25, 0.19, 0.18],
    sconceGain: 1.45,
    exposure: 1.04,
    chrome: {
      scheme: 'dark',
      bg: '#1c140f',
      vizBg: '#160f0b',
      panel: 'rgba(38, 27, 21, 0.92)',
      panelSolid: '#261b15',
      panel2: 'rgba(48, 35, 27, 0.94)',
      fg: '#f6ead8',
      dim: '#ccb496',
      dim2: '#92795e',
      accent: '#e89b4c',
      accentFg: '#221509',
      accentSoft: 'rgba(232, 155, 76, 0.18)',
      border: 'rgba(232, 166, 98, 0.22)',
      borderStrong: 'rgba(232, 166, 98, 0.38)',
      hover: 'rgba(255, 220, 180, 0.08)',
      active: 'rgba(232, 155, 76, 0.22)',
      track: 'rgba(255, 220, 180, 0.16)',
    },
  },
  twilight: {
    id: 'twilight',
    label: 'Twilight',
    sunDir: [-0.52, 0.28, -0.81],
    sunCol: [0.38, 0.50, 0.85],
    skyZenith: [0.03, 0.06, 0.15],
    skyHorizon: [0.14, 0.19, 0.33],
    ambientCol: [0.11, 0.14, 0.22],
    sconceGain: 1.95,
    exposure: 1.08,
    chrome: {
      scheme: 'dark',
      bg: '#0e121e',
      vizBg: '#0b0f19',
      panel: 'rgba(19, 24, 38, 0.92)',
      panelSolid: '#131826',
      panel2: 'rgba(26, 33, 52, 0.94)',
      fg: '#e6ecf8',
      dim: '#a5b5d4',
      dim2: '#6a7c9e',
      accent: '#7ea8ee',
      accentFg: '#0e1628',
      accentSoft: 'rgba(126, 168, 238, 0.18)',
      border: 'rgba(130, 164, 224, 0.22)',
      borderStrong: 'rgba(130, 164, 224, 0.38)',
      hover: 'rgba(165, 195, 255, 0.08)',
      active: 'rgba(126, 168, 238, 0.22)',
      track: 'rgba(165, 195, 255, 0.16)',
    },
  },
};

export const GEODESIC_VS = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const GEODESIC_FS = /* glsl */ `
precision highp float;

varying vec2 vUv;

uniform vec2 uResolution;
uniform float uTanHalfFov;
uniform float uTime;

// Camera chart & orthonormal basis (shared 1:1 with math/worldEngine.ts)
uniform float uInThroat;        // 0.0 = exterior R^3, 1.0 = inside throat chart
uniform vec3 uCamPos;           // exterior pos (when uInThroat < 0.5)
uniform vec3 uCamRight;         // exterior right
uniform vec3 uCamUp;            // exterior up
uniform vec3 uCamFwd;           // exterior forward

uniform float uCamEll;          // throat ell (when uInThroat > 0.5)
uniform vec3 uCamU;             // throat unit vector u on S^2
uniform float uThRightEll;
uniform vec3 uThRightPerp;
uniform float uThUpEll;
uniform vec3 uThUpPerp;
uniform float uThFwdEll;
uniform vec3 uThFwdPerp;

// Smooth C^2 wormhole throat parameters (exact match with math/throatMetric.ts)
uniform vec3 uMouthA;           // (0, 1.56, +2.85)
uniform vec3 uMouthB;           // (0, 1.56, -2.85)
uniform float uROut;            // 2.60
uniform float uRMin;            // adjustable waist radius
uniform float uHalfL;           // L
uniform vec3 uPolyABC;          // (a, b, c)
uniform vec3 uGluing;           // (-1, 1, -1) non-orientable or (+1, 1, -1) orientable
uniform float uPavilionWalls;   // 1.0 = architectural stone chamber, 0.0 = naked mouths
uniform float uAperture;        // 0.60
uniform float uShowCritRing;    // 1.0 = subtle gold hairline at photon sphere b = rMin & outer rim b = rOut
uniform float uQuality;         // 0..3

// Lighting & atmosphere
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uAmbientCol;
uniform float uSconceGain;
uniform float uExposure;

// Crisp sign / clock / compass / marker atlas (4x2 tiles)
uniform sampler2D uAtlas;

// Up to 8 user-placed persistent chiral F-markers
uniform int uMarkerCount;
uniform vec3 uMarkerPos[8];
uniform vec3 uMarkerFwd[8];
uniform vec3 uMarkerRight[8];

const float INF = 1e20;
const float COURT_HALF = 17.5;

// ── Procedural hashes & smooth noise (for limestone, oak, brass brushing) ──

float h21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float n2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x),
    mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

// ── Exact C^2 throat radial profile r(ell) and r'(ell) ──

vec2 evalProfile(float ell) {
  float invL = 1.0 / uHalfL;
  float s = clamp(ell * invL, -1.0, 1.0);
  float s2 = s * s;
  float r = uRMin + s2 * (uPolyABC.x + s2 * (uPolyABC.y + s2 * uPolyABC.z));
  float dr = s * (2.0 * uPolyABC.x + s2 * (4.0 * uPolyABC.y + s2 * 6.0 * uPolyABC.z)) * invL;
  return vec2(r, dr);
}

// ── Atlas tile lookup (col 0..3, row 0 = top half / row 1 = bottom half) ──

vec3 sampleAtlas(int col, int row, vec2 uv) {
  vec2 cUv = clamp(uv, vec2(0.008), vec2(0.992));
  float u = (float(col) + cUv.x) * 0.25;
  float v = (row == 0 ? 0.5 : 0.0) + cUv.y * 0.5;
  // Atlas is SRGB8_ALPHA8, so texture2D returns linear RGB automatically in WebGL2
  return texture2D(uAtlas, vec2(u, v)).rgb;
}

// ── Analytic ray-primitive intersections ──

// Returns vec2(tNear, tFar); misses if tNear > tFar or tFar < 0.
vec2 hitSphere(vec3 ro, vec3 rd, vec3 c, float rad) {
  vec3 oc = ro - c;
  float b = dot(oc, rd);
  float h = b * b - (dot(oc, oc) - rad * rad);
  if (h < 0.0) return vec2(INF, -1.0);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}

// Returns t hit (> 0) and writes outward normal into nOut.
float hitAABB(vec3 ro, vec3 rd, vec3 bMin, vec3 bMax, out vec3 nOut) {
  vec3 invD = 1.0 / (rd + vec3(lessThan(abs(rd), vec3(1e-8))) * 1e-8);
  vec3 t0s = (bMin - ro) * invD;
  vec3 t1s = (bMax - ro) * invD;
  vec3 tSmall = min(t0s, t1s);
  vec3 tBig = max(t0s, t1s);
  float tEnter = max(max(tSmall.x, tSmall.y), tSmall.z);
  float tExit = min(min(tBig.x, tBig.y), tBig.z);
  if (tEnter > tExit || tExit < 0.0005) {
    nOut = vec3(0.0);
    return INF;
  }
  float t = tEnter > 0.0005 ? tEnter : tExit;
  vec3 p = ro + rd * t;
  vec3 ctr = 0.5 * (bMin + bMax);
  vec3 halfSz = 0.5 * (bMax - bMin);
  vec3 q = (p - ctr) / max(halfSz, vec3(1e-5));
  vec3 aq = abs(q);
  if (aq.x >= aq.y && aq.x >= aq.z) nOut = vec3(sign(q.x), 0.0, 0.0);
  else if (aq.y >= aq.z) nOut = vec3(0.0, sign(q.y), 0.0);
  else nOut = vec3(0.0, 0.0, sign(q.z));
  if (tEnter <= 0.0005) nOut = -nOut;
  return t;
}

// Vertical finite cylinder centered at (cx, z), y in [y0, y1]
float hitCylinderY(vec3 ro, vec3 rd, vec2 cXZ, float y0, float y1, float rad, out vec3 nOut) {
  vec2 oc = ro.xz - cXZ;
  float a = dot(rd.xz, rd.xz);
  float bestT = INF;
  nOut = vec3(0.0, 1.0, 0.0);
  if (a > 1e-8) {
    float b = dot(oc, rd.xz);
    float c = dot(oc, oc) - rad * rad;
    float h = b * b - a * c;
    if (h >= 0.0) {
      float sq = sqrt(h);
      float t = (-b - sq) / a;
      if (t > 0.0005) {
        float y = ro.y + rd.y * t;
        if (y >= y0 && y <= y1) {
          bestT = t;
          vec2 hp = (ro.xz + rd.xz * t - cXZ) / rad;
          nOut = vec3(hp.x, 0.0, hp.y);
        }
      }
    }
  }
  // Top cap
  if (abs(rd.y) > 1e-6) {
    float tTop = (y1 - ro.y) / rd.y;
    if (tTop > 0.0005 && tTop < bestT) {
      vec2 hp = ro.xz + rd.xz * tTop - cXZ;
      if (dot(hp, hp) <= rad * rad) {
        bestT = tTop;
        nOut = vec3(0.0, 1.0, 0.0);
      }
    }
  }
  return bestT;
}

// ── Material IDs for exterior scene ──
// 1 = Courtyard stone paving (+ inlaid compass rose)
// 2 = Dressed limestone masonry (pavilion & garden walls)
// 3 = Dark bronze trim / cornice
// 4 = Terracotta masonry (West clock tower)
// 5 = Polished brass / copper metal (East armillary spire & finials)
// 6 = Glazed cobalt ceramic (North-West obelisk)
// 7 = Oak wood (bench, sign posts)
// 8 = Deep cedar foliage
// 10..17 = Atlas-textured plaques (10=HELLO, 11=SOUTH, 12=NORTH, 13=Clock+Z, 14=Clock+X, 15=WEST, 16=EAST, 17=MarkerF)

struct Hit {
  float t;
  vec3 pos;
  vec3 nrm;
  int mat;
  vec2 uv;
};

void considerBox(
  vec3 ro, vec3 rd, vec3 bMin, vec3 bMax, int mat, inout Hit best
) {
  vec3 n;
  float t = hitAABB(ro, rd, bMin, bMax, n);
  if (t < best.t) {
    best.t = t;
    best.pos = ro + rd * t;
    best.nrm = n;
    best.mat = mat;
    best.uv = vec2(0.0);
  }
}

// Lightweight analytic shadow ray (only major occluders, no UVs/markers/floor -> tiny shader IR!)
float traceSunShadow(vec3 ro, vec3 rd) {
  vec3 n;
  if (uPavilionWalls > 0.5) {
    if (hitAABB(ro, rd, vec3(-2.75, 0.0, -5.65), vec3(-1.56, 4.34, 5.65), n) < 42.0) return 0.16;
    if (hitAABB(ro, rd, vec3( 1.56, 0.0, -5.65), vec3( 2.75, 4.34, 5.65), n) < 42.0) return 0.16;
    if (hitAABB(ro, rd, vec3(-1.56, 3.12, -5.65), vec3( 1.56, 4.34, 5.65), n) < 42.0) return 0.16;
  }
  if (hitAABB(ro, rd, vec3(-11.1, 0.0, -3.6), vec3(-7.9, 10.1, -0.4), n) < 42.0) return 0.16;
  if (hitAABB(ro, rd, vec3(8.3, 0.0, 0.3), vec3(10.7, 2.55, 2.7), n) < 42.0) return 0.16;
  if (hitAABB(ro, rd, vec3(-4.55, 0.0, -12.25), vec3(-3.05, 5.55, -10.75), n) < 42.0) return 0.16;
  if (hitAABB(ro, rd, vec3(0.10, 0.0, -11.84), vec3(3.70, 3.26, -11.48), n) < 42.0) return 0.16;
  if (hitSphere(ro, rd, vec3(6.2, 3.15, -10.0), 1.25).x < 42.0) return 0.22;
  return 1.0;
}

Hit traceExterior(vec3 ro, vec3 rd) {
  Hit h;
  h.t = INF;
  h.pos = vec3(0.0);
  h.nrm = vec3(0.0, 1.0, 0.0);
  h.mat = 0;
  h.uv = vec2(0.0);

  // 1. Courtyard floor plane y = 0
  if (rd.y < -1e-6 && ro.y > 0.0005) {
    float tf = -ro.y / rd.y;
    if (tf > 0.0005 && tf < h.t) {
      vec3 fp = ro + rd * tf;
      if (abs(fp.x) <= COURT_HALF + 0.5 && abs(fp.z) <= COURT_HALF + 0.5) {
        h.t = tf;
        h.pos = fp;
        h.nrm = vec3(0.0, 1.0, 0.0);
        h.mat = 1;
      }
    }
  }

  // 2. Central Stone Pavilion (hollow portal tunnel |x|<1.56, y<3.12 leading straight into Mouths A & B!)
  if (uPavilionWalls > 0.5) {
    considerBox(ro, rd, vec3(-2.75, 0.0, -5.65), vec3(-1.56, 4.18, 5.65), 2, h);
    considerBox(ro, rd, vec3( 1.56, 0.0, -5.65), vec3( 2.75, 4.18, 5.65), 2, h);
    considerBox(ro, rd, vec3(-1.56, 3.12, -5.65), vec3( 1.56, 4.18, 5.65), 2, h);
    considerBox(ro, rd, vec3(-2.90, 4.18, -5.80), vec3( 2.90, 4.34, 5.80), 3, h);
    considerBox(ro, rd, vec3(-2.68, 4.34, -5.58), vec3( 2.68, 4.62, 5.58), 2, h);

    vec3 n;
    float tS = hitAABB(ro, rd, vec3(-1.25, 3.24, 5.64), vec3(1.25, 4.06, 5.73), n);
    if (tS < h.t) {
      vec3 p = ro + rd * tS;
      h.t = tS; h.pos = p; h.nrm = n;
      if (n.z > 0.5) { h.mat = 11; h.uv = vec2((p.x + 1.25) / 2.50, (p.y - 3.24) / 0.82); }
      else { h.mat = 3; }
    }
    float tN = hitAABB(ro, rd, vec3(-1.25, 3.24, -5.73), vec3(1.25, 4.06, -5.64), n);
    if (tN < h.t) {
      vec3 p = ro + rd * tN;
      h.t = tN; h.pos = p; h.nrm = n;
      if (n.z < -0.5) { h.mat = 12; h.uv = vec2((1.25 - p.x) / 2.50, (p.y - 3.24) / 0.82); }
      else { h.mat = 3; }
    }
  }

  // 3. Courtyard perimeter low limestone garden walls + bronze coping
  considerBox(ro, rd, vec3(-18.0, 0.0, -18.0), vec3( 18.0, 2.75, -17.35), 2, h);
  considerBox(ro, rd, vec3(-18.0, 0.0,  17.35), vec3( 18.0, 2.75,  18.0), 2, h);
  considerBox(ro, rd, vec3(-18.0, 0.0, -17.35), vec3(-17.35, 2.75, 17.35), 2, h);
  considerBox(ro, rd, vec3( 17.35, 0.0, -17.35), vec3( 18.0, 2.75, 17.35), 2, h);
  considerBox(ro, rd, vec3(-18.05, 2.75, -18.05), vec3( 18.05, 2.88, -17.30), 3, h);
  considerBox(ro, rd, vec3(-18.05, 2.75,  17.30), vec3( 18.05, 2.88,  18.05), 3, h);
  considerBox(ro, rd, vec3(-18.05, 2.75, -17.30), vec3(-17.30, 2.88,  17.30), 3, h);
  considerBox(ro, rd, vec3( 17.30, 2.75, -17.30), vec3( 18.05, 2.88,  17.30), 3, h);

  // 4. WEST LANDMARK: Tall terracotta Clock Tower at (-9.5, y, -2.0) with readable analog clocks!
  considerBox(ro, rd, vec3(-11.1, 0.0, -3.6), vec3(-7.9, 8.6, -0.4), 4, h);
  considerBox(ro, rd, vec3(-11.35, 8.6, -3.85), vec3(-7.65, 9.0, -0.15), 3, h);
  considerBox(ro, rd, vec3(-10.5, 9.0, -3.0), vec3(-8.5, 10.1, -1.0), 4, h);
  {
    vec3 n;
    float tc = hitCylinderY(ro, rd, vec2(-9.5, -2.0), 10.1, 11.6, 0.14, n);
    if (tc < h.t) { h.t = tc; h.pos = ro + rd * tc; h.nrm = n; h.mat = 5; }
    float tCE = hitAABB(ro, rd, vec3(-7.92, 5.1, -3.15), vec3(-7.82, 7.4, -0.85), n);
    if (tCE < h.t) {
      vec3 p = ro + rd * tCE;
      h.t = tCE; h.pos = p; h.nrm = n;
      if (n.x > 0.5) { h.mat = 14; h.uv = vec2((-0.85 - p.z) / 2.30, (p.y - 5.1) / 2.30); }
      else { h.mat = 3; }
    }
    float tCS = hitAABB(ro, rd, vec3(-10.65, 5.1, -0.42), vec3(-8.35, 7.4, -0.32), n);
    if (tCS < h.t) {
      vec3 p = ro + rd * tCS;
      h.t = tCS; h.pos = p; h.nrm = n;
      if (n.z > 0.5) { h.mat = 13; h.uv = vec2((p.x + 10.65) / 2.30, (p.y - 5.1) / 2.30); }
      else { h.mat = 3; }
    }
    float tWE = hitAABB(ro, rd, vec3(-7.92, 1.75, -2.95), vec3(-7.82, 3.35, -1.05), n);
    if (tWE < h.t) {
      vec3 p = ro + rd * tWE;
      h.t = tWE; h.pos = p; h.nrm = n;
      if (n.x > 0.5) { h.mat = 15; h.uv = vec2((-1.05 - p.z) / 1.90, (p.y - 1.75) / 1.60); }
      else { h.mat = 3; }
    }
    float tWS = hitAABB(ro, rd, vec3(-10.45, 1.75, -0.42), vec3(-8.55, 3.35, -0.32), n);
    if (tWS < h.t) {
      vec3 p = ro + rd * tWS;
      h.t = tWS; h.pos = p; h.nrm = n;
      if (n.z > 0.5) { h.mat = 15; h.uv = vec2((p.x + 10.45) / 1.90, (p.y - 1.75) / 1.60); }
      else { h.mat = 3; }
    }
  }

  // 5. EAST LANDMARK: Gleaming Brass Armillary / Sundial Spire at (+9.5, y, +1.5)
  considerBox(ro, rd, vec3(8.3, 0.0, 0.3), vec3(10.7, 2.35, 2.7), 2, h);
  considerBox(ro, rd, vec3(8.15, 2.35, 0.15), vec3(10.85, 2.55, 2.85), 3, h);
  considerBox(ro, rd, vec3(9.38, 5.1, -0.45), vec3(9.62, 5.38, 1.5), 5, h);
  {
    vec3 n;
    float tc = hitCylinderY(ro, rd, vec2(9.5, 1.5), 2.55, 6.2, 0.28, n);
    if (tc < h.t) { h.t = tc; h.pos = ro + rd * tc; h.nrm = n; h.mat = 5; }
    vec2 sp = hitSphere(ro, rd, vec3(9.5, 6.85, 1.5), 0.72);
    if (sp.x > 0.0005 && sp.x < h.t) {
      h.t = sp.x; h.pos = ro + rd * sp.x; h.nrm = normalize(h.pos - vec3(9.5, 6.85, 1.5)); h.mat = 5;
    }
    float tEW = hitAABB(ro, rd, vec3(8.22, 0.55, 0.65), vec3(8.32, 2.05, 2.35), n);
    if (tEW < h.t) {
      vec3 p = ro + rd * tEW;
      h.t = tEW; h.pos = p; h.nrm = n;
      if (n.x < -0.5) { h.mat = 16; h.uv = vec2((p.z - 0.65) / 1.70, (p.y - 0.55) / 1.50); }
      else { h.mat = 3; }
    }
    float tES = hitAABB(ro, rd, vec3(8.65, 0.55, 2.68), vec3(10.35, 2.05, 2.78), n);
    if (tES < h.t) {
      vec3 p = ro + rd * tES;
      h.t = tES; h.pos = p; h.nrm = n;
      if (n.z > 0.5) { h.mat = 16; h.uv = vec2((p.x - 8.65) / 1.70, (p.y - 0.55) / 1.50); }
      else { h.mat = 3; }
    }
  }

  // 6. NORTH COURTYARD: Cobalt Obelisk (left), HELLO Sign Stand (right), Cedar Tree (far right)
  considerBox(ro, rd, vec3(-4.55, 0.0, -12.25), vec3(-3.05, 0.75, -10.75), 2, h);
  considerBox(ro, rd, vec3(-4.28, 0.75, -11.98), vec3(-3.32, 4.95, -11.02), 6, h);
  considerBox(ro, rd, vec3(-4.08, 4.95, -11.78), vec3(-3.52, 5.55, -11.22), 5, h);

  considerBox(ro, rd, vec3(0.10, 0.0, -11.78), vec3(0.32, 3.15, -11.54), 7, h);
  considerBox(ro, rd, vec3(3.48, 0.0, -11.78), vec3(3.70, 3.15, -11.54), 7, h);
  considerBox(ro, rd, vec3(0.05, 3.05, -11.84), vec3(3.75, 3.26, -11.48), 3, h);
  {
    vec3 n;
    float tH = hitAABB(ro, rd, vec3(0.28, 1.48, -11.74), vec3(3.52, 3.06, -11.56), n);
    if (tH < h.t) {
      vec3 p = ro + rd * tH;
      h.t = tH; h.pos = p; h.nrm = n;
      if (abs(n.z) > 0.5) {
        h.mat = 10;
        float uSign = n.z > 0.5 ? (p.x - 0.28) / 3.24 : (3.52 - p.x) / 3.24;
        h.uv = vec2(uSign, (p.y - 1.48) / 1.58);
      } else { h.mat = 3; }
    }
  }

  considerBox(ro, rd, vec3(5.45, 0.0, -10.75), vec3(6.95, 0.85, -9.25), 2, h);
  {
    vec3 n;
    float tt = hitCylinderY(ro, rd, vec2(6.2, -10.0), 0.85, 2.3, 0.22, n);
    if (tt < h.t) { h.t = tt; h.pos = ro + rd * tt; h.nrm = n; h.mat = 7; }
    vec2 sp1 = hitSphere(ro, rd, vec3(6.2, 3.15, -10.0), 1.25);
    if (sp1.x > 0.0005 && sp1.x < h.t) {
      h.t = sp1.x; h.pos = ro + rd * sp1.x; h.nrm = normalize(h.pos - vec3(6.2, 3.15, -10.0)); h.mat = 8;
    }
    vec2 sp2 = hitSphere(ro, rd, vec3(6.2, 4.35, -10.0), 0.85);
    if (sp2.x > 0.0005 && sp2.x < h.t) {
      h.t = sp2.x; h.pos = ro + rd * sp2.x; h.nrm = normalize(h.pos - vec3(6.2, 4.35, -10.0)); h.mat = 8;
    }
  }

  // 7. SOUTH COURTYARD asymmetric wooden bench + brass lantern post
  considerBox(ro, rd, vec3(3.8, 0.48, 7.6), vec3(5.6, 0.58, 8.2), 7, h);
  considerBox(ro, rd, vec3(3.92, 0.0, 7.68), vec3(4.12, 0.48, 8.12), 3, h);
  considerBox(ro, rd, vec3(5.28, 0.0, 7.68), vec3(5.48, 0.48, 8.12), 3, h);
  {
    vec3 n;
    float tp = hitCylinderY(ro, rd, vec2(5.95, 7.9), 0.0, 2.85, 0.08, n);
    if (tp < h.t) { h.t = tp; h.pos = ro + rd * tp; h.nrm = n; h.mat = 3; }
    vec2 lg = hitSphere(ro, rd, vec3(5.95, 3.02, 7.9), 0.22);
    if (lg.x > 0.0005 && lg.x < h.t) {
      h.t = lg.x; h.pos = ro + rd * lg.x; h.nrm = normalize(h.pos - vec3(5.95, 3.02, 7.9)); h.mat = 5;
    }
  }

  // 8. User-placed persistent chiral F-markers
  if (uMarkerCount > 0) {
    for (int i = 0; i < 8; i++) {
      if (i >= uMarkerCount) break;
      vec3 mp = uMarkerPos[i];
      vec3 mCtr = mp + vec3(0.0, 0.62, 0.0);
      vec2 bs = hitSphere(ro, rd, mCtr, 1.25);
      if (bs.y < 0.0 || bs.x >= h.t) continue;
      vec3 mf = uMarkerFwd[i];
      vec3 mr = uMarkerRight[i];

      vec3 nC;
      float tBase = hitCylinderY(ro, rd, mp.xz, 0.0, 0.14, 0.34, nC);
      if (tBase < h.t) {
        h.t = tBase; h.pos = ro + rd * tBase; h.nrm = nC; h.mat = 5;
      }
      vec3 locO = vec3(dot(ro - mp, mr), ro.y - mp.y, dot(ro - mp, mf));
      vec3 locD = vec3(dot(rd, mr), rd.y, dot(rd, mf));
      vec3 locN;
      float tM = hitAABB(locO, locD, vec3(-0.30, 0.14, -0.06), vec3(0.30, 1.08, 0.06), locN);
      if (tM < h.t) {
        vec3 lp = locO + locD * tM;
        h.t = tM;
        h.pos = ro + rd * tM;
        h.nrm = normalize(mr * locN.x + vec3(0.0, 1.0, 0.0) * locN.y + mf * locN.z);
        if (locN.z < -0.5) {
          h.mat = 17;
          h.uv = vec2((lp.x + 0.30) / 0.60, (lp.y - 0.14) / 0.94);
        } else {
          h.mat = 5;
        }
      }
      float tFin = hitAABB(locO, locD, vec3(0.30, 0.72, -0.05), vec3(0.50, 0.92, 0.05), locN);
      if (tFin < h.t) {
        h.t = tFin;
        h.pos = ro + rd * tFin;
        h.nrm = normalize(mr * locN.x + vec3(0.0, 1.0, 0.0) * locN.y + mf * locN.z);
        h.mat = 6;
      }
    }
  }

  return h;
}

// ── Sky & environment reflection helper ──

vec3 evalSky(vec3 dir) {
  float y = clamp(dir.y, 0.0, 1.0);
  vec3 sky = mix(uSkyHorizon, uSkyZenith, pow(y, 0.52));
  float sunAmt = max(dot(dir, uSunDir), 0.0);
  sky += uSunCol * (pow(sunAmt, 16.0) * 0.28 + smoothstep(0.9975, 0.9994, sunAmt) * 2.2);
  return sky;
}

// ── Physically inspired shading for exterior flat R^3 hits ──

vec3 shadeExterior(Hit h, vec3 rd) {
  vec3 p = h.pos;
  vec3 n = h.nrm;
  vec3 v = -rd;
  vec3 al = vec3(0.75);
  float metal = 0.0;
  float gloss = 0.25;
  float emissive = 0.0;

  if (h.mat == 1) {
    // Courtyard warm travertine flagstones + inlaid Compass Rose at (0, 0, +8.4)
    vec2 relC = p.xz - vec2(0.0, 8.4);
    float dC = length(relC);
    if (dC < 1.72) {
      vec2 cuv = vec2((relC.x + 1.72) / 3.44, (1.72 - relC.y) / 3.44);
      al = sampleAtlas(2, 1, cuv);
      gloss = 0.32;
    } else {
      vec2 tile = p.xz * 0.72;
      vec2 id = floor(tile);
      vec2 f = fract(tile);
      float grout = smoothstep(0.0, 0.032, f.x) * smoothstep(1.0, 0.968, f.x)
                  * smoothstep(0.0, 0.032, f.y) * smoothstep(1.0, 0.968, f.y);
      float tone = 0.88 + 0.22 * h21(id);
      float grain = 0.92 + 0.16 * n2(p.xz * 3.8);
      // Subtle inlaid dark border runner guiding from South courtyard into the pavilion
      float runner = (abs(p.x) < 1.62 && abs(p.z) < 14.5) ? 1.0 : 0.0;
      float edgeBand = smoothstep(1.38, 1.44, abs(p.x)) * (1.0 - smoothstep(1.56, 1.62, abs(p.x))) * runner;
      vec3 baseStone = mix(vec3(0.54, 0.48, 0.39), vec3(0.62, 0.55, 0.45), runner * 0.55);
      al = mix(baseStone * tone * grain, vec3(0.28, 0.23, 0.18), edgeBand * 0.72);
      al *= mix(0.50, 1.0, grout);
      // In naked-sphere mode, anchor each floating mouth above the paving with an inlaid bronze ring + soft shadow
      if (uPavilionWalls < 0.5) {
        float dMA = length(p.xz - uMouthA.xz);
        float dMB = length(p.xz - uMouthB.xz);
        float dM = min(dMA, dMB);
        float ring = exp(-pow((dM - uROut) / 0.045, 2.0));
        float softSh = 1.0 - 0.24 * exp(-pow(dM / (uROut * 0.92), 2.2));
        al *= softSh;
        al = mix(al, vec3(0.68, 0.49, 0.22), ring * 0.85);
        metal = max(metal, ring * 0.75);
        gloss = max(gloss, ring * 0.65);
      }
      gloss = max(gloss, 0.20);
    }
  } else if (h.mat == 2) {
    // Dressed ashlar limestone masonry
    float hc = abs(n.x) > 0.5 ? p.z : p.x;
    float row = floor(p.y * 2.1);
    float col = floor(hc * 1.05 + mod(row, 2.0) * 0.5);
    vec2 mf = fract(vec2(hc * 1.05 + mod(row, 2.0) * 0.5, p.y * 2.1));
    float mortar = smoothstep(0.0, 0.038, mf.x) * smoothstep(1.0, 0.962, mf.x)
                 * smoothstep(0.0, 0.058, mf.y) * smoothstep(1.0, 0.942, mf.y);
    float tone = 0.86 + 0.24 * h21(vec2(col, row));
    float tex = 0.88 + 0.24 * n2(vec2(hc, p.y) * 4.5);
    al = vec3(0.65, 0.58, 0.47) * tone * tex * mix(0.56, 1.0, mortar);
    gloss = 0.16;
  } else if (h.mat == 3) {
    // Patinated architectural bronze
    al = vec3(0.26, 0.21, 0.16);
    metal = 0.85;
    gloss = 0.62;
  } else if (h.mat == 4) {
    // Warm Tuscan terracotta brickwork (West Clock Tower)
    float hc = abs(n.x) > 0.5 ? p.z : p.x;
    float row = floor(p.y * 3.8);
    float col = floor(hc * 1.9 + mod(row, 2.0) * 0.5);
    vec2 mf = fract(vec2(hc * 1.9 + mod(row, 2.0) * 0.5, p.y * 3.8));
    float mortar = smoothstep(0.0, 0.05, mf.x) * smoothstep(1.0, 0.95, mf.x)
                 * smoothstep(0.0, 0.07, mf.y) * smoothstep(1.0, 0.93, mf.y);
    float tone = 0.86 + 0.26 * h21(vec2(col, row));
    al = vec3(0.64, 0.27, 0.18) * tone * mix(0.68, 1.0, mortar);
    gloss = 0.14;
  } else if (h.mat == 5) {
    // Polished warm brass / gold metal (reflects sky & courtyard in its own color!)
    al = vec3(0.86, 0.64, 0.24);
    metal = 0.96;
    gloss = 0.84;
  } else if (h.mat == 6) {
    // Kiln-fired glazed cobalt ceramic obelisk (clearcoat gloss!)
    float glazeVar = 0.90 + 0.22 * n2(vec2(p.x + p.z, p.y) * 2.8);
    al = vec3(0.08, 0.24, 0.58) * glazeVar;
    gloss = 0.92;
  } else if (h.mat == 7) {
    // Warm walnut / oak wood grain following vertical or horizontal plank direction
    vec2 wp = abs(n.y) > 0.5 ? vec2(p.x * 1.5, p.z * 16.0) : vec2(p.y * 1.6, (p.x + p.z) * 14.0);
    float ring = fract(n2(wp * 0.7) * 2.8 + wp.y * 0.35);
    float late = smoothstep(0.45, 0.90, ring) * (1.0 - smoothstep(0.90, 1.0, ring));
    al = vec3(0.36, 0.21, 0.11) * (1.0 - 0.36 * late);
    gloss = 0.36;
  } else if (h.mat == 8) {
    // Deep botanical cedar canopy
    float leaf = 0.76 + 0.44 * n2(p.xz * 5.2 + p.y * 4.1);
    al = vec3(0.11, 0.28, 0.14) * leaf;
    gloss = 0.12;
  } else if (h.mat == 10) {
    al = sampleAtlas(0, 0, h.uv); gloss = 0.42;
  } else if (h.mat == 11) {
    al = sampleAtlas(1, 0, h.uv); gloss = 0.28;
  } else if (h.mat == 12) {
    al = sampleAtlas(2, 0, h.uv); gloss = 0.28;
  } else if (h.mat == 13 || h.mat == 14) {
    al = sampleAtlas(3, 0, h.uv); gloss = 0.48;
  } else if (h.mat == 15) {
    al = sampleAtlas(0, 1, h.uv); gloss = 0.26;
  } else if (h.mat == 16) {
    al = sampleAtlas(1, 1, h.uv); gloss = 0.55;
  } else if (h.mat == 17) {
    al = sampleAtlas(3, 1, h.uv); gloss = 0.48; emissive = 0.12;
  }

  // Analytic shadow ray toward the sun (lightweight 8-primitive check, skipped at Draft quality)
  float sunVis = 1.0;
  float ndl = max(dot(n, uSunDir), 0.0);
  if (ndl > 0.001 && uQuality >= 0.5) {
    sunVis = traceSunShadow(p + n * 0.015, uSunDir);
  }

  // Warm ambient hemisphere + sky reflection
  vec3 rv = reflect(-v, n);
  vec3 envR = evalSky(rv);
  float cv = max(dot(n, v), 0.0);
  vec3 H = normalize(uSunDir + v);
  float specPow = mix(14.0, 180.0, gloss * gloss);
  float spe = pow(max(dot(n, H), 0.0), specPow) * ndl * sunVis;

  // Ground-bounce & sky ambient
  vec3 amb = mix(uAmbientCol * 0.62, uAmbientCol * 1.18, n.y * 0.5 + 0.5);
  // Subtle contact darkening near floor corners
  float floorAO = (h.mat != 1) ? smoothstep(0.0, 0.55, p.y) : 1.0;
  amb *= mix(0.68, 1.0, floorAO);

  // Subtle warm spill light from the pavilion portals onto nearby alcove surfaces
  vec3 spill = vec3(0.0);
  float dA = length(p - (uMouthA + vec3(0.0, 0.2, 1.6)));
  float dB = length(p - (uMouthB + vec3(0.0, 0.2, -1.6)));
  float spAtt = (1.0 / (1.0 + dA * dA * 0.22) + 1.0 / (1.0 + dB * dB * 0.22)) * uSconceGain * 0.35;
  spill = vec3(1.0, 0.68, 0.36) * spAtt;

  vec3 difLight = uSunCol * ndl * sunVis + amb + spill;
  vec3 die = al * difLight + uSunCol * spe * (0.14 + 0.65 * gloss) + envR * gloss * 0.35 * pow(1.0 - cv, 4.0);
  vec3 Fmet = al + (1.0 - al) * pow(1.0 - cv, 5.0) * 0.75;
  vec3 met = al * difLight * 0.28 + Fmet * (envR * (0.75 + 0.85 * gloss) + uSunCol * spe * 1.9);
  vec3 col = mix(die, met, metal) + al * emissive;

  // Mild aerial perspective over the courtyard
  float dist = length(p - uCamPos);
  float fog = 1.0 - exp(-max(0.0, dist - 14.0) * 0.012);
  col = mix(col, uSkyHorizon * 0.75, clamp(fog, 0.0, 0.35));
  return col;
}

// ── Physically grounded shading for the curved throat chamber interior ──
// hitType: 1 = floor (u.y = -ap), 2 = ceiling (u.y = +ap), 3 = side walls (|u.x| = ap)

vec3 shadeThroatWall(float ell, vec3 u, float vEll, vec3 vPerp, int hitType) {
  vec2 prof = evalProfile(ell);
  float rNow = prof.x;

  // Exact intrinsic surface normal in local throat basis (nEll = 0, nPerp tangent to S^2)
  vec3 nBase;
  if (hitType == 1) nBase = vec3(0.0, 1.0, 0.0);
  else if (hitType == 2) nBase = vec3(0.0, -1.0, 0.0);
  else nBase = vec3(-sign(u.x), 0.0, 0.0);
  vec3 nPerp = normalize(nBase - u * dot(nBase, u));

  // View vector pointing from wall back along incoming geodesic ray
  float viewEll = -vEll;
  vec3 viewPerp = -vPerp;
  float cv = max(dot(nPerp, viewPerp), 0.0);

  // Physical transverse arc-length coordinate sTrans = r(ell) * angle:
  // As the throat constricts (rNow shrinks), fewer stone blocks fit across the wall!
  float transAng = hitType == 3 ? asin(clamp(u.y, -0.99, 0.99)) : asin(clamp(u.x, -0.99, 0.99));
  float sTrans = rNow * transAng;
  float sLong = ell;

  // Circumferential bronze distance ribs every 0.80m of proper ell + gilded waist ring at ell = 0!
  float ribDist = abs(fract(ell / 0.80 + 0.5) - 0.5) * 0.80;
  float waistBand = 1.0 - smoothstep(0.045, 0.095, abs(ell));
  float bronzeRib = 1.0 - smoothstep(0.032, 0.058, ribDist);

  // Corner pilasters where walls meet floor/ceiling
  float cornerEdge = smoothstep(uAperture - 0.06, uAperture - 0.01, max(abs(u.x), abs(u.y)));

  vec3 al;
  float metal = 0.0;
  float gloss = 0.22;

  if (hitType == 1) {
    // Chamber floor: rich travertine slabs + central inlaid bronze guide strip
    float row = floor(sLong * 1.8);
    float col = floor(sTrans * 2.2 + mod(row, 2.0) * 0.5);
    vec2 mf = fract(vec2(sTrans * 2.2 + mod(row, 2.0) * 0.5, sLong * 1.8));
    float grout = smoothstep(0.0, 0.045, mf.x) * smoothstep(1.0, 0.955, mf.x)
                * smoothstep(0.0, 0.045, mf.y) * smoothstep(1.0, 0.955, mf.y);
    float tone = 0.84 + 0.28 * h21(vec2(col, row));
    al = vec3(0.42, 0.36, 0.29) * tone * mix(0.42, 1.0, grout);
    float runner = 1.0 - smoothstep(0.028, 0.055, abs(u.x));
    al = mix(al, vec3(0.76, 0.54, 0.20), runner * 0.9);
    metal = max(metal, runner * 0.88);
    gloss = mix(0.24, 0.78, runner);
  } else if (hitType == 2) {
    // Vaulted coffered stone ceiling
    vec2 cg = abs(fract(vec2(sTrans * 1.5, sLong * 1.25) + 0.5) - 0.5);
    float coffer = smoothstep(0.06, 0.14, min(cg.x, cg.y));
    float grain = 0.88 + 0.24 * n2(vec2(sTrans, sLong) * 3.5);
    al = mix(vec3(0.32, 0.27, 0.22), vec3(0.50, 0.43, 0.35), coffer) * grain;
    gloss = 0.18;
  } else {
    // Curved limestone side walls (physical stone courses visibly count the shrinking circumference!)
    float row = floor(sTrans * 2.8);
    float col = floor(sLong * 1.45 + mod(row, 2.0) * 0.5);
    vec2 mf = fract(vec2(sLong * 1.45 + mod(row, 2.0) * 0.5, sTrans * 2.8));
    float mortar = smoothstep(0.0, 0.04, mf.x) * smoothstep(1.0, 0.96, mf.x)
                 * smoothstep(0.0, 0.06, mf.y) * smoothstep(1.0, 0.94, mf.y);
    float tone = 0.82 + 0.32 * h21(vec2(col, row));
    float stone = 0.88 + 0.24 * n2(vec2(sLong, sTrans) * 4.0);
    float wain = 1.0 - smoothstep(-0.22, -0.14, u.y);
    vec3 tint = u.x < 0.0 ? vec3(0.18, 0.28, 0.44) : vec3(0.52, 0.24, 0.16);
    vec3 raw = vec3(0.56, 0.49, 0.40) * tone * stone;
    al = mix(raw, mix(raw, tint, 0.62), wain * 0.9) * mix(0.48, 1.0, mortar);
    gloss = 0.18;
  }

  // Apply circumferential dark-bronze ribs & gleaming gilded waist ring (ell = 0)
  if (bronzeRib > 0.01) {
    al = mix(al, vec3(0.38, 0.27, 0.14), bronzeRib * 0.90);
    metal = max(metal, bronzeRib * 0.88);
    gloss = max(gloss, bronzeRib * 0.74);
  }
  if (waistBand > 0.01) {
    al = mix(al, vec3(0.95, 0.72, 0.24), waistBand * 0.96);
    metal = max(metal, waistBand * 0.95);
    gloss = max(gloss, waistBand * 0.90);
  }
  al *= mix(1.0, 0.62, cornerEdge * 0.65);

  float dSouth = (ell + uHalfL);
  float dNorth = (uHalfL - ell);
  float portalDay = (exp(-dSouth * 0.65) + exp(-dNorth * 0.65)) * 0.62;
  vec3 dayCol = mix(uSkyHorizon, uSunCol, 0.45) * portalDay;

  float sconcePulse = 0.58 + 0.42 * exp(-pow(abs(ell) / max(0.65, uHalfL * 0.35), 2.0));
  float ribWarm = 0.40 + 0.60 * exp(-ribDist * 4.8);
  vec3 sconceCol = vec3(1.0, 0.60, 0.24) * uSconceGain * (0.36 * sconcePulse + 0.28 * ribWarm);

  // Soft directional highlight from the throat axis toward the wall normal
  float axisLit = 0.52 + 0.48 * cv;
  vec3 totalLight = dayCol * (0.65 + 0.35 * cv) + sconceCol * axisLit + uAmbientCol * 0.22;

  // Subtle specular highlight on bronze ribs & gilded waist ring
  float spec = pow(cv, mix(18.0, 96.0, gloss)) * (0.35 + 0.85 * waistBand + 0.45 * bronzeRib);
  vec3 envRefl = mix(vec3(0.45, 0.30, 0.16) * uSconceGain, uSkyHorizon * 0.85, clamp(portalDay, 0.0, 1.0));

  vec3 die = al * totalLight + vec3(1.0, 0.82, 0.56) * spec * gloss * 0.55;
  vec3 Fmet = al + (1.0 - al) * pow(1.0 - cv, 5.0) * 0.75;
  vec3 met = al * totalLight * 0.32 + Fmet * (envRefl * (0.8 + gloss) + vec3(1.0, 0.84, 0.55) * spec * 1.4);
  return mix(die, met, metal) + vec3(0.95, 0.66, 0.24) * waistBand * 0.14 * uSconceGain;
}

// ── Exact 2D planar conserved-angular-momentum geodesic integrator inside the throat ──
// Because ds^2 = d(ell)^2 + r(ell)^2 dOmega^2 is spherically symmetric, EVERY geodesic
// stays in the fixed 2D plane spanned by e1 = u0 and e2 = normalize(vPerp0) with EXACT
// conserved angular momentum b = r(ell0) * |vPerp0|!
//   u(phi)     = cos(phi)*e1 + sin(phi)*e2   (exact |u| = 1, zero drift!)
//   d(ell)/ds  = vEll
//   d(vEll)/ds = r'(ell) * b^2 / r(ell)^3
//   d(phi)/ds  = b / r(ell)^2
// Returns 1 if it hit a chamber wall (wallCol written), 2 if exited into exterior (outRo, outRd).

int integrateThroat(
  float ell0, vec3 u0, float vEll0, vec3 vPerp0,
  out vec3 wallCol, out vec3 outRo, out vec3 outRd
) {
  wallCol = vec3(0.0);
  outRo = vec3(0.0);
  outRd = vec3(0.0, 0.0, -1.0);

  float r0 = evalProfile(ell0).x;
  float vpMag = length(vPerp0);
  float b = r0 * vpMag;
  float b2 = b * b;
  vec3 e1 = u0;
  vec3 e2 = vpMag > 1e-6 ? (vPerp0 / vpMag) : vec3(0.0);

  float ell = ell0;
  float vEll = vEll0;
  float phi = 0.0;
  vec3 uCur = u0;

  int maxSteps = uQuality < 0.5 ? 44 : (uQuality < 1.5 ? 64 : 84);
  float stepFrac = uQuality < 0.5 ? 0.32 : (uQuality < 1.5 ? 0.23 : 0.17);
  float ap = uAperture;

  for (int i = 0; i < 84; i++) {
    if (i >= maxSteps) break;
    vec2 p0 = evalProfile(ell);
    float rNow = p0.x;
    float h = clamp(rNow * stepFrac, 0.022, 0.32);

    // 2nd-order midpoint/leapfrog step in (ell, vEll, phi) with exact conserved b
    float invR0 = 1.0 / rNow;
    float a0 = p0.y * b2 * invR0 * invR0 * invR0;
    float ellMid = ell + 0.5 * h * vEll + 0.125 * h * h * a0;
    vec2 pMid = evalProfile(ellMid);
    float invRMid = 1.0 / pMid.x;
    float invR2Mid = invRMid * invRMid;
    float aMid = pMid.y * b2 * invR2Mid * invRMid;

    float nxtEll = ell + h * (vEll + 0.5 * h * a0);
    float nxtVEll = vEll + h * aMid;
    float nxtPhi = phi + h * b * invR2Mid;
    vec3 uNxt = cos(nxtPhi) * e1 + sin(nxtPhi) * e2;

    if (uPavilionWalls > 0.5) {
      float fNxt = max(abs(uNxt.x), abs(uNxt.y)) - ap;
      if (fNxt > 0.0) {
        float fCur = max(abs(uCur.x), abs(uCur.y)) - ap;
        float frac = clamp(-fCur / max(fNxt - fCur, 1e-6), 0.0, 1.0);
        float hEll = mix(ell, nxtEll, frac);
        float hPhi = mix(phi, nxtPhi, frac);
        float hVEll = mix(vEll, nxtVEll, frac);
        vec3 hU = normalize(cos(hPhi) * e1 + sin(hPhi) * e2);
        vec3 hT = -sin(hPhi) * e1 + cos(hPhi) * e2;
        float hR = evalProfile(hEll).x;
        vec3 hVP = hT * (b / hR);
        float invL = inversesqrt(max(1e-12, hVEll * hVEll + dot(hVP, hVP)));
        int hitType = 3;
        if (abs(hU.y) >= abs(hU.x)) hitType = hU.y < 0.0 ? 1 : 2;
        wallCol = shadeThroatWall(hEll, hU, hVEll * invL, hVP * invL, hitType);
        return 1;
      }
    }

    if (nxtEll <= -uHalfL || nxtEll >= uHalfL) {
      bool toA = nxtEll <= -uHalfL;
      float bnd = toA ? -uHalfL : uHalfL;
      float frac = clamp((bnd - ell) / (nxtEll - ell + 1e-8), 0.0, 1.0);
      float exPhi = mix(phi, nxtPhi, frac);
      float exVEll = mix(vEll, nxtVEll, frac);
      vec3 exU = normalize(cos(exPhi) * e1 + sin(exPhi) * e2);
      vec3 exT = -sin(exPhi) * e1 + cos(exPhi) * e2;
      vec3 exVP = exT * (b / uROut);
      float invL = inversesqrt(max(1e-12, exVEll * exVEll + dot(exVP, exVP)));
      exVEll *= invL;
      exVP *= invL;
      if (toA) {
        outRo = uMouthA + exU * (uROut + 0.004);
        outRd = normalize(-exVEll * exU + exVP);
      } else {
        vec3 nB = uGluing * exU;
        outRo = uMouthB + nB * (uROut + 0.004);
        outRd = normalize(exVEll * nB + uGluing * exVP);
      }
      return 2;
    }

    ell = nxtEll;
    vEll = nxtVEll;
    phi = nxtPhi;
    uCur = uNxt;
  }

  wallCol = vec3(0.08, 0.06, 0.05) * uSconceGain;
  return 1;
}

// Filmic tone-mapping + sRGB gamma
vec3 toneMap(vec3 c) {
  c = max(c * uExposure, vec3(0.0));
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 screen = vec2(ndc.x * aspect, ndc.y) * uTanHalfFov;

  vec3 finalColor = vec3(0.0);
  bool needExteriorShade = false;
  Hit extHit;
  vec3 extRo = uCamPos;
  vec3 extRd = normalize(uCamFwd + uCamRight * screen.x + uCamUp * screen.y);

  bool enterThroat = uInThroat > 0.5;
  float tEll = uCamEll;
  vec3 tU = uCamU;
  float tVEll = 0.0;
  vec3 tVPerp = vec3(0.0);
  float entryImpactB = -1.0;

  if (enterThroat) {
    float vEll = uThFwdEll + uThRightEll * screen.x + uThUpEll * screen.y;
    vec3 vPerp = uThFwdPerp + uThRightPerp * screen.x + uThUpPerp * screen.y;
    vPerp -= uCamU * dot(vPerp, uCamU);
    float invL = inversesqrt(max(1e-12, vEll * vEll + dot(vPerp, vPerp)));
    tVEll = vEll * invL;
    tVPerp = vPerp * invL;
  } else {
    // Stage 1: Exterior flat R^3 ray vs Mouth A / Mouth B spheres
    extHit = traceExterior(extRo, extRd);
    vec2 sA = hitSphere(extRo, extRd, uMouthA, uROut);
    vec2 sB = hitSphere(extRo, extRd, uMouthB, uROut);
    float tA = sA.x > 0.0005 ? sA.x : INF;
    float tB = sB.x > 0.0005 ? sB.x : INF;
    float tMouth = min(tA, tB);

    if (tMouth < extHit.t) {
      bool hitA = tA <= tB;
      vec3 mp = extRo + extRd * tMouth;
      if (hitA) {
        tU = normalize(mp - uMouthA);
        float rad = dot(extRd, tU);
        tEll = -uHalfL + 0.001;
        tVEll = -rad;
        tVPerp = extRd - rad * tU;
      } else {
        vec3 nB = normalize(mp - uMouthB);
        float rad = dot(extRd, nB);
        tEll = uHalfL - 0.001;
        tU = uGluing * nB;
        tVEll = rad;
        tVPerp = uGluing * (extRd - rad * nB);
      }
      float invL = inversesqrt(max(1e-12, tVEll * tVEll + dot(tVPerp, tVPerp)));
      tVEll *= invL;
      tVPerp *= invL;
      // Conserved angular momentum b = rOut * |vPerp| (exact optical boundary: b < rMin transmits, b > rMin deflects!)
      entryImpactB = uROut * length(tVPerp);
      enterThroat = true;
    } else {
      needExteriorShade = true;
    }
  }

  // Stage 2: Curved throat geodesic transit (only rays entering/inside the chamber!)
  if (enterThroat) {
    vec3 wCol, nextRo, nextRd;
    int res = integrateThroat(tEll, tU, tVEll, tVPerp, wCol, nextRo, nextRd);
    if (res == 1) {
      finalColor = wCol;
    } else {
      // Stage 3: Ray emerged cleanly into flat R^3 on the far side!
      extRo = nextRo;
      extRd = nextRd;
      extHit = traceExterior(extRo, extRd);
      needExteriorShade = true;
    }
  }

  // Single shading site for exterior hits (zero duplicate shader IR!)
  if (needExteriorShade) {
    if (extHit.t < INF) {
      finalColor = shadeExterior(extHit, extRd);
    } else if (extRo.y < 0.001) {
      float rings = 0.86 + 0.14 * sin(length(extRo.xz) * 7.0);
      finalColor = vec3(0.32, 0.28, 0.23) * rings * (0.65 + 0.35 * max(extRd.y, 0.0));
    } else {
      finalColor = evalSky(extRd);
    }
  }

  // Optional optical-understanding overlay: exact photon-sphere hairline at b = rMin
  // (separating far-side transmitted rays inside from boomerang Einstein-ring rays outside)
  // plus subtle outer mouth rim at b = rOut!
  if (uShowCritRing > 0.5 && entryImpactB >= 0.0) {
    float critW = max(0.012, uROut * 0.011);
    float critLine = exp(-pow((entryImpactB - uRMin) / critW, 2.0));
    float rimLine = exp(-pow((uROut - entryImpactB) / (uROut * 0.012), 2.0));
    if (entryImpactB > uRMin) {
      // Ultra-subtle warm tint on the boomerang (deflected) annulus so the two optical zones pop cleanly
      finalColor = mix(finalColor, finalColor * vec3(1.06, 0.98, 0.88) + vec3(0.04, 0.025, 0.005), 0.35);
    }
    finalColor = mix(finalColor, vec3(1.45, 1.05, 0.28), clamp(critLine * 0.92, 0.0, 1.0));
    finalColor = mix(finalColor, vec3(0.82, 0.92, 1.15), clamp(rimLine * 0.55, 0.0, 1.0));
  }

  gl_FragColor = vec4(toneMap(finalColor), 1.0);
}
`;

export function createGeodesicUniforms(atlas: THREE.Texture) {
  const mkPos = Array.from({ length: 8 }, () => new THREE.Vector3());
  const mkFwd = Array.from({ length: 8 }, () => new THREE.Vector3(0, 0, -1));
  const mkRight = Array.from({ length: 8 }, () => new THREE.Vector3(1, 0, 0));

  return {
    uResolution: { value: new THREE.Vector2(1280, 800) },
    uTanHalfFov: { value: Math.tan((56 * Math.PI) / 360) },
    uTime: { value: 0 },

    uInThroat: { value: 0 },
    uCamPos: { value: new THREE.Vector3(0, 1.56, 9.6) },
    uCamRight: { value: new THREE.Vector3(1, 0, 0) },
    uCamUp: { value: new THREE.Vector3(0, 1, 0) },
    uCamFwd: { value: new THREE.Vector3(0, 0, -1) },

    uCamEll: { value: 0 },
    uCamU: { value: new THREE.Vector3(0, 0, 1) },
    uThRightEll: { value: 0 },
    uThRightPerp: { value: new THREE.Vector3(1, 0, 0) },
    uThUpEll: { value: 0 },
    uThUpPerp: { value: new THREE.Vector3(0, 1, 0) },
    uThFwdEll: { value: 1 },
    uThFwdPerp: { value: new THREE.Vector3(0, 0, 0) },

    uMouthA: { value: new THREE.Vector3(0, 1.56, 2.85) },
    uMouthB: { value: new THREE.Vector3(0, 1.56, -2.85) },
    uROut: { value: 2.6 },
    uRMin: { value: 0.55 },
    uHalfL: { value: 4.1 },
    uPolyABC: { value: new THREE.Vector3(1.5375, 1.025, -0.5125) },
    uGluing: { value: new THREE.Vector3(-1, 1, -1) },
    uPavilionWalls: { value: 1.0 },
    uAperture: { value: 0.6 },
    uShowCritRing: { value: 0.0 },
    uQuality: { value: 2.0 },

    uSunDir: { value: new THREE.Vector3(0.46, 0.76, 0.46).normalize() },
    uSunCol: { value: new THREE.Vector3(1.35, 1.24, 1.06) },
    uSkyZenith: { value: new THREE.Vector3(0.22, 0.45, 0.8) },
    uSkyHorizon: { value: new THREE.Vector3(0.78, 0.85, 0.92) },
    uAmbientCol: { value: new THREE.Vector3(0.34, 0.39, 0.46) },
    uSconceGain: { value: 1.05 },
    uExposure: { value: 1.08 },

    uAtlas: { value: atlas },

    uMarkerCount: { value: 0 },
    uMarkerPos: { value: mkPos },
    uMarkerFwd: { value: mkFwd },
    uMarkerRight: { value: mkRight },
  };
}
