import * as THREE from 'three';

/**
 * Solid Worlds — Procedural Craft, Refractive Glass, Candle Shadow, and Flame Shaders.
 *
 * Adapted from the menorah-generator's WebGL2 material & lighting shaders for an
 * instanced 3-manifold covering space:
 *  - Every cover instance carries an orthogonal deck isometry `instanceMatrix` (det = ±1).
 *  - Transforming the world view vector by `transpose(mat3(instanceMatrix))` pulls
 *    reflections, speculars, local lights (hearth, chandelier, desk lamp, mantel candle),
 *    and pre-baked cell-space PCF shadows into fundamental-cube space — making them
 *    100% holonomy-invariant across translations, turns, screws, and mirror flips!
 *  - Normal orientation uses `if (dot(n, v) < 0.0) n = -n;` so mirrored cells and
 *    left-handed cameras shade identically without triangle-winding artifacts.
 */

export const MAX_ORBIT_LIGHTS = 4;

export interface CraftUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uHalfSize: THREE.IUniform<number>;
  uExposure: THREE.IUniform<number>;
  uWallOpacity: THREE.IUniform<number>;
  uShadowStr: THREE.IUniform<number>;
  uFlameStr: THREE.IUniform<number>;
  uQuality: THREE.IUniform<number>;
  uIsRooms: THREE.IUniform<number>;
  // Local cell lights: xyz = cell position, w = live intensity
  uLights: THREE.IUniform<THREE.Vector4[]>;
  uLightCols: THREE.IUniform<THREE.Vector3[]>;
  // Holonomy-symmetrized directional key/fill orbit (world space)
  uOrbitN: THREE.IUniform<number>;
  uKeyDirs: THREE.IUniform<THREE.Vector3[]>;
  uFillDirs: THREE.IUniform<THREE.Vector3[]>;
  uKeyCol: THREE.IUniform<THREE.Vector3>;
  uFillCol: THREE.IUniform<THREE.Vector3>;
  uHemiSky: THREE.IUniform<THREE.Vector3>;
  uHemiGround: THREE.IUniform<THREE.Vector3>;
  uAmbient: THREE.IUniform<number>;
  uUpFixed: THREE.IUniform<number>;
  // Analytical room environment for metal / glaze / glass reflections
  uEnvTop: THREE.IUniform<THREE.Vector3>;
  uEnvBot: THREE.IUniform<THREE.Vector3>;
  uEnvWin: THREE.IUniform<THREE.Vector3>;
  uShoulderFill: THREE.IUniform<number>;
  // Pre-baked cell-space shadow maps (chandelier overhead + fireplace hearth)
  uShChandelier: THREE.IUniform<THREE.Texture>;
  uChandelierLVP: THREE.IUniform<THREE.Matrix4>;
  uShHearth: THREE.IUniform<THREE.Texture>;
  uHearthLVP: THREE.IUniform<THREE.Matrix4>;
  uShTexel: THREE.IUniform<number>;
  // Fog & sky match
  uSkySRGB: THREE.IUniform<THREE.Vector3>;
  uFogNear: THREE.IUniform<number>;
  uFogFar: THREE.IUniform<number>;
  // Third-person cutaway plane (world space: dot(wp, xyz) + w < 0 => discard)
  uCutPlane: THREE.IUniform<THREE.Vector4>;
  // Third-person avatar soft floor contact shadow (world xyz, w = radius or 0)
  uAvatarShadow: THREE.IUniform<THREE.Vector4>;
  // Screen copy for refractive glass pass
  uScreenTex: THREE.IUniform<THREE.Texture>;
  uHasScreenTex: THREE.IUniform<number>;
  uViewProj: THREE.IUniform<THREE.Matrix4>;
  // Axis wall tint cues (linear RGB) so Rooms mode keeps X/Y/Z orientation legibility
  uWallTintY: THREE.IUniform<THREE.Vector3>;
  // Floor plank / ceiling palette (linear RGB)
  uFloorWood: THREE.IUniform<THREE.Vector3>;
  uCeilingTint: THREE.IUniform<THREE.Vector3>;
}

/** Create a 1x1 white fallback texture so samplers are always bound cleanly. */
export function makeFallbackTexture(r = 255, g = 255, b = 255, a = 255): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

export function createCraftUniforms(fallbackTex: THREE.Texture): CraftUniforms {
  const zeroVecs = (n: number) => Array.from({ length: n }, () => new THREE.Vector3(0, 1, 0));
  return {
    uTime: { value: 0 },
    uHalfSize: { value: 5.5 },
    uExposure: { value: 1.05 },
    uWallOpacity: { value: 0.86 },
    uShadowStr: { value: 0.85 },
    uFlameStr: { value: 1.1 },
    uQuality: { value: 2 },
    uIsRooms: { value: 1 },
    uLights: {
      value: [
        new THREE.Vector4(-1.8, -4.0, -5.0, 1.0),
        new THREE.Vector4(0, 3.8, 0, 1.0),
        new THREE.Vector4(-3.8, -2.5, -2.6, 0.8),
        new THREE.Vector4(-0.1, -0.5, -4.9, 0.5),
      ],
    },
    uLightCols: {
      value: [
        new THREE.Vector3(1.0, 0.44, 0.14), // hearth fire
        new THREE.Vector3(1.0, 0.68, 0.34), // chandelier candles
        new THREE.Vector3(1.0, 0.78, 0.48), // desk lamp
        new THREE.Vector3(1.0, 0.62, 0.26), // mantel taper candle
      ],
    },
    uOrbitN: { value: 1 },
    uKeyDirs: { value: zeroVecs(MAX_ORBIT_LIGHTS) },
    uFillDirs: { value: zeroVecs(MAX_ORBIT_LIGHTS) },
    uKeyCol: { value: new THREE.Vector3(0.8, 0.7, 0.6) },
    uFillCol: { value: new THREE.Vector3(0.3, 0.35, 0.5) },
    uHemiSky: { value: new THREE.Vector3(0.3, 0.25, 0.2) },
    uHemiGround: { value: new THREE.Vector3(0.1, 0.08, 0.06) },
    uAmbient: { value: 0.22 },
    uUpFixed: { value: 1 },
    uEnvTop: { value: new THREE.Vector3(0.18, 0.12, 0.08) },
    uEnvBot: { value: new THREE.Vector3(0.24, 0.14, 0.08) },
    uEnvWin: { value: new THREE.Vector3(0.95, 0.65, 0.35) },
    uShoulderFill: { value: 0.22 },
    uShChandelier: { value: fallbackTex },
    uChandelierLVP: { value: new THREE.Matrix4() },
    uShHearth: { value: fallbackTex },
    uHearthLVP: { value: new THREE.Matrix4() },
    uShTexel: { value: 1 / 1024 },
    uSkySRGB: { value: new THREE.Vector3(0.07, 0.04, 0.03) },
    uFogNear: { value: 20 },
    uFogFar: { value: 60 },
    uCutPlane: { value: new THREE.Vector4(0, 0, 1, 1e6) },
    uAvatarShadow: { value: new THREE.Vector4(0, 0, 0, 0) },
    uScreenTex: { value: fallbackTex },
    uHasScreenTex: { value: 0 },
    uViewProj: { value: new THREE.Matrix4() },
    uWallTintY: { value: new THREE.Vector3(0.11, 0.17, 0.13) },
    uFloorWood: { value: new THREE.Vector3(0.20, 0.11, 0.055) },
    uCeilingTint: { value: new THREE.Vector3(0.27, 0.28, 0.24) },
  };
}

