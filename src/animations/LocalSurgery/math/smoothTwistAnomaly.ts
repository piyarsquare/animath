/**
 * Smooth Localized Twist Metric in flat R^3 (Compactly Supported Holonomy Lens)
 *
 * Metric on R^3 around center (0, y0, 0) with ỹ = y - y0, ρ = hypot(x, ỹ):
 *   ds^2 = (dx + ω(ρ, z) ỹ dz)^2 + (dỹ - ω(ρ, z) x dz)^2 + dz^2
 *
 * where ω(ρ, z) = Ω · σ_z(z) · χ(ρ):
 *   - σ_z(z) = (15 / (16 L)) (1 - (z/L)^2)^2 on |z| < L, 0 otherwise (∫_{-L}^{L} σ_z dz = 1)
 *   - χ(ρ)   = 1 on ρ ≤ R_in, smooth quintic falloff to 0 on R_in < ρ < R_out, 0 on ρ ≥ R_out
 *
 * Properties (all exact, C^2 smooth, strictly compactly supported):
 *   1. Strictly positive definite everywhere on R^3 with det(g_ij) ≡ 1 identically.
 *   2. Strictly flat Euclidean R^3 outside the cylinder {ρ ≤ R_out, |z| ≤ L}.
 *   3. Along the core (ρ ≤ R_in), a frame parallel-transported from z = +L to z = -L
 *      rotates smoothly by exact angle Ω (e.g., 180° or 90°) with zero threshold.
 *   4. In the annular collar (R_in < ρ < R_out), real Riemannian curvature (∂_ρ ω ≠ 0)
 *      smoothly bends photons from 0° outside to Ω inside, so an observer standing
 *      far outside immediately sees the turn in the curved light rays before crossing
 *      anything.
 */

import {
  dot3,
  norm3,
  orthonormalizeFrame,
  type Frame3,
  type Vec3,
} from './types';

export interface SmoothTwistConfig {
  /** Total twist angle Ω in radians along the core axis (default π = 180°). */
  twistRad: number;
  /** Half-length L of the longitudinal transition slab z ∈ [-L, +L] (default 3.4 m). */
  halfLength: number;
  /** Inner radius where χ(ρ) ≡ 1 (full clean twist core, default 1.68 m). */
  rIn: number;
  /** Outer radius where χ(ρ) ≡ 0 (exact flat R^3 exterior, default 3.55 m). */
  rOut: number;
  /** Mid-height y0 of the Twin-Deck Cloister Hall (floor y = 0, ceiling y = 2*y0). */
  centerY: number;
}

export const TWIST_HALL_HALF_X = 11.5;
export const TWIST_HALL_HALF_Z = 14.5;
export const TWIST_HALL_HEIGHT = 3.2;

export const DEFAULT_SMOOTH_TWIST_CONFIG: SmoothTwistConfig = {
  twistRad: Math.PI,
  halfLength: 3.4,
  rIn: 1.68,
  rOut: 3.55,
  centerY: TWIST_HALL_HEIGHT * 0.5,
};

export interface OmegaEval {
  w: number;
  wx: number;
  wy: number;
  wz: number;
  wRho: number;
}

/** Evaluate ω(ρ, z) and its exact spatial derivatives (∂_x ω, ∂_y ω, ∂_z ω, ∂_ρ ω). */
export function evalTwistOmega(cfg: SmoothTwistConfig, x: number, yt: number, z: number): OmegaEval {
  const L = cfg.halfLength;
  const az = Math.abs(z);
  if (az >= L) return { w: 0, wx: 0, wy: 0, wz: 0, wRho: 0 };

  const rho = Math.hypot(x, yt);
  if (rho >= cfg.rOut) return { w: 0, wx: 0, wy: 0, wz: 0, wRho: 0 };

  const u = z / L;
  const om = 1 - u * u;
  const sig = (15 / (16 * L)) * om * om;
  const dSig = -(15 / (4 * L * L * L)) * z * om;

  let chi = 1;
  let dChi = 0;
  if (rho > cfg.rIn) {
    const span = Math.max(1e-4, cfg.rOut - cfg.rIn);
    const t = (rho - cfg.rIn) / span;
    const t2 = t * t;
    const t3 = t2 * t;
    chi = 1 - t3 * (t * (t * 6 - 15) + 10);
    const omt = 1 - t;
    dChi = -(30 * t2 * omt * omt) / span;
  }

  const omSig = cfg.twistRad * sig;
  const w = omSig * chi;
  const wRho = omSig * dChi;
  const invRho = rho > 1e-8 ? 1 / rho : 0;
  const wx = wRho * x * invRho;
  const wy = wRho * yt * invRho;
  const wz = cfg.twistRad * dSig * chi;

  return { w, wx, wy, wz, wRho };
}

