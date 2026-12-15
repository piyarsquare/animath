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

#if !defined(MODE_ARBORETUM) && !defined(MODE_THROAT) && !defined(MODE_BAG) && !defined(MODE_SCREW) && !defined(MODE_QUARTER_TURN) && !defined(MODE_COURTYARD)
#define MODE_ALL 1
#endif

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

// Multi-anomaly mode:
//   0 = Wormhole throat (2 mouths), 1 = RP^3 Antipodal Sphere (1 mouth),
//   2 = Bigger-Inside Bubble (Wheeler Bag of Gold, 1 mouth),
//   3 = 2-Sheet Branched Pillar, 4 = Cosmic-String Cone Pillar,
//   5 = Branched Ring ("Through the Hoop"), 6 = Screw Dislocation (Multi-Story Cloister),
//   7 = Scale-Shift Portal (Sim(3) doorways), 8 = Flat Mirror Doorway (Zero-Lensing thin-shell),
//   9 = Non-Abelian Twin Hoops (S_3 3-sheet cover), 10 = Hyperbolic Saddle Pillar (360°+E),
//  11 = Quarter-Turn Wall-Walk Doorway (90° roll, Order-4 Escher Atrium),
//  12 = Portal Arboretum (4-Specimen Multi-Surgery Courtyard!)
uniform float uAnomalyKind;
uniform float uThroatMode;      // When uInThroat > 0.5: 0 = wormhole/rp3, 1 = bag (needed for Arboretum!)

// Smooth C^2 wormhole / RP^3 throat parameters (exact match with math/throatMetric.ts)
uniform vec3 uMouthA;           // (0, 1.56, +2.85) or (0, 1.56, 0) for single-mouth anomalies
uniform vec3 uMouthB;           // (0, 1.56, -2.85) or (0, 1.56, 0) for RP^3
uniform float uROut;            // 1.50 (naked) or 2.60 (stone room)
uniform float uRMin;            // adjustable waist radius (or rNeck for Bag of Gold)
uniform float uHalfL;           // L
uniform vec3 uPolyABC;          // (a, b, c)
uniform vec3 uGluing;           // (-1, 1, -1) non-orientable, (+1, 1, -1) orientable, (-1, -1, -1) RP^3
uniform float uPavilionWalls;   // 1.0 = architectural stone chamber, 0.0 = naked mouths
uniform float uAperture;        // 0.60
uniform float uShowCritRing;    // 1.0 = gold hairline at photon sphere b = rMin (or b = rNeck for Bag)
uniform float uQuality;         // 0..3

// Bigger-Inside Bag of Gold profile parameters (exact match with math/bagAnomaly.ts)
uniform vec4 uBagParams;        // (bellyR, rNeck, ell1, lCap)
uniform vec4 uBagParams2;       // (ell2, lOut, lTotal, dR)

// Branched / Cosmic-String / Saddle Pillar & Screw Dislocation parameters
uniform float uPillarCore;      // central carved marble column radius (0.58 m)
uniform float uDeficitRad;      // cosmic-string cone deficit angle OR saddle-pillar excess angle in radians
uniform float uCamSheet;        // camera current sheet (0.0, 1.0, or 2.0)
uniform float uScrewH;          // screw dislocation Burgers-vector story height H (3.80 m)

// Branched Ring / Twin Hoops & Flat Freestanding Doorway parameters
uniform vec3 uRingParams;       // (radius, rimWidth, centerY)
uniform vec3 uDoorA;            // (zA, halfWA, heightA)
uniform vec3 uDoorB;            // (zB, halfWB, heightB)
uniform float uDoorScale;       // similarity scale lambda = size(A)/size(B) (2.0 for scale-portal, 1.0 for flat-mirror)
uniform float uDoorMirror;      // -1.0 for non-orientable flat-mirror, +1.0 for orientable / scale-portal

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

// Up to 8 user-placed persistent chiral F-markers (filtered by sheet, scaled, and wall-aligned!)
uniform int uMarkerCount;
uniform vec3 uMarkerPos[8];
uniform vec3 uMarkerFwd[8];
uniform vec3 uMarkerRight[8];
uniform vec3 uMarkerUp[8];
uniform float uMarkerSheet[8];
uniform float uMarkerScale[8];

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

// ── Exact 3-piece Wheeler Bag of Gold radial profile r(ell) and r'(ell) ──

vec2 evalBagProfile(float ell) {
  float bellyR = uBagParams.x;
  float rNeck  = uBagParams.y;
  float ell1   = uBagParams.z;
  float lCap   = uBagParams.w;
  float ell2   = uBagParams2.x;
  float lOut   = uBagParams2.y;
  float lTotal = uBagParams2.z;
  float dR     = uBagParams2.w;

  float l = clamp(ell, 0.0, lTotal);
  if (l <= ell1) {
    float th = l / bellyR;
    return vec2(bellyR * sin(th), cos(th));
  }
  if (l <= ell2) {
    float t = (l - ell1) / lCap;
    float ang = 3.14159265 * t;
    float halfSpan = 0.5 * (bellyR - rNeck);
    float mid = 0.5 * (bellyR + rNeck);
    return vec2(
      mid + halfSpan * cos(ang),
      -halfSpan * (3.14159265 / lCap) * sin(ang)
    );
  }
  float s = (l - ell2) / lOut;
  float s2 = s * s;
  float r = rNeck + dR * s2 * (0.75 + s2 * (0.5 - 0.25 * s2));
  float dr = 0.5 * s * (1.5 + s2 * (2.0 - 1.5 * s2));
  return vec2(r, dr);
}

// ── Pillar rotation & vertical radial half-plane intersection ──

vec3 rotYTheta(vec3 v, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
}

float rayHitHalfPlane(vec3 ro, vec3 rd, float planeTheta, float rCore) {
  vec2 d = vec2(sin(planeTheta), cos(planeTheta));
  vec2 n = vec2(d.y, -d.x);
  float denom = dot(rd.xz, n);
  if (abs(denom) < 1e-7) return INF;
  float t = -dot(ro.xz, n) / denom;
  if (t <= 0.0005) return INF;
  vec2 h = ro.xz + rd.xz * t;
  return dot(h, d) > rCore ? t : INF;
}

float rayHitRingDiskAt(vec3 ro, vec3 rd, vec3 center, float rad) {
  if (abs(rd.z) < 1e-7) return INF;
  float t = (center.z - ro.z) / rd.z;
  if (t <= 0.0005) return INF;
  vec2 d = (ro.xy + rd.xy * t) - center.xy;
  return dot(d, d) < rad * rad ? t : INF;
}

float rayHitRectPortalAtX(vec3 ro, vec3 rd, vec3 door, float cx) {
  if (abs(rd.z) < 1e-7) return INF;
  float t = (door.x - ro.z) / rd.z;
  if (t <= 0.0005) return INF;
  vec3 p = ro + rd * t;
  return (abs(p.x - cx) < door.y && p.y > 0.001 && p.y < door.z) ? t : INF;
}

// Quarter-Turn 90° Z-axis roll: sgn > 0 gives (-y, +x, z); sgn < 0 gives (+y, -x, z)
vec3 rollZ90(vec3 v, float sgn) {
  return sgn > 0.0 ? vec3(-v.y, v.x, v.z) : vec3(v.y, -v.x, v.z);
}

bool inQuarterTurnAperture(vec2 xy) {
  float H = 5.0;
  float hw = 1.56;
  float ds = 3.12;
  if (abs(xy.x) < hw && xy.y > -H + 0.01 && xy.y < -H + ds) return true;
  if (abs(xy.y) < hw && xy.x <  H - 0.01 && xy.x >  H - ds) return true;
  if (abs(xy.x) < hw && xy.y <  H - 0.01 && xy.y >  H - ds) return true;
  if (abs(xy.y) < hw && xy.x > -H + 0.01 && xy.x < -H + ds) return true;
  return false;
}

// ── Atlas tile lookup (4x4 grid: col 0..3, row 0 = top strip .. row 3 = bottom strip) ──

