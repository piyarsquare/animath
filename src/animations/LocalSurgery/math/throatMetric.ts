/**
 * Exact C^2 compactly supported wormhole throat metric:
 *
 *   ds^2 = d(ell)^2 + r(ell)^2 dOmega^2,    ell in [-L, +L]
 *
 * where r(ell) is an even degree-6 polynomial in s = ell / L:
 *   r(ell) = rMin + a*s^2 + b*s^4 + c*s^6
 *
 * Boundary conditions at ell = ±L (matching flat Euclidean R^3 with C^2 smoothness):
 *   r(±L)   = rOut
 *   r'(±L)  = ±1
 *   r''(±L) = 0
 *   r(0)    = rMin
 *   r'(0)   = 0
 *
 * Solving the 3x3 linear system gives:
 *   dR = rOut - rMin
 *   a  =  3*dR - (9/8)*L
 *   b  = (7/4)*L - 3*dR
 *   c  =  dR - (5/8)*L
 *
 * Strict convexity (r''(ell) > 0 for all |ell| < L, zero inflection ripples)
 * holds for every L in [16/11 * dR, 8/3 * dR] ≈ [1.455*dR, 2.667*dR].
 * Default lengthFactor = 2.0 gives the clean coefficients (3/4, 1/2, -1/4)*dR.
 *
 * Both the TypeScript walker/marker engine AND the WebGL2 geodesic ray-tracer
 * evaluate these exact polynomial coefficients and pole-free ODEs.
 */

import {
  addScaled3,
  cross3,
  dot3,
  len3,
  norm3,
  scale3,
  type ThroatFrame,
  type ThroatTangent,
  type Vec3,
} from './types';

export interface ThroatProfileParams {
  /** Exterior mouth radius R_out in flat R^3. */
  rOut: number;
  /** Minimum throat waist radius r_min at ell = 0 (must satisfy 0 < rMin < rOut). */
  rMin: number;
  /** Dimensionless length ratio L / (rOut - rMin), clamped to [1.50, 2.55] for strict convexity. */
  lengthFactor: number;
}

export interface ThroatProfileCoeffs {
  rOut: number;
  rMin: number;
  halfLength: number; // L
  a: number;
  b: number;
  c: number;
}

export const MIN_LENGTH_FACTOR = 1.5;
export const MAX_LENGTH_FACTOR = 2.55;

export function buildThroatCoeffs(p: ThroatProfileParams): ThroatProfileCoeffs {
  const rOut = p.rOut;
  const rMin = Math.max(0.06, Math.min(rOut - 0.08, p.rMin));
  const dR = rOut - rMin;
  const lf = Math.max(MIN_LENGTH_FACTOR, Math.min(MAX_LENGTH_FACTOR, p.lengthFactor));
  const L = lf * dR;
  const a = 3 * dR - (9 / 8) * L;
  const b = (7 / 4) * L - 3 * dR;
  const c = dR - (5 / 8) * L;
  return { rOut, rMin, halfLength: L, a, b, c };
}

/** Radial profile r(ell), first derivative r'(ell), and second derivative r''(ell). */
export function evalThroatRadius(co: ThroatProfileCoeffs, ell: number): { r: number; dr: number; ddr: number } {
  const invL = 1 / co.halfLength;
  const s = Math.max(-1, Math.min(1, ell * invL));
  const s2 = s * s;
  const r = co.rMin + s2 * (co.a + s2 * (co.b + s2 * co.c));
  const dr = s * (2 * co.a + s2 * (4 * co.b + s2 * 6 * co.c)) * invL;
  const ddr = (2 * co.a + s2 * (12 * co.b + s2 * 30 * co.c)) * invL * invL;
  return { r, dr, ddr };
}

/**
 * Sectional Gaussian curvature of a meridional (ell, phi) plane through the throat:
 *   K_meridional(ell) = -r''(ell) / r(ell)  (strictly negative inside the flaring throat,
 *   vanishing smoothly to 0 at ell = ±L where the throat joins flat R^3).
 */
export function meridionalCurvature(co: ThroatProfileCoeffs, ell: number): number {
  const { r, ddr } = evalThroatRadius(co, ell);
  return -ddr / r;
}

/**
 * Sectional Gaussian curvature of a constant-ell sphere S^2(r(ell)):
 *   K_sphere(ell) = (1 - r'(ell)^2) / r(ell)^2
 *   (= 1/rMin^2 at the waist ell=0, vanishing smoothly to 0 at ell = ±L!).
 */
export function sphericalCurvature(co: ThroatProfileCoeffs, ell: number): number {
  const { r, dr } = evalThroatRadius(co, ell);
  return (1 - dr * dr) / (r * r);
}