/** Compute the exact 3x3 metric tensor g_ij at world point (x, y, z) for testing & diagnostics. */
export function evalTwistMetricMatrix(
  cfg: SmoothTwistConfig,
  pos: Vec3,
): [[number, number, number], [number, number, number], [number, number, number]] {
  const x = pos[0];
  const yt = pos[1] - cfg.centerY;
  const z = pos[2];
  const { w } = evalTwistOmega(cfg, x, yt, z);
  const ax = w * yt;
  const ay = -w * x;
  return [
    [1, 0, ax],
    [0, 1, ay],
    [ax, ay, 1 + ax * ax + ay * ay],
  ];
}

/**
 * Evaluate the geodesic RHS (dq/ds, dc/ds) in the orthonormal vielbein basis
 *   E_1 = ∂_x,  E_2 = ∂_y,  E_3 = ∂_z - ω ỹ ∂_x + ω x ∂_y
 * plus Cartan spin connection 1-forms ω_12(c), ω_13(c), ω_23(c) for exact
 * Levi-Civita parallel transport of ANY orthonormal frame vector v = (v1, v2, v3):
 *   dv1/ds = -ω12*v2 - ω13*v3
 *   dv2/ds =  ω12*v1 - ω23*v3
 *   dv3/ds =  ω13*v1 + ω23*v2
 */
function evalVielbeinRhs(
  cfg: SmoothTwistConfig,
  x: number,
  yt: number,
  z: number,
  c: Vec3,
): {
  dq: Vec3;
  dc: Vec3;
  w12: number;
  w13: number;
  w23: number;
} {
  const { w, wx, wy, wRho } = evalTwistOmega(cfg, x, yt, z);
  const c1 = c[0];
  const c2 = c[1];
  const c3 = c[2];

  // Coordinate velocity dq/ds = c1 E_1 + c2 E_2 + c3 E_3
  const dx = c1 - w * yt * c3;
  const dy = c2 + w * x * c3;
  const dz = c3;

  // Cartan connection coefficients evaluated on velocity c:
  //   ω_12(c) = (ω + 0.5*ρ*ω_ρ) * c3
  //   ω_13(c) = (-ω_x ỹ) c1 + 0.5*(ω_x x - ω_y ỹ) c2
  //   ω_23(c) = 0.5*(ω_x x - ω_y ỹ) c1 + (ω_x ỹ) c2
  const rho = Math.hypot(x, yt);
  const alpha = w + 0.5 * rho * wRho;
  const b1 = -wx * yt;
  const b2 = 0.5 * (wx * x - wy * yt);

  const w12 = alpha * c3;
  const w13 = b1 * c1 + b2 * c2;
  const w23 = b2 * c1 - b1 * c2;

  // Geodesic acceleration dc/ds from Hamilton's equations (identical to -ω^a_b(c) c^b + ∂_z term!)
  // Wait: recall Cartan dθ^3 = 0 gave ω_13, ω_23, and let's include exact ∂_z ω term!
  // Let's check: dθ^1 = d(ω ỹ)∧dz has NO dz∧dz term, so Cartan's ω_ab is ALREADY exact for ALL ∂_z ω!
  // Verify dc3/ds = ω13*c1 + ω23*c2? Wait: compute H = 0.5*(p_x^2 + p_y^2 + u_z^2):
  //   u_z = c3, p_x = c1, p_y = c2, L_z = x c2 - ỹ c1
  //   du_z/ds = dp_z/ds + (dω/ds) L_z + ω (dL_z/ds)
  //   Since dp_z/ds = -c3 * wz * L_z, and (dω/ds) = wx*dx + wy*dy + wz*c3:
  //   The wz*c3*L_z terms CANCEL IDENTICALLY!!
  //   Remaining: du_z/ds = (wx*(c1 - w*yt*c3) + wy*(c2 + w*x*c3))*L_z + ω*(dx*c2 - dy*c1 + x*dp_y - yt*dp_x)
  //   And wx*x + wy*yt = rho*wRho, while -wx*yt + wy*x = 0 -> EXACTLY matches ω13*c1 + ω23*c2!!
  const dc1 = -w12 * c2 - w13 * c3;
  const dc2 = w12 * c1 - w23 * c3;
  const dc3 = w13 * c1 + w23 * c2;

  return {
    dq: [dx, dy, dz],
    dc: [dc1, dc2, dc3],
    w12,
    w13,
    w23,
  };
}