vec3 sampleAtlas(int col, int row, vec2 uv) {
  vec2 cUv = clamp(uv, vec2(0.008), vec2(0.992));
  float u = (float(col) + cUv.x) * 0.25;
  float v = (3.0 - float(row) + cUv.y) * 0.25;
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

// Helper: render a hovering bronze/silver hoop centered at ctr in plane z = ctr.z
void considerHoop(vec3 ro, vec3 rd, vec3 ctr, float rIn, float rimW, int matRim, int matBezel, inout Hit h) {
  float rOutR = rIn + rimW;
  vec2 bs = hitSphere(ro, rd, ctr, rOutR + 0.14);
  if (bs.y < 0.0 || bs.x >= h.t) return;
  float hz = 0.075;
  if (abs(rd.z) > 1e-6) {
    for (int s = 0; s < 2; s++) {
      float zp = ctr.z + (s == 0 ? hz : -hz);
      float tf = (zp - ro.z) / rd.z;
      if (tf > 0.0005 && tf < h.t) {
        vec3 p = ro + rd * tf;
        float rr = length(p.xy - ctr.xy);
        if (rr >= rIn && rr <= rOutR) {
          h.t = tf; h.pos = p; h.nrm = vec3(0.0, 0.0, s == 0 ? 1.0 : -1.0);
          h.mat = rr < rIn + 0.028 ? matBezel : matRim;
        }
      }
    }
  }
  vec2 oc = ro.xy - ctr.xy;
  float a = dot(rd.xy, rd.xy);
  if (a > 1e-8) {
    float b = dot(oc, rd.xy);
    float dOut = b * b - a * (dot(oc, oc) - rOutR * rOutR);
    if (dOut >= 0.0) {
      float t1 = (-b - sqrt(dOut)) / a;
      if (t1 > 0.0005 && t1 < h.t) {
        vec3 p = ro + rd * t1;
        if (abs(p.z - ctr.z) <= hz) {
          h.t = t1; h.pos = p; h.nrm = normalize(vec3(p.xy - ctr.xy, 0.0)); h.mat = matRim;
        }
      }
    }
    float dIn = b * b - a * (dot(oc, oc) - rIn * rIn);
    if (dIn >= 0.0) {
      float t2 = (-b + sqrt(dIn)) / a;
      if (t2 > 0.0005 && t2 < h.t) {
        vec3 p = ro + rd * t2;
        if (abs(p.z - ctr.z) <= hz) {
          h.t = t2; h.pos = p; h.nrm = normalize(vec3(-(p.xy - ctr.xy), 0.0)); h.mat = matBezel;
        }
      }
    }
  }
}

// Helper: render a freestanding sculpted bronze doorframe centered at (cx, 0, door.x)
void considerDoorFrame(vec3 ro, vec3 rd, vec3 door, float cx, float sFactor, int matTrim, inout Hit h) {
  float zp = door.x, hw = door.y, ht = door.z;
  float th = 0.18 * sFactor, dp = 0.16 * sFactor;
  vec2 bs = hitSphere(ro, rd, vec3(cx, ht * 0.52, zp), length(vec2(hw + th + 0.1, ht * 0.56)) + 0.25);
  if (bs.y < 0.0 || bs.x >= h.t) return;
  considerBox(ro, rd, vec3(cx - hw - th, 0.0, zp - dp), vec3(cx - hw, ht + th, zp + dp), 3, h);
  considerBox(ro, rd, vec3(cx + hw, 0.0, zp - dp), vec3(cx + hw + th, ht + th, zp + dp), 3, h);
  considerBox(ro, rd, vec3(cx - hw - th - 0.05 * sFactor, ht, zp - dp - 0.03 * sFactor), vec3(cx + hw + th + 0.05 * sFactor, ht + th + 0.05 * sFactor, zp + dp + 0.03 * sFactor), matTrim, h);
}

#if defined(MODE_ARBORETUM) || defined(MODE_ALL)
// Helper: sleek 2-AABB carved limestone + bronze museum specimen plaque facing South & North
void considerPlaque(vec3 ro, vec3 rd, float cx, float cz, int matPlaque, inout Hit h) {
  vec2 bs = hitSphere(ro, rd, vec3(cx, 0.76, cz), 1.16);
  if (bs.y < 0.0 || bs.x >= h.t) return;
  considerBox(ro, rd, vec3(cx - 0.30, 0.0, cz - 0.16), vec3(cx + 0.30, 0.62, cz + 0.16), 2, h);
  vec3 n;
  float tP = hitAABB(ro, rd, vec3(cx - 0.64, 0.62, cz - 0.06), vec3(cx + 0.64, 1.42, cz + 0.06), n);
  if (tP < h.t) {
    vec3 p = ro + rd * tP;
    h.t = tP; h.pos = p; h.nrm = n;
    if (abs(n.z) > 0.5) {
      h.mat = matPlaque;
      float u = n.z > 0.5 ? (p.x - (cx - 0.64)) / 1.28 : ((cx + 0.64) - p.x) / 1.28;
      h.uv = vec2(u, (p.y - 0.62) / 0.80);
    } else if (n.y > 0.5) {
      h.mat = 5;
    } else {
      h.mat = 3;
    }
  }
}

// Helper: manicured double-tier botanical cedar topiary in a carved stone planter
void considerTopiary(vec3 ro, vec3 rd, float cx, float cz, inout Hit h) {
  vec2 bs = hitSphere(ro, rd, vec3(cx, 2.55, cz), 3.15);
  if (bs.y < 0.0 || bs.x >= h.t) return;
  considerBox(ro, rd, vec3(cx - 0.85, 0.0, cz - 0.85), vec3(cx + 0.85, 0.78, cz + 0.85), 2, h);
  vec3 n;
  float tt = hitCylinderY(ro, rd, vec2(cx, cz), 0.78, 2.15, 0.20, n);
  if (tt < h.t) { h.t = tt; h.pos = ro + rd * tt; h.nrm = n; h.mat = 7; }
  vec2 s1 = hitSphere(ro, rd, vec3(cx, 3.0, cz), 1.25);
  if (s1.x > 0.0005 && s1.x < h.t) {
    h.t = s1.x; h.pos = ro + rd * s1.x; h.nrm = normalize(h.pos - vec3(cx, 3.0, cz)); h.mat = 8;
  }
  vec2 s2 = hitSphere(ro, rd, vec3(cx, 4.30, cz), 0.84);
  if (s2.x > 0.0005 && s2.x < h.t) {
    h.t = s2.x; h.pos = ro + rd * s2.x; h.nrm = normalize(h.pos - vec3(cx, 4.30, cz)); h.mat = 8;
  }
}
#endif

// Lightweight analytic shadow ray (specialized per mode -> minimal shader IR!)
float traceSunShadow(vec3 ro, vec3 rd, float raySheet) {
  vec3 n;
#if defined(MODE_ARBORETUM)
  if (hitAABB(ro, rd, vec3(-24.8, 0.0, -3.8), vec3(-21.2, 9.2, -0.2), n) < 55.0) return 0.24;
  if (hitAABB(ro, rd, vec3( 21.6, 0.0,  0.4), vec3( 24.4, 6.2,  3.4), n) < 55.0) return 0.28;
  if (hitAABB(ro, rd, vec3(-2.3, 0.0, -24.7), vec3( 2.3, 3.6, -24.3), n) < 55.0) return 0.30;
  return 1.0;
#elif defined(MODE_QUARTER_TURN)
  return 1.0;
#elif defined(MODE_SCREW)
  if (hitCylinderY(ro, rd, vec2(0.0, 0.0), -80.0, 80.0, uPillarCore, n) < 35.0) return 0.22;
  if (rd.y > 0.02) {
    float nextSlabY = (floor(ro.y / uScrewH) + 1.0) * uScrewH - 0.24;
    float ts = (nextSlabY - ro.y) / rd.y;
    if (ts > 0.02 && ts < 32.0) {
      vec2 hp = ro.xz + rd.xz * ts;
      float rr = length(hp);
      if (rr >= 2.30 && rr <= 12.2) return 0.36;
    }
  }
  return 1.0;
#else
  if (uAnomalyKind > 11.5) {
    if (hitAABB(ro, rd, vec3(-24.8, 0.0, -3.8), vec3(-21.2, 9.2, -0.2), n) < 55.0) return 0.24;
    if (hitAABB(ro, rd, vec3( 21.6, 0.0,  0.4), vec3( 24.4, 6.2,  3.4), n) < 55.0) return 0.28;
    if (hitAABB(ro, rd, vec3(-2.3, 0.0, -24.7), vec3( 2.3, 3.6, -24.3), n) < 55.0) return 0.30;
    return 1.0;
  }
  if (uAnomalyKind > 10.5 && uAnomalyKind < 11.5) {
    return 1.0;
  }
  if (uAnomalyKind > 5.5 && uAnomalyKind < 6.5) {
    if (hitCylinderY(ro, rd, vec2(0.0, 0.0), -80.0, 80.0, uPillarCore, n) < 35.0) return 0.22;
    if (rd.y > 0.02) {
      float nextSlabY = (floor(ro.y / uScrewH) + 1.0) * uScrewH - 0.24;
      float ts = (nextSlabY - ro.y) / rd.y;
      if (ts > 0.02 && ts < 32.0) {
        vec2 hp = ro.xz + rd.xz * ts;
        float rr = length(hp);
        if (rr >= 2.30 && rr <= 12.2) return 0.36;
      }
    }
    return 1.0;
  }
  if (uAnomalyKind < 0.5 && uPavilionWalls > 0.5) {
    if (hitAABB(ro, rd, vec3(-2.75, 0.0, -5.65), vec3(-1.56, 4.34, 5.65), n) < 42.0) return 0.16;
    if (hitAABB(ro, rd, vec3( 1.56, 0.0, -5.65), vec3( 2.75, 4.34, 5.65), n) < 42.0) return 0.16;
    if (hitAABB(ro, rd, vec3(-1.56, 3.12, -5.65), vec3( 1.56, 4.34, 5.65), n) < 42.0) return 0.16;
  }
  if ((uAnomalyKind > 2.5 && uAnomalyKind < 4.5) || (uAnomalyKind > 9.5 && uAnomalyKind < 10.5)) {
    if (hitCylinderY(ro, rd, vec2(0.0, 0.0), 0.0, 5.25, uPillarCore, n) < 42.0) return 0.18;
  }
  if (uAnomalyKind > 9.5 && uAnomalyKind < 10.5 && raySheet > 0.5) {
    if (hitAABB(ro, rd, vec3(-1.6, 0.0, 8.2), vec3(1.6, 5.8, 10.8), n) < 42.0) return 0.22;
    return 1.0;
  }
  if (raySheet < 0.5) {
    if (hitAABB(ro, rd, vec3(-11.1, 0.0, -3.6), vec3(-7.9, 10.1, -0.4), n) < 42.0) return 0.16;
    if (hitAABB(ro, rd, vec3(8.3, 0.0, 0.3), vec3(10.7, 2.55, 2.7), n) < 42.0) return 0.16;
    if (hitAABB(ro, rd, vec3(-4.55, 0.0, -12.25), vec3(-3.05, 5.55, -10.75), n) < 42.0) return 0.16;
    if (hitAABB(ro, rd, vec3(0.10, 0.0, -11.84), vec3(3.70, 3.26, -11.48), n) < 42.0) return 0.16;
    if (hitSphere(ro, rd, vec3(6.2, 3.15, -10.0), 1.25).x < 42.0) return 0.22;
  } else if (raySheet < 1.5) {
    if (hitAABB(ro, rd, vec3(-11.1, 0.0, -3.6), vec3(-7.9, 9.2, -0.4), n) < 42.0) return 0.16;
    if (hitAABB(ro, rd, vec3(8.2, 0.0, 0.8), vec3(10.8, 6.1, 2.2), n) < 42.0) return 0.16;
    if (hitAABB(ro, rd, vec3(-5.5, 0.0, -12.8), vec3(-2.9, 4.2, -10.2), n) < 42.0) return 0.16;
  } else {
    if (hitCylinderY(ro, rd, vec2(-9.5, -2.0), 0.0, 8.2, 1.6, n) < 42.0) return 0.16;
    if (hitAABB(ro, rd, vec3(0.4, 0.0, -12.2), vec3(4.0, 4.8, -10.8), n) < 42.0) return 0.16;
  }
  return 1.0;
#endif
}

#if defined(MODE_QUARTER_TURN) || defined(MODE_ALL)
// ── Analytic 4-wall Escher Atrium for Quarter-Turn Wall-Walk Doorway (uAnomalyKind == 11) ──

Hit traceQuarterTurnWorld(vec3 ro, vec3 rd) {
  Hit h;
  h.t = INF;
  h.pos = vec3(0.0);
  h.nrm = vec3(0.0, 1.0, 0.0);
  h.mat = 0;
  h.uv = vec2(0.0);

  float H = 5.0;
  float HZ = 15.5;

  if (abs(rd.y) > 1e-6) {
    float ty = ((rd.y < 0.0 ? -H : H) - ro.y) / rd.y;
    if (ty > 0.0005 && ty < h.t) {
      vec3 p = ro + rd * ty;
      if (abs(p.x) <= H + 0.02 && abs(p.z) <= HZ + 0.02) {
        h.t = ty; h.pos = p; h.nrm = vec3(0.0, rd.y < 0.0 ? 1.0 : -1.0, 0.0);
        h.mat = 24;
      }
    }
  }
  if (abs(rd.x) > 1e-6) {
    float tx = ((rd.x < 0.0 ? -H : H) - ro.x) / rd.x;
    if (tx > 0.0005 && tx < h.t) {
      vec3 p = ro + rd * tx;
      if (abs(p.y) <= H + 0.02 && abs(p.z) <= HZ + 0.02) {
        h.t = tx; h.pos = p; h.nrm = vec3(rd.x < 0.0 ? 1.0 : -1.0, 0.0, 0.0);
        h.mat = 24;
      }
    }
  }

  // North & South end masonry walls with grand circular sky rose-window (r = 3.10 m)
  if (abs(rd.z) > 1e-6) {
    float tz = ((rd.z < 0.0 ? -HZ : HZ) - ro.z) / rd.z;
    if (tz > 0.0005 && tz < h.t) {
      vec3 p = ro + rd * tz;
      if (abs(p.x) <= H + 0.02 && abs(p.y) <= H + 0.02) {
        float rr = length(p.xy);
        if (rr >= 3.10) {
          h.t = tz; h.pos = p; h.nrm = vec3(0.0, 0.0, rd.z < 0.0 ? 1.0 : -1.0);
          h.mat = rr < 3.32 ? 5 : 2;
        }
      }
    }
  }

  // Four distinct wall-mounted landmarks (one protruding perpendicularly from each of the 4 walls!)
  considerBox(ro, rd, vec3(-3.8, -5.0, -9.8), vec3(-2.6, -2.0, -8.6), 4, h);
  considerBox(ro, rd, vec3(0.4, -5.0, -10.9), vec3(0.62, -2.1, -10.68), 7, h);
  considerBox(ro, rd, vec3(3.38, -5.0, -10.9), vec3(3.60, -2.1, -10.68), 7, h);
  {
    vec3 n;
    float tH = hitAABB(ro, rd, vec3(0.58, -3.75, -10.86), vec3(3.42, -2.25, -10.70), n);
    if (tH < h.t) {
      vec3 p = ro + rd * tH;
      h.t = tH; h.pos = p; h.nrm = n;
      if (abs(n.z) > 0.5) {
        h.mat = 10;
        h.uv = vec2(n.z > 0.5 ? (p.x - 0.58) / 2.84 : (3.42 - p.x) / 2.84, (p.y + 3.75) / 1.50);
      } else { h.mat = 3; }
    }
  }
  considerBox(ro, rd, vec3(1.8, 2.2, -9.8), vec3(5.0, 3.4, -8.6), 6, h);
  considerBox(ro, rd, vec3(1.3, 2.45, -9.55), vec3(1.8, 3.15, -8.85), 5, h);
  considerBox(ro, rd, vec3(2.4, 2.1, -9.8), vec3(3.8, 5.0, -8.4), 18, h);
  considerBox(ro, rd, vec3(2.65, 1.5, -9.55), vec3(3.55, 2.1, -8.65), 19, h);
  considerBox(ro, rd, vec3(-5.0, -3.4, -9.8), vec3(-1.8, -2.2, -8.6), 5, h);
  considerBox(ro, rd, vec3(-1.8, -3.15, -9.55), vec3(-1.3, -2.45, -8.85), 23, h);

  // Freestanding square bronze doorframe rings at z = +3.5 (brass) and z = -3.5 (silver) on all 4 walls!
  for (int r = 0; r < 2; r++) {
    float zp = r == 0 ? 3.5 : -3.5;
    int mT = r == 0 ? 5 : 19;
    float hw = 1.56, ds = 3.12, th = 0.16, dp = 0.15;
    considerBox(ro, rd, vec3(-hw - th, -H, zp - dp), vec3(-hw, -H + ds + th, zp + dp), 3, h);
    considerBox(ro, rd, vec3( hw, -H, zp - dp), vec3( hw + th, -H + ds + th, zp + dp), 3, h);
    considerBox(ro, rd, vec3(-hw - th, -H + ds, zp - dp - 0.02), vec3(hw + th, -H + ds + th, zp + dp + 0.02), mT, h);
    considerBox(ro, rd, vec3(H - ds - th, -hw - th, zp - dp), vec3(H, -hw, zp + dp), 3, h);
    considerBox(ro, rd, vec3(H - ds - th,  hw, zp - dp), vec3(H,  hw + th, zp + dp), 3, h);
    considerBox(ro, rd, vec3(H - ds - th, -hw - th, zp - dp - 0.02), vec3(H - ds, hw + th, zp + dp + 0.02), mT, h);
    considerBox(ro, rd, vec3(-hw - th, H - ds - th, zp - dp), vec3(-hw, H, zp + dp), 3, h);
    considerBox(ro, rd, vec3( hw, H - ds - th, zp - dp), vec3( hw + th, H, zp + dp), 3, h);
    considerBox(ro, rd, vec3(-hw - th, H - ds - th, zp - dp - 0.02), vec3(hw + th, H - ds, zp + dp + 0.02), mT, h);
    considerBox(ro, rd, vec3(-H, -hw - th, zp - dp), vec3(-H + ds + th, -hw, zp + dp), 3, h);
    considerBox(ro, rd, vec3(-H,  hw, zp - dp), vec3(-H + ds + th,  hw + th, zp + dp), 3, h);
    considerBox(ro, rd, vec3(-H + ds, -hw - th, zp - dp - 0.02), vec3(-H + ds + th, hw + th, zp + dp + 0.02), mT, h);
  }

  // Wall-aligned persistent F-markers
  if (uMarkerCount > 0) {
    for (int i = 0; i < 8; i++) {
      if (i >= uMarkerCount) break;
      vec3 mp = uMarkerPos[i];
      vec3 mf = uMarkerFwd[i];
      vec3 mr = uMarkerRight[i];
      vec3 mu = uMarkerUp[i];
      vec3 mCtr = mp + mu * 0.62;
      vec2 bs = hitSphere(ro, rd, mCtr, 1.25);
      if (bs.y < 0.0 || bs.x >= h.t) continue;
      vec3 locO = vec3(dot(ro - mp, mr), dot(ro - mp, mu), dot(ro - mp, mf));
      vec3 locD = vec3(dot(rd, mr), dot(rd, mu), dot(rd, mf));
      vec3 locN;
      float tM = hitAABB(locO, locD, vec3(-0.30, 0.10, -0.06), vec3(0.30, 1.08, 0.06), locN);
      if (tM < h.t) {
        vec3 lp = locO + locD * tM;
        h.t = tM; h.pos = ro + rd * tM;
        h.nrm = normalize(mr * locN.x + mu * locN.y + mf * locN.z);
        if (locN.z < -0.5) { h.mat = 17; h.uv = vec2((lp.x + 0.30) / 0.60, (lp.y - 0.10) / 0.98); }
        else { h.mat = 5; }
      }
      float tBase = hitAABB(locO, locD, vec3(-0.34, 0.0, -0.34), vec3(0.34, 0.10, 0.34), locN);
      if (tBase < h.t) {
        h.t = tBase; h.pos = ro + rd * tBase;
        h.nrm = normalize(mr * locN.x + mu * locN.y + mf * locN.z);
        h.mat = 5;
      }
    }
  }

  return h;
}
#endif

#if defined(MODE_SCREW) || defined(MODE_ALL)
// ── Analytic multi-story cloister scene for Screw Dislocation (uAnomalyKind == 6) ──
// Strictly periodic in Y with period uScrewH on every structural ring so the North
// half-plane vertical shift (y -> y ± uScrewH) is 100% seamless, while exterior towers
// and South story-colored ceramic friezes make every floor level unmistakably distinct!

Hit traceScrewWorld(vec3 ro, vec3 rd) {
  Hit h;
  h.t = INF;
  h.pos = vec3(0.0);
  h.nrm = vec3(0.0, 1.0, 0.0);
  h.mat = 0;
  h.uv = vec2(0.0);

  float H = uScrewH;
  float rWell = 2.30;
  float rOut = 12.2;

  // 1. Towering continuous fluted marble column at (0, 0) with bronze collars every H meters
  {
    vec3 n;
    float tc = hitCylinderY(ro, rd, vec2(0.0, 0.0), -80.0, 80.0, uPillarCore, n);
    if (tc < h.t) {
      vec3 p = ro + rd * tc;
      float ym = mod(p.y, H);
      h.t = tc; h.pos = p; h.nrm = n;
      h.mat = (ym < 0.24 || ym > H - 0.24) ? 5 : 21;
    }
  }

  // 2. Periodic horizontal gallery floor slabs y = k * H (top surfaces & undersides)
  if (abs(rd.y) > 1e-5) {
    float baseK = rd.y < 0.0 ? floor(ro.y / H) : ceil(ro.y / H);
    for (int i = 0; i < 5; i++) {
      float yPlane = rd.y < 0.0
        ? (baseK - float(i)) * H
        : (baseK + float(i)) * H - 0.26;
      float tf = (yPlane - ro.y) / rd.y;
      if (tf > 0.0005 && tf < h.t) {
        vec3 fp = ro + rd * tf;
        float r2 = dot(fp.xz, fp.xz);
        if (r2 >= rWell * rWell && r2 <= rOut * rOut) {
          h.t = tf;
          h.pos = fp;
          h.nrm = vec3(0.0, rd.y < 0.0 ? 1.0 : -1.0, 0.0);
          h.mat = rd.y < 0.0 ? 1 : 2;
          break;
        }
      }
    }
  }

  // 3. Inner circular light-well balustrade & floor slab fascia (r = rWell = 2.30 m)
  {
    float a = dot(rd.xz, rd.xz);
    if (a > 1e-8) {
      float b = dot(ro.xz, rd.xz);
      float c = dot(ro.xz, ro.xz) - rWell * rWell;
      float disc = b * b - a * c;
      if (disc >= 0.0) {
        float sq = sqrt(disc);
        float t1 = (-b - sq) / a;
        if (t1 > 0.0005 && t1 < h.t) {
          vec3 p = ro + rd * t1;
          float ym = mod(p.y, H);
          if (ym <= 0.90 || ym >= H - 0.26) {
            h.t = t1; h.pos = p;
            h.nrm = normalize(vec3(p.x, 0.0, p.z));
            h.mat = ym >= H - 0.26 ? 3 : (ym >= 0.80 ? 5 : 2);
          }
        }
        float t2 = (-b + sq) / a;
        if (t2 > 0.0005 && t2 < h.t) {
          vec3 p = ro + rd * t2;
          float ym = mod(p.y, H);
          if (ym <= 0.90 || ym >= H - 0.26) {
            h.t = t2; h.pos = p;
            h.nrm = normalize(vec3(-p.x, 0.0, -p.z));
            h.mat = ym >= H - 0.26 ? 3 : (ym >= 0.80 ? 5 : 2);
          }
        }
      }
    }
  }

  // 4. Outer circular multi-story open-arch cloister colonnade (r = rOut = 12.2 m)
  {
    float a = dot(rd.xz, rd.xz);
    if (a > 1e-8) {
      float b = dot(ro.xz, rd.xz);
      float c = dot(ro.xz, ro.xz) - rOut * rOut;
      float disc = b * b - a * c;
      if (disc >= 0.0) {
        float tW = (-b + sqrt(disc)) / a;
        if (tW > 0.0005 && tW < h.t) {
          vec3 p = ro + rd * tW;
          float ym = mod(p.y, H);
          float ang = atan(p.x, p.z);
          float dPier = abs(mod(ang + 0.26179939, 0.52359878) - 0.26179939);
          bool isPier = dPier < 0.068;
          bool isParapet = ym <= 0.94 || ym >= H - 0.44;
          if (isPier || isParapet) {
            h.t = tW; h.pos = p;
            h.nrm = normalize(vec3(-p.x, 0.0, -p.z));
            // Distinct story-colored glazed ceramic frieze band on the South & East bays (strictly away from North cut!)
            bool isStoryBand = !isPier && ym >= 0.16 && ym <= 0.80 && p.z > 4.0;
            h.mat = isStoryBand ? 22 : (ym >= 0.84 && ym <= 0.94 && !isPier ? 3 : 2);
          }
        }
      }
    }
  }

  // 5. Exterior multi-story landmarks visible through the open sunlit arches (fixed in world Y!)
  // West Tall Terracotta Clock Tower at (-15.5, y, 0) with floor-level bronze cornices & bright story beacon panels
  considerBox(ro, rd, vec3(-17.2, -20.0, -2.0), vec3(-13.8, 28.0, 2.0), 4, h);
  {
    vec3 n;
    // Story-colored glazed beacon facing East into the cloister (x = -13.8)
    float tB = hitAABB(ro, rd, vec3(-13.84, -18.0, -1.2), vec3(-13.72, 26.0, 1.2), n);
    if (tB < h.t) {
      vec3 p = ro + rd * tB;
      float ym = mod(p.y, H);
      if (ym > 1.0 && ym < H - 0.7 && n.x > 0.5) {
        h.t = tB; h.pos = p; h.nrm = n; h.mat = 22;
      }
    }
    // East Towering Brass Spire at (+14.8, y, +1.5)
    float tSp = hitCylinderY(ro, rd, vec2(14.8, 1.5), -20.0, 28.0, 0.36, n);
    if (tSp < h.t) { h.t = tSp; h.pos = ro + rd * tSp; h.nrm = n; h.mat = 5; }
  }

  // 6. User-placed persistent F-markers sitting on whichever story floor they were dropped on!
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
      float tBase = hitCylinderY(ro, rd, mp.xz, mp.y, mp.y + 0.14, 0.34, nC);
      if (tBase < h.t) { h.t = tBase; h.pos = ro + rd * tBase; h.nrm = nC; h.mat = 5; }
      vec3 locO = vec3(dot(ro - mp, mr), ro.y - mp.y, dot(ro - mp, mf));
      vec3 locD = vec3(dot(rd, mr), rd.y, dot(rd, mf));
      vec3 locN;
      float tM = hitAABB(locO, locD, vec3(-0.30, 0.14, -0.06), vec3(0.30, 1.08, 0.06), locN);
      if (tM < h.t) {
        vec3 lp = locO + locD * tM;
        h.t = tM; h.pos = ro + rd * tM;
        h.nrm = normalize(mr * locN.x + vec3(0.0, 1.0, 0.0) * locN.y + mf * locN.z);
        if (locN.z < -0.5) { h.mat = 17; h.uv = vec2((lp.x + 0.30) / 0.60, (lp.y - 0.14) / 0.94); }
        else { h.mat = 5; }
      }
      float tFin = hitAABB(locO, locD, vec3(0.30, 0.72, -0.05), vec3(0.50, 0.92, 0.05), locN);
      if (tFin < h.t) {
        h.t = tFin; h.pos = ro + rd * tFin;
        h.nrm = normalize(mr * locN.x + vec3(0.0, 1.0, 0.0) * locN.y + mf * locN.z);
        h.mat = 6;
      }
    }
  }

  return h;
}
#endif