/** Inner product of two tangent vectors in the throat's orthonormal decomposition. */
export function throatDot(a: ThroatTangent, b: ThroatTangent): number {
  return a.vEll * b.vEll + dot3(a.vPerp, b.vPerp);
}

/** Project vPerp cleanly into T_u S^2 (orthogonal to unit u). */
export function projectTangentS2(v: Vec3, u: Vec3): Vec3 {
  return addScaled3(v, u, -dot3(v, u));
}

/**
 * Determinant of a ThroatFrame in the throat's canonical local orientation
 * (d/dell, t1, t2) where (u, t1, t2) is right-handed in R^3.
 *
 * Notice: in the local 3D vector space spanned by (e_ell, T_u S^2),
 * mapping (wEll, wPerp) -> wEll * u + wPerp is an isometric linear bijection
 * onto R^3! Its determinant equals det([wEll_R*u + wPerp_R, ...]), which is
 * strictly preserved by smooth Levi-Civita parallel transport.
 */
export function throatFrameDet(u: Vec3, f: ThroatFrame): number {
  const eR = addScaled3(f.right.vPerp, u, f.right.vEll);
  const eU = addScaled3(f.up.vPerp, u, f.up.vEll);
  const eB = addScaled3(f.back.vPerp, u, f.back.vEll);
  return dot3(eR, cross3(eU, eB));
}

/** Re-orthonormalize a ThroatFrame while preserving its exact signed determinant and tangency to S^2. */
export function orthonormalizeThroatFrame(u: Vec3, f: ThroatFrame): ThroatFrame {
  const sgn = throatFrameDet(u, f) >= 0 ? 1 : -1;
  // Embed into R^3 via w -> wEll*u + wPerp, orthonormalize, project back cleanly!
  const toR3 = (w: ThroatTangent): Vec3 => addScaled3(projectTangentS2(w.vPerp, u), u, w.vEll);
  const fromR3 = (v: Vec3): ThroatTangent => {
    const vEll = dot3(v, u);
    return { vEll, vPerp: addScaled3(v, u, -vEll) };
  };
  const up3 = norm3(toR3(f.up));
  const bRaw = toR3(f.back);
  const back3 = norm3(addScaled3(bRaw, up3, -dot3(bRaw, up3)));
  const right3 = scale3(norm3(cross3(up3, back3)), sgn);
  return { right: fromR3(right3), up: fromR3(up3), back: fromR3(back3) };
}

/** Rotate a ThroatFrame in its own (right, back) plane by dYaw around its local `up` vector. */
export function rotateThroatFrameYaw(u: Vec3, f: ThroatFrame, dYaw: number): ThroatFrame {
  const c = Math.cos(dYaw);
  const s = Math.sin(dYaw);
  const right: ThroatTangent = {
    vEll: c * f.right.vEll - s * f.back.vEll,
    vPerp: [
      c * f.right.vPerp[0] - s * f.back.vPerp[0],
      c * f.right.vPerp[1] - s * f.back.vPerp[1],
      c * f.right.vPerp[2] - s * f.back.vPerp[2],
    ],
  };
  const back: ThroatTangent = {
    vEll: s * f.right.vEll + c * f.back.vEll,
    vPerp: [
      s * f.right.vPerp[0] + c * f.back.vPerp[0],
      s * f.right.vPerp[1] + c * f.back.vPerp[1],
      s * f.right.vPerp[2] + c * f.back.vPerp[2],
    ],
  };
  return orthonormalizeThroatFrame(u, { right, up: f.up, back });
}

/** Combine local frame direction coefficients (lr, lu, lb) into a unit ThroatTangent. */
export function combineThroatFrameDir(f: ThroatFrame, local: Vec3): ThroatTangent {
  const vEll = f.right.vEll * local[0] + f.up.vEll * local[1] + f.back.vEll * local[2];
  const vPerp: Vec3 = [
    f.right.vPerp[0] * local[0] + f.up.vPerp[0] * local[1] + f.back.vPerp[0] * local[2],
    f.right.vPerp[1] * local[0] + f.up.vPerp[1] * local[1] + f.back.vPerp[1] * local[2],
    f.right.vPerp[2] * local[0] + f.up.vPerp[2] * local[1] + f.back.vPerp[2] * local[2],
  ];
  const l = Math.hypot(vEll, vPerp[0], vPerp[1], vPerp[2]);
  if (l < 1e-12) return { vEll: 1, vPerp: [0, 0, 0] };
  return { vEll: vEll / l, vPerp: [vPerp[0] / l, vPerp[1] / l, vPerp[2] / l] };
}