function transportVec(v: Vec3, w12: number, w13: number, w23: number): Vec3 {
  return [
    -w12 * v[1] - w13 * v[2],
    w12 * v[0] - w23 * v[2],
    w13 * v[0] + w23 * v[1],
  ];
}

/**
 * Advance a walker or camera along a geodesic of the Smooth Twist Metric by
 * proper distance `ds`, parallel-transporting its full local orthonormal vielbein
 * frame `frame` via the exact Cartan/Levi-Civita connection (RK2 midpoint).
 */
export function stepSmoothTwistGeodesic(
  cfg: SmoothTwistConfig,
  pos: Vec3,
  frame: Frame3,
  localDir: Vec3,
  ds: number,
  substeps = 4,
): { pos: Vec3; frame: Frame3 } {
  const n = Math.max(1, substeps);
  const h = ds / n;
  let x = pos[0];
  let yt = pos[1] - cfg.centerY;
  let z = pos[2];

  // Initial local orthonormal velocity c = localDir expressed in vielbein (E_1, E_2, E_3)
  let c: Vec3 = norm3([
    frame.right[0] * localDir[0] + frame.up[0] * localDir[1] + frame.back[0] * localDir[2],
    frame.right[1] * localDir[0] + frame.up[1] * localDir[1] + frame.back[1] * localDir[2],
    frame.right[2] * localDir[0] + frame.up[2] * localDir[1] + frame.back[2] * localDir[2],
  ]);

  let R: Vec3 = [...frame.right];
  let U: Vec3 = [...frame.up];
  let B: Vec3 = [...frame.back];

  for (let i = 0; i < n; i++) {
    const k1 = evalVielbeinRhs(cfg, x, yt, z, c);
    const dR1 = transportVec(R, k1.w12, k1.w13, k1.w23);
    const dU1 = transportVec(U, k1.w12, k1.w13, k1.w23);
    const dB1 = transportVec(B, k1.w12, k1.w13, k1.w23);

    const hh = 0.5 * h;
    const xm = x + k1.dq[0] * hh;
    const ym = yt + k1.dq[1] * hh;
    const zm = z + k1.dq[2] * hh;
    const cm: Vec3 = [c[0] + k1.dc[0] * hh, c[1] + k1.dc[1] * hh, c[2] + k1.dc[2] * hh];
    const Rm: Vec3 = [R[0] + dR1[0] * hh, R[1] + dR1[1] * hh, R[2] + dR1[2] * hh];
    const Um: Vec3 = [U[0] + dU1[0] * hh, U[1] + dU1[1] * hh, U[2] + dU1[2] * hh];
    const Bm: Vec3 = [B[0] + dB1[0] * hh, B[1] + dB1[1] * hh, B[2] + dB1[2] * hh];

    const k2 = evalVielbeinRhs(cfg, xm, ym, zm, cm);
    const dR2 = transportVec(Rm, k2.w12, k2.w13, k2.w23);
    const dU2 = transportVec(Um, k2.w12, k2.w13, k2.w23);
    const dB2 = transportVec(Bm, k2.w12, k2.w13, k2.w23);

    x += k2.dq[0] * h;
    yt += k2.dq[1] * h;
    z += k2.dq[2] * h;
    c = norm3([c[0] + k2.dc[0] * h, c[1] + k2.dc[1] * h, c[2] + k2.dc[2] * h]);
    R = [R[0] + dR2[0] * h, R[1] + dR2[1] * h, R[2] + dR2[2] * h];
    U = [U[0] + dU2[0] * h, U[1] + dU2[1] * h, U[2] + dU2[2] * h];
    B = [B[0] + dB2[0] * h, B[1] + dB2[1] * h, B[2] + dB2[2] * h];
  }

  const nextFrame = orthonormalizeFrame({ right: R, up: U, back: B });
  return {
    pos: [x, yt + cfg.centerY, z],
    frame: nextFrame,
  };
}

/**
 * Compute the trailing third-person camera pose by shooting an EXACT backward
 * geodesic from the avatar's eye along `normalize(back + lift * up)` in the
 * Smooth Twist Metric, stopping safely inside the hall walls/floor/ceiling.
 *
 * Because the camera follows the exact same Riemannian geodesics as photons,
 * there is ZERO threshold jump or foreground floor discontinuity anywhere!
 */