const NOISE_GLSL = /* glsl */ `
float h31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float n3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 k = vec2(1.0, 0.0);
  return mix(
    mix(mix(h31(i), h31(i + k.xyy), f.x), mix(h31(i + k.yxy), h31(i + k.xxy), f.x), f.y),
    mix(mix(h31(i + k.yyx), h31(i + k.xyx), f.x), mix(h31(i + k.yxx), h31(i + k.xxx), f.x), f.y),
    f.z
  );
}
float h21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
`;

const SHADOW_GLSL = /* glsl */ `
float unpackDepth(vec4 rgba) {
  return dot(rgba, vec4(1.0, 1.0 / 255.0, 1.0 / 65025.0, 1.0 / 16581375.0));
}

float sampleShadow(sampler2D shMap, mat4 lvp, vec3 cellP, float bias) {
  if (uShadowStr <= 0.01 || uQuality < 0.5) return 1.0;
  vec4 lp = lvp * vec4(cellP, 1.0);
  if (lp.w <= 0.0) return 1.0;
  vec3 s = lp.xyz / lp.w * 0.5 + 0.5;
  if (s.x <= 0.01 || s.x >= 0.99 || s.y <= 0.01 || s.y >= 0.99 || s.z <= 0.0 || s.z >= 1.0) return 1.0;
  float edgeFade = smoothstep(0.01, 0.08, min(min(s.x, 1.0 - s.x), min(s.y, 1.0 - s.y)));
  float lit = 0.0;
  float texel = uShTexel * 1.45;
  if (uQuality >= 2.5) {
    // 9-tap PCF (Ultra)
    for (int i = -1; i <= 1; i++) {
      for (int j = -1; j <= 1; j++) {
        float d = unpackDepth(texture2D(shMap, s.xy + vec2(float(i), float(j)) * texel));
        lit += (s.z - bias <= d) ? 1.0 : 0.0;
      }
    }
    lit /= 9.0;
  } else if (uQuality >= 1.5) {
    // 4-tap rotated PCF (High)
    vec2 o1 = vec2(0.85, 0.35) * texel;
    vec2 o2 = vec2(-0.35, 0.85) * texel;
    lit += (s.z - bias <= unpackDepth(texture2D(shMap, s.xy + o1))) ? 1.0 : 0.0;
    lit += (s.z - bias <= unpackDepth(texture2D(shMap, s.xy - o1))) ? 1.0 : 0.0;
    lit += (s.z - bias <= unpackDepth(texture2D(shMap, s.xy + o2))) ? 1.0 : 0.0;
    lit += (s.z - bias <= unpackDepth(texture2D(shMap, s.xy - o2))) ? 1.0 : 0.0;
    lit *= 0.25;
  } else {
    // Fast single-tap shadow (Standard — phone friendly)
    float d = unpackDepth(texture2D(shMap, s.xy));
    lit = (s.z - bias <= d) ? 1.0 : 0.0;
  }
  return mix(1.0, lit, edgeFade);
}
`;

const ENV_AND_TONE_GLSL = /* glsl */ `
vec3 roomEnv(vec3 r) {
  vec3 c = mix(uEnvBot, uEnvTop, smoothstep(-0.35, 0.65, r.y));
  // Hearth fire reflection on -z side
  c += uLightCols[0] * pow(max(dot(r, normalize(vec3(-0.22, -0.08, -0.96))), 0.0), 6.0) * (uLights[0].w * 0.42);
  // Overhead chandelier reflection
  c += uLightCols[1] * pow(max(r.y, 0.0), 5.0) * (uLights[1].w * 0.45);
  // Desk lamp reflection on -x side
  c += uLightCols[2] * pow(max(dot(r, normalize(vec3(-0.92, 0.14, -0.32))), 0.0), 8.0) * (uLights[2].w * 0.35);
  // Sky / archway highlight
  c += uEnvWin * pow(max(dot(r, normalize(vec3(0.45, 0.38, 0.80))), 0.0), 8.0) * 0.55;
  return c;
}

vec3 toneToSRGB(vec3 c) {
  c = max(c, vec3(0.0)) * uExposure;
  c = c / (1.0 + c * 0.65);
  return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}

vec3 unToneFromSRGB(vec3 s) {
  vec3 y = pow(clamp(s, 0.0, 1.0), vec3(2.2));
  return y / max(1.0 - 0.65 * y, 0.08) / max(uExposure, 0.05);
}
`;

