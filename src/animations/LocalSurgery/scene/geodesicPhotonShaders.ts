/**
 * Compact, Windows-FXC-safe geodesic photon-tracing fragment shaders for Local Surgery.
 *
 * Design principles:
 *   - Photons genuinely follow the curved Riemannian geometry (Hamiltonian / Levi-Civita
 *     geodesics) from ANY camera position — no threshold swaps, no portal-camera hacks,
 *     and no artificial "approach" rim stretching.
 *   - Windows ANGLE/D3D11/FXC safety: each shader is strictly single-world, compact
 *     (< 340 lines), uses ZERO nested loops, ZERO `inout` parameters, and ZERO structs,
 *     with a single flat fixed-step RK2 geodesic loop executed ONLY inside the localized
 *     curved surgery volume.
 *
 * Shaders:
 *   1. GEODESIC_QUAD_VS  — fullscreen NDC quad vertex shader
 *   2. TWIST_GEODESIC_FS — Smooth Localized Twist Metric ds^2 = (dx+ωỹdz)^2 + (dỹ-ωxdz)^2 + dz^2
 *                          inside the Twin-Deck Classical Cloister Hall
 *   3. SPHERE_GEODESIC_FS — Exact C^2 spherical throat metric ds^2 = dℓ^2 + r(ℓ)^2 dΩ^2
 *                          for RP^3 Antipodal Sphere (Twin-Deck Hall) and Mirror Wormhole (Courtyard)
 */

export const GEODESIC_QUAD_VS = /* glsl */ `
varying vec2 vNdc;
void main() {
  vNdc = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * Shared compact GLSL block: analytic Twin-Deck Cloister Hall + Chiral Avatar hit & shading.
 * Zero loops, zero structs, zero inout parameters.
 */
const HALL_COMMON_GLSL = /* glsl */ `
uniform sampler2D uSignTex;
uniform vec3 uAvPos;
uniform vec3 uAvR;
uniform vec3 uAvU;
uniform vec3 uAvB;
uniform float uShowAv;
uniform float uLookMode; // 0 = afternoon, 1 = golden, 2 = twilight

// Returns vec4(tHit, matId, uLocal, vLocal) for analytic avatar hit on ray [0, tMax].
// matId: 10=brass head/collar, 11=walnut torso, 12=cyan baton, 13=magenta ring
vec4 hitAvatarSeg(vec3 ro, vec3 rd, float tMax) {
  vec4 res = vec4(tMax, 0.0, 0.0, 0.0);
  if (uShowAv < 0.5) return res;
  vec3 rel = ro - uAvPos;
  vec3 lro = vec3(dot(rel, uAvR), dot(rel, uAvU), dot(rel, uAvB));
  vec3 lrd = vec3(dot(rd, uAvR), dot(rd, uAvU), dot(rd, uAvB));
  // Coarse bounding sphere around avatar (center at y=-0.45, r=0.95)
  vec3 bc = lro - vec3(0.0, -0.45, 0.0);
  float bb = dot(bc, lrd);
  float bd = bb * bb - (dot(bc, bc) - 0.96);
  if (bd < 0.0) return res;

  // 1. Polished brass head sphere at (0, -0.18, 0), r = 0.165
  vec3 hc = lro - vec3(0.0, -0.18, 0.0);
  float hb = dot(hc, lrd);
  float hd = hb * hb - (dot(hc, hc) - 0.0272);
  if (hd > 0.0) {
    float t = -hb - sqrt(hd);
    if (t >= -0.006 && t < res.x) res = vec4(max(0.0, t), 10.0, 0.0, 0.0);
  }
  // 2. Walnut/bronze torso cylinder (r = 0.155, y in [-1.42, -0.34])
  float qa = lrd.x * lrd.x + lrd.z * lrd.z;
  if (qa > 1e-6) {
    float qb = lro.x * lrd.x + lro.z * lrd.z;
    float qc = lro.x * lro.x + lro.z * lro.z - 0.024;
    float qd = qb * qb - qa * qc;
    if (qd > 0.0) {
      float t = (-qb - sqrt(qd)) / qa;
      float hy = lro.y + max(0.0, t) * lrd.y;
      if (t >= -0.006 && t < res.x && hy > -1.42 && hy < -0.34) res = vec4(max(0.0, t), 11.0, hy, 0.0);
    }
  }
  // 3. Left cyan baton/orb at (-0.30, -0.56, -0.02), r = 0.105
  vec3 lc = lro - vec3(-0.30, -0.56, -0.02);
  float lb = dot(lc, lrd);
  float ld = lb * lb - (dot(lc, lc) - 0.011);
  if (ld > 0.0) {
    float t = -lb - sqrt(ld);
    if (t >= -0.006 && t < res.x) res = vec4(max(0.0, t), 12.0, 0.0, 0.0);
  }
  // 4. Right magenta orb at (+0.30, -0.56, -0.02), r = 0.105
  vec3 rc = lro - vec3(0.30, -0.56, -0.02);
  float rb = dot(rc, lrd);
  float rdisc = rb * rb - (dot(rc, rc) - 0.011);
  if (rdisc > 0.0) {
    float t = -rb - sqrt(rdisc);
    if (t >= -0.006 && t < res.x) res = vec4(max(0.0, t), 13.0, 0.0, 0.0);
  }
  return res;
}