/** Full ODE state for simultaneous geodesic + Levi-Civita frame parallel transport. */
export interface GeodesicTransportState {
  ell: number;
  u: Vec3;
  vel: ThroatTangent;
  frame: ThroatFrame;
}

interface GeodesicDeriv {
  dEll: number;
  dU: Vec3;
  dVel: ThroatTangent;
  dRight: ThroatTangent;
  dUp: ThroatTangent;
  dBack: ThroatTangent;
}

function transportDeriv(
  co: ThroatProfileCoeffs,
  ell: number,
  u: Vec3,
  vel: ThroatTangent,
  w: ThroatTangent,
): ThroatTangent {
  const { r, dr } = evalThroatRadius(co, ell);
  const invR = 1 / r;
  const k = dr * invR;
  const vw = dot3(vel.vPerp, w.vPerp);
  return {
    vEll: k * vw,
    vPerp: [
      -k * w.vEll * vel.vPerp[0] - vw * invR * u[0],
      -k * w.vEll * vel.vPerp[1] - vw * invR * u[1],
      -k * w.vEll * vel.vPerp[2] - vw * invR * u[2],
    ],
  };
}

function evalDeriv(co: ThroatProfileCoeffs, st: GeodesicTransportState): GeodesicDeriv {
  const { r } = evalThroatRadius(co, st.ell);
  const invR = 1 / r;
  return {
    dEll: st.vel.vEll,
    dU: scale3(st.vel.vPerp, invR),
    dVel: transportDeriv(co, st.ell, st.u, st.vel, st.vel),
    dRight: transportDeriv(co, st.ell, st.u, st.vel, st.frame.right),
    dUp: transportDeriv(co, st.ell, st.u, st.vel, st.frame.up),
    dBack: transportDeriv(co, st.ell, st.u, st.vel, st.frame.back),
  };
}

function addTangent(a: ThroatTangent, b: ThroatTangent, h: number): ThroatTangent {
  return {
    vEll: a.vEll + b.vEll * h,
    vPerp: addScaled3(a.vPerp, b.vPerp, h),
  };
}

function advanceState(st: GeodesicTransportState, d: GeodesicDeriv, h: number): GeodesicTransportState {
  return {
    ell: st.ell + d.dEll * h,
    u: addScaled3(st.u, d.dU, h),
    vel: addTangent(st.vel, d.dVel, h),
    frame: {
      right: addTangent(st.frame.right, d.dRight, h),
      up: addTangent(st.frame.up, d.dUp, h),
      back: addTangent(st.frame.back, d.dBack, h),
    },
  };
}

/** One classical 4th-order Runge-Kutta step of arc length `h` for geodesic + frame parallel transport. */
export function rk4StepGeodesicTransport(
  co: ThroatProfileCoeffs,
  st: GeodesicTransportState,
  h: number,
): GeodesicTransportState {
  const k1 = evalDeriv(co, st);
  const k2 = evalDeriv(co, advanceState(st, k1, 0.5 * h));
  const k3 = evalDeriv(co, advanceState(st, k2, 0.5 * h));
  const k4 = evalDeriv(co, advanceState(st, k3, h));

  const combineT = (a: ThroatTangent, d1: ThroatTangent, d2: ThroatTangent, d3: ThroatTangent, d4: ThroatTangent): ThroatTangent => ({
    vEll: a.vEll + (h / 6) * (d1.vEll + 2 * d2.vEll + 2 * d3.vEll + d4.vEll),
    vPerp: [
      a.vPerp[0] + (h / 6) * (d1.vPerp[0] + 2 * d2.vPerp[0] + 2 * d3.vPerp[0] + d4.vPerp[0]),
      a.vPerp[1] + (h / 6) * (d1.vPerp[1] + 2 * d2.vPerp[1] + 2 * d3.vPerp[1] + d4.vPerp[1]),
      a.vPerp[2] + (h / 6) * (d1.vPerp[2] + 2 * d2.vPerp[2] + 2 * d3.vPerp[2] + d4.vPerp[2]),
    ],
  });

  const ell = st.ell + (h / 6) * (k1.dEll + 2 * k2.dEll + 2 * k3.dEll + k4.dEll);
  const u = norm3([
    st.u[0] + (h / 6) * (k1.dU[0] + 2 * k2.dU[0] + 2 * k3.dU[0] + k4.dU[0]),
    st.u[1] + (h / 6) * (k1.dU[1] + 2 * k2.dU[1] + 2 * k3.dU[1] + k4.dU[1]),
    st.u[2] + (h / 6) * (k1.dU[2] + 2 * k2.dU[2] + 2 * k3.dU[2] + k4.dU[2]),
  ]);

  const rawVel = combineT(st.vel, k1.dVel, k2.dVel, k3.dVel, k4.dVel);
  const vPerp = projectTangentS2(rawVel.vPerp, u);
  const vLen = Math.hypot(rawVel.vEll, vPerp[0], vPerp[1], vPerp[2]) || 1;
  const vel: ThroatTangent = { vEll: rawVel.vEll / vLen, vPerp: scale3(vPerp, 1 / vLen) };

  const frame = orthonormalizeThroatFrame(u, {
    right: combineT(st.frame.right, k1.dRight, k2.dRight, k3.dRight, k4.dRight),
    up: combineT(st.frame.up, k1.dUp, k2.dUp, k3.dUp, k4.dUp),
    back: combineT(st.frame.back, k1.dBack, k2.dBack, k3.dBack, k4.dBack),
  });

  return { ell, u, vel, frame };
}