const CRAFT_VS = /* glsl */ `
attribute vec3 aCol;
attribute vec4 aTan;
attribute vec4 aMat;

uniform float uIsAvatar;

varying vec3 vCellPos;
varying vec3 vCellNrm;
varying vec4 vCellTan;
varying vec3 vWorldPos;
varying vec3 vWorldNrm;
varying vec3 vCellView;
varying vec3 vCol;
varying vec4 vMat;
varying vec2 vUv;

void main() {
  vCol = aCol;
  vMat = aMat;
  vUv = uv;
  #ifdef USE_INSTANCING
    mat4 instM = modelMatrix * instanceMatrix;
  #else
    mat4 instM = modelMatrix;
  #endif
  vec4 wp = instM * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  mat3 lin = mat3(instM);
  vec3 wn = normalize(lin * normalize(normal));
  vWorldNrm = wn;
  vec3 vw = cameraPosition - wp.xyz;

  if (uIsAvatar > 0.5) {
    // Avatar lives directly inside cell 0 (fundamental coordinates == world coords).
    vCellPos = wp.xyz;
    vCellNrm = wn;
    vCellTan = vec4(normalize(lin * aTan.xyz), aTan.w);
    vCellView = vw;
  } else {
    vCellPos = position;
    vCellNrm = normalize(normal);
    vCellTan = aTan;
    // Orthogonal deck isometry: inverse(lin) == transpose(lin) even when det = -1.
    vCellView = vec3(
      dot(lin[0], vw),
      dot(lin[1], vw),
      dot(lin[2], vw)
    );
  }
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const CRAFT_FS = /* glsl */ `
uniform float uTime;
uniform float uHalfSize;
uniform float uExposure;
uniform float uWallOpacity;
uniform float uShadowStr;
uniform float uFlameStr;
uniform float uQuality;
uniform float uIsRooms;
uniform float uIsWall;
uniform float uSkipCut;
uniform float uHasMap;
uniform float uSignBoost;
uniform sampler2D uMap;

uniform vec4 uLights[4];
uniform vec3 uLightCols[4];
uniform int uOrbitN;
uniform vec3 uKeyDirs[${MAX_ORBIT_LIGHTS}];
uniform vec3 uFillDirs[${MAX_ORBIT_LIGHTS}];
uniform vec3 uKeyCol;
uniform vec3 uFillCol;
uniform vec3 uHemiSky;
uniform vec3 uHemiGround;
uniform float uAmbient;
uniform float uUpFixed;

uniform vec3 uEnvTop;
uniform vec3 uEnvBot;
uniform vec3 uEnvWin;
uniform float uShoulderFill;

uniform sampler2D uShChandelier;
uniform mat4 uChandelierLVP;
uniform sampler2D uShHearth;
uniform mat4 uHearthLVP;
uniform float uShTexel;

uniform vec3 uSkySRGB;
uniform float uFogNear;
uniform float uFogFar;
uniform vec4 uCutPlane;
uniform vec4 uAvatarShadow;
uniform vec3 uWallTintY;
uniform vec3 uFloorWood;
uniform vec3 uCeilingTint;

varying vec3 vCellPos;
varying vec3 vCellNrm;
varying vec4 vCellTan;
varying vec3 vWorldPos;
varying vec3 vWorldNrm;
varying vec3 vCellView;
varying vec3 vCol;
varying vec4 vMat;
varying vec2 vUv;

${NOISE_GLSL}
${SHADOW_GLSL}
${ENV_AND_TONE_GLSL}

