/**
 * 2-Sheeted Branched Ring ("Through the Hoop") in strictly flat R^3:
 *
 *   Branch locus: a circular bronze hoop of radius R = 1.48 m centered at
 *   C = (0, 1.56, 0) in the vertical plane z = 0 (hovering cleanly above y = 0).
 *
 *   Metric: strictly flat Euclidean R^3 everywhere off the 1D hoop wire
 *   (zero lensing, zero angular distortion!). Crossing the invisible open
 *   disk D^2 = { z = 0, x^2 + (y - C_y)^2 < R^2 } toggles sheet 0 <-> 1
 *   isometrically. Walking around the outside of the hoop stays on the
 *   same sheet; walking straight through the hoop steps seamlessly into
 *   Sheet 2 (the Emerald-Jade Sanctuary), and turning around lets you look
 *   back through the hovering bronze hoop into Sheet 1!
 */

import type { Vec3 } from './types';

export interface RingConfig {
  center: Vec3;
  /** Inner open aperture radius of the hovering bronze hoop (1.48 m -> hovers cleanly at y = +0.08 m!). */
  radius: number;
  /** Physical bronze hoop rim thickness (0.09 m). */
  rimWidth: number;
}

export const DEFAULT_RING_CONFIG: RingConfig = {
  center: [0, 1.56, 0],
  radius: 1.48,
  rimWidth: 0.09,
};

/**
 * Resolve a walker movement step p0 -> p1 against the hovering bronze hoop:
 *  - Prevents clipping directly into the solid bronze rim ring (r in [R - 0.14, R + rimWidth + 0.14] near z = 0).
 *  - If the segment crosses the open disk z = 0 strictly inside radius R, toggles sheet 0 <-> 1!
 */
export function resolveRingTransition(
  cfg: RingConfig,
  p0: Vec3,
  p1: Vec3,
  sheet: 0 | 1,
): { pos: Vec3; sheet: 0 | 1; crossed: boolean } {
  const cz = cfg.center[2];
  const cy = cfg.center[1];
  const z0 = p0[2] - cz;
  const z1 = p1[2] - cz;

  // Check if segment crosses the plane z = cz
  if ((z0 <= 0 && z1 > 0) || (z0 >= 0 && z1 < 0)) {
    const dz = z1 - z0;
    if (Math.abs(dz) > 1e-9) {
      const t = -z0 / dz;
      if (t >= 0 && t <= 1) {
        const hx = p0[0] + (p1[0] - p0[0]) * t - cfg.center[0];
        const hy = p0[1] + (p1[1] - p0[1]) * t - cy;
        const rho = Math.hypot(hx, hy);
        // Solid bronze rim collision band
        if (rho >= cfg.radius - 0.18 && rho <= cfg.radius + cfg.rimWidth + 0.18) {
          return { pos: [...p0], sheet, crossed: false };
        }
        // Strictly inside the open circular hoop -> cross onto the other sheet!
        if (rho < cfg.radius - 0.18) {
          return {
            pos: [...p1],
            sheet: sheet === 0 ? 1 : 0,
            crossed: true,
          };
        }
      }
    }
  }

  return { pos: [...p1], sheet, crossed: false };
}

/**
 * Analytic ray hit on the open circular branch disk z = cz, rho < radius.
 * Returns hit distance t > 1e-4 or Infinity.
 */
export function rayHitRingDisk(ro: Vec3, rd: Vec3, cfg: RingConfig): number {
  if (Math.abs(rd[2]) < 1e-8) return Infinity;
  const t = (cfg.center[2] - ro[2]) / rd[2];
  if (t <= 1e-4) return Infinity;
  const hx = ro[0] + rd[0] * t - cfg.center[0];
  const hy = ro[1] + rd[1] * t - cfg.center[1];
  return hx * hx + hy * hy < cfg.radius * cfg.radius ? t : Infinity;
}
