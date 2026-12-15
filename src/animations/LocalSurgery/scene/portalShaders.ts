/**
 * Compact, FXC-safe GLSL shaders (< 65 lines each, ZERO loops, ZERO inout structs)
 * for Local Surgery's Three.js mesh + portal-camera renderer:
 *
 *   1. SKY_DOME_FS       — smooth sunlit/twilight/sheet-tinted sky gradient + soft sun & stars
 *   2. PORTAL_WINDOW_FS  — pixel-exact screen-space portal sample from a WebGLRenderTarget
 *                          with optional mirror horizontal flip (det = -1) & subtle rim shimmer
 *   3. SPHERE_PORTAL_FS  — analytic spherical lensing / antipodal / Bag-of-Gold portal shader
 *                          sampling pre-captured CubeMaps (zero loops, compiles in < 15ms on D3D11)
 *   4. MIRROR_BLIT_FS    — full-screen horizontal mirror flip when observer frame has det = -1
 */

export const SKY_DOME_VS = /* glsl */ `
varying vec3 vWorldDir;
void main() {
  vWorldDir = position;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPos;
}
`;

export const SKY_DOME_FS = /* glsl */ `
precision mediump float;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform float uStarGain;
varying vec3 vWorldDir;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec3 d = normalize(vWorldDir);
  float h = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(uHorizon, uZenith, pow(h, 0.52));

  // Warm below-horizon ground haze
  float below = clamp(-d.y * 3.0, 0.0, 1.0);
  col = mix(col, uHorizon * 0.62, below);

  // Sun disc + soft atmospheric halo
  float sDot = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSunCol * (0.24 * pow(sDot, 10.0) + 0.85 * pow(sDot, 220.0));

  // Crisp subtle stars on twilight / Sheet 1 / Sheet 2 skies
  if (uStarGain > 0.01 && d.y > 0.06) {
    vec2 cell = floor(d.xz / (d.y + 0.35) * 95.0);
    float rnd = hash21(cell);
    float star = step(0.992, rnd) * smoothstep(0.06, 0.32, d.y);
    col += vec3(0.88, 0.93, 1.0) * star * uStarGain * 0.95;
  }

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const PORTAL_WINDOW_VS = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const PORTAL_WINDOW_FS = /* glsl */ `
precision highp float;
uniform sampler2D uPortalTex;
uniform vec2 uViewport;
uniform float uFlipX;
uniform vec3 uRimTint;
uniform float uRimStrength;
uniform float uIsDisk;
varying vec2 vUv;