void main() {
  // Third-person cutaway clip plane (floor stays uncut when uSkipCut > 0.5)
  if (uSkipCut < 0.5 && uCutPlane.w < 1e5) {
    if (dot(vWorldPos, uCutPlane.xyz) + uCutPlane.w < 0.0) discard;
  }

  vec3 v = normalize(vCellView);
  vec3 n = normalize(vCellNrm);
  if (dot(n, v) < 0.0) n = -n;

  vec3 vw = normalize(cameraPosition - vWorldPos);
  vec3 nw = normalize(vWorldNrm);
  if (dot(nw, vw) < 0.0) nw = -nw;

  float surf = vMat.x;
  float metal = vMat.y;
  float gl = vMat.z;
  float aux = vMat.w;
  vec3 al = vCol;

  if (uHasMap > 0.5) {
    vec4 tex = texture2D(uMap, vUv);
    al = tex.rgb * al;
  }

  // Dual-sided -y room shell: oak floorboards when viewed from above, coffered plaster ceiling from below!
  if (aux > 0.5 && aux < 1.5) {
    if (vCellView.y > 0.0) {
      // Floor side (looking down into this cell's floor)
      surf = 1.0; // wood
      metal = 0.0;
      gl = 0.36;
      vec2 fp = vCellPos.xz;
      float plankW = 0.52;
      float plankIdx = floor(fp.x / plankW);
      float plankU = fract(fp.x / plankW);
      float stagger = h21(vec2(plankIdx, 3.1)) * 3.8;
      float boardLen = 2.6;
      float boardIdx = floor((fp.y + stagger) / boardLen);
      float boardV = fract((fp.y + stagger) / boardLen);
      float tone = 0.84 + 0.30 * h21(vec2(plankIdx, boardIdx));
      float seamX = smoothstep(0.0, 0.032, plankU) * smoothstep(1.0, 0.968, plankU);
      float seamZ = smoothstep(0.0, 0.015, boardV) * smoothstep(1.0, 0.985, boardV);
      float seam = seamX * seamZ;
      al = uFloorWood * tone * mix(0.45, 1.0, seam);
      // Subtle sage-tinted inlaid parquet border near the cube edge (preserves Y-face color cue)
      float borderD = uHalfSize - max(abs(fp.x), abs(fp.y));
      float inlay = smoothstep(0.06, 0.14, borderD) * (1.0 - smoothstep(0.42, 0.50, borderD));
      al = mix(al, mix(al, uWallTintY * 1.15, 0.55), inlay * 0.7);
    } else {
      // Ceiling side (looking up from the cell below)
      surf = 3.0; // matte plaster
      metal = 0.0;
      gl = 0.12;
      vec2 cp = vCellPos.xz;
      // Subtle architectural coffered ceiling ribs
      vec2 cg = abs(fract(cp / (uHalfSize * 0.666) + 0.5) - 0.5);
      float beam = 1.0 - smoothstep(0.04, 0.08, min(cg.x, cg.y));
      al = mix(uCeilingTint, uFloorWood * 0.72, beam * 0.55);
      float cEdge = smoothstep(0.0, 0.6, uHalfSize - max(abs(cp.x), abs(cp.y)));
      al *= mix(0.75, 1.0, cEdge);
    }
  }

  vec3 rawT = vCellTan.xyz;
  if (aux > 0.5 && aux < 1.5 && vCellView.y > 0.0) rawT = vec3(0.0, 0.0, 1.0); // floorboards run along z
  vec3 Tg = rawT - n * dot(rawT, n);
  Tg = dot(Tg, Tg) > 1e-6 ? normalize(Tg) : normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 Bt = cross(n, Tg);
  vec3 nC = n;
  float bodyL = dot(al, vec3(0.2126, 0.7152, 0.0722));
  vec3 pMat = vCellPos * 1.15;
  float camDist = length(cameraPosition - vWorldPos);
  bool nearHi = (uQuality >= 1.5) && (camDist < 15.0);
  bool nearMed = (camDist < 24.0);

  // --- Procedural material detail (fixed to the object, never slides; distance-LOD for deep covers) ---
  if (surf < 0.5) {
    // 0: METAL — fine anisotropic polishing / lathe brushing marks on satin metals
    if (1.0 - gl > 0.12 && nearHi) {
      vec3 bd = vCellTan.w > 0.5 ? Bt : Tg;
      float b = n3(pMat * 34.0 - bd * dot(pMat, bd) * 32.0) - 0.5;
      n = normalize(n + cross(n, bd) * b * (1.0 - gl) * (1.0 - gl) * 0.85);
    }
  } else if (surf < 1.5) {
    // 1: WOOD — organic grain rings + pores running strictly along Tg
    if (nearMed) {
      vec3 q = pMat - Tg * dot(pMat, Tg) * 0.93;
      float w = n3(q * 2.3) * 1.6 + (nearHi ? n3(pMat * 0.9) * 0.7 : 0.35);
      float rg = fract(w * 2.5);
      float late = smoothstep(0.48, 0.91, rg) * (1.0 - smoothstep(0.91, 1.0, rg));
      if (nearHi) {
        float pore = n3(q * 26.0);
        al *= (1.0 - 0.44 * late) * (0.86 + 0.28 * pore);
        n = normalize(n + Bt * (pore - 0.5) * 0.15);
      } else {
        al *= (1.0 - 0.38 * late);
      }
    }
  } else if (surf < 2.5) {
    // 2: GLAZE — kiln color pooling + subtle hand-thrown clearcoat undulation
    if (nearMed) {
      float sat = max(al.r, max(al.g, al.b)) - min(al.r, min(al.g, al.b));
      float gn = n3(pMat * 3.1 + 9.0);
      al *= 1.0 + (gn - 0.5) * (0.05 + 0.42 * sat);
      if (uQuality >= 2.5 && camDist < 12.0) {
        nC = normalize(n + (vec3(gn, n3(pMat * 2.4 + 7.0), gn) - 0.5) * 0.05);
      }
    }
  } else if (surf < 3.5) {
    // 3: CLAY / STONE / PLASTER
    if (aux > 1.5 && aux < 2.5) {
      // Dressed ashlar limestone masonry (fireplace surround)
      vec2 mp = vec2(vCellPos.x + vCellPos.z * 0.7, vCellPos.y);
      float row = floor(mp.y * 2.4);
      float col = floor(mp.x * 1.35 + mod(row, 2.0) * 0.5);
      vec2 mf = fract(vec2(mp.x * 1.35 + mod(row, 2.0) * 0.5, mp.y * 2.4));
      float mortar = smoothstep(0.0, 0.045, mf.x) * smoothstep(1.0, 0.955, mf.x)
                   * smoothstep(0.0, 0.06, mf.y) * smoothstep(1.0, 0.94, mf.y);
      float blkTone = 0.88 + 0.24 * h21(vec2(col, row));
      float c1 = nearMed ? n3(pMat * 4.8) : 0.5;
      al = al * blkTone * (0.84 + 0.32 * c1) * mix(0.55, 1.0, mortar);
      if (nearHi) {
        n = normalize(n + vec3(c1 - 0.5, (blkTone - 1.0) * 0.5, c1 - 0.5) * 0.20);
      }
    } else if (aux > 2.5 && aux < 3.5) {
      // Venetian plaster wall with wainscoting dado rail + subtle paneling
      float wy = vCellPos.y + uHalfSize;
      if (nearMed) al *= 0.88 + 0.24 * n3(pMat * 2.0);
      float wain = 1.0 - smoothstep(2.15, 2.25, wy);
      float hCoord = abs(n.x) > 0.5 ? vCellPos.z : vCellPos.x;
      float panelU = abs(fract(hCoord * 0.55) - 0.5);
      float panelFrame = smoothstep(0.36, 0.40, panelU) * (1.0 - smoothstep(0.42, 0.46, panelU))
                       * smoothstep(0.30, 0.38, wy) * (1.0 - smoothstep(1.82, 1.92, wy));
      al = mix(al, al * 0.72, wain * 0.65);
      al = mix(al, al * 0.62, panelFrame * 0.7);
      float dado = exp(-pow((wy - 2.22) / 0.07, 2.0));
      al = mix(al, uFloorWood * 0.75, dado * 0.75);
    } else if (aux > 3.5 && aux < 4.5) {
      // Woven bookcloth / rug linen micro-weave
      if (nearHi) {
        float weave = sin(vCellPos.x * 110.0) * sin(vCellPos.z * 110.0 + vCellPos.y * 110.0);
        al *= 0.93 + 0.07 * weave;
      }
    } else if (aux > 5.5) {
      // Botanical leaf vein variation
      if (nearMed) al *= 0.84 + 0.32 * n3(pMat * 9.0);
    } else if (nearMed) {
      // Speckled matte terracotta / clay
      vec3 gc = pMat * 42.0;
      vec3 gf = fract(gc) - 0.5;
      float c1 = n3(pMat * 4.8);
      float grog = step(0.95, h31(floor(gc))) * smoothstep(0.32, 0.16, length(gf));
      al = al * (0.82 + 0.34 * c1) + grog * vec3(0.08, 0.06, 0.04);
    }
  }

  // Emissive surfaces (hearth embers bed, glowing lamp shade)
  if (surf > 5.5) {
    vec3 em = al;
    if (aux > 4.5 && aux < 5.5) {
      // Glowing cracked charcoal / ember bed inside fireplace
      float crack = n3(vCellPos * 7.5) * 0.65 + n3(vCellPos * 18.0 + vec3(0.0, uTime * 0.4, 0.0)) * 0.35;
      float pulse = 0.82 + 0.18 * sin(uTime * 5.7 + vCellPos.x * 6.0) * cos(uTime * 3.9 + vCellPos.z * 5.0);
      float hot = smoothstep(0.34, 0.78, crack);
      vec3 charCol = vec3(0.03, 0.015, 0.01);
      vec3 emberCol = mix(vec3(1.1, 0.20, 0.02), vec3(2.4, 1.05, 0.22), hot * hot) * pulse * max(0.3, uFlameStr);
      em = mix(charCol, emberCol, hot);
    } else {
      // Warm luminous banker's lamp glass shade with subtle vertical gradient
      float grad = 0.72 + 0.55 * smoothstep(0.12, -0.15, n.y);
      em = al * grad * (0.65 + 0.85 * uLights[2].w);
    }
    vec3 srgb = toneToSRGB(em);
    if (uFogFar > 0.5) {
      float fd = length(cameraPosition - vWorldPos);
      float ff = clamp((fd - uFogNear) / max(uFogFar - uFogNear, 0.1), 0.0, 1.0);
      srgb = mix(srgb, uSkySRGB, ff);
    }
    gl_FragColor = vec4(srgb, 1.0);
    return;
  }

  // Subtle architectural corner ambient occlusion in room creases
  float cornerAO = 1.0;
  if (uIsRooms > 0.5) {
    vec3 dw = max(vec3(0.0), vec3(uHalfSize) - abs(vCellPos));
    float m2 = max(min(dw.x, dw.y), min(max(dw.x, dw.y), dw.z));
    cornerAO = mix(0.66, 1.0, smoothstep(0.0, 0.95, m2));
  }

  // Third-person avatar soft contact shadow on the floor
  float avAO = 1.0;
  if (uAvatarShadow.w > 0.01) {
    vec3 da = vWorldPos - uAvatarShadow.xyz;
    float vert = smoothstep(-0.3, 0.15, da.y) * (1.0 - smoothstep(0.15, 1.6, da.y));
    float rad2 = dot(da.xz, da.xz) / (uAvatarShadow.w * uAvatarShadow.w);
    avAO = 1.0 - 0.52 * exp(-rad2 * 2.2) * vert * uShadowStr;
  }

  // --- Lighting accumulation ---
  bool isCoat = (surf > 1.5 && surf < 2.5); // glaze clearcoat
  float shExp = 8.0 + gl * 150.0;
  vec3 dif = vec3(0.0);
  vec3 spe = vec3(0.0);
  vec3 spk = vec3(0.0);
  vec3 trn = vec3(0.0);
  float nearFlameGlow = 0.0;

  // 1. Holonomy-symmetrized directional key + fill lights (orbit average)
  float invOrb = 1.0 / max(float(uOrbitN), 1.0);
  for (int i = 0; i < ${MAX_ORBIT_LIGHTS}; i++) {
    if (i >= uOrbitN) break;
    vec3 lk = uKeyDirs[i];
    float ndlK = max(dot(nw, lk), 0.0);
    if (ndlK > 0.001) {
      dif += uKeyCol * ndlK * invOrb;
      vec3 hk = normalize(lk + vw);
      float ndhK = max(dot(nw, hk), 0.0);
      spe += uKeyCol * pow(ndhK, shExp) * invOrb * 0.7;
      if (isCoat) spk += uKeyCol * pow(ndhK, 340.0) * invOrb * 1.4;
    }

    vec3 lf = uFillDirs[i];
    float ndlF = max(dot(nw, lf), 0.0);
    if (ndlF > 0.001) {
      dif += uFillCol * ndlF * invOrb;
      vec3 hf = normalize(lf + vw);
      spe += uFillCol * pow(max(dot(nw, hf), 0.0), shExp) * invOrb * 0.45;
    }
  }

  // 2. Local cell-space lights: hearth (0), chandelier (1), desk lamp (2), mantel candle (3)
  for (int i = 0; i < 4; i++) {
    float inten = uLights[i].w;
    if (inten <= 0.001) continue;
    vec3 L = uLights[i].xyz - vCellPos;
    float d2 = dot(L, L);
    float dist = sqrt(max(d2, 1e-4));
    L /= dist;

    float att = inten / (1.0 + d2 * 0.095);
    if (i == 2) {
      float cone = 0.35 + 0.65 * smoothstep(-0.25, 0.65, -L.y);
      att = inten * cone / (1.0 + d2 * 0.24);
    } else if (i == 3) {
      att = inten / (1.0 + d2 * 0.35);
    }

    float ndl = max(dot(n, L), 0.0);
    vec3 lc = uLightCols[i];
    if (ndl > 0.001 && att > 0.015) {
      float shF = 1.0;
      if (nearMed) {
        if (i == 0) shF = mix(1.0, sampleShadow(uShHearth, uHearthLVP, vCellPos, 0.0032), uShadowStr);
        else if (i == 1) shF = mix(1.0, sampleShadow(uShChandelier, uChandelierLVP, vCellPos, 0.0028), uShadowStr);
      }
      vec3 H = normalize(L + v);
      dif += lc * ndl * att * shF;
      spe += lc * pow(max(dot(n, H), 0.0), shExp) * att * 2.2 * shF;
      if (isCoat) spk += lc * pow(max(dot(nC, H), 0.0), 320.0) * att * 4.5 * shF;
    }
    if (isCoat) {
      float backNdl = max(dot(-n, L), 0.0);
      if (backNdl > 0.001) trn += lc * backNdl * att * 0.85;
    }
    if (surf > 3.5 && surf < 4.5) {
      nearFlameGlow += inten * exp(-dist * 2.2);
    }
  }

  // 3. Subtle automatic shoulder fill (menorah-generator readability trick so dark rooms read cleanly)
  vec3 Ls = normalize(v + vec3(0.0, 0.55, 0.0));
  float wrap = dot(n, Ls) * 0.5 + 0.5;
  vec3 shCol = vec3(1.0, 0.94, 0.86);
  dif += shCol * uShoulderFill * (0.28 + 0.72 * wrap * wrap) * 0.45;
  vec3 rv = reflect(-v, n);
  vec3 sb = shCol * uShoulderFill * (0.16 + 0.65 * pow(max(dot(rv, Ls), 0.0), 2.0));

  // 4. Hemisphere + ambient with corner AO & avatar contact shadow
  float hemiMix = uUpFixed > 0.5 ? (nw.y * 0.5 + 0.5) : 0.5;
  vec3 amb = (mix(uHemiGround, uHemiSky, hemiMix) + vec3(uAmbient)) * cornerAO * avAO;
  dif *= avAO;

  // --- Combine BRDF by surface family ---
  float cv = max(dot(n, v), 0.0);
  float cvC = max(dot(nC, v), 0.0);
  vec3 e = roomEnv(rv) * cornerAO;

  // Dielectric base (wood, stone, textured)
  vec3 die = al * (dif + amb) + spe * (0.08 + gl * 0.45) + e * gl * 0.35 * pow(1.0 - cv, 3.0);

  // Metal: reflects the room and flames in its own color, whitening toward grazing angles
  vec3 met = vec3(0.0);
  if (metal > 0.001) {
    vec3 Fm = al + (1.0 - al) * pow(1.0 - cv, 5.0) * 0.8;
    vec3 eM = roomEnv(normalize(mix(rv, n, (1.0 - gl) * 0.6))) * cornerAO;
    met = al * (dif + amb * 0.5) * 0.32 + Fm * (eM * (0.85 + gl * 1.25) + sb * (0.55 + gl * 0.7)) + Fm * spe * 1.55;
  }

  vec3 col = mix(die, met, metal);

  if (isCoat) {
    // Glazed ceramic: clear glossy coat over colored body + pale porcelain translucency
    float Fc = 0.04 + 0.96 * pow(1.0 - cvC, 5.0);
    vec3 glz = al * (1.0 - 0.28 * pow(1.0 - cv, 2.0)) * (dif + amb) * (1.0 - Fc)
             + spe * 0.08 + spk * 1.15
             + (roomEnv(reflect(-v, nC)) * cornerAO + sb * 0.4) * Fc * 1.35
             + al * vec3(1.0, 0.80, 0.58) * trn * smoothstep(0.45, 0.85, bodyL) * 0.9;
    col = mix(glz, met, metal);
  } else if (surf > 2.5 && surf < 3.5) {
    // Matte clay / stone / plaster: soft dusty rim, minimal specular
    col = al * (dif * 1.02 + amb * 1.08) + spe * (0.02 + gl * 0.05) + al * amb * pow(1.0 - cv, 2.0) * 0.38;
  } else if (surf > 3.5 && surf < 4.5) {
    // Beeswax candle: warm glowing subsurface scatter near flame
    col = al * (dif + amb * 1.05) + spe * 0.14 + al * vec3(1.0, 0.72, 0.42) * nearFlameGlow * 1.35;
  }

  // Keep FRONT/BACK and Hello signs reliably legible in dark rooms
  if (uSignBoost > 0.01) {
    col = max(col, al * uSignBoost);
  }

  vec3 finalSRGB = toneToSRGB(col);
  if (uFogFar > 0.5) {
    float fd = length(cameraPosition - vWorldPos);
    float ff = clamp((fd - uFogNear) / max(uFogFar - uFogNear, 0.1), 0.0, 1.0);
    finalSRGB = mix(finalSRGB, uSkySRGB, ff);
  }

  float alpha = uIsWall > 0.5 ? uWallOpacity : 1.0;
  gl_FragColor = vec4(finalSRGB, alpha);
}
`;

/** Refractive glass shader — bends & tints the screen copy behind it (menorah-generator glass physics). */
const GLASS_FS = /* glsl */ `
uniform float uExposure;
uniform float uQuality;
uniform vec4 uLights[4];
uniform vec3 uLightCols[4];
uniform vec3 uEnvTop;
uniform vec3 uEnvBot;
uniform vec3 uEnvWin;
uniform float uShoulderFill;
uniform vec3 uSkySRGB;
uniform float uFogNear;
uniform float uFogFar;
uniform vec4 uCutPlane;
uniform sampler2D uScreenTex;
uniform float uHasScreenTex;
uniform float uDepthOnly;
uniform mat4 uViewProj;

