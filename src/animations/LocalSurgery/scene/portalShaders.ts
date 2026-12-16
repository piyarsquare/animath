/**
 * Compact, FXC-safe GLSL shaders (< 80 lines each, ZERO loops, ZERO inout structs)
 * for Local Surgery's Three.js mesh + portal-camera renderer:
 *
 *   1. SKY_DOME_FS       — smooth sunlit/twilight/sheet-tinted sky gradient + soft sun & stars
 *   2. PORTAL_WINDOW_FS  — pixel-exact screen-space portal sample from a WebGLRenderTarget
 *                          with optional mirror horizontal flip (det = -1) & subtle rim shimmer
 *   3. SPHERE_PORTAL_FS  — analytic spherical lensing / antipodal portal shader sampling CubeMaps
 *   4. BAG_SPHERE_FS     — live-portal Bag of Gold sphere shader with seamless walk-in blend
 *   5. BAG_EXIT_SKY_FS   — 360-degree sunlit exterior horizon shell around the Bag of Gold rotunda
 *   6. MIRROR_BLIT_FS    — full-screen horizontal mirror flip when observer frame has det = -1
 *   7. THROAT_CAP_FS     — live exterior cubemap exit portal for curved throat end-caps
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

  float below = clamp(-d.y * 3.0, 0.0, 1.0);
  col = mix(col, uHorizon * 0.62, below);

  float sDot = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSunCol * (0.24 * pow(sDot, 10.0) + 0.85 * pow(sDot, 220.0));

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
 * Analytic spherical gravitational-lensing / antipodal portal shader for
 * Curved Mirror Wormhole (uMode = 0) and RP^3 Antipodal Sphere (uMode = 1).
 * Zero loops, zero structs, compiles in ~10 ms on Windows D3D11 FXC.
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
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 I = -V;
  vec3 A = normalize(uCamPos - uSphereCenter);

  float cosInc = clamp(dot(N, V), 0.0, 1.0);
  float b = sqrt(max(0.0, 1.0 - cosInc * cosInc));
  float crit = clamp(uCritRatio, 0.08, 0.94);

  vec3 T = I - dot(I, N) * N;
  float tLen = length(T);
  vec3 tHat = tLen > 1e-4 ? (T / tLen) : vec3(1.0, 0.0, 0.0);

  vec3 col;
  if (b < crit) {
    float u = b / crit;
    float bend = (1.0 - crit) * 1.15 * pow(u, 2.2);
    vec3 dirIn = normalize(I * cos(bend) + tHat * sin(bend));

    vec3 axis = normalize(mix(A, N, 0.12 + 0.50 * (1.0 - crit) * u));
    vec3 refl = dirIn - 2.0 * dot(dirIn, axis) * axis;
    vec3 glued = uGluing * refl;
    col = sampleCubeSafe(uInnerCube, glued);

    float rimDark = smoothstep(0.76, 1.0, u);
    col = mix(col, col * 0.56 + uAccent * 0.24, rimDark * 0.50);
  } else {
    float w = clamp((b - crit) / max(0.04, 1.0 - crit), 0.0, 1.0);
    float defl = 1.65 * pow(1.0 - w, 1.75) * (1.0 - crit * 0.45);
    vec3 dirOut = normalize(I * cos(defl) - tHat * sin(defl));
    col = sampleCubeSafe(uOuterCube, dirOut);
    float fres = pow(1.0 - cosInc, 3.2);
    col = mix(col, uAccent * 1.2 + vec3(0.16), fres * 0.34);
  }

  float ringDist = abs(b - crit);
  float subtleHalo = exp(-ringDist * ringDist * 1400.0) * 0.22;
  float critRing = uShowCritRing > 0.5 ? exp(-ringDist * ringDist * 2600.0) * 0.95 : 0.0;
  col += mix(uAccent, vec3(1.0, 0.86, 0.42), 0.6) * (subtleHalo + critRing);
  col += uAccent * pow(1.0 - cosInc, 4.5) * 0.22;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * Live-portal Bag of Gold sphere shader: samples a live WebGLRenderTarget of
 * the 3D 12-pillar Golden Rotunda from an entry-matched camera so walking into
 * the sphere transitions seamlessly with ZERO jump, while keeping curved
 * Einstein-halo glass lensing on the outer rim (b >= uCritRatio).
 */
