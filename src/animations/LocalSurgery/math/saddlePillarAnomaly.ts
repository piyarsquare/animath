/**
 * Hyperbolic Saddle Pillar (Excess-Angle Flat Cone: 360° + E, E in [30°, 180°])
 * — the exact negative-curvature dual of the Cosmic String!
 *
 * Strictly flat Euclidean R^3 everywhere off the central vertical marble column
 * (coreRadius = 0.58 m), covered by an exact 2-chart isometric atlas:
 *
 *   - Chart 0 (sheet = 0, Main 360° Courtyard):
 *       Full plane cut along the North radial half-plane (x = 0, z < -coreRadius),
 *       azimuth theta_0 = atan2(x, z) in (-pi, +pi).
 *   - Chart 1 (sheet = 1, Hidden Extra Wedge of angular width E):
 *       Wedge centered around +z (theta_1 in (-E/2, +E/2)) holding a hidden 5th
 *       courtyard monument completely invisible when looking straight past the
 *       column from South!
 *
 * Isometric boundary gluings (pure Y-axis rotations with exact rotation angle rot = pi - E/2):
 *   - Chart 0 North-East (+pi^-, moving CCW dx < 0)  <->  Chart 1 West (-E/2)  via R_y(+(pi - E/2))
 *   - Chart 1 East (+E/2, moving CCW)                <->  Chart 0 North-West (-pi^+) via R_y(+(pi - E/2))
 *   (Reverse CW crossings use the exact inverse rotation R_y(-(pi - E/2)).)
 *
 * Total angle walked to return to start: 360° + E (default E = 90° -> 450° = 5 right-angle sectors!).
 */

import {
  pillarTheta,
  rotateAroundYTheta,
  rotateFrameAroundYTheta,
} from './pillarAnomaly';
import type { Frame3, Vec3 } from './types';
import type { Sheet3 } from './twinHoopsAnomaly';

export interface SaddlePillarConfig {
  coreRadius: number;
  /** Excess angle E in degrees, in [30, 180] (default 90° -> 450° total angle around column!). */
  excessDeg: number;
}

export const DEFAULT_SADDLE_PILLAR_CONFIG: SaddlePillarConfig = {
  coreRadius: 0.58,
  excessDeg: 90,
};

/** Exact isometric gluing rotation angle (pi - E/2) in radians. */
export function saddleGlueRotRad(excessDeg: number): number {
  const E = (Math.max(30, Math.min(180, excessDeg)) * Math.PI) / 180;
  return Math.PI - 0.5 * E;
}

export function resolveSaddlePillarTransition(
  cfg: SaddlePillarConfig,
  p0: Vec3,
  p1: Vec3,
  frame: Frame3,
  sheet: Sheet3,
): {
  pos: Vec3;
  frame: Frame3;
  sheet: Sheet3;
  crossed: boolean;
  deltaHolonomyDeg: number;
} {
  const minR = cfg.coreRadius + 0.34;
  const pos: Vec3 = [...p1];
  const r1 = Math.hypot(pos[0], pos[2]);
  if (r1 < minR && r1 > 1e-6) {
    pos[0] = (pos[0] / r1) * minR;
    pos[2] = (pos[2] / r1) * minR;
  }

  const E = (Math.max(30, Math.min(180, cfg.excessDeg)) * Math.PI) / 180;
  const halfE = 0.5 * E;
  const rot = Math.PI - halfE;

  if (sheet === 0) {
    // Chart 0: check crossing of North radial half-plane x = 0, z < 0
    if ((p0[0] <= 0 && pos[0] > 0) || (p0[0] >= 0 && pos[0] < 0)) {
      const dx = pos[0] - p0[0];
      if (Math.abs(dx) > 1e-9) {
        const t = -p0[0] / dx;
        if (t >= 0 && t <= 1) {
          const zCross = p0[2] + (pos[2] - p0[2]) * t;
          if (zCross < 0) {
            // East -> West (dx < 0, CCW) rotates by +rot onto Chart 1 West edge (-E/2);
            // West -> East (dx > 0, CW) rotates by -rot onto Chart 1 East edge (+E/2).
            const sgn = dx < 0 ? 1 : -1;
            const rotRad = sgn * rot;
            return {
              pos: rotateAroundYTheta(pos, rotRad),
              frame: rotateFrameAroundYTheta(frame, rotRad),
              sheet: 1,
              crossed: true,
              deltaHolonomyDeg: -sgn * (cfg.excessDeg * 0.5),
            };
          }
        }
      }
    }
    return { pos, frame, sheet: 0, crossed: false, deltaHolonomyDeg: 0 };
  }

  // Chart 1 (Hidden Extra Wedge): valid domain is |theta_1| <= halfE
  const th1 = pillarTheta(pos[0], pos[2]);
  if (Math.abs(th1) > halfE) {
    // Exiting East (+halfE, CCW) rotates by +rot into Chart 0 North-West (-pi^+);
    // Exiting West (-halfE, CW) rotates by -rot into Chart 0 North-East (+pi^-).
    const sgn = th1 > 0 ? 1 : -1;
    const rotRad = sgn * rot;
    return {
      pos: rotateAroundYTheta(pos, rotRad),
      frame: rotateFrameAroundYTheta(frame, rotRad),
      sheet: 0,
      crossed: true,
      deltaHolonomyDeg: -sgn * (cfg.excessDeg * 0.5),
    };
  }

  return { pos, frame, sheet: 1, crossed: false, deltaHolonomyDeg: 0 };
}