varying vec3 vCellPos;
varying vec3 vCellNrm;
varying vec4 vCellTan;
varying vec3 vWorldPos;
varying vec3 vWorldNrm;
varying vec3 vCellView;
varying vec3 vCol;
varying vec4 vMat;
varying vec2 vUv;

${ENV_AND_TONE_GLSL}

void main() {
  if (uCutPlane.w < 1e5 && dot(vWorldPos, uCutPlane.xyz) + uCutPlane.w < 0.0) discard;
  if (uDepthOnly > 0.5) {
    gl_FragColor = vec4(0.0);
    return;
  }

  vec3 v = normalize(vCellView);
  vec3 n = normalize(vCellNrm);
  if (dot(n, v) < 0.0) n = -n;

  vec3 vw = normalize(cameraPosition - vWorldPos);
  vec3 nw = normalize(vWorldNrm);
  if (dot(nw, vw) < 0.0) nw = -nw;

  vec3 al = clamp(vCol, vec3(0.03), vec3(1.0));
  float cv = max(dot(n, v), 0.0);
  float Fg = max(0.05, 0.04 + 0.96 * pow(1.0 - cv, 4.6));

  // Beer-Lambert optical thickness tint: crystal-clear center, deeply jewel-tinted grazing walls
  vec3 Tr = exp(log(al) * (0.28 + 1.55 * pow(1.0 - cv, 1.45)));

  // Specular highlights from local flames & candles
  vec3 spk = vec3(0.0);
  vec3 dif = vec3(0.0);
  float glw = 0.0;
  for (int i = 0; i < 4; i++) {
    float inten = uLights[i].w;
    if (inten <= 0.001) continue;
    vec3 L = uLights[i].xyz - vCellPos;
    float d2 = dot(L, L);
    float dist = sqrt(max(d2, 1e-4));
    L /= dist;
    float att = inten / (1.0 + d2 * 0.12);
    vec3 H = normalize(L + v);
    spk += uLightCols[i] * pow(max(dot(n, H), 0.0), 220.0) * att * 5.8;
    dif += uLightCols[i] * max(dot(n, L), 0.0) * att * 0.35;
    glw += inten * exp(-dist * 0.45);
  }
  vec3 rv = reflect(-v, n);
  vec3 refl = roomEnv(rv);
  // Directional rim gloss (no flat ambient haze across the clear center!)
  vec3 rimDir = normalize(vec3(0.32, 0.72, 0.55));
  vec3 sb = vec3(1.0, 0.96, 0.90) * uShoulderFill
          * (0.04 + 0.45 * pow(max(dot(rv, rimDir), 0.0), 3.0) + 0.14 * max(rv.y, 0.0));

  vec3 gc;
  if (uHasScreenTex > 0.5) {
    // Real screen-space refraction: bend a ray through the glass and sample the framebuffer behind
    vec3 rd = refract(-vw, nw, 0.67);
    if (dot(rd, rd) < 1e-4) rd = -vw;
    vec4 q = uViewProj * vec4(vWorldPos + rd * 0.85, 1.0);
    vec2 uv = clamp(q.xy / max(abs(q.w), 1e-4) * 0.5 + 0.5, vec2(0.003), vec2(0.997));
    vec3 bk;
    if (uQuality >= 2.5) {
      // Ultra: subtle glass chromatic dispersion
      vec2 disp = (uv - 0.5) * 0.005 * (1.0 - cv);
      float rC = unToneFromSRGB(texture2D(uScreenTex, clamp(uv + disp, 0.003, 0.997)).rgb).r;
      float gC = unToneFromSRGB(texture2D(uScreenTex, uv).rgb).g;
      float bC = unToneFromSRGB(texture2D(uScreenTex, clamp(uv - disp, 0.003, 0.997)).rgb).b;
      bk = vec3(rC, gC, bC);
    } else {
      bk = unToneFromSRGB(texture2D(uScreenTex, uv).rgb);
    }
    gc = bk * Tr * (1.0 - Fg)
       + refl * Fg * 1.45
       + sb * (0.03 + Fg * 0.95)
       + Fg * spk * 1.5 + spk * 0.55
       + al * (glw * 0.09 * (0.3 + Tr) + dif * (0.03 + 0.32 * pow(1.0 - cv, 1.6)));
    vec3 finalSRGB = toneToSRGB(gc);
    if (uFogFar > 0.5) {
      float fd = length(cameraPosition - vWorldPos);
      float ff = clamp((fd - uFogNear) / max(uFogFar - uFogNear, 0.1), 0.0, 1.0);
      finalSRGB = mix(finalSRGB, uSkySRGB, ff);
    }
    gl_FragColor = vec4(finalSRGB, 1.0);
  } else {
    // Draft fallback: translucent Fresnel glass without screen copy
    gc = refl * (0.45 + Fg * 1.35) + spk * 1.3 + al * (0.18 + dif * 0.45 + glw * 0.12);
    vec3 finalSRGB = toneToSRGB(gc);
    gl_FragColor = vec4(finalSRGB, clamp(0.22 + Fg * 0.72, 0.20, 0.90));
  }
}
`;

/** 24-bit RGBA depth writer used once per room build to pre-bake cell-space shadows. */
const SHADOW_DEPTH_VS = /* glsl */ `
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SHADOW_DEPTH_FS = /* glsl */ `
vec4 packDepth(float v) {
  vec4 enc = vec4(1.0, 255.0, 65025.0, 16581375.0) * v;
  enc = fract(enc);
  enc -= enc.yzww * vec4(1.0 / 255.0, 1.0 / 255.0, 1.0 / 255.0, 0.0);
  return enc;
}
void main() {
  gl_FragColor = packDepth(gl_FragCoord.z);
}
`;