export const BAG_SPHERE_FS = /* glsl */ `
precision highp float;
uniform sampler2D uBagTex;
uniform samplerCube uOuterCube;
uniform vec2 uViewport;
uniform vec3 uCamPos;
uniform vec3 uSphereCenter;
uniform vec3 uAccent;
uniform float uRadius;
uniform float uCritRatio;
uniform float uShowCritRing;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 I = -V;

  float camDist = length(uCamPos - uSphereCenter);
  float approach = smoothstep(uRadius + 0.02, uRadius + 1.55, camDist);
  float crit = mix(0.996, clamp(uCritRatio, 0.55, 0.94), approach);

  float cosInc = clamp(dot(N, V), 0.0, 1.0);
  float b = sqrt(max(0.0, 1.0 - cosInc * cosInc));

  vec3 T = I - dot(I, N) * N;
  float tLen = length(T);
  vec3 tHat = tLen > 1e-4 ? (T / tLen) : vec3(1.0, 0.0, 0.0);

  vec3 col;
  if (b < crit) {
    vec2 suv = clamp(gl_FragCoord.xy / max(uViewport, vec2(1.0)), vec2(0.001), vec2(0.999));
    col = texture2D(uBagTex, suv).rgb;
    float u = b / crit;
    float rimWarm = smoothstep(0.76, 1.0, u) * approach;
    col = mix(col, col * 0.76 + uAccent * 0.22, rimWarm * 0.36);
  } else {
    float w = clamp((b - crit) / max(0.04, 1.0 - crit), 0.0, 1.0);
    float defl = 1.45 * pow(1.0 - w, 1.75) * (1.0 - crit * 0.45);
    vec3 dirOut = normalize(I * cos(defl) - tHat * sin(defl));
    col = textureCube(uOuterCube, dirOut).rgb;
    float fres = pow(1.0 - cosInc, 3.0);
    col = mix(col, uAccent * 1.15 + vec3(0.14), fres * 0.34);
  }

  float ringDist = abs(b - crit);
  float subtleHalo = exp(-ringDist * ringDist * 1400.0) * 0.20 * approach;
  float critRing = uShowCritRing > 0.5 ? exp(-ringDist * ringDist * 2600.0) * 0.95 * approach : 0.0;
  col += mix(uAccent, vec3(1.0, 0.86, 0.42), 0.6) * (subtleHalo + critRing);
  col += uAccent * pow(1.0 - cosInc, 4.5) * 0.22 * approach;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * 360-degree open exterior sky-portal shell surrounding the Bag of Gold rotunda
 * at r = L_total: lets visitors see the sunlit exterior park outside EVERY archway
 * so the way out is always crystal-clear and steps seamlessly onto the park paving.
 */
export const BAG_EXIT_SKY_VS = /* glsl */ `
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const BAG_EXIT_SKY_FS = /* glsl */ `
precision highp float;
uniform samplerCube uOuterCube;
uniform vec3 uCamPos;
uniform float uExitRadius;
varying vec3 vWorldPos;

void main() {
  vec3 radialDir = normalize(vWorldPos);
  vec3 viewDir = normalize(vWorldPos - uCamPos);
  float nearExit = smoothstep(uExitRadius * 0.42, uExitRadius * 0.96, length(uCamPos));
  vec3 sampleDir = normalize(mix(radialDir, viewDir, 0.35 + 0.65 * nearExit));
  vec3 col = textureCube(uOuterCube, sampleDir).rgb;

  // Delicate golden threshold shimmer near floor height so the exit boundary reads clearly
  float floorBand = exp(-pow((vWorldPos.y + 1.48) * 1.5, 2.0)) * 0.16;
  col += vec3(1.0, 0.86, 0.48) * floorBand;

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

/** Open-air smooth blending sky sphere for Naked-Sphere Wormhole / RP^3 throat traversal. */
export const NAKED_THROAT_SKY_FS = /* glsl */ `
precision highp float;
uniform samplerCube uNearCube;
uniform samplerCube uFarCube;
uniform vec3 uGluing;
uniform float uProgress;
uniform vec3 uAccent;
varying vec3 vWorldPos;

