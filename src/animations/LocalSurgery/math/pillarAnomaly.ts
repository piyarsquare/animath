/**
 * Localized vertical-column anomalies centered at (x = 0, z = 0) in flat R^3:
 *
 *   1. 'branch' (2-Sheeted Branched Cover around the vertical pillar):
 *        Metric is strictly flat Euclidean R^3 everywhere outside the pillar
 *        core (rho > rCore = 0.55m). Crossing the invisible North radial
 *        half-plane (x = 0, z < 0) toggles sheet 0 <-> 1 isometrically with
 *        zero visual seam. Circling the pillar once moves you to Sheet 2
 *        (Moonlit Slate & Jade Sanctuary); circling twice returns to Sheet 1.
 *
 *   2. 'cosmic-string' (Flat Cone Defect with deficit angle DeltaTheta in (0, 120 deg]):
 *        Metric is strictly flat Euclidean R^3 with an angular wedge of width
 *        DeltaTheta excised behind the pillar (|theta| > pi - DeltaTheta/2,
 *        where theta = atan2(x, z) is measured from South +z) and its two
 *        boundary half-planes glued by a rigid Y-axis rotation R_y(±DeltaTheta).
 *        Walking a circle around the pillar takes only (360° - DeltaTheta),
 *        producing exact rotational holonomy ±DeltaTheta and a genuine double
 *        image of landmarks behind the string!
 */

import { orthonormalizeFrame, type Frame3, type Vec3 } from './types';

export type PillarMode = 'branch' | 'cosmic-string';

export interface PillarConfig {
  mode: PillarMode;
  /** Physical stone column radius around the defect axis (x = 0, z = 0). */
  coreRadius: number;
  /** Deficit angle in degrees for 'cosmic-string' mode, in [20, 120] (default 90°). */
  deficitDeg: number;
}

export const DEFAULT_PILLAR_CONFIG: PillarConfig = {
  mode: 'branch',
  coreRadius: 0.58,
  deficitDeg: 90,
};

/**
 * Rotate a 3D vector around the Y axis by `angleRad` in our (x, z) cylindrical convention
 * where theta = atan2(x, z):
 *   x' =  x cos(a) + z sin(a)
 *   z' = -x sin(a) + z cos(a)
 * (So theta' = theta + angleRad!)
 */
export function rotateAroundYTheta(v: Vec3, angleRad: number): Vec3 {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}

export function rotateFrameAroundYTheta(f: Frame3, angleRad: number): Frame3 {
  return orthonormalizeFrame({
    right: rotateAroundYTheta(f.right, angleRad),
    up: rotateAroundYTheta(f.up, angleRad),
    back: rotateAroundYTheta(f.back, angleRad),
  });
}

/** Cylindrical azimuth theta = atan2(x, z) in (-pi, pi] (0 = South +z, +pi/2 = East +x, ±pi = North -z). */
export function pillarTheta(x: number, z: number): number {
  return Math.atan2(x, z);
}

/**
 * Apply the pillar chart transition to a movement step p0 -> p1 in flat R^3:
 *  - In 'branch' mode: if the segment crosses the North branch cut (x = 0, z < 0),
 *    flips `sheet` (0 <-> 1) and increments `cutCrossings`.
 *  - In 'cosmic-string' mode: if p1 enters the excised wedge |theta| > pi - deficit/2,
 *    glues p1 and `frame` isometrically across the wedge by ±deficitRad and updates
 *    `holonomyDeg` by ±deficitDeg!
 */
export function resolvePillarTransition(
  cfg: PillarConfig,
  p0: Vec3,
  p1: Vec3,
  frame: Frame3,
  sheet: 0 | 1,
): {
  pos: Vec3;
  frame: Frame3;
  sheet: 0 | 1;
  crossed: boolean;
  deltaHolonomyDeg: number;
} {
  // Keep walker cleanly outside the central marble column core
  const r1 = Math.hypot(p1[0], p1[2]);
  const minR = cfg.coreRadius + 0.34;
  const pos: Vec3 = [...p1];
  if (r1 < minR && r1 > 1e-6) {
    pos[0] = (pos[0] / r1) * minR;
    pos[2] = (pos[2] / r1) * minR;
  }

  if (cfg.mode === 'branch') {
    // Check segment crossing of North half-plane: x crosses 0 while z < 0
    if ((p0[0] <= 0 && pos[0] > 0) || (p0[0] >= 0 && pos[0] < 0)) {
      const dx = pos[0] - p0[0];
      if (Math.abs(dx) > 1e-9) {
        const t = -p0[0] / dx;
        if (t >= 0 && t <= 1) {
          const zCross = p0[2] + (pos[2] - p0[2]) * t;
          if (zCross < 0) {
            return {
              pos,
              frame,
              sheet: sheet === 0 ? 1 : 0,
              crossed: true,
              deltaHolonomyDeg: 0,
            };
          }
        }
      }
    }
    return { pos, frame, sheet, crossed: false, deltaHolonomyDeg: 0 };
  }

  // Cosmic string: excised wedge is |theta| > thetaLim = pi - deficitRad / 2
  const deficitRad = (Math.max(15, Math.min(120, cfg.deficitDeg)) * Math.PI) / 180;
  const thetaLim = Math.PI - 0.5 * deficitRad;
  const th1 = pillarTheta(pos[0], pos[2]);

  if (Math.abs(th1) > thetaLim) {
    // Entering from East (+thetaLim): glue by adding +deficitRad (wraps to -thetaLim side!).
    // Entering from West (-thetaLim): glue by subtracting -deficitRad (wraps to +thetaLim side!).
    const sgn = th1 > 0 ? 1 : -1;
    const rotRad = sgn * deficitRad;
    return {
      pos: rotateAroundYTheta(pos, rotRad),
      frame: rotateFrameAroundYTheta(frame, rotRad),
      sheet,
      crossed: true,
      deltaHolonomyDeg: sgn * cfg.deficitDeg,
    };
  }

  return { pos, frame, sheet, crossed: false, deltaHolonomyDeg: 0 };
}

/**
 * Ray intersection with a vertical radial half-plane at azimuth `planeTheta`
 * (outward normal in xz: n = (cos(planeTheta), -sin(planeTheta)) since ray along plane is (sin, cos)).
 * Returns hit distance t > eps if ray hits the half-plane at radius > rCore, else Infinity.
 */
export function rayHitHalfPlane(
  ro: Vec3,
  rd: Vec3,
  planeTheta: number,
  rCore: number,
): number {
  const dirX = Math.sin(planeTheta);
  const dirZ = Math.cos(planeTheta);
  // Normal to radial half-plane: (cos, -sin)
  const nX = dirZ;
  const nZ = -dirX;
  const denom = rd[0] * nX + rd[2] * nZ;
  if (Math.abs(denom) < 1e-8) return Infinity;
  const t = -(ro[0] * nX + ro[2] * nZ) / denom;
  if (t <= 1e-4) return Infinity;
  const hx = ro[0] + rd[0] * t;
  const hz = ro[2] + rd[2] * t;
  const along = hx * dirX + hz * dirZ;
  return along > rCore ? t : Infinity;
}