/**
 * Instanced two-pass flame billboard shader (ported from menorah-generator's VSF/FSF).
 * Each quad carries its flame anchor `aAnchor` (cell-space), quad corner `uv` (-1..1),
 * flame scale `aSize` (w, h), and phase/kind `aPhase` (x = phase, y = 0 glow / 1 flame core).
 * Oriented along THAT cell's local +Y up axis (`mat3(instanceMatrix) * vec3(0,1,0)`) so
 * flames in rotated/flipped neighbor rooms burn toward their own ceiling!
 */
const FLAME_VS = /* glsl */ `
attribute vec3 aAnchor;
attribute vec2 aCorner;
attribute vec2 aSize;
attribute vec2 aPhase;

uniform float uTime;
uniform float uFlameStr;

varying vec2 vCorner;
varying float vPass;
varying float vWorldDist;
varying vec3 vWorldPos;

void main() {
  #ifdef USE_INSTANCING
    mat4 instM = modelMatrix * instanceMatrix;
  #else
    mat4 instM = modelMatrix;
  #endif
  vec3 worldAnchor = (instM * vec4(aAnchor, 1.0)).xyz;
  vec3 cellUp = normalize(mat3(instM) * vec3(0.0, 1.0, 0.0));
  vec3 toCam = normalize(cameraPosition - worldAnchor);
  vec3 right = cross(cellUp, toCam);
  if (dot(right, right) < 1e-4) right = normalize(mat3(instM) * vec3(1.0, 0.0, 0.0));
  else right = normalize(right);

  float ph = aPhase.x;
  float pass = aPhase.y;
  float fl = 1.0 + 0.07 * sin(uTime * 8.6 + ph * 2.1) + 0.045 * sin(uTime * 16.4 + ph);
  float sway = (sin(uTime * 6.1 + ph * 1.7) * 0.14 + sin(uTime * 11.3 + ph) * 0.07)
             * aSize.x * (aCorner.y * 0.5 + 0.5) * pass;
  vec2 hs = vec2(aSize.x, aSize.y * (pass > 0.5 ? fl : 1.0));
  vec3 wp = worldAnchor + cellUp * (hs.y * (pass > 0.5 ? 0.65 : 0.3))
          + right * (aCorner.x * hs.x + sway)
          + cellUp * (aCorner.y * hs.y);
  vCorner = aCorner;
  vPass = pass;
  vWorldPos = wp;
  vWorldDist = length(cameraPosition - wp);
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`;