void main() {
  vec2 suv = gl_FragCoord.xy / max(uViewport, vec2(1.0));
  if (uFlipX > 0.5) {
    suv.x = 1.0 - suv.x;
  }
  vec3 col = texture2D(uPortalTex, clamp(suv, vec2(0.001), vec2(0.999))).rgb;

  // Optional delicate edge glow on circular hoops / doorframes (0 on invisible branch cuts)
  if (uRimStrength > 0.001) {
    float edge;
    if (uIsDisk > 0.5) {
      float r = length(vUv - vec2(0.5)) * 2.0;
      edge = smoothstep(0.84, 0.995, r);
    } else {
      vec2 d = min(vUv, 1.0 - vUv);
      edge = 1.0 - smoothstep(0.0, 0.055, min(d.x, d.y));
    }
    col = mix(col, uRimTint, edge * uRimStrength);
  }

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const SPHERE_PORTAL_VS = /* glsl */ `
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

/**
 * Analytic spherical gravitational-lensing / antipodal / Bag-of-Gold portal shader.
 * Zero loops, zero structs, compiles in ~10ms on Windows D3D11 FXC.
 *
 * uMode:
 *   0 = Curved Wormhole (transmits b < uCritRatio into opposite mouth uInnerCube with uGluing reflection)
 *   1 = RP^3 Antipodal Sphere (transmits b < uCritRatio into antipodal -dir upside-down view)
 *   2 = Bag of Gold (transmits b < uCritRatio into 3D Grand Rotunda cubemap)
 */
export const SPHERE_PORTAL_FS = /* glsl */ `
precision highp float;
uniform samplerCube uInnerCube;
uniform samplerCube uOuterCube;
uniform vec3 uCamPos;
uniform vec3 uSphereCenter;
uniform vec3 uGluing;
uniform vec3 uAccent;
uniform float uCritRatio;
uniform float uMode;
uniform float uShowCritRing;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

vec3 sampleCubeSafe(samplerCube cb, vec3 dir) {
  return textureCube(cb, normalize(dir)).rgb;
}

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(uCamPos - vWorldPos); // from sphere surface toward viewer
  vec3 I = -V;                             // incoming viewing ray
  vec3 A = normalize(uCamPos - uSphereCenter); // sphere-to-camera axis (360-deg invariant)

  float cosInc = clamp(dot(N, V), 0.0, 1.0);
  float b = sqrt(max(0.0, 1.0 - cosInc * cosInc)); // exact impact parameter b / R_out
  float crit = clamp(uCritRatio, 0.08, 0.94);

  // Tangent vector along sphere surface in plane of incidence
  vec3 T = I - dot(I, N) * N;
  float tLen = length(T);
  vec3 tHat = tLen > 1e-4 ? (T / tLen) : vec3(1.0, 0.0, 0.0);

  vec3 col;
  if (b < crit) {
    float u = b / crit; // 0 at center -> 1 at photon sphere
    float bend = (1.0 - crit) * 1.15 * pow(u, 2.2);
    vec3 dirIn = normalize(I * cos(bend) + tHat * sin(bend));

    if (uMode < 1.5) {
      // Exact 360-deg throat gluing G * (dir - 2*(dir.axis)*axis):
      //   - Wormhole non-orientable: uGluing = (-1, +1, -1) -> mirrors left/right
      //   - Wormhole orientable:     uGluing = (+1, +1, -1) -> preserves handedness
      //   - RP^3 Antipodal Sphere:   uGluing = (-1, -1, -1) -> 180-deg upside-down roll (det +1)
      vec3 axis = normalize(mix(A, N, 0.12 + 0.50 * (1.0 - crit) * u));
      vec3 refl = dirIn - 2.0 * dot(dirIn, axis) * axis;
      vec3 glued = uGluing * refl;
      col = sampleCubeSafe(uInnerCube, glued);
    } else {
      // Bag of Gold: wide-angle fisheye window peering into the vast 12-pillar 3D Golden Rotunda!
      // Shows multiple marble columns, floor compass, golden cornice, and dome packed inside the 3m orb.
      float bagWide = 1.05 * u;
      vec3 bagDir = normalize(I * cos(bagWide) + tHat * sin(bagWide));
      col = sampleCubeSafe(uInnerCube, bagDir);
      col = mix(col, col * vec3(1.05, 1.01, 0.92), 0.25);
    }

    float rimDark = smoothstep(0.76, 1.0, u);
    col = mix(col, col * 0.56 + uAccent * 0.24, rimDark * 0.50);
  } else {
    // Deflected exterior light bending around the curved collar (Einstein halo)
    float w = clamp((b - crit) / max(0.04, 1.0 - crit), 0.0, 1.0);
    float defl = 1.65 * pow(1.0 - w, 1.75) * (1.0 - crit * 0.45);
    vec3 dirOut = normalize(I * cos(defl) - tHat * sin(defl));
    col = sampleCubeSafe(uOuterCube, dirOut);
    float fres = pow(1.0 - cosInc, 3.2);
    col = mix(col, uAccent * 1.2 + vec3(0.16), fres * 0.34);
  }

  // Photon sphere / neck capture ring right at b = crit
  float ringDist = abs(b - crit);
  float subtleHalo = exp(-ringDist * ringDist * 1400.0) * 0.22;
  float critRing = uShowCritRing > 0.5 ? exp(-ringDist * ringDist * 2600.0) * 0.95 : 0.0;
  col += mix(uAccent, vec3(1.0, 0.86, 0.42), 0.6) * (subtleHalo + critRing);

  float outerRim = pow(1.0 - cosInc, 4.5);
  col += uAccent * outerRim * 0.22;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const MIRROR_BLIT_VS = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const MIRROR_BLIT_FS = /* glsl */ `
precision highp float;
uniform sampler2D uTex;
uniform float uFlipX;
varying vec2 vUv;
void main() {
  vec2 uv = uFlipX > 0.5 ? vec2(1.0 - vUv.x, vUv.y) : vUv;
  gl_FragColor = texture2D(uTex, uv);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Compact cubemap exit-portal shader for the far/near end-caps inside a curved throat tunnel. */
export const THROAT_CAP_VS = /* glsl */ `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const THROAT_CAP_FS = /* glsl */ `
precision highp float;
uniform samplerCube uCube;
uniform vec3 uCamPos;
uniform vec3 uGluing;
uniform vec3 uRimTint;
varying vec3 vWorldPos;

void main() {
  vec3 dir = normalize(vWorldPos - uCamPos);
  vec3 sampleDir = normalize(vec3(uGluing.x * dir.x, uGluing.y * dir.y, dir.z));
  vec3 col = textureCube(uCube, sampleDir).rgb;
  float r = length(vWorldPos.xy);
  float edge = smoothstep(0.65, 1.45, r);
  col = mix(col, uRimTint, edge * 0.22);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