/**
 * Pure geodesic step for light rays (no frame transport needed; matches GLSL shader!).
 * Returns the new (ell, u, vel) after proper arc length h.
 */
export interface RayThroatState {
  ell: number;
  u: Vec3;
  vEll: number;
  vPerp: Vec3;
}

export function rk4StepRay(co: ThroatProfileCoeffs, st: RayThroatState, h: number): RayThroatState {
  const deriv = (ell: number, u: Vec3, vEll: number, vPerp: Vec3) => {
    const { r, dr } = evalThroatRadius(co, ell);
    const invR = 1 / r;
    const k = dr * invR;
    const v2 = dot3(vPerp, vPerp);
    return {
      dEll: vEll,
      dU: scale3(vPerp, invR),
      dVEll: k * v2,
      dVPerp: [
        -k * vEll * vPerp[0] - v2 * invR * u[0],
        -k * vEll * vPerp[1] - v2 * invR * u[1],
        -k * vEll * vPerp[2] - v2 * invR * u[2],
      ] as Vec3,
    };
  };
  const k1 = deriv(st.ell, st.u, st.vEll, st.vPerp);
  const k2 = deriv(
    st.ell + 0.5 * h * k1.dEll,
    addScaled3(st.u, k1.dU, 0.5 * h),
    st.vEll + 0.5 * h * k1.dVEll,
    addScaled3(st.vPerp, k1.dVPerp, 0.5 * h),
  );
  const k3 = deriv(
    st.ell + 0.5 * h * k2.dEll,
    addScaled3(st.u, k2.dU, 0.5 * h),
    st.vEll + 0.5 * h * k2.dVEll,
    addScaled3(st.vPerp, k2.dVPerp, 0.5 * h),
  );
  const k4 = deriv(
    st.ell + h * k3.dEll,
    addScaled3(st.u, k3.dU, h),
    st.vEll + h * k3.dVEll,
    addScaled3(st.vPerp, k3.dVPerp, h),
  );

  const ell = st.ell + (h / 6) * (k1.dEll + 2 * k2.dEll + 2 * k3.dEll + k4.dEll);
  const u = norm3([
    st.u[0] + (h / 6) * (k1.dU[0] + 2 * k2.dU[0] + 2 * k3.dU[0] + k4.dU[0]),
    st.u[1] + (h / 6) * (k1.dU[1] + 2 * k2.dU[1] + 2 * k3.dU[1] + k4.dU[1]),
    st.u[2] + (h / 6) * (k1.dU[2] + 2 * k2.dU[2] + 2 * k3.dU[2] + k4.dU[2]),
  ]);
  const vEllRaw = st.vEll + (h / 6) * (k1.dVEll + 2 * k2.dVEll + 2 * k3.dVEll + k4.dVEll);
  const vPerpRaw = projectTangentS2([
    st.vPerp[0] + (h / 6) * (k1.dVPerp[0] + 2 * k2.dVPerp[0] + 2 * k3.dVPerp[0] + k4.dVPerp[0]),
    st.vPerp[1] + (h / 6) * (k1.dVPerp[1] + 2 * k2.dVPerp[1] + 2 * k3.dVPerp[1] + k4.dVPerp[1]),
    st.vPerp[2] + (h / 6) * (k1.dVPerp[2] + 2 * k2.dVPerp[2] + 2 * k3.dVPerp[2] + k4.dVPerp[2]),
  ], u);
  const invLen = 1 / Math.max(1e-12, Math.hypot(vEllRaw, len3(vPerpRaw)));
  return { ell, u, vEll: vEllRaw * invLen, vPerp: scale3(vPerpRaw, invLen) };
}