const FLAME_FS = /* glsl */ `
uniform float uFlameStr;
uniform float uFogNear;
uniform float uFogFar;
uniform vec4 uCutPlane;

varying vec2 vCorner;
varying float vPass;
varying float vWorldDist;
varying vec3 vWorldPos;

void main() {
  if (uCutPlane.w < 1e5 && dot(vWorldPos, uCutPlane.xyz) + uCutPlane.w < 0.0) discard;
  if (uFlameStr <= 0.01) discard;
  float fogFade = uFogFar > 0.5
    ? 1.0 - clamp((vWorldDist - uFogNear) / max(uFogFar - uFogNear, 0.1), 0.0, 1.0)
    : 1.0;

  vec2 u = vCorner;
  if (vPass < 0.5) {
    // Pass 0: warm amber radial halo
    float a = exp(-dot(u, u) * 3.4) * min(uFlameStr, 1.8) * fogFade;
    gl_FragColor = vec4(vec3(1.0, 0.52, 0.18) * a * 0.36, 1.0);
    return;
  }
  // Pass 1: crisp teardrop flame (blue base, white-gold inner core, orange tongue)
  float y = u.y;
  float w = 0.95 * sqrt(max(0.0, 1.0 - pow((y + 0.2) / 1.2, 2.0))) * (1.0 - 0.58 * max(y, 0.0));
  float x = abs(u.x) / max(w, 1e-3);
  float a = smoothstep(1.0, 0.50, x) * smoothstep(-1.0, -0.78, y) * smoothstep(1.0, 0.72, y);
  float inner = smoothstep(0.76, 0.10, x) * smoothstep(0.90, -0.32, y);
  vec3 c = mix(vec3(1.0, 0.44, 0.09), vec3(1.0, 0.94, 0.72), inner);
  c = mix(c, vec3(0.32, 0.46, 1.0), smoothstep(-0.42, -0.84, y) * 0.72);
  gl_FragColor = vec4(c * a * min(uFlameStr * 1.18, 1.75) * fogFade, 1.0);
}
`;