void main() {
  vec3 dir = normalize(vWorldPos);
  vec3 nearCol = textureCube(uNearCube, dir).rgb;
  vec3 farDir = normalize(vec3(uGluing.x * dir.x, uGluing.y * dir.y, dir.z));
  vec3 farCol = textureCube(uFarCube, farDir).rgb;
  // Smooth hemispherical + progress transition as you glide through the waist (ell: -L -> +L)
  float fwdBias = smoothstep(0.35, -0.35, dir.z);
  float blend = clamp(mix(fwdBias, uProgress, 0.55), 0.0, 1.0);
  vec3 col = mix(nearCol, farCol, blend);
  // Subtle waist lensing shimmer around the equator when passing ell = 0
  float waistPulse = exp(-pow((uProgress - 0.5) * 3.8, 2.0)) * (1.0 - abs(dir.z)) * 0.22;
  col += uAccent * waistPulse;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * Live-portal curved sphere shader for RP^3 and Mirror Wormhole:
 * When uUseLive > 0.5 (main view), samples the live 3D Space-Between throat render
 * (with subtle radial distortion that smoothly vanishes to 0.000 at entry so crossing r = R
 * has ZERO visual jump). When uUseLive < 0.5 (e.g. viewed through another sheet's portal),
 * falls back cleanly to per-sheet CubeMaps so multi-sheet reflections stay 100% accurate.
 */
export const THROAT_SPHERE_FS = /* glsl */ `
precision highp float;
uniform sampler2D uLiveTex;
uniform samplerCube uInnerCube;
uniform samplerCube uOuterCube;
uniform vec2 uViewport;
uniform vec3 uCamPos;
uniform vec3 uSphereCenter;
uniform vec3 uGluing;
uniform vec3 uAccent;
uniform float uRadius;
uniform float uCritRatio;
uniform float uShowCritRing;
uniform float uUseLive;
uniform float uFlipX;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 I = -V;
  vec3 A = normalize(uCamPos - uSphereCenter);

  float camDist = length(uCamPos - uSphereCenter);
  float approach = smoothstep(uRadius + 0.02, uRadius + 2.3, camDist);
  float crit = mix(0.997, clamp(uCritRatio, 0.16, 0.94), uUseLive > 0.5 ? approach : 1.0);

  float cosInc = clamp(dot(N, V), 0.0, 1.0);
  float b = sqrt(max(0.0, 1.0 - cosInc * cosInc));

  vec3 T = I - dot(I, N) * N;
  float tLen = length(T);
  vec3 tHat = tLen > 1e-4 ? (T / tLen) : vec3(1.0, 0.0, 0.0);

  vec3 col;
  if (b < crit) {
    float u = b / crit;
    if (uUseLive > 0.5) {
      vec2 suv = gl_FragCoord.xy / max(uViewport, vec2(1.0));
      if (uFlipX > 0.5) suv.x = 1.0 - suv.x;
      vec2 centered = suv - vec2(0.5);
      float lensPull = 1.0 - (1.0 - crit) * 0.14 * pow(u, 2.2) * approach;
      vec2 sampleUv = clamp(vec2(0.5) + centered * lensPull, vec2(0.001), vec2(0.999));
      col = texture2D(uLiveTex, sampleUv).rgb;
      float rimSoft = smoothstep(0.78, 1.0, u) * approach;
      col = mix(col, col * 0.74 + uAccent * 0.22, rimSoft * 0.34);
    } else {
      float bend = (1.0 - crit) * 1.15 * pow(u, 2.2);
      vec3 dirIn = normalize(I * cos(bend) + tHat * sin(bend));
      vec3 axis = normalize(mix(A, N, 0.12 + 0.50 * (1.0 - crit) * u));
      vec3 refl = dirIn - 2.0 * dot(dirIn, axis) * axis;
      col = textureCube(uInnerCube, normalize(uGluing * refl)).rgb;
      float rimDark = smoothstep(0.76, 1.0, u);
      col = mix(col, col * 0.56 + uAccent * 0.24, rimDark * 0.50);
    }
  } else {
    float w = clamp((b - crit) / max(0.04, 1.0 - crit), 0.0, 1.0);
    float defl = 1.50 * pow(1.0 - w, 1.75) * (1.0 - crit * 0.45);
    vec3 dirOut = normalize(I * cos(defl) - tHat * sin(defl));
    col = textureCube(uOuterCube, dirOut).rgb;
    float fres = pow(1.0 - cosInc, 3.2);
    col = mix(col, uAccent * 1.15 + vec3(0.14), fres * 0.32);
  }

  float fade = uUseLive > 0.5 ? approach : 1.0;
  float ringDist = abs(b - crit);
  float subtleHalo = exp(-ringDist * ringDist * 1400.0) * 0.20 * fade;
  float critRing = uShowCritRing > 0.5 ? exp(-ringDist * ringDist * 2600.0) * 0.95 * fade : 0.0;
  col += mix(uAccent, vec3(1.0, 0.86, 0.42), 0.6) * (subtleHalo + critRing);
  col += uAccent * pow(1.0 - cosInc, 4.5) * 0.20 * fade;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/**
 * Live 3D exit/entry portal shader for the ends of the Space-Between throat gallery.
 * Samples the perspective-matched live exterior render with subtle radial curvature
 * distortion (uDistort) that decays smoothly to 0.000 at exit for pixel-exact continuity.
 */
export const LIVE_THROAT_CAP_FS = /* glsl */ `
precision highp float;
uniform sampler2D uPortalTex;
uniform vec2 uViewport;
uniform float uFlipX;
uniform float uDistort;
uniform vec3 uRimTint;
uniform float uRimStrength;
varying vec2 vUv;

void main() {
  vec2 suv = gl_FragCoord.xy / max(uViewport, vec2(1.0));
  if (uFlipX > 0.5) suv.x = 1.0 - suv.x;
  vec2 centered = suv - vec2(0.5);
  float r2 = dot(centered, centered);
  vec2 sampleUv = clamp(vec2(0.5) + centered * (1.0 - uDistort * r2), vec2(0.001), vec2(0.999));
  vec3 col = texture2D(uPortalTex, sampleUv).rgb;

  float edge = smoothstep(0.84, 0.995, length(vUv - vec2(0.5)) * 2.0);
  col = mix(col, uRimTint, edge * uRimStrength);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