export function traceThirdPersonTwistCamera(
  cfg: SmoothTwistConfig,
  avatarPos: Vec3,
  avatarFrame: Frame3,
  camDist: number,
  upLiftRatio = 0.12,
  pitchDownRad = 0.125,
): { pos: Vec3; frame: Frame3 } {
  const dirLocal: Vec3 = norm3([0, upLiftRatio, 1]);
  const steps = 16;
  const h = camDist / steps;

  let curPos: Vec3 = [...avatarPos];
  let curFrame: Frame3 = {
    right: [...avatarFrame.right],
    up: [...avatarFrame.up],
    back: [...avatarFrame.back],
  };

  const maxX = TWIST_HALL_HALF_X - 0.55;
  const maxZ = TWIST_HALL_HALF_Z - 0.55;
  const minY = 0.34;
  const maxY = TWIST_HALL_HEIGHT - 0.34;

  for (let i = 0; i < steps; i++) {
    const next = stepSmoothTwistGeodesic(cfg, curPos, curFrame, dirLocal, h, 1);
    if (
      Math.abs(next.pos[0]) > maxX ||
      Math.abs(next.pos[2]) > maxZ ||
      next.pos[1] < minY ||
      next.pos[1] > maxY
    ) {
      break;
    }
    curPos = next.pos;
    curFrame = next.frame;
  }

  // Gentle downward pitch in the camera's local (U, B) plane so the avatar sits cleanly in lower-center view
  if (pitchDownRad > 1e-4) {
    const ct = Math.cos(pitchDownRad);
    const st = Math.sin(pitchDownRad);
    const u0 = curFrame.up;
    const b0 = curFrame.back;
    curFrame = orthonormalizeFrame({
      right: curFrame.right,
      up: [u0[0] * ct - b0[0] * st, u0[1] * ct - b0[1] * st, u0[2] * ct - b0[2] * st],
      back: [b0[0] * ct + u0[0] * st, b0[1] * ct + u0[1] * st, b0[2] * ct + u0[2] * st],
    });
  }

  return { pos: curPos, frame: curFrame };
}

/**
 * Trace a single photon geodesic through the Smooth Twist Metric in 3D for
 * testing Hamiltonian conservation (H = 0.5 g^{ij} p_i p_j ≡ 0.5) and
 * DiagnosticView 2D ray-fan plots.
 */
export function traceSmoothTwistPhoton(
  cfg: SmoothTwistConfig,
  startPos: Vec3,
  startLocalDir: Vec3,
  maxDist = 28,
  stepSize = 0.12,
): { points: Vec3[]; finalDir: Vec3; maxHError: number } {
  let x = startPos[0];
  let yt = startPos[1] - cfg.centerY;
  let z = startPos[2];
  let c: Vec3 = norm3(startLocalDir);

  const points: Vec3[] = [[x, yt + cfg.centerY, z]];
  let maxHError = 0;
  const maxSteps = Math.ceil(maxDist / stepSize);

  for (let i = 0; i < maxSteps; i++) {
    const k1 = evalVielbeinRhs(cfg, x, yt, z, c);
    const hh = 0.5 * stepSize;
    const k2 = evalVielbeinRhs(
      cfg,
      x + k1.dq[0] * hh,
      yt + k1.dq[1] * hh,
      z + k1.dq[2] * hh,
      [c[0] + k1.dc[0] * hh, c[1] + k1.dc[1] * hh, c[2] + k1.dc[2] * hh],
    );
    x += k2.dq[0] * stepSize;
    yt += k2.dq[1] * stepSize;
    z += k2.dq[2] * stepSize;
    c = [c[0] + k2.dc[0] * stepSize, c[1] + k2.dc[1] * stepSize, c[2] + k2.dc[2] * stepSize];

    const hVal = 0.5 * dot3(c, c);
    const err = Math.abs(hVal - 0.5);
    if (err > maxHError) maxHError = err;

    const wy = yt + cfg.centerY;
    points.push([x, wy, z]);
    if (
      Math.abs(x) >= TWIST_HALL_HALF_X ||
      Math.abs(z) >= TWIST_HALL_HALF_Z ||
      wy <= 0 ||
      wy >= TWIST_HALL_HEIGHT
    ) {
      break;
    }
  }

  return { points, finalDir: norm3(c), maxHError };
}