#if defined(MODE_ARBORETUM) || defined(MODE_ALL)
// ── Grand 56m x 56m Open-World Portal Arboretum Park (uAnomalyKind == 12) ──

Hit traceArboretumPark(vec3 ro, vec3 rd, float raySheet) {
  Hit h;
  h.t = INF;
  h.pos = vec3(0.0);
  h.nrm = vec3(0.0, 1.0, 0.0);
  h.mat = 0;
  h.uv = vec2(0.0);

  // 1. Grand 56m x 56m park ground plane y = 0
  if (rd.y < -1e-6 && ro.y > 0.0005) {
    float tf = -ro.y / rd.y;
    if (tf > 0.0005 && tf < h.t) {
      vec3 fp = ro + rd * tf;
      if (abs(fp.x) <= 28.4 && abs(fp.z) <= 28.4) {
        h.t = tf; h.pos = fp; h.nrm = vec3(0.0, 1.0, 0.0); h.mat = 1;
      }
    }
  }

  // 2. Analytic perimeter limestone garden walls + bronze coping at ±28.0 m (compact IR!)
  if (abs(rd.x) > 1e-6) {
    float tx = ((rd.x > 0.0 ? 28.0 : -28.0) - ro.x) / rd.x;
    if (tx > 0.0005 && tx < h.t) {
      vec3 p = ro + rd * tx;
      if (p.y >= 0.0 && p.y <= 3.10 && abs(p.z) <= 28.05) {
        h.t = tx; h.pos = p; h.nrm = vec3(rd.x > 0.0 ? -1.0 : 1.0, 0.0, 0.0);
        h.mat = p.y > 2.95 ? 3 : 2;
      }
    }
  }
  if (abs(rd.z) > 1e-6) {
    float tz = ((rd.z > 0.0 ? 28.0 : -28.0) - ro.z) / rd.z;
    if (tz > 0.0005 && tz < h.t) {
      vec3 p = ro + rd * tz;
      if (p.y >= 0.0 && p.y <= 3.10 && abs(p.x) <= 28.05) {
        h.t = tz; h.pos = p; h.nrm = vec3(0.0, 0.0, rd.z > 0.0 ? -1.0 : 1.0);
        h.mat = p.y > 2.95 ? 3 : 2;
      }
    }
  }

  // 3. Low interior fixtures (skip completely on high-sky rays above y = 3.7m!)
  if (ro.y < 3.85 || rd.y < 0.0) {
    if (rd.y < 0.48) {
      for (int hi = 0; hi < 2; hi++) {
        vec3 hc = hi == 0 ? vec3(-4.8, 1.56, 6.6) : vec3(14.5, 1.56, -0.6);
        float hr = hi == 0 ? 1.45 : 1.48;
        considerHoop(ro, rd, hc, hr, 0.09, hi == 0 ? 3 : 20, hi == 0 ? 5 : 19, h);
      }
      for (int di = 0; di < 4; di++) {
        vec3 dd = di == 0 ? vec3(7.6, 1.42, 3.00)
                : di == 1 ? vec3(2.4, 1.42, 3.00)
                : di == 2 ? vec3(2.4, 1.65, 3.30)
                          : vec3(-3.6, 0.825, 1.65);
        float dcx = di < 2 ? 4.8 : -14.5;
        float dsf = di < 2 ? 0.94 : (di == 2 ? 1.0 : 0.55);
        int dmt = (di == 0 || di == 2) ? 5 : 19;
        considerDoorFrame(ro, rd, dd, dcx, dsf, dmt, h);
      }
      for (int li = 0; li < 4; li++) {
        float lx = (li == 0 || li == 2) ? -2.55 : 2.55;
        float lz = li < 2 ? 1.5 : -18.5;
        vec2 bsL = hitSphere(ro, rd, vec3(lx, 1.75, lz), 2.05);
        if (bsL.y < 0.0 || bsL.x >= h.t) continue;
        vec3 n;
        float tp = hitCylinderY(ro, rd, vec2(lx, lz), 0.0, 3.10, 0.085, n);
        if (tp < h.t) { h.t = tp; h.pos = ro + rd * tp; h.nrm = n; h.mat = 3; }
        vec2 lg = hitSphere(ro, rd, vec3(lx, 3.30, lz), 0.24);
        if (lg.x > 0.0005 && lg.x < h.t) {
          h.t = lg.x; h.pos = ro + rd * lg.x; h.nrm = normalize(h.pos - vec3(lx, 3.30, lz)); h.mat = 5;
        }
      }
    }

    // 4. Eight Museum Specimen Plaques & Central Reflection Pool (all y <= 1.58m -> skip entire upper sky half!)
    if (ro.y <= 1.60 || rd.y < 0.0) {
      if (ro.y <= 1.45 || rd.y < 0.0) {
        for (int pi = 0; pi < 8; pi++) {
          vec2 pp = pi == 0 ? vec2(-2.70,  11.4)
                  : pi == 1 ? vec2(-2.55,   8.4)
                  : pi == 2 ? vec2( 2.55,   8.4)
                  : pi == 3 ? vec2(-11.8,   3.6)
                  : pi == 4 ? vec2( 11.8,   1.2)
                  : pi == 5 ? vec2(-2.55,  -3.0)
                  : pi == 6 ? vec2( 2.55,  -3.0)
                            : vec2( 0.00, -14.2);
          int pmat = pi == 0 ? 32 : (24 + pi);
          considerPlaque(ro, rd, pp.x, pp.y, pmat, h);
        }
      }
      vec2 bsPool = hitSphere(ro, rd, vec3(0.0, 0.72, -10.2), 2.75);
      if (bsPool.y >= 0.0 && bsPool.x < h.t) {
        considerBox(ro, rd, vec3(-2.15, 0.0, -11.65), vec3(2.15, 0.44, -8.75), 2, h);
        considerBox(ro, rd, vec3(-1.85, 0.44, -11.35), vec3(1.85, 0.48, -9.05), 6, h);
        vec3 n;
        float tPl = hitCylinderY(ro, rd, vec2(0.0, -10.2), 0.44, 0.92, 0.24, n);
        if (tPl < h.t) { h.t = tPl; h.pos = ro + rd * tPl; h.nrm = n; h.mat = 3; }
        vec2 spF = hitSphere(ro, rd, vec3(0.0, 1.24, -10.2), 0.34);
        if (spF.x > 0.0005 && spF.x < h.t) {
          h.t = spF.x; h.pos = ro + rd * spF.x; h.nrm = normalize(h.pos - vec3(0.0, 1.24, -10.2)); h.mat = 5;
        }
      }
    }
  }

  // 5. Sculpted botanical cedar topiaries (single loop with bounding-sphere reject)
  if (ro.y < 5.3 || rd.y < 0.0) {
    for (int ti = 0; ti < 4; ti++) {
      vec2 tp = ti == 0 ? vec2(-10.5,  13.5)
              : ti == 1 ? vec2( 10.5,  13.5)
              : ti == 2 ? vec2(-16.5, -14.5)
                        : vec2( 16.5, -14.5);
      considerTopiary(ro, rd, tp.x, tp.y, h);
    }
  }

  // 6. Sheet-dependent grand perimeter architecture (coarse bounding spheres skip unseen sides instantly!)
  vec2 bsW = hitSphere(ro, rd, vec3(-23.0, 5.6, -2.0), 6.6);
  vec2 bsE = hitSphere(ro, rd, vec3( 23.0, 4.2,  1.9), 5.6);
  vec2 bsN = hitSphere(ro, rd, vec3(  0.0, 3.0, -24.5), 4.8);
  vec2 bsNW = hitSphere(ro, rd, vec3(-12.0, 3.5, -22.0), 4.4);
  vec2 bsNE = hitSphere(ro, rd, vec3( 12.0, 3.2, -22.0), 4.2);

  if (raySheet < 0.5) {
    if (bsW.y >= 0.0 && bsW.x < h.t) {
      considerBox(ro, rd, vec3(-24.8, 0.0, -3.8), vec3(-21.2, 9.6, -0.2), 4, h);
      considerBox(ro, rd, vec3(-25.1, 9.6, -4.1), vec3(-20.9, 10.0, 0.1), 3, h);
      considerBox(ro, rd, vec3(-24.1, 10.0, -3.1), vec3(-21.9, 11.4, -0.9), 4, h);
      vec3 n;
      float tCE = hitAABB(ro, rd, vec3(-21.22, 5.4, -3.25), vec3(-21.12, 7.9, -0.75), n);
      if (tCE < h.t) {
        vec3 p = ro + rd * tCE; h.t = tCE; h.pos = p; h.nrm = n;
        if (n.x > 0.5) { h.mat = 14; h.uv = vec2((-0.75 - p.z) / 2.50, (p.y - 5.4) / 2.50); } else { h.mat = 3; }
      }
      float tCS = hitAABB(ro, rd, vec3(-24.25, 5.4, -0.22), vec3(-21.75, 7.9, -0.12), n);
      if (tCS < h.t) {
        vec3 p = ro + rd * tCS; h.t = tCS; h.pos = p; h.nrm = n;
        if (n.z > 0.5) { h.mat = 13; h.uv = vec2((p.x + 24.25) / 2.50, (p.y - 5.4) / 2.50); } else { h.mat = 3; }
      }
      float tWE = hitAABB(ro, rd, vec3(-21.22, 1.8, -3.0), vec3(-21.12, 3.5, -1.0), n);
      if (tWE < h.t) {
        vec3 p = ro + rd * tWE; h.t = tWE; h.pos = p; h.nrm = n;
        if (n.x > 0.5) { h.mat = 15; h.uv = vec2((-1.0 - p.z) / 2.0, (p.y - 1.8) / 1.7); } else { h.mat = 3; }
      }
    }
    if (bsE.y >= 0.0 && bsE.x < h.t) {
      considerBox(ro, rd, vec3(21.7, 0.0, 0.6), vec3(24.3, 2.7, 3.2), 2, h);
      considerBox(ro, rd, vec3(21.5, 2.7, 0.4), vec3(24.5, 2.95, 3.4), 3, h);
      vec3 n;
      float tc = hitCylinderY(ro, rd, vec2(23.0, 1.9), 2.95, 7.2, 0.34, n);
      if (tc < h.t) { h.t = tc; h.pos = ro + rd * tc; h.nrm = n; h.mat = 5; }
      vec2 sp = hitSphere(ro, rd, vec3(23.0, 8.0, 1.9), 0.92);
      if (sp.x > 0.0005 && sp.x < h.t) {
        h.t = sp.x; h.pos = ro + rd * sp.x; h.nrm = normalize(h.pos - vec3(23.0, 8.0, 1.9)); h.mat = 5;
      }
      float tEW = hitAABB(ro, rd, vec3(21.62, 0.6, 1.0), vec3(21.72, 2.3, 2.8), n);
      if (tEW < h.t) {
        vec3 p = ro + rd * tEW; h.t = tEW; h.pos = p; h.nrm = n;
        if (n.x < -0.5) { h.mat = 16; h.uv = vec2((p.z - 1.0) / 1.8, (p.y - 0.6) / 1.7); } else { h.mat = 3; }
      }
    }
    if (bsN.y >= 0.0 && bsN.x < h.t) {
      considerBox(ro, rd, vec3(-2.25, 0.0, -24.65), vec3(-2.0, 3.7, -24.35), 7, h);
      considerBox(ro, rd, vec3( 2.0, 0.0, -24.65), vec3( 2.25, 3.7, -24.35), 7, h);
      considerBox(ro, rd, vec3(-2.35, 3.6, -24.72), vec3( 2.35, 3.85, -24.28), 3, h);
      vec3 n;
      float tH = hitAABB(ro, rd, vec3(-2.02, 1.65, -24.60), vec3(2.02, 3.60, -24.40), n);
      if (tH < h.t) {
        vec3 p = ro + rd * tH; h.t = tH; h.pos = p; h.nrm = n;
        if (abs(n.z) > 0.5) {
          h.mat = 10;
          h.uv = vec2(n.z > 0.5 ? (p.x + 2.02) / 4.04 : (2.02 - p.x) / 4.04, (p.y - 1.65) / 1.95);
        } else { h.mat = 3; }
      }
    }
    if (bsNW.y >= 0.0 && bsNW.x < h.t) {
      considerBox(ro, rd, vec3(-12.9, 0.0, -22.9), vec3(-11.1, 0.9, -21.1), 2, h);
      considerBox(ro, rd, vec3(-12.55, 0.9, -22.55), vec3(-11.45, 6.2, -21.45), 6, h);
      considerBox(ro, rd, vec3(-12.3, 6.2, -22.3), vec3(-11.7, 6.9, -21.7), 5, h);
    }
    if (bsNE.y >= 0.0 && bsNE.x < h.t) {
      considerTopiary(ro, rd, 12.0, -22.0, h);
    }
  } else if (raySheet < 1.5) {
    if (bsW.y >= 0.0 && bsW.x < h.t) {
      considerBox(ro, rd, vec3(-24.8, 0.0, -3.8), vec3(-21.2, 4.0, -0.2), 18, h);
      considerBox(ro, rd, vec3(-25.2, 4.0, -4.2), vec3(-20.8, 4.4, 0.2), 19, h);
      considerBox(ro, rd, vec3(-24.2, 4.4, -3.2), vec3(-21.8, 7.6, -0.8), 18, h);
      considerBox(ro, rd, vec3(-24.5, 7.6, -3.5), vec3(-21.5, 8.0, -0.5), 19, h);
      considerBox(ro, rd, vec3(-23.6, 8.0, -2.6), vec3(-22.4, 10.4, -1.4), 18, h);
    }
    if (bsE.y >= 0.0 && bsE.x < h.t) {
      considerBox(ro, rd, vec3(21.7, 0.0, 0.6), vec3(22.5, 6.4, 2.6), 20, h);
      considerBox(ro, rd, vec3(23.5, 0.0, 0.6), vec3(24.3, 6.4, 2.6), 20, h);
      considerBox(ro, rd, vec3(21.4, 6.4, 0.4), vec3(24.6, 7.2, 2.8), 5, h);
      vec2 spG = hitSphere(ro, rd, vec3(23.0, 4.2, 1.6), 0.72);
      if (spG.x > 0.0005 && spG.x < h.t) {
        h.t = spG.x; h.pos = ro + rd * spG.x; h.nrm = normalize(h.pos - vec3(23.0, 4.2, 1.6)); h.mat = 5;
      }
    }
    if (bsN.y >= 0.0 && bsN.x < h.t) {
      vec3 n;
      float c1 = hitCylinderY(ro, rd, vec2(-2.2, -24.5), 0.0, 5.2, 0.45, n);
      if (c1 < h.t) { h.t = c1; h.pos = ro + rd * c1; h.nrm = n; h.mat = 18; }
      float c2 = hitCylinderY(ro, rd, vec2( 2.2, -24.5), 0.0, 5.2, 0.45, n);
      if (c2 < h.t) { h.t = c2; h.pos = ro + rd * c2; h.nrm = n; h.mat = 18; }
      considerBox(ro, rd, vec3(-2.9, 5.2, -25.1), vec3(2.9, 6.0, -23.9), 5, h);
    }
    if (bsNW.y >= 0.0 && bsNW.x < h.t) {
      considerBox(ro, rd, vec3(-13.6, 0.0, -23.6), vec3(-10.4, 1.7, -20.4), 4, h);
      considerBox(ro, rd, vec3(-13.0, 1.7, -23.0), vec3(-11.0, 3.4, -21.0), 4, h);
      considerBox(ro, rd, vec3(-12.5, 3.4, -22.5), vec3(-11.5, 5.2, -21.5), 5, h);
    }
    if (bsNE.y >= 0.0 && bsNE.x < h.t) {
      considerBox(ro, rd, vec3(11.3, 0.0, -22.7), vec3(12.7, 0.85, -21.3), 19, h);
      considerBox(ro, rd, vec3(11.55, 0.85, -22.45), vec3(12.45, 6.0, -21.55), 20, h);
    }
  } else {
    if (bsW.y >= 0.0 && bsW.x < h.t) {
      vec3 n;
      float tCyl = hitCylinderY(ro, rd, vec2(-23.0, -2.0), 0.0, 8.2, 1.85, n);
      if (tCyl < h.t) { h.t = tCyl; h.pos = ro + rd * tCyl; h.nrm = n; h.mat = 6; }
      vec2 spD = hitSphere(ro, rd, vec3(-23.0, 8.2, -2.0), 1.82);
      if (spD.x > 0.0005 && spD.x < h.t) {
        h.t = spD.x; h.pos = ro + rd * spD.x; h.nrm = normalize(h.pos - vec3(-23.0, 8.2, -2.0)); h.mat = 5;
      }
    }
    if (bsE.y >= 0.0 && bsE.x < h.t) {
      considerBox(ro, rd, vec3(21.7, 0.0, 0.6), vec3(22.55, 6.2, 2.6), 23, h);
      considerBox(ro, rd, vec3(23.45, 0.0, 0.6), vec3(24.3, 6.2, 2.6), 23, h);
      considerBox(ro, rd, vec3(21.4, 6.2, 0.4), vec3(24.6, 7.0, 2.8), 19, h);
    }
    if (bsN.y >= 0.0 && bsN.x < h.t) {
      considerBox(ro, rd, vec3(-2.4, 0.0, -25.0), vec3(-1.45, 5.2, -24.0), 23, h);
      considerBox(ro, rd, vec3( 1.45, 0.0, -25.0), vec3( 2.4, 5.2, -24.0), 23, h);
      considerBox(ro, rd, vec3(-2.7, 5.2, -25.15), vec3(2.7, 6.0, -23.85), 23, h);
      vec2 spK = hitSphere(ro, rd, vec3(0.0, 3.0, -24.5), 0.78);
      if (spK.x > 0.0005 && spK.x < h.t) {
        h.t = spK.x; h.pos = ro + rd * spK.x; h.nrm = normalize(h.pos - vec3(0.0, 3.0, -24.5)); h.mat = 5;
      }
    }
    if (bsNW.y >= 0.0 && bsNW.x < h.t) {
      considerBox(ro, rd, vec3(-12.9, 0.0, -22.9), vec3(-11.1, 2.8, -21.1), 20, h);
      vec2 spO = hitSphere(ro, rd, vec3(-12.0, 4.4, -22.0), 1.35);
      if (spO.x > 0.0005 && spO.x < h.t) {
        h.t = spO.x; h.pos = ro + rd * spO.x; h.nrm = normalize(h.pos - vec3(-12.0, 4.4, -22.0)); h.mat = 5;
      }
    }
    if (bsNE.y >= 0.0 && bsNE.x < h.t) {
      considerBox(ro, rd, vec3(11.4, 0.0, -22.6), vec3(12.6, 6.2, -21.4), 19, h);
    }
  }

  // 8. User-placed persistent chiral F-markers (filtered to current sheet & scaled by walker scale!)
  if (uMarkerCount > 0) {
    for (int i = 0; i < 8; i++) {
      if (i >= uMarkerCount) break;
      if (abs(uMarkerSheet[i] - raySheet) > 0.5) continue;
      vec3 mp = uMarkerPos[i];
      float ms = max(0.15, uMarkerScale[i]);
      vec3 mCtr = mp + vec3(0.0, 0.62 * ms, 0.0);
      vec2 bs = hitSphere(ro, rd, mCtr, 1.25 * ms);
      if (bs.y < 0.0 || bs.x >= h.t) continue;
      vec3 mf = uMarkerFwd[i];
      vec3 mr = uMarkerRight[i];
      vec3 nC;
      float tBase = hitCylinderY(ro, rd, mp.xz, 0.0, 0.14 * ms, 0.34 * ms, nC);
      if (tBase < h.t) { h.t = tBase; h.pos = ro + rd * tBase; h.nrm = nC; h.mat = 5; }
      vec3 locO = vec3(dot(ro - mp, mr), ro.y - mp.y, dot(ro - mp, mf));
      vec3 locD = vec3(dot(rd, mr), rd.y, dot(rd, mf));
      vec3 locN;
      float tM = hitAABB(locO, locD, vec3(-0.30, 0.14, -0.06) * ms, vec3(0.30, 1.08, 0.06) * ms, locN);
      if (tM < h.t) {
        vec3 lp = locO + locD * tM;
        h.t = tM; h.pos = ro + rd * tM;
        h.nrm = normalize(mr * locN.x + vec3(0.0, 1.0, 0.0) * locN.y + mf * locN.z);
        if (locN.z < -0.5) { h.mat = 17; h.uv = vec2((lp.x / ms + 0.30) / 0.60, (lp.y / ms - 0.14) / 0.94); }
        else { h.mat = 5; }
      }
      float tFin = hitAABB(locO, locD, vec3(0.30, 0.72, -0.05) * ms, vec3(0.50, 0.92, 0.05) * ms, locN);
      if (tFin < h.t) {
        h.t = tFin; h.pos = ro + rd * tFin;
        h.nrm = normalize(mr * locN.x + vec3(0.0, 1.0, 0.0) * locN.y + mf * locN.z);
        h.mat = 6;
      }
    }
  }

  return h;
}
#endif