export interface CraftMaterialOpts {
  isWall?: boolean;
  skipCut?: boolean;
  map?: THREE.Texture | null;
  signBoost?: number;
  isAvatar?: boolean;
}

export function createCraftMaterial(shared: CraftUniforms, opts: CraftMaterialOpts = {}): THREE.ShaderMaterial {
  const isWall = !!opts.isWall;
  const mat = new THREE.ShaderMaterial({
    vertexShader: CRAFT_VS,
    fragmentShader: CRAFT_FS,
    uniforms: {
      ...shared,
      uIsWall: { value: isWall ? 1 : 0 },
      uSkipCut: { value: opts.skipCut ? 1 : 0 },
      uHasMap: { value: opts.map ? 1 : 0 },
      uMap: { value: opts.map ?? shared.uScreenTex.value },
      uSignBoost: { value: opts.signBoost ?? 0 },
      uIsAvatar: { value: opts.isAvatar ? 1 : 0 },
    },
    side: THREE.DoubleSide,
    transparent: isWall,
    depthWrite: true,
    depthTest: true,
  });
  return mat;
}

export function createGlassMaterial(shared: CraftUniforms, depthOnly = false): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: CRAFT_VS,
    fragmentShader: GLASS_FS,
    uniforms: {
      ...shared,
      uIsAvatar: { value: 0 },
      uDepthOnly: { value: depthOnly ? 1 : 0 },
    },
    side: THREE.DoubleSide,
    transparent: !depthOnly,
    depthWrite: depthOnly,
    depthTest: true,
    depthFunc: depthOnly ? THREE.LessDepth : THREE.LessEqualDepth,
    colorWrite: !depthOnly,
  });
}

export function createShadowDepthMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: SHADOW_DEPTH_VS,
    fragmentShader: SHADOW_DEPTH_FS,
    side: THREE.DoubleSide,
  });
}

export function createFlameMaterial(shared: CraftUniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: FLAME_VS,
    fragmentShader: FLAME_FS,
    uniforms: {
      uTime: shared.uTime,
      uFlameStr: shared.uFlameStr,
      uFogNear: shared.uFogNear,
      uFogFar: shared.uFogFar,
      uCutPlane: shared.uCutPlane,
    },
    side: THREE.DoubleSide,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
  });
}

export interface FlameSpec {
  pos: [number, number, number];
  width: number;
  height: number;
  glowRadius: number;
  phase: number;
}

/** Build one merged geometry containing both Pass 0 (halo glow) and Pass 1 (teardrop flame)
 *  quads for every flame in the fundamental room. Instanced across all cover cells in 1 draw call! */
export function buildFlamesGeometry(flames: FlameSpec[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const anchor: number[] = [];
  const corner: number[] = [];
  const size: number[] = [];
  const phase: number[] = [];
  const idx: number[] = [];

  const corners: [number, number][] = [
    [-1, -1], [1, -1], [1, 1], [-1, 1],
  ];

  // Emit all halos first (pass 0), then all flame cores (pass 1)
  for (const pass of [0, 1]) {
    for (const f of flames) {
      const base = pos.length / 3;
      const w = pass === 0 ? f.glowRadius : f.width;
      const h = pass === 0 ? f.glowRadius : f.height;
      for (const [cx, cy] of corners) {
        pos.push(f.pos[0], f.pos[1], f.pos[2]);
        anchor.push(f.pos[0], f.pos[1], f.pos[2]);
        corner.push(cx, cy);
        size.push(w, h);
        phase.push(f.phase, pass);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aAnchor', new THREE.Float32BufferAttribute(anchor, 3));
  g.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 2));
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 2));
  g.setAttribute('aPhase', new THREE.Float32BufferAttribute(phase, 2));
  g.setIndex(idx);
  return g;
}