// Analytic intersection with Twin-Deck Classical Cloister Hall:
// x in [-11.5, 11.5], y in [0.0, 3.2], z in [-14.5, 14.5] + columns + cobalt/gold obelisks + HELLO signs.
// Returns vec4(tHit, matId, extraA, extraB).
// matId: 1=travertine floor, 2=emerald ceiling, 3=wall(+-x), 4=wall(+-z),
//        5=limestone column, 6=cobalt obelisk, 7=terracotta monument, 8=HELLO sign
vec4 intersectCloisterHall(vec3 ro, vec3 rd, float tMax, float isCourtyard) {
  float bestT = tMax;
  float matId = 0.0;
  float exA = 0.0;
  float exB = 0.0;

  // Floor (y = 0) and Ceiling (y = 3.2, skipped in open-sky courtyard mode)
  if (abs(rd.y) > 1e-6) {
    float tf = (0.0 - ro.y) / rd.y;
    if (tf > 0.002 && tf < bestT) { bestT = tf; matId = 1.0; }
    if (isCourtyard < 0.5) {
      float tc = (3.2 - ro.y) / rd.y;
      if (tc > 0.002 && tc < bestT) { bestT = tc; matId = 2.0; }
    }
  }

  float hx = isCourtyard > 0.5 ? 16.5 : 11.5;
  float hz = isCourtyard > 0.5 ? 16.5 : 14.5;
  float wallH = isCourtyard > 0.5 ? 3.2 : 3.25;

  // Side walls x = +-hx
  if (abs(rd.x) > 1e-6) {
    float tx = ((rd.x > 0.0 ? hx : -hx) - ro.x) / rd.x;
    float hy = ro.y + tx * rd.y;
    if (tx > 0.002 && tx < bestT && hy >= -0.02 && hy <= wallH) {
      bestT = tx; matId = 3.0; exA = rd.x > 0.0 ? -1.0 : 1.0;
    }
  }
  // End walls z = +-hz
  if (abs(rd.z) > 1e-6) {
    float tz = ((rd.z > 0.0 ? hz : -hz) - ro.z) / rd.z;
    float hy = ro.y + tz * rd.y;
    if (tz > 0.002 && tz < bestT && hy >= -0.02 && hy <= wallH) {
      bestT = tz; matId = 4.0; exA = rd.z > 0.0 ? -1.0 : 1.0;
    }
  }

  // Symmetric colonnade columns via periodic folding (x = +-5.4, z = +-4.8, +-10.2)
  float qa = rd.x * rd.x + rd.z * rd.z;
  if (qa > 1e-6) {
    // 4 nearest column centers evaluated by sign of ro+t*rd? Test 2 nearest using exact symmetric pair:
    // North-West cobalt obelisk (-4.2, -6.4, r=0.52) & North-East terracotta monument (+4.2, -6.4, r=0.52)
    vec2 dC = ro.xz - vec2(-4.2, -6.4);
    float b1 = dot(dC, rd.xz);
    float disc1 = b1 * b1 - qa * (dot(dC, dC) - 0.27);
    if (disc1 > 0.0) {
      float t = (-b1 - sqrt(disc1)) / qa;
      float hy = ro.y + t * rd.y;
      if (t > 0.002 && t < bestT && hy >= 0.0 && hy <= 3.2) { bestT = t; matId = 6.0; exA = -4.2; exB = -6.4; }
    }
    vec2 dT = ro.xz - vec2(4.2, -6.4);
    float b2 = dot(dT, rd.xz);
    float disc2 = b2 * b2 - qa * (dot(dT, dT) - 0.27);
    if (disc2 > 0.0) {
      float t = (-b2 - sqrt(disc2)) / qa;
      float hy = ro.y + t * rd.y;
      if (t > 0.002 && t < bestT && hy >= 0.0 && hy <= 3.2) { bestT = t; matId = 7.0; exA = 4.2; exB = -6.4; }
    }
    // 4 flanking classical limestone columns at (+-5.6, +-4.8) — both sides always visible!
    vec2 pA = ro.xz - vec2(-5.6, -4.8);
    float ba = dot(pA, rd.xz);
    float da = ba * ba - qa * (dot(pA, pA) - 0.16);
    if (da > 0.0) {
      float t = (-ba - sqrt(da)) / qa;
      float hy = ro.y + t * rd.y;
      if (t > 0.002 && t < bestT && hy >= 0.0 && hy <= 3.2) { bestT = t; matId = 5.0; exA = -5.6; exB = -4.8; }
    }
    vec2 pB = ro.xz - vec2(5.6, -4.8);
    float bb = dot(pB, rd.xz);
    float db = bb * bb - qa * (dot(pB, pB) - 0.16);
    if (db > 0.0) {
      float t = (-bb - sqrt(db)) / qa;
      float hy = ro.y + t * rd.y;
      if (t > 0.002 && t < bestT && hy >= 0.0 && hy <= 3.2) { bestT = t; matId = 5.0; exA = 5.6; exB = -4.8; }
    }
    vec2 pC = ro.xz - vec2(-5.6, 4.8);
    float bc = dot(pC, rd.xz);
    float dc = bc * bc - qa * (dot(pC, pC) - 0.16);
    if (dc > 0.0) {
      float t = (-bc - sqrt(dc)) / qa;
      float hy = ro.y + t * rd.y;
      if (t > 0.002 && t < bestT && hy >= 0.0 && hy <= 3.2) { bestT = t; matId = 5.0; exA = -5.6; exB = 4.8; }
    }
    vec2 pD = ro.xz - vec2(5.6, 4.8);
    float bd = dot(pD, rd.xz);
    float dd = bd * bd - qa * (dot(pD, pD) - 0.16);
    if (dd > 0.0) {
      float t = (-bd - sqrt(dd)) / qa;
      float hy = ro.y + t * rd.y;
      if (t > 0.002 && t < bestT && hy >= 0.0 && hy <= 3.2) { bestT = t; matId = 5.0; exA = 5.6; exB = 4.8; }
    }
  }

  // Dual HELLO signs on North plane (z = -13.6) and South plane (z = +13.6):
  // Left sign upright for lower deck, Right sign inverted 180 deg for upper emerald deck!
  if (abs(rd.z) > 1e-6) {
    float tN = (-13.6 - ro.z) / rd.z;
    if (tN > 0.002 && tN < bestT) {
      vec3 hp = ro + tN * rd;
      if (hp.y > 0.92 && hp.y < 2.28 && abs(hp.x) > 0.55 && abs(hp.x) < 3.65) {
        bestT = tN; matId = 8.0; exA = hp.x < 0.0 ? 0.0 : 1.0; exB = 1.0;
      }
    }
    float tS = (13.6 - ro.z) / rd.z;
    if (tS > 0.002 && tS < bestT) {
      vec3 hp = ro + tS * rd;
      if (hp.y > 0.92 && hp.y < 2.28 && abs(hp.x) > 0.55 && abs(hp.x) < 3.65) {
        bestT = tS; matId = 8.0; exA = hp.x < 0.0 ? 0.0 : 1.0; exB = -1.0;
      }
    }
  }

  // Third-person chiral avatar
  vec4 avHit = hitAvatarSeg(ro, rd, bestT);
  if (avHit.y > 0.5 && avHit.x < bestT) {
    bestT = avHit.x; matId = avHit.y; exA = avHit.z; exB = avHit.w;
  }

  return vec4(bestT, matId, exA, exB);
}