Hit traceExterior(vec3 ro, vec3 rd, float raySheet) {
#if defined(MODE_ARBORETUM)
  return traceArboretumPark(ro, rd, raySheet);
#elif defined(MODE_SCREW)
  return traceScrewWorld(ro, rd);
#elif defined(MODE_QUARTER_TURN)
  return traceQuarterTurnWorld(ro, rd);
#else
#if defined(MODE_ALL)
  if (uAnomalyKind > 11.5) {
    return traceArboretumPark(ro, rd, raySheet);
  }
  if (uAnomalyKind > 5.5 && uAnomalyKind < 6.5) {
    return traceScrewWorld(ro, rd);
  }
  if (uAnomalyKind > 10.5 && uAnomalyKind < 11.5) {
    return traceQuarterTurnWorld(ro, rd);
  }
#endif

  Hit h;
  h.t = INF;
  h.pos = vec3(0.0);
  h.nrm = vec3(0.0, 1.0, 0.0);
  h.mat = 0;
  h.uv = vec2(0.0);

  bool isRadialCone = (uAnomalyKind > 3.5 && uAnomalyKind < 4.5) || (uAnomalyKind > 9.5 && uAnomalyKind < 10.5);
  bool isSaddle = uAnomalyKind > 9.5 && uAnomalyKind < 10.5;

  // 1. Courtyard floor plane y = 0
  if (rd.y < -1e-6 && ro.y > 0.0005) {
    float tf = -ro.y / rd.y;
    if (tf > 0.0005 && tf < h.t) {
      vec3 fp = ro + rd * tf;
      bool inCourt = isRadialCone
        ? (dot(fp.xz, fp.xz) <= (COURT_HALF + 0.5) * (COURT_HALF + 0.5))
        : (abs(fp.x) <= COURT_HALF + 0.5 && abs(fp.z) <= COURT_HALF + 0.5);
      if (inCourt) {
        h.t = tf;
        h.pos = fp;
        h.nrm = vec3(0.0, 1.0, 0.0);
        h.mat = 1;
      }
    }
  }

  // 2. Central Stone Pavilion (ONLY in Wormhole + Stone Room mode)
  if (uAnomalyKind < 0.5 && uPavilionWalls > 0.5) {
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

  // 2b. Central Carved Fluted Marble & Bronze Defect Column (Pillar modes 3, 4 & Saddle Pillar 10)
  if ((uAnomalyKind > 2.5 && uAnomalyKind < 4.5) || isSaddle) {
    vec3 n;
    float tPlinth = hitCylinderY(ro, rd, vec2(0.0, 0.0), 0.0, 0.42, uPillarCore + 0.18, n);
    if (tPlinth < h.t) { h.t = tPlinth; h.pos = ro + rd * tPlinth; h.nrm = n; h.mat = 3; }
    float tShaft = hitCylinderY(ro, rd, vec2(0.0, 0.0), 0.42, 4.95, uPillarCore, n);
    if (tShaft < h.t) { h.t = tShaft; h.pos = ro + rd * tShaft; h.nrm = n; h.mat = 21; }
    float tCap = hitCylinderY(ro, rd, vec2(0.0, 0.0), 4.95, 5.26, uPillarCore + 0.18, n);
    if (tCap < h.t) { h.t = tCap; h.pos = ro + rd * tCap; h.nrm = n; h.mat = 3; }
    vec2 spFin = hitSphere(ro, rd, vec3(0.0, 5.56, 0.0), 0.28);
    if (spFin.x > 0.0005 && spFin.x < h.t) {
      h.t = spFin.x; h.pos = ro + rd * spFin.x; h.nrm = normalize(h.pos - vec3(0.0, 5.56, 0.0)); h.mat = 5;
    }
  }

  // 2c. Hovering Bronze Hoop (Branched Ring mode 5) & Twin Hoops (mode 9)
  if (uAnomalyKind > 4.5 && uAnomalyKind < 5.5) {
    considerHoop(ro, rd, vec3(0.0, uRingParams.z, 0.0), uRingParams.x, uRingParams.y, 3, 5, h);
  } else if (uAnomalyKind > 8.5 && uAnomalyKind < 9.5) {
    considerHoop(ro, rd, vec3(-2.15, uRingParams.z, 0.0), uRingParams.x, uRingParams.y, 3, 5, h);
    considerHoop(ro, rd, vec3( 2.15, uRingParams.z, 0.0), uRingParams.x, uRingParams.y, 20, 19, h);
  }

  // 2d. Freestanding Sculpted Bronze Doorframes (Scale-Shift Portal mode 7 & Flat Mirror mode 8)
  if (uAnomalyKind > 6.5 && uAnomalyKind < 8.5) {
    considerDoorFrame(ro, rd, uDoorA, 0.0, 1.0, 5, h);
    float sB = clamp(uDoorB.y / max(0.2, uDoorA.y), 0.35, 1.0);
    considerDoorFrame(ro, rd, uDoorB, 0.0, sB, 19, h);
  }

  // 3. Courtyard perimeter low limestone garden walls + bronze coping
  if (isRadialCone) {
    // Strictly rotation-invariant circular perimeter wall so the cosmic-string gluing has ZERO seam!
    vec2 oc = ro.xz;
    float a = dot(rd.xz, rd.xz);
    if (a > 1e-8) {
      float b = dot(oc, rd.xz);
      float c = dot(oc, oc) - COURT_HALF * COURT_HALF;
      float disc = b * b - a * c;
      if (disc >= 0.0) {
        float tW = (-b + sqrt(disc)) / a;
        if (tW > 0.0005 && tW < h.t) {
          vec3 wp = ro + rd * tW;
          if (wp.y >= 0.0 && wp.y <= 2.88) {
            h.t = tW;
            h.pos = wp;
            h.nrm = normalize(vec3(-wp.x, 0.0, -wp.z));
            h.mat = wp.y > 2.75 ? 3 : 2;
          }
        }
      }
    }
  } else {
    considerBox(ro, rd, vec3(-18.0, 0.0, -18.0), vec3( 18.0, 2.75, -17.35), 2, h);
    considerBox(ro, rd, vec3(-18.0, 0.0,  17.35), vec3( 18.0, 2.75,  18.0), 2, h);
    considerBox(ro, rd, vec3(-18.0, 0.0, -17.35), vec3(-17.35, 2.75, 17.35), 2, h);
    considerBox(ro, rd, vec3( 17.35, 0.0, -17.35), vec3( 18.0, 2.75, 17.35), 2, h);
    considerBox(ro, rd, vec3(-18.05, 2.75, -18.05), vec3( 18.05, 2.88, -17.30), 3, h);
    considerBox(ro, rd, vec3(-18.05, 2.75,  17.30), vec3( 18.05, 2.88,  18.05), 3, h);
    considerBox(ro, rd, vec3(-18.05, 2.75, -17.30), vec3(-17.30, 2.88,  17.30), 3, h);
    considerBox(ro, rd, vec3( 17.30, 2.75, -17.30), vec3( 18.05, 2.88,  17.30), 3, h);
  }

  if (isSaddle && raySheet > 0.5) {
    // ── HYPERBOLIC SADDLE PILLAR HIDDEN EXTRA WEDGE (Chart 1: |theta_1| < E/2, centered at (0, y, +9.5)) ──
    considerBox(ro, rd, vec3(-1.8, 0.0, 7.9), vec3(1.8, 0.72, 11.1), 2, h);
    considerBox(ro, rd, vec3(-1.35, 0.72, 8.35), vec3(-0.75, 4.6, 8.95), 18, h);
    considerBox(ro, rd, vec3( 0.75, 0.72, 8.35), vec3( 1.35, 4.6, 8.95), 18, h);
    considerBox(ro, rd, vec3(-1.55, 4.6, 8.15), vec3(1.55, 5.2, 10.85), 5, h);
    considerBox(ro, rd, vec3(-0.55, 0.72, 9.45), vec3(0.55, 4.6, 10.55), 23, h);
    {
      vec2 sp5 = hitSphere(ro, rd, vec3(0.0, 6.25, 9.5), 0.78);
      if (sp5.x > 0.0005 && sp5.x < h.t) {
        h.t = sp5.x; h.pos = ro + rd * sp5.x; h.nrm = normalize(h.pos - vec3(0.0, 6.25, 9.5)); h.mat = 5;
      }
    }
  } else if (raySheet < 0.5) {
    // 4. SHEET 1 WEST LANDMARK: Tall terracotta Clock Tower at (-9.5, y, -2.0) with readable analog clocks!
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

    // 5. SHEET 1 EAST LANDMARK: Gleaming Brass Armillary / Sundial Spire at (+9.5, y, +1.5)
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

    // 6. SHEET 1 NORTH COURTYARD: Cobalt Obelisk (left), HELLO Sign Stand (right), Cedar Tree (far right)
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

    // 7. SHEET 1 SOUTH COURTYARD asymmetric wooden bench + brass lantern post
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
  } else if (raySheet < 1.5) {
    // ── SHEET 2 LANDMARKS (2-Sheet Branched Cover: completely different monuments, zero seam!) ──
    // West (-9.5, -2.0): Tiered Emerald-Jade Pagoda Tower with silver cornices & lantern sphere
    considerBox(ro, rd, vec3(-11.1, 0.0, -3.6), vec3(-7.9, 3.5, -0.4), 18, h);
    considerBox(ro, rd, vec3(-11.4, 3.5, -3.9), vec3(-7.6, 3.85, -0.1), 19, h);
    considerBox(ro, rd, vec3(-10.6, 3.85, -3.1), vec3(-8.4, 6.7, -0.9), 18, h);
    considerBox(ro, rd, vec3(-10.9, 6.7, -3.4), vec3(-8.1, 7.05, -0.6), 19, h);
    considerBox(ro, rd, vec3(-10.1, 7.05, -2.6), vec3(-8.9, 9.1, -1.4), 18, h);
    {
      vec2 spJ = hitSphere(ro, rd, vec3(-9.5, 9.85, -2.0), 0.65);
      if (spJ.x > 0.0005 && spJ.x < h.t) {
        h.t = spJ.x; h.pos = ro + rd * spJ.x; h.nrm = normalize(h.pos - vec3(-9.5, 9.85, -2.0)); h.mat = 19;
      }
    }

    // East (+9.5, +1.5): Dark Obsidian & Gold Triumphal Archway framing a hovering golden orb
    considerBox(ro, rd, vec3(8.35, 0.0, 0.85), vec3(9.05, 5.4, 2.15), 20, h);
    considerBox(ro, rd, vec3(9.95, 0.0, 0.85), vec3(10.65, 5.4, 2.15), 20, h);
    considerBox(ro, rd, vec3(8.15, 5.4, 0.70), vec3(10.85, 6.15, 2.30), 5, h);
    {
      vec2 spG = hitSphere(ro, rd, vec3(9.5, 3.7, 1.5), 0.62);
      if (spG.x > 0.0005 && spG.x < h.t) {
        h.t = spG.x; h.pos = ro + rd * spG.x; h.nrm = normalize(h.pos - vec3(9.5, 3.7, 1.5)); h.mat = 5;
      }
    }

    // North-West (-4.2, -11.5): Stepped Terracotta & Gold Ziggurat Pyramid (replaces Cobalt Obelisk!)
    considerBox(ro, rd, vec3(-5.5, 0.0, -12.8), vec3(-2.9, 1.45, -10.2), 4, h);
    considerBox(ro, rd, vec3(-5.0, 1.45, -12.3), vec3(-3.4, 2.90, -10.7), 4, h);
    considerBox(ro, rd, vec3(-4.6, 2.90, -11.9), vec3(-3.8, 4.30, -11.1), 5, h);

    // North-East (+3.2, -11.5): Twin Emerald-Jade Columns + Golden Architrave (replaces HELLO sign!)
    {
      vec3 n;
      float c1 = hitCylinderY(ro, rd, vec2(1.6, -11.5), 0.0, 4.4, 0.38, n);
      if (c1 < h.t) { h.t = c1; h.pos = ro + rd * c1; h.nrm = n; h.mat = 18; }
      float c2 = hitCylinderY(ro, rd, vec2(4.8, -11.5), 0.0, 4.4, 0.38, n);
      if (c2 < h.t) { h.t = c2; h.pos = ro + rd * c2; h.nrm = n; h.mat = 18; }
    }
    considerBox(ro, rd, vec3(1.1, 4.4, -12.0), vec3(5.3, 5.05, -11.0), 5, h);
    // Silver-capped Obsidian Obelisk at (+6.4, -9.8) (replaces Cedar Tree!)
    considerBox(ro, rd, vec3(5.75, 0.0, -10.45), vec3(7.05, 0.75, -9.15), 19, h);
    considerBox(ro, rd, vec3(6.00, 0.75, -10.20), vec3(6.80, 5.20, -9.40), 20, h);
    considerBox(ro, rd, vec3(6.16, 5.20, -10.04), vec3(6.64, 5.85, -9.56), 19, h);

    // South-West (-4.8, +8.0): Marble & Cobalt Reflecting Pool (replaces South-East Bench!)
    considerBox(ro, rd, vec3(-6.1, 0.0, 6.7), vec3(-3.5, 0.52, 9.3), 2, h);
    considerBox(ro, rd, vec3(-5.85, 0.52, 6.95), vec3(-3.75, 0.60, 9.05), 6, h);
  } else {
    // ── SHEET 3 LANDMARKS (Non-Abelian Twin Hoops: Celestial Crimson & Sapphire Observatory!) ──
    {
      vec3 n;
      float tCyl = hitCylinderY(ro, rd, vec2(-9.5, -2.0), 0.0, 7.2, 1.55, n);
      if (tCyl < h.t) { h.t = tCyl; h.pos = ro + rd * tCyl; h.nrm = n; h.mat = 6; }
      vec2 spD = hitSphere(ro, rd, vec3(-9.5, 7.2, -2.0), 1.52);
      if (spD.x > 0.0005 && spD.x < h.t) {
        h.t = spD.x; h.pos = ro + rd * spD.x; h.nrm = normalize(h.pos - vec3(-9.5, 7.2, -2.0)); h.mat = 5;
      }
    }
    considerBox(ro, rd, vec3(8.3, 0.0, 0.8), vec3(9.05, 5.2, 2.2), 23, h);
    considerBox(ro, rd, vec3(9.95, 0.0, 0.8), vec3(10.7, 5.2, 2.2), 23, h);
    considerBox(ro, rd, vec3(8.05, 5.2, 0.65), vec3(10.95, 5.95, 2.35), 19, h);
    considerBox(ro, rd, vec3(-5.0, 0.0, -12.3), vec3(-3.4, 2.2, -10.7), 20, h);
    {
      vec2 spO = hitSphere(ro, rd, vec3(-4.2, 3.65, -11.5), 1.15);
      if (spO.x > 0.0005 && spO.x < h.t) {
        h.t = spO.x; h.pos = ro + rd * spO.x; h.nrm = normalize(h.pos - vec3(-4.2, 3.65, -11.5)); h.mat = 5;
      }
    }
    considerBox(ro, rd, vec3(0.4, 0.0, -12.0), vec3(1.25, 4.4, -11.0), 23, h);
    considerBox(ro, rd, vec3(3.15, 0.0, -12.0), vec3(4.0, 4.4, -11.0), 23, h);
    considerBox(ro, rd, vec3(0.15, 4.4, -12.15), vec3(4.25, 5.15, -10.85), 23, h);
    considerBox(ro, rd, vec3(0.85, 5.15, -12.0), vec3(3.55, 5.75, -11.0), 5, h);
    {
      vec2 spK = hitSphere(ro, rd, vec3(2.2, 2.6, -11.5), 0.56);
      if (spK.x > 0.0005 && spK.x < h.t) {
        h.t = spK.x; h.pos = ro + rd * spK.x; h.nrm = normalize(h.pos - vec3(2.2, 2.6, -11.5)); h.mat = 5;
      }
    }
    considerBox(ro, rd, vec3(5.8, 0.0, -10.4), vec3(7.0, 0.75, -9.2), 20, h);
    considerBox(ro, rd, vec3(6.02, 0.75, -10.18), vec3(6.78, 5.5, -9.42), 19, h);
  }

  // 8. User-placed persistent chiral F-markers (filtered to current sheet & scaled by placement scale!)
  if (uMarkerCount > 0) {
    for (int i = 0; i < 8; i++) {
      if (i >= uMarkerCount) break;
      if (abs(uMarkerSheet[i] - raySheet) > 0.5) continue;
      float ms = max(0.1, uMarkerScale[i]);
      vec3 mp = uMarkerPos[i];
      vec3 mCtr = mp + vec3(0.0, 0.62 * ms, 0.0);
      vec2 bs = hitSphere(ro, rd, mCtr, 1.25 * ms);
      if (bs.y < 0.0 || bs.x >= h.t) continue;
      vec3 mf = uMarkerFwd[i];
      vec3 mr = uMarkerRight[i];

      vec3 nC;
      float tBase = hitCylinderY(ro, rd, mp.xz, mp.y, mp.y + 0.14 * ms, 0.34 * ms, nC);
      if (tBase < h.t) {
        h.t = tBase; h.pos = ro + rd * tBase; h.nrm = nC; h.mat = 5;
      }
      vec3 locO = vec3(dot(ro - mp, mr), ro.y - mp.y, dot(ro - mp, mf)) / ms;
      vec3 locD = vec3(dot(rd, mr), rd.y, dot(rd, mf));
      vec3 locN;
      float tM = hitAABB(locO, locD, vec3(-0.30, 0.14, -0.06), vec3(0.30, 1.08, 0.06), locN) * ms;
      if (tM < h.t) {
        vec3 lp = locO + locD * (tM / ms);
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
      float tFin = hitAABB(locO, locD, vec3(0.30, 0.72, -0.05), vec3(0.50, 0.92, 0.05), locN) * ms;
      if (tFin < h.t) {
        h.t = tFin;
        h.pos = ro + rd * tFin;
        h.nrm = normalize(mr * locN.x + vec3(0.0, 1.0, 0.0) * locN.y + mf * locN.z);
        h.mat = 6;
      }
    }
  }

  return h;
#endif
}

// ── Sky & environment reflection helper ──

vec3 evalSky(vec3 dir) {
  if (uAnomalyKind > 10.5 && uAnomalyKind < 11.5) {
    // Strictly R_z(90°)-invariant luminous sky for Quarter-Turn Atrium rose windows
    float tZ = clamp(abs(dir.z), 0.0, 1.0);
    return mix(uSkyHorizon, uSkyZenith, pow(0.35 + 0.55 * tZ, 0.65)) + uSunCol * pow(tZ, 12.0) * 0.22;
  }
  float y = clamp(dir.y, 0.0, 1.0);
  vec3 sky = mix(uSkyHorizon, uSkyZenith, pow(y, 0.52));
  bool isZenithSun = (uAnomalyKind > 3.5 && uAnomalyKind < 4.5) || (uAnomalyKind > 9.5 && uAnomalyKind < 10.5);
  vec3 sDir = isZenithSun ? vec3(0.0, 1.0, 0.0) : uSunDir;
  float sunAmt = max(dot(dir, sDir), 0.0);
  sky += uSunCol * (pow(sunAmt, 16.0) * 0.28 + smoothstep(0.9975, 0.9994, sunAmt) * 2.2);
  return sky;
}

// ── Physically inspired shading for exterior flat R^3 hits ──

vec3 shadeExterior(Hit h, vec3 rd, float raySheet) {
  vec3 p = h.pos;
  vec3 n = h.nrm;
  vec3 v = -rd;
  vec3 al = vec3(0.75);
  float metal = 0.0;
  float gloss = 0.25;
  float emissive = 0.0;

  bool isRadialCone = (uAnomalyKind > 3.5 && uAnomalyKind < 4.5) || (uAnomalyKind > 9.5 && uAnomalyKind < 10.5);
  bool isScrew  = uAnomalyKind > 5.5 && uAnomalyKind < 6.5;
  bool isQuarterTurn = uAnomalyKind > 10.5 && uAnomalyKind < 11.5;

  if (h.mat == 1) {
    vec2 compCtr = uAnomalyKind > 11.5 ? vec2(0.0, 11.8) : vec2(0.0, 8.4);
    float compRad = uAnomalyKind > 11.5 ? 2.05 : 1.72;
    vec2 relC = p.xz - compCtr;
    float dC = length(relC);
    if (dC < compRad && !isRadialCone && !isScrew) {
      vec2 cuv = vec2((relC.x + compRad) / (2.0 * compRad), (compRad - relC.y) / (2.0 * compRad));
      al = sampleAtlas(2, 1, cuv);
      if (raySheet > 1.5) al *= vec3(1.06, 0.90, 0.92);
      else if (raySheet > 0.5) al *= vec3(0.84, 0.96, 1.04);
      gloss = 0.32;
    } else if (uAnomalyKind > 11.5) {
      // Grand 56m Portal Arboretum paving: honed travertine avenues + stone specimen plazas + botanical garden lawns!
      vec2 tile = p.xz * 0.65;
      vec2 id = floor(tile);
      vec2 f = fract(tile);
      float grout = smoothstep(0.0, 0.032, f.x) * smoothstep(1.0, 0.968, f.x)
                  * smoothstep(0.0, 0.032, f.y) * smoothstep(1.0, 0.968, f.y);
      float tone = 0.90 + 0.18 * h21(id);
      float grain = 0.93 + 0.14 * n2(p.xz * 3.4);
      vec3 stone = vec3(0.58, 0.52, 0.43) * tone * grain * mix(0.54, 1.0, grout);

      bool onMainAve = abs(p.x) < 2.25 && abs(p.z) < 24.5;
      bool onCrossAve = abs(p.z + 0.6) < 1.95 && abs(p.x) < 22.0;
      bool onSouthTerrace = p.z > 9.6 && p.z < 18.2 && abs(p.x) < 7.6;
      bool onMidPlaza = abs(p.x) < 7.8 && p.z > -8.6 && p.z < 9.6;
      bool onNorthPlaza = abs(p.x) < 8.4 && p.z > -20.5 && p.z < -13.2;
      bool onWestWing = abs(p.x + 14.5) < 4.2 && p.z > -6.6 && p.z < 6.4;
      bool onEastWing = abs(p.x - 14.5) < 3.8 && abs(p.z + 0.6) < 4.2;
      bool isStone = onMainAve || onCrossAve || onSouthTerrace || onMidPlaza || onNorthPlaza || onWestWing || onEastWing;

      if (isStone) {
        float runner = (abs(p.x) < 1.85 && abs(p.z) < 24.0) ? 1.0 : 0.0;
        float edgeB = smoothstep(1.60, 1.66, abs(p.x)) * (1.0 - smoothstep(1.78, 1.84, abs(p.x))) * runner;
        al = mix(stone, vec3(0.28, 0.23, 0.17), edgeB * 0.72);
        // Brass/silver threshold bars beneath Hoops I & IV + subtle rings beneath spheres V, VI, VII
        float dSp = min(
          min(length(p.xz - uMouthA.xz), length(p.xz - uMouthB.xz)),
          min(length(p.xz - vec2(-5.2, -16.8)), length(p.xz - vec2(5.2, -16.8)))
        );
        float sRing = exp(-pow((dSp - uROut) / 0.048, 2.0));
        float softSh = 1.0 - 0.22 * exp(-pow(dSp / (uROut * 0.92), 2.2));
        float barI = exp(-pow((p.z - 6.6) / 0.055, 2.0)) * smoothstep(1.65, 1.45, abs(p.x + 4.8));
        float barIV = exp(-pow((p.z + 0.6) / 0.055, 2.0)) * smoothstep(1.68, 1.48, abs(p.x - 14.5));
        al *= softSh;
        al = mix(al, vec3(0.74, 0.54, 0.22), clamp(sRing + barI, 0.0, 1.0) * 0.85);
        al = mix(al, vec3(0.75, 0.80, 0.86), barIV * 0.85);
        metal = max(metal, clamp(sRing + barI + barIV, 0.0, 1.0) * 0.75);
        gloss = max(0.22, clamp(sRing + barI + barIV, 0.0, 1.0) * 0.65);
      } else {
        // Sunlit manicured botanical lawn parterres (shifts cleanly across Sheets 1, 2, 3!)
        float mow = 0.92 + 0.08 * sin(p.x * 1.4) * sin(p.z * 1.4);
        float tuft = 0.84 + 0.30 * n2(p.xz * 4.5);
        vec3 lawnCol = raySheet < 0.5 ? vec3(0.22, 0.36, 0.17)
                     : raySheet < 1.5 ? vec3(0.12, 0.34, 0.26)
                                      : vec3(0.32, 0.21, 0.18);
        al = lawnCol * mow * tuft;
        gloss = 0.08;
      }
    } else if (isRadialCone || isScrew) {
      float rad = length(p.xz);
      float rf = fract(rad * 0.75);
      float rGrout = smoothstep(0.0, 0.032, rf) * smoothstep(1.0, 0.968, rf);
      float rTone = 0.90 + 0.14 * sin(floor(rad * 0.75) * 2.7);
      al = vec3(0.57, 0.51, 0.42) * rTone * mix(0.52, 1.0, rGrout);
      float ringA = isScrew ? exp(-pow((rad - 2.55) / 0.055, 2.0)) : exp(-pow((rad - 1.65) / 0.048, 2.0));
      float ringB = exp(-pow((rad - 6.0) / 0.055, 2.0));
      float brassRing = clamp(ringA + ringB, 0.0, 1.0);
      al = mix(al, vec3(0.74, 0.54, 0.22), brassRing * 0.85);
      metal = max(metal, brassRing * 0.78);
      gloss = max(0.22, brassRing * 0.68);
    } else {
      vec2 tile = p.xz * 0.72;
      vec2 id = floor(tile);
      vec2 f = fract(tile);
      float grout = smoothstep(0.0, 0.032, f.x) * smoothstep(1.0, 0.968, f.x)
                  * smoothstep(0.0, 0.032, f.y) * smoothstep(1.0, 0.968, f.y);
      float tone = 0.88 + 0.22 * h21(id);
      float grain = 0.92 + 0.16 * n2(p.xz * 3.8);
      float runner = (abs(p.x) < 1.62 && abs(p.z) < 14.5) ? 1.0 : 0.0;
      float edgeBand = smoothstep(1.38, 1.44, abs(p.x)) * (1.0 - smoothstep(1.56, 1.62, abs(p.x))) * runner;
      vec3 baseStone = mix(vec3(0.54, 0.48, 0.39), vec3(0.62, 0.55, 0.45), runner * 0.55);
      al = mix(baseStone * tone * grain, vec3(0.28, 0.23, 0.18), edgeBand * 0.72);
      al *= mix(0.50, 1.0, grout);
      if (uAnomalyKind > 2.5 && uAnomalyKind < 4.5) {
        float dP = length(p.xz);
        float pRing = exp(-pow((dP - 1.65) / 0.048, 2.0));
        al = mix(al, vec3(0.72, 0.52, 0.22), pRing * 0.85);
        metal = max(metal, pRing * 0.78);
        gloss = max(gloss, pRing * 0.65);
      } else if (uAnomalyKind > 4.5 && uAnomalyKind < 5.5) {
        float bar = exp(-pow(p.z / 0.055, 2.0)) * smoothstep(uRingParams.x + 0.22, uRingParams.x + 0.04, abs(p.x));
        al = mix(al, vec3(0.74, 0.54, 0.22), bar * 0.82);
        metal = max(metal, bar * 0.72);
        gloss = max(gloss, bar * 0.65);
      } else if (uAnomalyKind > 8.5 && uAnomalyKind < 9.5) {
        float bA = exp(-pow(p.z / 0.055, 2.0)) * smoothstep(uRingParams.x + 0.20, uRingParams.x + 0.02, abs(p.x + 2.15));
        float bB = exp(-pow(p.z / 0.055, 2.0)) * smoothstep(uRingParams.x + 0.20, uRingParams.x + 0.02, abs(p.x - 2.15));
        al = mix(al, vec3(0.76, 0.56, 0.22), bA * 0.85);
        al = mix(al, vec3(0.74, 0.79, 0.84), bB * 0.85);
        metal = max(metal, max(bA, bB) * 0.75);
      } else if (uAnomalyKind > 11.5) {
        float dM = min(length(p.xz - uMouthA.xz), length(p.xz - uMouthB.xz));
        float ring = exp(-pow((dM - uROut) / 0.045, 2.0));
        float softSh = 1.0 - 0.22 * exp(-pow(dM / (uROut * 0.92), 2.2));
        float bar = exp(-pow((p.z - 3.6) / 0.055, 2.0)) * smoothstep(uRingParams.x + 0.20, uRingParams.x + 0.02, abs(p.x + 3.8));
        al *= softSh;
        al = mix(al, vec3(0.70, 0.51, 0.22), clamp(ring + bar, 0.0, 1.0) * 0.85);
        metal = max(metal, clamp(ring + bar, 0.0, 1.0) * 0.75);
      } else if (uAnomalyKind < 2.5 && (uPavilionWalls < 0.5 || uAnomalyKind > 0.5)) {
        float dMA = length(p.xz - uMouthA.xz);
        float dM = uAnomalyKind < 0.5 ? min(dMA, length(p.xz - uMouthB.xz)) : dMA;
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
    float hc = (isRadialCone || isScrew) ? (atan(p.x, p.z) * COURT_HALF) : (abs(n.x) > 0.5 ? p.z : p.x);
    float row = floor(p.y * 2.1);
    float col = floor(hc * 1.05 + mod(row, 2.0) * 0.5);
    vec2 mf = fract(vec2(hc * 1.05 + mod(row, 2.0) * 0.5, p.y * 2.1));
    float mortar = smoothstep(0.0, 0.038, mf.x) * smoothstep(1.0, 0.962, mf.x)
                 * smoothstep(0.0, 0.058, mf.y) * smoothstep(1.0, 0.942, mf.y);
    float tone = isRadialCone ? (0.92 + 0.12 * sin(row * 1.9)) : (0.86 + 0.24 * h21(vec2(col, row)));
    float tex = isRadialCone ? 1.0 : (0.88 + 0.24 * n2(vec2(hc, p.y) * 4.5));
    al = vec3(0.65, 0.58, 0.47) * tone * tex * mix(0.56, 1.0, mortar);
    gloss = 0.16;
  } else if (h.mat == 3) {
    // Patinated architectural bronze
    al = vec3(0.26, 0.21, 0.16);
    metal = 0.85;
    gloss = 0.62;
  } else if (h.mat == 4) {
    // Warm Tuscan terracotta brickwork (West Clock Tower / Sheet 2 Pyramid)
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
    // Kiln-fired glazed cobalt ceramic obelisk / reflecting pool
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
  } else if (h.mat == 18) {
    // Sheet 2 glazed celadon-jade architectural tile
    float glaze = 0.88 + 0.24 * n2(vec2(p.x + p.z, p.y) * 3.1);
    al = vec3(0.10, 0.46, 0.36) * glaze;
    gloss = 0.82;
  } else if (h.mat == 19) {
    // Sheet 2 brushed silver / pewter metal
    al = vec3(0.76, 0.81, 0.86);
    metal = 0.94;
    gloss = 0.84;
  } else if (h.mat == 20) {
    // Sheet 2 carved dark obsidian / slate monolith
    float grain = 0.86 + 0.22 * n2(vec2(p.x + p.z, p.y) * 4.2);
    al = vec3(0.11, 0.13, 0.18) * grain;
    gloss = 0.65;
  } else if (h.mat == 21) {
    // Central fluted cream Carrara marble column (vertical classical flutes!)
    float ang = atan(p.x, p.z);
    float flute = 0.88 + 0.12 * cos(ang * 16.0);
    float band = 1.0 - 0.12 * smoothstep(0.95, 1.0, fract(p.y * 0.95));
    float vein = 0.92 + 0.14 * n2(vec2(ang * 2.4, p.y * 1.8));
    al = vec3(0.78, 0.74, 0.66) * flute * band * vein;
    gloss = 0.46;
  } else if (h.mat == 22) {
    float storyIdx = floor((p.y + 0.25) / max(1.0, uScrewH));
    float cyc = mod(storyIdx, 4.0);
    vec3 sCol = cyc < 0.5 ? vec3(0.70, 0.22, 0.14)
              : cyc < 1.5 ? vec3(0.11, 0.30, 0.68)
              : cyc < 2.5 ? vec3(0.10, 0.52, 0.38)
                          : vec3(0.78, 0.56, 0.16);
    float glaze = 0.90 + 0.18 * n2(vec2(p.x + p.z, p.y) * 3.0);
    al = sCol * glaze;
    gloss = 0.84;
  } else if (h.mat == 23) {
    float grain = 0.88 + 0.22 * n2(vec2(p.x + p.z, p.y) * 3.6);
    al = vec3(0.54, 0.11, 0.15) * grain;
    gloss = 0.72;
  } else if (h.mat == 24) {
    float lat = abs(n.y) > 0.5 ? p.x : p.y;
    vec2 tile = vec2(lat, p.z) * 0.75;
    vec2 id = floor(tile);
    vec2 f = fract(tile);
    float grout = smoothstep(0.0, 0.036, f.x) * smoothstep(1.0, 0.964, f.x)
                * smoothstep(0.0, 0.036, f.y) * smoothstep(1.0, 0.964, f.y);
    float tone = 0.90 + 0.16 * h21(id);
    vec3 sideTint = n.y > 0.5 ? vec3(0.68, 0.24, 0.16)
                  : n.x < -0.5 ? vec3(0.12, 0.30, 0.66)
                  : n.y < -0.5 ? vec3(0.10, 0.48, 0.36)
                               : vec3(0.74, 0.54, 0.18);
    float runnerEdge = smoothstep(1.42, 1.50, abs(lat)) * (1.0 - smoothstep(1.76, 1.84, abs(lat)));
    float outerBand = smoothstep(4.35, 4.45, abs(lat));
    vec3 trav = vec3(0.64, 0.58, 0.49) * tone;
    al = mix(trav, sideTint, clamp(runnerEdge * 0.92 + outerBand * 0.72, 0.0, 1.0)) * mix(0.54, 1.0, grout);
    gloss = 0.28;
  } else if (h.mat >= 25 && h.mat <= 32) {
    // Arboretum bronze-framed porcelain museum specimen plaques (Rows 2 & 3 of 4x4 atlas!)
    int pIdx = h.mat - 25;
    int pCol = pIdx - (pIdx / 4) * 4;
    int pRow = 2 + (pIdx / 4);
    al = sampleAtlas(pCol, pRow, h.uv);
    gloss = 0.44;
    emissive = 0.04;
  }

  vec3 sunDir = isRadialCone ? vec3(0.0, 1.0, 0.0) : (isQuarterTurn ? vec3(0.0, 0.0, 1.0) : uSunDir);
  float sunVis = 1.0;
  float ndl = max(dot(n, sunDir), 0.0);
  if (ndl > 0.001 && uQuality >= 0.5) {
    sunVis = traceSunShadow(p + n * 0.015, sunDir, raySheet);
  }

  vec3 rv = reflect(-v, n);
  vec3 envR = evalSky(rv);
  float cv = max(dot(n, v), 0.0);
  vec3 H = normalize(sunDir + v);
  float specPow = mix(14.0, 180.0, gloss * gloss);
  float spe = pow(max(dot(n, H), 0.0), specPow) * ndl * sunVis;

  vec3 amb = isQuarterTurn
    ? (mix(uAmbientCol * 1.1, uSkyHorizon * 0.85, 0.55) * (0.75 + 0.35 * cv))
    : mix(uAmbientCol * 0.62, uAmbientCol * 1.18, n.y * 0.5 + 0.5);
  if (isRadialCone) {
    float sideMask = 1.0 - abs(n.y);
    amb += mix(uSkyHorizon, uSunCol, 0.45) * sideMask * (0.42 + 0.24 * cv);
  }
  float floorAO = (!isQuarterTurn && h.mat != 1) ? smoothstep(0.0, 0.55, p.y) : 1.0;
  amb *= mix(0.68, 1.0, floorAO);

  // Subtle warm spill light from the pavilion portals onto nearby alcove surfaces (Stone Room mode only)
  vec3 spill = vec3(0.0);
  if (uAnomalyKind < 0.5 && uPavilionWalls > 0.5) {
    float dA = length(p - (uMouthA + vec3(0.0, 0.2, 1.6)));
    float dB = length(p - (uMouthB + vec3(0.0, 0.2, -1.6)));
    float spAtt = (1.0 / (1.0 + dA * dA * 0.22) + 1.0 / (1.0 + dB * dB * 0.22)) * uSconceGain * 0.35;
    spill = vec3(1.0, 0.68, 0.36) * spAtt;
  }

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

#if defined(MODE_THROAT) || defined(MODE_ARBORETUM) || defined(MODE_ALL)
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
#endif

#if defined(MODE_BAG) || defined(MODE_ARBORETUM) || defined(MODE_ALL)
// ── Physically grounded shading for the cavernous Bigger-Inside Bag-of-Gold Rotunda ──
// hitKind: 1 = inlaid marble floor & golden origin medallion, 2 = coffered dome & oculus skylight,
//          3 = fluted marble colonnade pillars (12 around belly), 4 = bronze neck threshold ring

vec3 shadeBagInterior(float ell, vec3 u, float yHeight, float hFloor, float hCeil, float domLim, int hitKind) {
  float az = atan(u.x, u.z);
  vec3 al = vec3(0.70, 0.64, 0.54);
  float metal = 0.0;
  float gloss = 0.28;
  float emissive = 0.0;

  if (hitKind == 1) {
    // Rotunda marble floor with golden sunburst medallion centered at smooth origin ell = 0!
    if (ell < 1.38) {
      float star = 0.5 + 0.5 * cos(az * 12.0);
      float innerGold = 1.0 - smoothstep(0.32, 0.38, ell);
      float ring1 = exp(-pow((ell - 0.85) / 0.045, 2.0));
      float ring2 = exp(-pow((ell - 1.32) / 0.055, 2.0));
      float rayMask = smoothstep(0.45, 0.85, star) * smoothstep(0.34, 0.48, ell) * (1.0 - smoothstep(1.20, 1.32, ell));
      al = mix(vec3(0.84, 0.78, 0.68), vec3(0.12, 0.26, 0.52), rayMask * 0.75);
      float gold = clamp(innerGold + ring1 + ring2, 0.0, 1.0);
      al = mix(al, vec3(0.92, 0.70, 0.24), gold);
      metal = gold * 0.92;
      gloss = mix(0.48, 0.86, gold);
    } else {
      // Concentric physical-meter marble slabs + 24 radial bronze inlay rays
      float rf = fract(ell * 1.15);
      float rGrout = smoothstep(0.0, 0.04, rf) * smoothstep(1.0, 0.96, rf);
      float sector = fract((az / 6.2831853 + 0.5) * 24.0);
      float aGrout = smoothstep(0.0, 0.035, sector) * smoothstep(1.0, 0.965, sector);
      float checker = mod(floor(ell * 1.15) + floor((az / 6.2831853 + 0.5) * 24.0), 2.0);
      vec3 lightM = vec3(0.76, 0.70, 0.60);
      vec3 darkM  = vec3(0.54, 0.49, 0.43);
      al = mix(lightM, darkM, checker * 0.55) * mix(0.46, 1.0, rGrout * aGrout);
      // Bronze threshold band right inside the neck lip
      float rim = smoothstep(domLim - 0.24, domLim - 0.14, ell);
      al = mix(al, vec3(0.76, 0.56, 0.22), rim * 0.88);
      metal = max(metal, rim * 0.85);
      gloss = mix(0.42, 0.80, rim);
    }
  } else if (hitKind == 2) {
    // Vaulted coffered stone dome + radiant sunlit oculus skylight at ell = 0!
    if (ell < 1.52) {
      float ring = exp(-pow((ell - 1.44) / 0.075, 2.0));
      vec3 oculus = mix(vec3(1.12, 1.06, 0.95), uSkyHorizon * 1.25, clamp(ell / 1.44, 0.0, 1.0));
      al = mix(oculus, vec3(0.88, 0.66, 0.24), ring);
      metal = ring * 0.92;
      emissive = (1.0 - ring) * 0.85;
      gloss = 0.65;
    } else {
      float cfR = abs(fract(ell * 1.05 + 0.5) - 0.5);
      float cfA = abs(fract((az / 6.2831853 + 0.5) * 12.0 + 0.5) - 0.5);
      float coffer = smoothstep(0.08, 0.17, min(cfR, cfA));
      float ribGold = 1.0 - smoothstep(0.03, 0.065, cfA);
      al = mix(vec3(0.42, 0.36, 0.30), vec3(0.68, 0.61, 0.50), coffer);
      al = mix(al, vec3(0.78, 0.58, 0.24), ribGold * 0.82);
      metal = ribGold * 0.80;
      gloss = mix(0.24, 0.72, ribGold);
    }
  } else if (hitKind == 3) {
    // 12 classical fluted marble columns around the giant belly!
    float localPhi = mod(az, 0.52359878) - 0.26179939;
    float flute = 0.86 + 0.14 * cos(localPhi * 96.0);
    if (yHeight < -hFloor + 0.22 || yHeight > hCeil - 0.24) {
      al = vec3(0.78, 0.58, 0.22);
      metal = 0.90;
      gloss = 0.80;
    } else {
      float band = 0.94 + 0.06 * sin(yHeight * 4.5);
      al = vec3(0.84, 0.79, 0.70) * flute * band;
      gloss = 0.45;
    }
  } else {
    // Sculpted patinated bronze & gold neck surround
    al = vec3(0.36, 0.28, 0.18);
    metal = 0.86;
    gloss = 0.68;
  }

  // Illumination inside the Bag of Gold: bright overhead oculus skylight at ell = 0 + warm colonnade sconces + daylight from the neck
  float oculusLight = 1.35 / (1.0 + ell * ell * 0.10);
  float neckDay = exp(-max(0.0, domLim - ell) * 0.55) * 0.72;
  float bellyWarm = exp(-pow((ell - uBagParams.z) / 1.8, 2.0)) * 0.55 * uSconceGain;

  vec3 lightCol = vec3(1.06, 0.98, 0.88) * oculusLight
                + mix(uSkyHorizon, uSunCol, 0.45) * neckDay
                + vec3(1.0, 0.68, 0.34) * bellyWarm
                + uAmbientCol * 0.58;

  if (hitKind == 3) {
    // Subtle cylindrical shading around each column (bright side toward center oculus!)
    float faceCenter = clamp(0.65 - 0.35 * sign(ell - uBagParams.z), 0.35, 1.0);
    lightCol *= faceCenter;
  }

  vec3 die = al * lightCol;
  vec3 met = al * (lightCol * 0.45 + vec3(0.95, 0.84, 0.64) * (0.38 + 0.42 * oculusLight));
  return mix(die, met, metal) + al * emissive;
}

// ── Exact 2D planar conserved-angular-momentum geodesic integrator inside the Bag of Gold ──
// Returns 1 if it hit interior rotunda architecture (wallCol written), 2 if exited back to flat R^3.

int integrateBag(
  float ell0, vec3 u0, float vEll0, vec3 vPerp0,
  out vec3 wallCol, out vec3 outRo, out vec3 outRd
) {
  wallCol = vec3(0.0);
  outRo = vec3(0.0);
  outRd = vec3(0.0, 0.0, -1.0);

  float bellyR = uBagParams.x;
  float rNeck  = uBagParams.y;
  float ell1   = uBagParams.z;
  float ell2   = uBagParams2.x;
  float lTotal = uBagParams2.z;

  float hFloor = min(1.18, rNeck * 0.92);
  float hCeil  = min(2.35, bellyR * 0.78);
  float domLim = ell2 - 0.10;

  float r0 = max(0.002, evalBagProfile(ell0).x);
  float vpMag = length(vPerp0);
  float b = r0 * vpMag;
  float b2 = b * b;
  vec3 e1 = u0;
  vec3 e2 = vpMag > 1e-6 ? (vPerp0 / vpMag) : vec3(0.0);

  float ell = ell0;
  float vEll = vEll0;
  float phi = 0.0;
  vec3 uCur = u0;
  float rCur = r0;
  float yCur = rCur * uCur.y;

  int maxSteps = uQuality < 0.5 ? 64 : (uQuality < 1.5 ? 92 : 124);
  float stepFrac = uQuality < 0.5 ? 0.30 : (uQuality < 1.5 ? 0.22 : 0.17);

  for (int i = 0; i < 124; i++) {
    if (i >= maxSteps) break;
    float nxtEll, nxtVEll, nxtPhi;

    if (ell < 0.38 && vEll < 0.15) {
      // Smooth pole-free local Cartesian pass near the regular Euclidean origin ell = 0!
      float h = 0.10;
      float cp = cos(phi), sp = sin(phi);
      float x = ell * cp;
      float y = ell * sp;
      float vt = b / max(ell, 0.002);
      float vx = vEll * cp - vt * sp;
      float vy = vEll * sp + vt * cp;
      x += vx * h;
      y += vy * h;
      nxtEll = max(0.001, length(vec2(x, y)));
      nxtPhi = atan(y, x);
      nxtVEll = clamp((x * vx + y * vy) / nxtEll, -1.0, 1.0);
    } else {
      vec2 p0 = evalBagProfile(ell);
      float rNow = max(0.02, p0.x);
      float h = clamp(rNow * stepFrac, 0.03, 0.34);
      float invR0 = 1.0 / rNow;
      float a0 = p0.y * b2 * invR0 * invR0 * invR0;
      float ellMid = max(0.015, ell + 0.5 * h * vEll + 0.125 * h * h * a0);
      vec2 pMid = evalBagProfile(ellMid);
      float invRMid = 1.0 / max(0.02, pMid.x);
      float invR2Mid = invRMid * invRMid;
      float aMid = pMid.y * b2 * invR2Mid * invRMid;

      nxtEll = ell + h * (vEll + 0.5 * h * a0);
      nxtVEll = vEll + h * aMid;
      nxtPhi = phi + h * b * invR2Mid;
      if (nxtEll < 0.0) {
        nxtEll = -nxtEll;
        nxtVEll = -nxtVEll;
        nxtPhi += 3.14159265;
      }
    }

    vec3 uNxt = cos(nxtPhi) * e1 + sin(nxtPhi) * e2;
    float rNxt = evalBagProfile(nxtEll).x;
    float yNxt = rNxt * uNxt.y;

    // Check interior rotunda architecture strictly inside the neck (ell < domLim)
    if (ell < domLim || nxtEll < domLim) {
      // Sculpted neck entrance lip if crossing domLim while outside [ -hFloor, +hCeil ]
      if (ell >= domLim && nxtEll < domLim && (yNxt < -hFloor || yNxt > hCeil)) {
        wallCol = shadeBagInterior(domLim, uNxt, yNxt, hFloor, hCeil, domLim, 4);
        return 1;
      }

      // 1. Floor hit: y crosses -hFloor
      if (yCur >= -hFloor && yNxt < -hFloor) {
        float frac = clamp((-hFloor - yCur) / min(-1e-6, yNxt - yCur), 0.0, 1.0);
        float hEll = mix(ell, nxtEll, frac);
        if (hEll < domLim) {
          float hPhi = mix(phi, nxtPhi, frac);
          vec3 hU = normalize(cos(hPhi) * e1 + sin(hPhi) * e2);
          wallCol = shadeBagInterior(hEll, hU, -hFloor, hFloor, hCeil, domLim, 1);
          return 1;
        }
      }

      // 2. Coffered dome ceiling & oculus skylight hit: y crosses +hCeil
      if (yCur <= hCeil && yNxt > hCeil) {
        float frac = clamp((hCeil - yCur) / max(1e-6, yNxt - yCur), 0.0, 1.0);
        float hEll = mix(ell, nxtEll, frac);
        if (hEll < domLim) {
          float hPhi = mix(phi, nxtPhi, frac);
          vec3 hU = normalize(cos(hPhi) * e1 + sin(hPhi) * e2);
          wallCol = shadeBagInterior(hEll, hU, hCeil, hFloor, hCeil, domLim, 2);
          return 1;
        }
      }

      // 3. 12 classical marble colonnade pillars at belly ell = ell1
      if ((abs(ell - ell1) < 0.72 || abs(nxtEll - ell1) < 0.72) && yNxt > -hFloor && yNxt < hCeil) {
        float azN = atan(uNxt.x, uNxt.z);
        float dPhiN = mod(azN, 0.52359878) - 0.26179939;
        float dArcN = rNxt * length(uNxt.xz) * dPhiN;
        float fN = length(vec2(nxtEll - ell1, dArcN)) - 0.23;
        if (fN < 0.0) {
          float azC = atan(uCur.x, uCur.z);
          float dPhiC = mod(azC, 0.52359878) - 0.26179939;
          float dArcC = rCur * length(uCur.xz) * dPhiC;
          float fC = length(vec2(ell - ell1, dArcC)) - 0.23;
          float frac = clamp(fC / max(fC - fN, 1e-6), 0.0, 1.0);
          float hEll = mix(ell, nxtEll, frac);
          float hPhi = mix(phi, nxtPhi, frac);
          vec3 hU = normalize(cos(hPhi) * e1 + sin(hPhi) * e2);
          float hY = mix(yCur, yNxt, frac);
          wallCol = shadeBagInterior(hEll, hU, hY, hFloor, hCeil, domLim, 3);
          return 1;
        }
      }
    }

    // 4. Exit back into exterior flat R^3 at ell = lTotal
    if (nxtEll >= lTotal && nxtVEll > 0.0) {
      float frac = clamp((lTotal - ell) / max(1e-6, nxtEll - ell), 0.0, 1.0);
      float exPhi = mix(phi, nxtPhi, frac);
      float exVEll = mix(vEll, nxtVEll, frac);
      vec3 exU = normalize(cos(exPhi) * e1 + sin(exPhi) * e2);
      vec3 exT = -sin(exPhi) * e1 + cos(exPhi) * e2;
      vec3 exVP = exT * (b / uROut);
      float invL = inversesqrt(max(1e-12, exVEll * exVEll + dot(exVP, exVP)));
      vec3 bagCenter = uAnomalyKind > 11.5 ? uMouthB : uMouthA;
      outRo = bagCenter + exU * (uROut + 0.004);
      outRd = normalize((exVEll * invL) * exU + exVP * invL);
      return 2;
    }

    ell = nxtEll;
    vEll = nxtVEll;
    phi = nxtPhi;
    uCur = uNxt;
    rCur = rNxt;
    yCur = yNxt;
  }

  wallCol = vec3(0.45, 0.39, 0.32) * (0.45 + 0.35 * uSconceGain);
  return 1;
}
#endif

#if defined(MODE_THROAT) || defined(MODE_ARBORETUM) || defined(MODE_ALL)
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
  vec3 ctrA, vec3 ctrB, vec3 glue,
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

    if (uAnomalyKind < 0.5 && uPavilionWalls > 0.5) {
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
        outRo = ctrA + exU * (uROut + 0.004);
        outRd = normalize(-exVEll * exU + exVP);
      } else {
        vec3 nB = glue * exU;
        outRo = ctrB + nB * (uROut + 0.004);
        outRd = normalize(exVEll * nB + glue * exVP);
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
#endif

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
  extHit.t = INF;
  extHit.pos = vec3(0.0);
  extHit.nrm = vec3(0.0, 1.0, 0.0);
  extHit.mat = 0;
  extHit.uv = vec2(0.0);
  vec3 extRo = uCamPos;
  vec3 extRd = normalize(uCamFwd + uCamRight * screen.x + uCamUp * screen.y);
  float raySheet = uCamSheet;

  bool enterThroat = uInThroat > 0.5;
  bool useBagIntegrator = (uAnomalyKind > 1.5 && uAnomalyKind < 2.5)
    || (uAnomalyKind > 11.5 && uThroatMode > 0.5 && uThroatMode < 1.5);
  vec3 thCtrA = uMouthA;
  vec3 thCtrB = (uAnomalyKind > 0.5 && uAnomalyKind < 1.5) ? uMouthA : uMouthB;
  vec3 thGlue = uGluing;
#if defined(MODE_ARBORETUM) || defined(MODE_ALL)
  if (uAnomalyKind > 11.5 && uInThroat > 0.5) {
    if (uThroatMode < 0.5) {
      thCtrA = uMouthA; thCtrB = uMouthA; thGlue = vec3(-1.0);
    } else if (uThroatMode >= 1.5) {
      thCtrA = vec3(-5.2, 1.56, -16.8);
      thCtrB = vec3( 5.2, 1.56, -16.8);
      thGlue = vec3(-1.0, 1.0, -1.0);
    }
  }
#endif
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
  }

  // Dynamic 2-pass loop -> SINGLE traceExterior call site in the entire shader (halves compile IR!)
  int maxPass = uResolution.x > 0.0 ? 2 : 1;
  for (int pass = 0; pass < 2; pass++) {
    if (pass >= maxPass) break;
    if (!(pass == 0 && enterThroat)) {
      extHit = traceExterior(extRo, extRd, raySheet);
    }
    if (pass == 1) {
      needExteriorShade = true;
      break;
    }

    bool needSecondTrace = false;
    if (!enterThroat) {
#if defined(MODE_THROAT) || defined(MODE_BAG) || defined(MODE_ALL)
#if defined(MODE_ALL)
      if (uAnomalyKind < 2.5) {
#endif
        vec2 sA = hitSphere(extRo, extRd, uMouthA, uROut);
        float tA = sA.x > 0.0005 ? sA.x : INF;
        float tB = INF;
#if defined(MODE_THROAT) || defined(MODE_ALL)
        if (uAnomalyKind < 0.5) {
          vec2 sB = hitSphere(extRo, extRd, uMouthB, uROut);
          tB = sB.x > 0.0005 ? sB.x : INF;
        }
#endif
        float tMouth = min(tA, tB);
        if (tMouth < extHit.t) {
          bool hitA = tA <= tB;
          vec3 mp = extRo + extRd * tMouth;
#if defined(MODE_BAG)
          tU = normalize(mp - uMouthA);
          float rad = dot(extRd, tU);
          tEll = uBagParams2.z - 0.001;
          tVEll = rad;
          tVPerp = extRd - rad * tU;
          useBagIntegrator = true;
#else
          if (uAnomalyKind > 1.5) {
            tU = normalize(mp - uMouthA);
            float rad = dot(extRd, tU);
            tEll = uBagParams2.z - 0.001;
            tVEll = rad;
            tVPerp = extRd - rad * tU;
            useBagIntegrator = true;
          } else if (hitA) {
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
#endif
          float invL = inversesqrt(max(1e-12, tVEll * tVEll + dot(tVPerp, tVPerp)));
          tVEll *= invL;
          tVPerp *= invL;
          entryImpactB = uROut * length(tVPerp);
          enterThroat = true;
        } else {
          needExteriorShade = true;
          break;
        }
#if defined(MODE_ALL)
      } else
#endif
#endif

#if defined(MODE_COURTYARD) || defined(MODE_ALL)
      if (uAnomalyKind < 3.5) {
        float tCut = rayHitHalfPlane(extRo, extRd, 3.14159265, uPillarCore);
        if (tCut < extHit.t) {
          extRo = extRo + extRd * (tCut + 0.002);
          raySheet = 1.0 - raySheet;
          needSecondTrace = true;
        } else { needExteriorShade = true; break; }
      } else if (uAnomalyKind < 4.5) {
        float thetaLim = 3.14159265 - 0.5 * uDeficitRad;
        float tPos = rayHitHalfPlane(extRo, extRd,  thetaLim, uPillarCore);
        float tNeg = rayHitHalfPlane(extRo, extRd, -thetaLim, uPillarCore);
        float tCut = min(tPos, tNeg);
        if (tCut < extHit.t) {
          float rotRad = (tPos <= tNeg ? 1.0 : -1.0) * uDeficitRad;
          vec3 hp = extRo + extRd * tCut;
          extRo = rotYTheta(hp, rotRad);
          extRd = rotYTheta(extRd, rotRad);
          extRo += extRd * 0.002;
          needSecondTrace = true;
        } else { needExteriorShade = true; break; }
      } else if (uAnomalyKind < 5.5) {
        float tDisk = rayHitRingDiskAt(extRo, extRd, vec3(0.0, uRingParams.z, 0.0), uRingParams.x);
        if (tDisk < extHit.t) {
          extRo = extRo + extRd * (tDisk + 0.002);
          raySheet = 1.0 - raySheet;
          needSecondTrace = true;
        } else { needExteriorShade = true; break; }
      } else if (uAnomalyKind < 8.5) {
        float tA = rayHitRectPortalAtX(extRo, extRd, uDoorA, 0.0);
        float tB = rayHitRectPortalAtX(extRo, extRd, uDoorB, 0.0);
        float tDoor = min(tA, tB);
        if (tDoor < extHit.t) {
          bool hitA = tA <= tB;
          vec3 hp = extRo + extRd * tDoor;
          float mult = hitA ? (1.0 / uDoorScale) : uDoorScale;
          float outZ = hitA ? uDoorB.x : uDoorA.x;
          float epsZ = extRd.z >= 0.0 ? 0.004 : -0.004;
          extRo = vec3(uDoorMirror * hp.x * mult, hp.y * mult, outZ + epsZ);
          extRd = normalize(vec3(uDoorMirror * extRd.x, extRd.y, extRd.z));
          needSecondTrace = true;
        } else { needExteriorShade = true; break; }
      } else if (uAnomalyKind < 9.5) {
        float tA = rayHitRingDiskAt(extRo, extRd, vec3(-2.15, uRingParams.z, 0.0), uRingParams.x);
        float tB = rayHitRingDiskAt(extRo, extRd, vec3( 2.15, uRingParams.z, 0.0), uRingParams.x);
        float tD = min(tA, tB);
        if (tD < extHit.t) {
          bool hitA = tA <= tB;
          float nextSheet = hitA
            ? (raySheet < 0.5 ? 1.0 : (raySheet < 1.5 ? 0.0 : 2.0))
            : (raySheet > 1.5 ? 1.0 : (raySheet > 0.5 ? 2.0 : 0.0));
          if (abs(nextSheet - raySheet) > 0.5) {
            extRo = extRo + extRd * (tD + 0.002);
            raySheet = nextSheet;
            needSecondTrace = true;
          } else { needExteriorShade = true; break; }
        } else { needExteriorShade = true; break; }
      } else {
        // Hyperbolic Saddle Pillar (10)
        float halfE = 0.5 * uDeficitRad;
        float rot = 3.14159265 - halfE;
        if (raySheet < 0.5) {
          float tCut = rayHitHalfPlane(extRo, extRd, 3.14159265, uPillarCore);
          if (tCut < extHit.t) {
            float sgn = extRd.x < 0.0 ? 1.0 : -1.0;
            vec3 hp = extRo + extRd * tCut;
            extRo = rotYTheta(hp, sgn * rot);
            extRd = rotYTheta(extRd, sgn * rot);
            extRo += extRd * 0.002;
            raySheet = 1.0;
            float tExit = rayHitHalfPlane(extRo, extRd, sgn * halfE, uPillarCore);
            if (tExit < INF) {
              float tLim = INF;
              if (extRd.y < -1e-6 && extRo.y > 0.0005) tLim = min(tLim, -extRo.y / extRd.y);
              vec3 nTmp;
              tLim = min(tLim, hitAABB(extRo, extRd, vec3(-1.85, 0.0, 7.85), vec3(1.85, 7.1, 11.15), nTmp));
              float aC = dot(extRd.xz, extRd.xz);
              if (aC > 1e-8) {
                float bC = dot(extRo.xz, extRd.xz);
                float dC = bC * bC - aC * (dot(extRo.xz, extRo.xz) - COURT_HALF * COURT_HALF);
                if (dC >= 0.0) tLim = min(tLim, (-bC + sqrt(dC)) / aC);
              }
              if (tExit < tLim) {
                vec3 hp2 = extRo + extRd * tExit;
                extRo = rotYTheta(hp2, sgn * rot);
                extRd = rotYTheta(extRd, sgn * rot);
                extRo += extRd * 0.002;
                raySheet = 0.0;
              }
            }
            needSecondTrace = true;
          } else { needExteriorShade = true; break; }
        } else {
          float tPos = rayHitHalfPlane(extRo, extRd,  halfE, uPillarCore);
          float tNeg = rayHitHalfPlane(extRo, extRd, -halfE, uPillarCore);
          float tCut = min(tPos, tNeg);
          if (tCut < extHit.t) {
            float sgn = tPos <= tNeg ? 1.0 : -1.0;
            vec3 hp = extRo + extRd * tCut;
            extRo = rotYTheta(hp, sgn * rot);
            extRd = rotYTheta(extRd, sgn * rot);
            extRo += extRd * 0.002;
            raySheet = 0.0;
            needSecondTrace = true;
          } else { needExteriorShade = true; break; }
        }
      }
#endif

#if defined(MODE_SCREW)
      float tCut = rayHitHalfPlane(extRo, extRd, 3.14159265, uPillarCore);
      if (tCut < extHit.t) {
        extRo = extRo + extRd * (tCut + 0.002);
        extRo.y += (extRd.x < 0.0 ? uScrewH : -uScrewH);
        needSecondTrace = true;
      } else { needExteriorShade = true; break; }
#endif

#if defined(MODE_QUARTER_TURN)
      float tS = INF, tN = INF;
      if (abs(extRd.z) > 1e-7) {
        float ts = (3.5 - extRo.z) / extRd.z;
        if (ts > 0.0005 && inQuarterTurnAperture(extRo.xy + extRd.xy * ts)) tS = ts;
        float tn = (-3.5 - extRo.z) / extRd.z;
        if (tn > 0.0005 && inQuarterTurnAperture(extRo.xy + extRd.xy * tn)) tN = tn;
      }
      float tD = min(tS, tN);
      if (tD < extHit.t) {
        bool hitS = tS <= tN;
        float sgn = hitS ? 1.0 : -1.0;
        vec3 hp = extRo + extRd * tD;
        float outZ = hitS ? -3.5 : 3.5;
        float epsZ = extRd.z >= 0.0 ? 0.004 : -0.004;
        extRo = rollZ90(vec3(hp.xy, outZ + epsZ), sgn);
        extRd = normalize(rollZ90(extRd, sgn));
        needSecondTrace = true;
      } else { needExteriorShade = true; break; }
#endif

#if defined(MODE_ARBORETUM)
      // Grand Portal Arboretum (12): 7 disjoint specimens + compositional flat -> sphere ray-tracing!
      float tRing = rayHitRingDiskAt(extRo, extRd, vec3(-4.8, 1.56, 6.6), 1.45);
      float tTwin = rayHitRingDiskAt(extRo, extRd, vec3(14.5, 1.56, -0.6), 1.48);
      float tDoorA = rayHitRectPortalAtX(extRo, extRd, vec3(7.6, 1.42, 3.00), 4.8);
      float tDoorB = rayHitRectPortalAtX(extRo, extRd, vec3(2.4, 1.42, 3.00), 4.8);
      float tScaleA = rayHitRectPortalAtX(extRo, extRd, vec3(2.4, 1.65, 3.30), -14.5);
      float tScaleB = rayHitRectPortalAtX(extRo, extRd, vec3(-3.6, 0.825, 1.65), -14.5);
      float tFlat = min(min(tRing, tTwin), min(min(tDoorA, tDoorB), min(tScaleA, tScaleB)));

      vec3 cWhA = vec3(-5.2, 1.56, -16.8);
      vec3 cWhB = vec3( 5.2, 1.56, -16.8);
      vec2 sRP3 = hitSphere(extRo, extRd, uMouthA, uROut);
      vec2 sBag = hitSphere(extRo, extRd, uMouthB, uROut);
      vec2 sWhA = hitSphere(extRo, extRd, cWhA, uROut);
      vec2 sWhB = hitSphere(extRo, extRd, cWhB, uROut);
      float tRP3 = sRP3.x > 0.0005 ? sRP3.x : INF;
      float tBag = sBag.x > 0.0005 ? sBag.x : INF;
      float tWhA = sWhA.x > 0.0005 ? sWhA.x : INF;
      float tWhB = sWhB.x > 0.0005 ? sWhB.x : INF;
      float tSph = min(min(tRP3, tBag), min(tWhA, tWhB));

      float tAny = min(tFlat, tSph);
      if (tAny < extHit.t) {
        bool didFlat = false;
        if (tFlat <= tSph) {
          didFlat = true;
          if (tFlat == tRing) {
            extRo = extRo + extRd * (tRing + 0.002);
            raySheet = raySheet < 0.5 ? 1.0 : (raySheet < 1.5 ? 0.0 : 2.0);
          } else if (tFlat == tTwin) {
            extRo = extRo + extRd * (tTwin + 0.002);
            raySheet = raySheet > 1.5 ? 1.0 : (raySheet > 0.5 ? 2.0 : 0.0);
          } else if (tFlat == tDoorA || tFlat == tDoorB) {
            bool hitA = tDoorA <= tDoorB;
            vec3 hp = extRo + extRd * (hitA ? tDoorA : tDoorB);
            float outZ = hitA ? 2.4 : 7.6;
            float epsZ = extRd.z >= 0.0 ? 0.004 : -0.004;
            extRo = vec3(4.8 - (hp.x - 4.8), hp.y, outZ + epsZ);
            extRd = normalize(vec3(-extRd.x, extRd.y, extRd.z));
          } else {
            bool hitA = tScaleA <= tScaleB;
            vec3 hp = extRo + extRd * (hitA ? tScaleA : tScaleB);
            float mult = hitA ? 0.5 : 2.0;
            float outZ = hitA ? -3.6 : 2.4;
            float epsZ = extRd.z >= 0.0 ? 0.004 : -0.004;
            extRo = vec3(-14.5 + (hp.x + 14.5) * mult, hp.y * mult, outZ + epsZ);
          }
          sRP3 = hitSphere(extRo, extRd, uMouthA, uROut);
          sBag = hitSphere(extRo, extRd, uMouthB, uROut);
          sWhA = hitSphere(extRo, extRd, cWhA, uROut);
          sWhB = hitSphere(extRo, extRd, cWhB, uROut);
          tRP3 = sRP3.x > 0.0005 ? sRP3.x : INF;
          tBag = sBag.x > 0.0005 ? sBag.x : INF;
          tWhA = sWhA.x > 0.0005 ? sWhA.x : INF;
          tWhB = sWhB.x > 0.0005 ? sWhB.x : INF;
          tSph = min(min(tRP3, tBag), min(tWhA, tWhB));
        }

        if (!didFlat || tSph < 26.0) {
          if (tSph == tBag) {
            vec3 mp = extRo + extRd * tBag;
            tU = normalize(mp - uMouthB);
            float rad = dot(extRd, tU);
            tEll = uBagParams2.z - 0.001;
            tVEll = rad;
            tVPerp = extRd - rad * tU;
            useBagIntegrator = true;
          } else if (tSph == tRP3) {
            vec3 mp = extRo + extRd * tRP3;
            tU = normalize(mp - uMouthA);
            float rad = dot(extRd, tU);
            tEll = -uHalfL + 0.001;
            tVEll = -rad;
            tVPerp = extRd - rad * tU;
            thCtrA = uMouthA; thCtrB = uMouthA; thGlue = vec3(-1.0);
            useBagIntegrator = false;
          } else if (tSph == tWhA) {
            vec3 mp = extRo + extRd * tWhA;
            tU = normalize(mp - cWhA);
            float rad = dot(extRd, tU);
            tEll = -uHalfL + 0.001;
            tVEll = -rad;
            tVPerp = extRd - rad * tU;
            thCtrA = cWhA; thCtrB = cWhB; thGlue = vec3(-1.0, 1.0, -1.0);
            useBagIntegrator = false;
          } else {
            vec3 mp = extRo + extRd * tWhB;
            vec3 nB = normalize(mp - cWhB);
            float rad = dot(extRd, nB);
            thCtrA = cWhA; thCtrB = cWhB; thGlue = vec3(-1.0, 1.0, -1.0);
            tEll = uHalfL - 0.001;
            tU = thGlue * nB;
            tVEll = rad;
            tVPerp = thGlue * (extRd - rad * nB);
            useBagIntegrator = false;
          }
          float invL = inversesqrt(max(1e-12, tVEll * tVEll + dot(tVPerp, tVPerp)));
          tVEll *= invL;
          tVPerp *= invL;
          entryImpactB = uROut * length(tVPerp);
          enterThroat = true;
        } else {
          needSecondTrace = true;
        }
      } else {
        needExteriorShade = true;
        break;
      }
#endif
    }

#if defined(MODE_THROAT) || defined(MODE_BAG) || defined(MODE_ARBORETUM) || defined(MODE_ALL)
    if (enterThroat) {
      vec3 wCol, nextRo, nextRd;
      int res = 2;
#if defined(MODE_BAG)
      res = integrateBag(tEll, tU, tVEll, tVPerp, wCol, nextRo, nextRd);
#elif defined(MODE_THROAT)
      res = integrateThroat(tEll, tU, tVEll, tVPerp, thCtrA, thCtrB, thGlue, wCol, nextRo, nextRd);
#else
      if (useBagIntegrator) {
        res = integrateBag(tEll, tU, tVEll, tVPerp, wCol, nextRo, nextRd);
      } else {
        res = integrateThroat(tEll, tU, tVEll, tVPerp, thCtrA, thCtrB, thGlue, wCol, nextRo, nextRd);
      }
#endif
      if (res == 1) {
        finalColor = wCol;
        break;
      }
      extRo = nextRo;
      extRd = nextRd;
      needSecondTrace = true;
    }
#endif

    if (!needSecondTrace) break;
  }

  // Single shading site for exterior hits
  if (needExteriorShade) {
    if (extHit.t < INF) {
      finalColor = shadeExterior(extHit, extRd, raySheet);
    } else if (extRo.y < 0.001 && !(uAnomalyKind > 10.5 && uAnomalyKind < 11.5) && !(uAnomalyKind > 5.5 && uAnomalyKind < 6.5)) {
      float rings = 0.86 + 0.14 * sin(length(extRo.xz) * 7.0);
      finalColor = vec3(0.32, 0.28, 0.23) * rings * (0.65 + 0.35 * max(extRd.y, 0.0));
    } else {
      finalColor = evalSky(extRd);
    }
  }

#if defined(MODE_THROAT) || defined(MODE_BAG) || defined(MODE_ARBORETUM) || defined(MODE_ALL)
  if (uShowCritRing > 0.5 && entryImpactB >= 0.0) {
    float critR = useBagIntegrator ? uBagParams.y : uRMin;
    float critW = max(0.012, uROut * 0.011);
    float critLine = exp(-pow((entryImpactB - critR) / critW, 2.0));
    float rimLine = exp(-pow((uROut - entryImpactB) / (uROut * 0.012), 2.0));
    if (entryImpactB > critR) {
      finalColor = mix(finalColor, finalColor * vec3(1.06, 0.98, 0.88) + vec3(0.04, 0.025, 0.005), 0.35);
    }
    finalColor = mix(finalColor, vec3(1.45, 1.05, 0.28), clamp(critLine * 0.92, 0.0, 1.0));
    finalColor = mix(finalColor, vec3(0.82, 0.92, 1.15), clamp(rimLine * 0.55, 0.0, 1.0));
  }
#endif

  gl_FragColor = vec4(toneMap(finalColor), 1.0);
}
`;

export type GeodesicShaderMode =
  | 'arboretum'
  | 'throat'
  | 'bag'
  | 'screw'
  | 'quarter-turn'
  | 'courtyard';

export function shaderModeForAnomaly(kind: string): GeodesicShaderMode {
  if (kind === 'arboretum') return 'arboretum';
  if (kind === 'wormhole' || kind === 'rp3') return 'throat';
  if (kind === 'bag') return 'bag';
  if (kind === 'screw') return 'screw';
  if (kind === 'quarter-turn') return 'quarter-turn';
  return 'courtyard';
}

export function getGeodesicFragmentShader(mode: GeodesicShaderMode): string {
  const macro =
    mode === 'arboretum' ? '#define MODE_ARBORETUM 1'
    : mode === 'throat' ? '#define MODE_THROAT 1'
    : mode === 'bag' ? '#define MODE_BAG 1'
    : mode === 'screw' ? '#define MODE_SCREW 1'
    : mode === 'quarter-turn' ? '#define MODE_QUARTER_TURN 1'
    : '#define MODE_COURTYARD 1';
  return `${macro}\n${GEODESIC_FS}`;
}

export function createGeodesicUniforms(atlas: THREE.Texture) {
  const mkPos = Array.from({ length: 8 }, () => new THREE.Vector3());
  const mkFwd = Array.from({ length: 8 }, () => new THREE.Vector3(0, 0, -1));
  const mkRight = Array.from({ length: 8 }, () => new THREE.Vector3(1, 0, 0));
  const mkUp = Array.from({ length: 8 }, () => new THREE.Vector3(0, 1, 0));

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

    uAnomalyKind: { value: 0.0 },
    uThroatMode: { value: 0.0 },
    uMouthA: { value: new THREE.Vector3(0, 1.56, 2.85) },
    uMouthB: { value: new THREE.Vector3(0, 1.56, -2.85) },
    uROut: { value: 1.5 },
    uRMin: { value: 0.9 },
    uHalfL: { value: 2.75 },
    uPolyABC: { value: new THREE.Vector3(1.5375, 1.025, -0.5125) },
    uGluing: { value: new THREE.Vector3(-1, 1, -1) },
    uPavilionWalls: { value: 0.0 },
    uAperture: { value: 0.6 },
    uShowCritRing: { value: 0.0 },
    uQuality: { value: 2.0 },

    uBagParams: { value: new THREE.Vector4(3.6, 1.23, 5.6549, 6.489) },
    uBagParams2: { value: new THREE.Vector4(12.144, 0.54, 12.684, 0.27) },

    uPillarCore: { value: 0.58 },
    uDeficitRad: { value: Math.PI * 0.5 },
    uCamSheet: { value: 0.0 },
    uScrewH: { value: 3.80 },

    uRingParams: { value: new THREE.Vector3(1.48, 0.09, 1.56) },
    uDoorA: { value: new THREE.Vector3(4.0, 1.65, 3.30) },
    uDoorB: { value: new THREE.Vector3(-4.0, 0.825, 1.65) },
    uDoorScale: { value: 2.0 },
    uDoorMirror: { value: 1.0 },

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
    uMarkerUp: { value: mkUp },
    uMarkerSheet: { value: new Array(8).fill(0) },
    uMarkerScale: { value: new Array(8).fill(1) },
  };
}