vec3 shadeSky(vec3 rd) {
  float h = clamp(rd.y, 0.0, 1.0);
  vec3 hor = uLookMode > 1.5 ? vec3(0.24, 0.28, 0.42) : (uLookMode > 0.5 ? vec3(0.95, 0.80, 0.64) : vec3(0.84, 0.90, 0.96));
  vec3 zen = uLookMode > 1.5 ? vec3(0.06, 0.10, 0.22) : (uLookMode > 0.5 ? vec3(0.32, 0.48, 0.72) : vec3(0.40, 0.62, 0.86));
  vec3 col = mix(hor, zen, pow(h, 0.55));
  float sDot = max(dot(normalize(rd), normalize(vec3(0.45, 0.72, 0.52))), 0.0);
  col += vec3(1.0, 0.94, 0.82) * (0.22 * pow(sDot, 10.0) + 0.65 * pow(sDot, 160.0));
  return col;
}

vec3 shadeHit(vec3 p, vec3 rd, float matId, float exA, float exB) {
  if (matId < 0.5) return shadeSky(rd);

  vec3 n = vec3(0.0, 1.0, 0.0);
  vec3 albedo = vec3(0.82, 0.79, 0.72);
  float spec = 0.08;

  if (matId < 1.5 || matId < 2.5) {
    bool isCeil = matId > 1.5;
    n = vec3(0.0, isCeil ? -1.0 : 1.0, 0.0);
    // Staggered stone ashlar flagstones
    vec2 uv = p.xz * 1.15;
    float row = floor(uv.y);
    vec2 cell = vec2(uv.x + mod(row, 2.0) * 0.5, uv.y);
    vec2 f = fract(cell);
    float grout = smoothstep(0.025, 0.06, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
    float h = fract(sin(dot(floor(cell), vec2(127.1, 311.7))) * 43758.5453);
    if (!isCeil) {
      vec3 tile = mix(vec3(0.84, 0.80, 0.72), vec3(0.76, 0.72, 0.64), h);
      albedo = mix(vec3(0.46, 0.43, 0.39), tile, grout);
      // Central terracotta runner + brass trim
      if (abs(p.x) < 1.32) albedo = vec3(0.76, 0.34, 0.20) * (0.94 + 0.06 * grout);
      if (abs(abs(p.x) - 1.34) < 0.06) { albedo = vec3(0.78, 0.62, 0.28); spec = 0.45; }
    } else {
      vec3 tile = mix(vec3(0.08, 0.24, 0.19), vec3(0.13, 0.32, 0.25), h);
      albedo = mix(vec3(0.03, 0.09, 0.07), tile, grout);
      if (abs(p.x) < 1.32) albedo = vec3(0.08, 0.46, 0.32) * (0.94 + 0.06 * grout);
      if (abs(abs(p.x) - 1.34) < 0.06) { albedo = vec3(0.82, 0.68, 0.32); spec = 0.55; }
      spec = max(spec, 0.24);
    }
    // Compass roses at z = +-7.0
    vec2 cr = vec2(p.x, abs(p.z) - 7.0);
    float rc = length(cr);
    if (rc < 1.85) {
      float ring = smoothstep(0.05, 0.01, abs(rc - 1.72));
      vec3 discCol = mix(vec3(0.92, 0.89, 0.81), vec3(0.55, 0.40, 0.18), ring);
      float star = smoothstep(0.18, 0.02, abs(cr.x) / max(0.25, 1.55 - abs(cr.y))) * step(abs(cr.y), 1.55);
      float starE = smoothstep(0.18, 0.02, abs(cr.y) / max(0.25, 1.55 - abs(cr.x))) * step(abs(cr.x), 1.55);
      vec3 arrowCol = cr.y < 0.0 ? vec3(0.76, 0.22, 0.16) : vec3(0.18, 0.44, 0.72);
      discCol = mix(discCol, arrowCol, star * 0.85);
      discCol = mix(discCol, vec3(0.78, 0.62, 0.24), starE * 0.75);
      albedo = mix(albedo, discCol, smoothstep(1.85, 1.80, rc));
    }
  } else if (matId < 4.5) {
    n = matId < 3.5 ? vec3(exA, 0.0, 0.0) : vec3(0.0, 0.0, exA);
    float u = matId < 3.5 ? p.z : p.x;
    float course = fract(p.y * 2.2);
    float brick = smoothstep(0.03, 0.07, min(course, 1.0 - course));
    albedo = mix(vec3(0.74, 0.70, 0.62), vec3(0.86, 0.83, 0.77), brick);
    // Warm cream plaster clerestory band & dark walnut wainscoting on BOTH decks
    if (p.y < 0.44 || p.y > 2.76) albedo = vec3(0.24, 0.22, 0.20);
    else if (abs(p.y - 1.60) < 0.04) albedo = vec3(0.72, 0.58, 0.32);
    float pilaster = smoothstep(0.32, 0.26, abs(fract(u * 0.25) - 0.5) * 4.0);
    albedo = mix(albedo, albedo * 0.88, pilaster * 0.45);
  } else if (matId < 5.5) {
    n = normalize(vec3(p.x - exA, 0.0, p.z - exB));
    float flute = 0.94 + 0.06 * cos(atan(n.z, n.x) * 14.0);
    albedo = vec3(0.88, 0.84, 0.76) * flute;
    if (p.y < 0.28) albedo = vec3(0.72, 0.34, 0.22);
    else if (p.y > 2.92) albedo = vec3(0.09, 0.44, 0.32);
  } else if (matId < 6.5) {
    n = normalize(vec3(p.x - exA, 0.0, p.z - exB));
    albedo = vec3(0.11, 0.28, 0.66); spec = 0.45;
  } else if (matId < 7.5) {
    n = normalize(vec3(p.x - exA, 0.0, p.z - exB));
    albedo = vec3(0.78, 0.32, 0.18); spec = 0.35;
  } else if (matId < 8.5) {
    n = vec3(0.0, 0.0, exB);
    float x0 = exA < 0.5 ? -3.65 : 0.55;
    float su = clamp((p.x - x0) / 3.10, 0.0, 1.0);
    if (exB < 0.0) su = 1.0 - su;
    float sv = clamp((p.y - 0.92) / 1.36, 0.0, 1.0);
    if (exA > 0.5) { su = 1.0 - su; sv = 1.0 - sv; } // Right sign inverted 180 deg!
    float border = step(0.04, min(min(su, 1.0 - su), min(sv, 1.0 - sv)));
    vec3 texCol = texture2D(uSignTex, vec2(su, sv)).rgb;
    albedo = mix(vec3(0.56, 0.40, 0.18), texCol, border);
  } else {
    // Chiral avatar shading
    vec3 rel = p - uAvPos;
    vec3 lp = vec3(dot(rel, uAvR), dot(rel, uAvU), dot(rel, uAvB));
    vec3 ln = matId < 10.5 ? normalize(lp - vec3(0.0, -0.18, 0.0))
      : (matId < 11.5 ? normalize(vec3(lp.x, 0.0, lp.z))
      : (matId < 12.5 ? normalize(lp - vec3(-0.30, -0.56, -0.02))
      : normalize(lp - vec3(0.30, -0.56, -0.02))));
    n = normalize(ln.x * uAvR + ln.y * uAvU + ln.z * uAvB);
    if (matId < 10.5) { albedo = vec3(0.78, 0.58, 0.18); spec = 0.85; }
    else if (matId < 11.5) { albedo = vec3(0.32, 0.20, 0.10); spec = 0.35; }
    else if (matId < 12.5) { albedo = vec3(0.14, 0.78, 0.92); spec = 0.55; }
    else { albedo = vec3(0.92, 0.22, 0.62); spec = 0.55; }
  }

  // Lighting: dual-deck bounced daylight + warm lanterns + subtle corner AO
  vec3 lDir1 = normalize(vec3(0.38, 0.74, 0.55));
  vec3 lDir2 = normalize(vec3(-0.42, -0.68, -0.52));
  float diff1 = max(dot(n, lDir1), 0.0);
  float diff2 = max(dot(n, lDir2), 0.0);
  vec3 h1 = normalize(lDir1 - rd);
  vec3 h2 = normalize(lDir2 - rd);
  float sp = pow(max(dot(n, h1), 0.0), 28.0) + 0.65 * pow(max(dot(n, h2), 0.0), 28.0);

  vec3 warmTint = uLookMode > 1.5 ? vec3(0.68, 0.76, 0.96) : (uLookMode > 0.5 ? vec3(1.06, 0.92, 0.74) : vec3(1.0, 0.98, 0.94));
  float wallAo = smoothstep(0.0, 1.4, min(11.5 - abs(p.x), 14.5 - abs(p.z)));
  float vertAo = smoothstep(0.0, 0.35, min(p.y, 3.2 - p.y));
  float ao = 0.76 + 0.24 * wallAo * (matId > 2.5 ? vertAo : 1.0);

  vec3 col = albedo * warmTint * (0.44 + 0.42 * diff1 + 0.26 * diff2) * ao + vec3(1.0, 0.95, 0.85) * spec * sp * 0.65;
  float fog = 1.0 - exp(-dot(p - vec3(0.0, 1.6, 0.0), p - vec3(0.0, 1.6, 0.0)) * 0.00045);
  col = mix(col, vec3(0.84, 0.82, 0.78) * warmTint, fog * 0.32);
  return col;
}

vec3 toneMapSRGB(vec3 c) {
  c = max(c, vec3(0.0));
  c = (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}
`;

/**
 * Shader 1: Smooth Localized Twist Metric (Hamiltonian / Cartan Geodesic Photon Tracer).
 * Compact, single flat 44-step RK2 loop inside the localized twist cylinder only,
 * zero nested loops, zero inout params, zero structs.
 */
export const TWIST_GEODESIC_FS = /* glsl */ `
precision highp float;
varying vec2 vNdc;

uniform vec3 uCamPos;
uniform vec3 uCamR;
uniform vec3 uCamU;
uniform vec3 uCamB;
uniform float uTanHalfFov;
uniform float uAspect;
uniform float uTwistRad;
uniform float uHalfLen;
uniform float uRIn;
uniform float uROut;
uniform float uCenterY;
uniform float uShowHalo;
${HALL_COMMON_GLSL}

// Evaluates (w, wx, wy, wRho) for the smooth localized twist metric at (x, yt, z)
vec4 evalOmega(vec3 q) {
  float az = abs(q.z);
  if (az >= uHalfLen) return vec4(0.0);
  float rho = length(q.xy);
  if (rho >= uROut) return vec4(0.0);

  float uz = q.z / uHalfLen;
  float om = 1.0 - uz * uz;
  float sig = (0.9375 / uHalfLen) * om * om;

  float chi = 1.0;
  float dChi = 0.0;
  if (rho > uRIn) {
    float span = max(0.001, uROut - uRIn);
    float t = (rho - uRIn) / span;
    float t2 = t * t;
    chi = 1.0 - t2 * t * (t * (t * 6.0 - 15.0) + 10.0);
    float omt = 1.0 - t;
    dChi = -(30.0 * t2 * omt * omt) / span;
  }
  float omSig = uTwistRad * sig;
  float w = omSig * chi;
  float wRho = omSig * dChi;
  float invRho = rho > 1e-5 ? (1.0 / rho) : 0.0;
  return vec4(w, wRho * q.x * invRho, wRho * q.y * invRho, wRho);
}

void main() {
  vec3 c = normalize(vNdc.x * uAspect * uTanHalfFov * uCamR + vNdc.y * uTanHalfFov * uCamU - uCamB);
  vec3 q = vec3(uCamPos.x, uCamPos.y - uCenterY, uCamPos.z);

  float rOutPad = uROut + 0.02;
  float halfPad = uHalfLen + 0.02;
  bool inside = (abs(q.z) < halfPad && length(q.xy) < rOutPad);

  float tEnter = 0.0;
  bool entersZone = inside;
  if (!inside) {
    // Analytic straight-ray intersection with bounding cylinder {rho <= rOutPad, |z| <= halfPad}
    float tZ0 = -1e9;
    float tZ1 = 1e9;
    if (abs(c.z) > 1e-6) {
      float za = (-halfPad - q.z) / c.z;
      float zb = (halfPad - q.z) / c.z;
      tZ0 = min(za, zb);
      tZ1 = max(za, zb);
    } else if (abs(q.z) > halfPad) {
      tZ0 = 1e9; tZ1 = -1e9;
    }
    float qa = dot(c.xy, c.xy);
    float tR0 = -1e9;
    float tR1 = 1e9;
    if (qa > 1e-7) {
      float qb = dot(q.xy, c.xy);
      float qc = dot(q.xy, q.xy) - rOutPad * rOutPad;
      float disc = qb * qb - qa * qc;
      if (disc < 0.0) { tR0 = 1e9; tR1 = -1e9; }
      else {
        float sq = sqrt(disc);
        tR0 = (-qb - sq) / qa;
        tR1 = (-qb + sq) / qa;
      }
    } else if (dot(q.xy, q.xy) > rOutPad * rOutPad) {
      tR0 = 1e9; tR1 = -1e9;
    }
    float t0 = max(tZ0, tR0);
    float t1 = min(tZ1, tR1);
    if (t1 > max(0.0, t0)) {
      entersZone = true;
      tEnter = max(0.0, t0);
    }
  }

  vec3 hitPos = vec3(0.0);
  vec3 hitDir = c;
  float hitMat = 0.0;
  float exA = 0.0;
  float exB = 0.0;
  float curvGlow = 0.0;

  if (!entersZone) {
    vec4 h0 = intersectCloisterHall(uCamPos, c, 65.0, 0.0);
    hitPos = uCamPos + h0.x * c;
    hitMat = h0.y; exA = h0.z; exB = h0.w;
  } else {
    // First check flat exterior hits BEFORE entering the twist cylinder
    if (!inside && tEnter > 0.002) {
      vec4 hPre = intersectCloisterHall(uCamPos, c, tEnter, 0.0);
      if (hPre.y > 0.5 && hPre.x < tEnter) {
        hitPos = uCamPos + hPre.x * c;
        hitMat = hPre.y; exA = hPre.z; exB = hPre.w;
      }
    }
    if (hitMat < 0.5) {
      if (!inside) q += c * (tEnter + 0.004);
      float ds = (2.0 * uHalfLen + 2.2) / 44.0;
      for (int i = 0; i < 44; i++) {
        vec4 o1 = evalOmega(q);
        float w1 = o1.x;
        float rho1 = length(q.xy);
        float a1 = w1 + 0.5 * rho1 * o1.w;
        float b11 = -o1.y * q.y;
        float b12 = 0.5 * (o1.y * q.x - o1.z * q.y);
        float w12_1 = a1 * c.z;
        float w13_1 = b11 * c.x + b12 * c.y;
        float w23_1 = b12 * c.x - b11 * c.y;
        vec3 dq1 = vec3(c.x - w1 * q.y * c.z, c.y + w1 * q.x * c.z, c.z);
        vec3 dc1 = vec3(-w12_1 * c.y - w13_1 * c.z, w12_1 * c.x - w23_1 * c.z, w13_1 * c.x + w23_1 * c.y);

        vec3 qm = q + dq1 * (0.5 * ds);
        vec3 cm = normalize(c + dc1 * (0.5 * ds));
        vec4 o2 = evalOmega(qm);
        float w2 = o2.x;
        float rho2 = length(qm.xy);
        float a2 = w2 + 0.5 * rho2 * o2.w;
        float b21 = -o2.y * qm.y;
        float b22 = 0.5 * (o2.y * qm.x - o2.z * qm.y);
        float w12_2 = a2 * cm.z;
        float w13_2 = b21 * cm.x + b22 * cm.y;
        float w23_2 = b22 * cm.x - b21 * cm.y;
        vec3 dq2 = vec3(cm.x - w2 * qm.y * cm.z, cm.y + w2 * qm.x * cm.z, cm.z);
        vec3 dc2 = vec3(-w12_2 * cm.y - w13_2 * cm.z, w12_2 * cm.x - w23_2 * cm.z, w13_2 * cm.x + w23_2 * cm.y);

        vec3 qNext = q + dq2 * ds;
        vec3 cNext = normalize(c + dc2 * ds);
        curvGlow += abs(o2.w) * ds;

        vec3 wPrev = vec3(q.x, q.y + uCenterY, q.z);
        vec3 wNext = vec3(qNext.x, qNext.y + uCenterY, qNext.z);

        // Check avatar hit along local curved segment (centered on torso midpoint so legs never miss)
        if (uShowAv > 0.5) {
          vec3 seg = wNext - wPrev;
          float sLen = length(seg);
          vec3 avMid = uAvPos - 0.55 * uAvU;
          if (sLen > 1e-5 && dot(wPrev - avMid, wPrev - avMid) < 2.8) {
            vec4 avH = hitAvatarSeg(wPrev, seg / sLen, sLen);
            if (avH.y > 0.5 && avH.x < sLen) {
              hitPos = wPrev + (seg / sLen) * avH.x;
              hitDir = seg / sLen;
              hitMat = avH.y; exA = avH.z; exB = avH.w;
              break;
            }
          }
        }
        // Check lower floor (y = 0) & upper emerald deck (y = 3.2) inside twist zone
        if (wNext.y <= 0.0 && wPrev.y >= 0.0) {
          float f = clamp(wPrev.y / max(1e-5, wPrev.y - wNext.y), 0.0, 1.0);
          hitPos = mix(wPrev, wNext, f);
          hitPos.y = 0.0;
          hitDir = normalize(wNext - wPrev);
          hitMat = 1.0;
          break;
        }
        if (wNext.y >= 3.2 && wPrev.y <= 3.2) {
          float f = clamp((3.2 - wPrev.y) / max(1e-5, wNext.y - wPrev.y), 0.0, 1.0);
          hitPos = mix(wPrev, wNext, f);
          hitPos.y = 3.2;
          hitDir = normalize(wNext - wPrev);
          hitMat = 2.0;
          break;
        }

        q = qNext;
        c = cNext;
        if (abs(q.z) > halfPad || length(q.xy) > rOutPad) break;
      }

      if (hitMat < 0.5) {
        vec3 wExit = vec3(q.x, q.y + uCenterY, q.z);
        vec4 hPost = intersectCloisterHall(wExit, c, 65.0, 0.0);
        hitPos = wExit + hPost.x * c;
        hitDir = c;
        hitMat = hPost.y; exA = hPost.z; exB = hPost.w;
      }
    }
  }

  vec3 col = shadeHit(hitPos, hitDir, hitMat, exA, exB);
  if (uShowHalo > 0.5) {
    float g = clamp(curvGlow * 0.45, 0.0, 0.65);
    col = mix(col, vec3(0.95, 0.72, 0.34), g * 0.42);
  }
  gl_FragColor = vec4(toneMapSRGB(col), 1.0);
}
`;

/**
 * Shader 2: Exact C^2 Spherical Throat Metric Geodesic Photon Tracer
 * for RP^3 Antipodal Sphere (uMode = 1, Twin-Deck Cloister Hall) and
 * Curved Mirror Wormhole (uMode = 0, Sunlit Courtyard with 2 mouths).
 *
 * Every pixel integrates exact 2D radial-plane geodesics d^2 ell / ds^2 = b^2 r'(ell) / r(ell)^3
 * from ANY camera position (exterior OR interior throat) — zero threshold swaps!
 */
export const SPHERE_GEODESIC_FS = /* glsl */ `
precision highp float;
varying vec2 vNdc;

uniform vec3 uCamPos;
uniform vec3 uCamR;
uniform vec3 uCamU;
uniform vec3 uCamB;
uniform float uTanHalfFov;
uniform float uAspect;
uniform float uMode;        // 1.0 = RP^3 (1 mouth, Twin-Deck Hall), 0.0 = Wormhole (2 mouths, Courtyard)
uniform vec3 uMouthA;
uniform vec3 uMouthB;
uniform vec3 uGluing;
uniform vec4 uPoly;         // (c0, c2, c4, c6) for r(ell) = c0 + c2*x + c4*x^2 + c6*x^3, x=(ell/L)^2
uniform float uHalfLen;
uniform float uROut;
uniform float uRMin;
uniform float uShowCritRing;
uniform float uCamInThroat;
uniform float uCamEll;
uniform vec3 uCamThU;
uniform vec3 uCamThR;       // vPerp of camera right in throat (vEll in uCamThEll.x)
uniform vec3 uCamThUp;      // vPerp of camera up in throat (vEll in uCamThEll.y)
uniform vec3 uCamThBack;    // vPerp of camera back in throat (vEll in uCamThEll.z)
uniform vec3 uCamThEll;     // (right.vEll, up.vEll, back.vEll)
uniform float uAvInThroat;
uniform float uAvEll;
uniform vec3 uAvThU;
${HALL_COMMON_GLSL}

// Returns vec2(r, dr/dell)
vec2 evalR(float ell) {
  float invL = 1.0 / max(0.001, uHalfLen);
  float t = ell * invL;
  float x = t * t;
  float r = uPoly.x + x * (uPoly.y + x * (uPoly.z + x * uPoly.w));
  float dr = (2.0 * t * invL) * (uPoly.y + x * (2.0 * uPoly.z + 3.0 * x * uPoly.w));
  return vec2(max(0.05, r), dr);
}

void main() {
  float isCourt = 1.0 - uMode;
  vec3 rd = normalize(vNdc.x * uAspect * uTanHalfFov * uCamR + vNdc.y * uTanHalfFov * uCamU - uCamB);
  vec3 ro = uCamPos;

  bool inThroat = uCamInThroat > 0.5;
  float ell = uCamEll;
  float vEll = 0.0;
  float bParam = 0.0;
  vec3 u0 = uCamThU;
  vec3 t0 = vec3(1.0, 0.0, 0.0);
  bool enteredB = false;

  vec3 hitPos = vec3(0.0);
  vec3 hitDir = rd;
  float hitMat = 0.0;
  float exA = 0.0;
  float exB = 0.0;
  float ringGlow = 0.0;

  if (inThroat) {
    float sx = vNdc.x * uAspect * uTanHalfFov;
    float sy = vNdc.y * uTanHalfFov;
    float rawVEll = sx * uCamThEll.x + sy * uCamThEll.y - uCamThEll.z;
    vec3 rawVPerp = sx * uCamThR + sy * uCamThUp - uCamThBack;
    rawVPerp -= u0 * dot(rawVPerp, u0);
    float mag = sqrt(rawVEll * rawVEll + dot(rawVPerp, rawVPerp));
    vEll = rawVEll / max(1e-5, mag);
    vec3 vp = rawVPerp / max(1e-5, mag);
    float vpLen = length(vp);
    t0 = vpLen > 1e-5 ? (vp / vpLen) : normalize(abs(u0.y) < 0.9 ? cross(u0, vec3(0.0, 1.0, 0.0)) : cross(u0, vec3(1.0, 0.0, 0.0)));
    bParam = evalR(ell).x * vpLen;
  } else {
    // Find nearest sphere mouth intersection
    float tSphere = 1e9;
    vec3 mHitC = uMouthA;
    vec3 dA = ro - uMouthA;
    float bA = dot(dA, rd);
    float discA = bA * bA - (dot(dA, dA) - uROut * uROut);
    if (discA > 0.0) {
      float t = -bA - sqrt(discA);
      if (t > 0.002) { tSphere = t; mHitC = uMouthA; enteredB = false; }
    }
    if (uMode < 0.5) {
      vec3 dB = ro - uMouthB;
      float bB = dot(dB, rd);
      float discB = bB * bB - (dot(dB, dB) - uROut * uROut);
      if (discB > 0.0) {
        float t = -bB - sqrt(discB);
        if (t > 0.002 && t < tSphere) { tSphere = t; mHitC = uMouthB; enteredB = true; }
      }
    }

    vec4 hPre = intersectCloisterHall(ro, rd, min(tSphere, 65.0), isCourt);
    if (hPre.x < tSphere && hPre.y > 0.5) {
      hitPos = ro + hPre.x * rd;
      hitDir = rd;
      hitMat = hPre.y; exA = hPre.z; exB = hPre.w;
    } else if (tSphere < 1e8) {
      vec3 qHit = ro + tSphere * rd;
      vec3 nOut = normalize(qHit - mHitC);
      // Map entry mouth (A or B) into canonical throat chart (u0, ell = +-L)
      if (!enteredB) {
        u0 = nOut;
        ell = -uHalfLen + 0.002;
        vEll = -dot(rd, nOut);
        vec3 tang = rd - dot(rd, nOut) * nOut;
        float tLen = length(tang);
        t0 = tLen > 1e-5 ? (tang / tLen) : vec3(1.0, 0.0, 0.0);
        bParam = uROut * tLen;
      } else {
        u0 = normalize(uGluing * nOut);
        ell = uHalfLen - 0.002;
        vEll = dot(rd, nOut);
        vec3 tangExt = rd - dot(rd, nOut) * nOut;
        vec3 tang = uGluing * tangExt;
        float tLen = length(tang);
        t0 = tLen > 1e-5 ? (tang / tLen) : vec3(1.0, 0.0, 0.0);
        bParam = uROut * tLen;
      }
      inThroat = true;
    } else {
      hitPos = ro + hPre.x * rd;
      hitMat = hPre.y; exA = hPre.z; exB = hPre.w;
    }
  }

  if (inThroat && hitMat < 0.5) {
    float phi = 0.0;
    float exited = 0.0; // -1 = Mouth A (-L), +1 = Mouth B (+L)
    for (int i = 0; i < 48; i++) {
      vec2 r1 = evalR(ell);
      float edgeDist = max(0.015, uHalfLen - abs(ell));
      float ds = min(clamp(r1.x * 0.22, 0.045, 0.28), max(0.035, 0.85 * edgeDist + 0.04));
      float a1 = (bParam * bParam * r1.y) / (r1.x * r1.x * r1.x);
      float p1 = bParam / (r1.x * r1.x);

      float em = ell + 0.5 * ds * vEll;
      float vm = vEll + 0.5 * ds * a1;
      vec2 r2 = evalR(em);
      float a2 = (bParam * bParam * r2.y) / (r2.x * r2.x * r2.x);
      float p2 = bParam / (r2.x * r2.x);

      float ellPrev = ell;
      float phiPrev = phi;
      ell += ds * vm;
      vEll += ds * a2;
      phi += ds * p2;

      // In-throat brass avatar orb check so you see your avatar glide through the curved throat!
      if (uAvInThroat > 0.5 && abs(ell - uAvEll) < 0.24) {
        vec3 uNow = normalize(cos(phi) * u0 + sin(phi) * t0);
        float arcD = r2.x * length(uNow - uAvThU);
        if (arcD < 0.24) {
          float rim = clamp(1.0 - arcD / 0.24, 0.0, 1.0);
          vec3 orbCol = mix(vec3(0.36, 0.24, 0.08), vec3(0.95, 0.78, 0.34), sqrt(rim));
          gl_FragColor = vec4(toneMapSRGB(orbCol), 1.0);
          return;
        }
      }

      if (ell <= -uHalfLen) {
        float frac = clamp((-uHalfLen - ellPrev) / min(-1e-5, ell - ellPrev), 0.0, 1.0);
        phi = mix(phiPrev, phi, frac);
        exited = -1.0;
        break;
      }
      if (ell >= uHalfLen) {
        float frac = clamp((uHalfLen - ellPrev) / max(1e-5, ell - ellPrev), 0.0, 1.0);
        phi = mix(phiPrev, phi, frac);
        exited = 1.0;
        break;
      }
    }

    float critDist = abs(bParam - uRMin) / max(0.05, uROut);
    ringGlow = exp(-critDist * critDist * 2600.0) * (uShowCritRing > 0.5 ? 0.85 : 0.14);

    if (abs(exited) > 0.5) {
      vec3 uOut = normalize(cos(phi) * u0 + sin(phi) * t0);
      vec3 tOut = normalize(-sin(phi) * u0 + cos(phi) * t0);
      float vPerpOut = min(0.999, bParam / uROut);
      float vRadOut = sqrt(max(0.0, 1.0 - vPerpOut * vPerpOut));

      vec3 exitPos;
      vec3 exitDir;
      if (exited < 0.0) {
        exitPos = uMouthA + uOut * (uROut + 0.005);
        exitDir = normalize(vRadOut * uOut + vPerpOut * tOut);
      } else {
        vec3 nOutB = normalize(uGluing * uOut);
        vec3 tOutB = normalize(uGluing * tOut);
        exitPos = (uMode > 0.5 ? uMouthA : uMouthB) + nOutB * (uROut + 0.005);
        exitDir = normalize(vRadOut * nOutB + vPerpOut * tOutB);
      }
      vec4 hPost = intersectCloisterHall(exitPos, exitDir, 65.0, isCourt);
      hitPos = exitPos + hPost.x * exitDir;
      hitDir = exitDir;
      hitMat = hPost.y; exA = hPost.z; exB = hPost.w;
    } else {
      // Photon sphere capture (b ≈ rMin): warm golden-violet photon ring glow
      vec3 ringCol = uMode > 0.5 ? vec3(0.68, 0.42, 0.94) : vec3(0.92, 0.72, 0.32);
      gl_FragColor = vec4(toneMapSRGB(ringCol * 0.85), 1.0);
      return;
    }
  }

  vec3 col = shadeHit(hitPos, hitDir, hitMat, exA, exB);
  vec3 accent = uMode > 0.5 ? vec3(0.76, 0.52, 0.98) : vec3(0.95, 0.78, 0.42);
  col += accent * ringGlow;
  gl_FragColor = vec4(toneMapSRGB(col), 1.0);
}
`;
