/**
 * Non-Abelian Twin Hoops (S_3 3-Sheet Branched Cover — AB != BA) in flat R^3:
 *
 *   Two hovering bronze hoops in the plane z = 0:
 *     - Gold Hoop A (left):   center (-2.15, 1.56, 0), radius 1.42 m
 *     - Silver Hoop B (right): center (+2.15, 1.56, 0), radius 1.42 m
 *
 *   Monodromy representation into the non-abelian symmetric group S_3 acting on
 *   three distinct courtyards (sheet in {0, 1, 2}):
 *     - Hoop A applies transposition (0 1): 0 <-> 1, fixes 2
 *     - Hoop B applies transposition (1 2): 1 <-> 2, fixes 0
 *
 *   Notice AB != BA:
 *     Starting on Sheet 0 (Sunlit Tuscan):
 *       - Path A then B: 0 --A--> 1 --B--> 2 (Sheet 3: Celestial Observatory!)
 *       - Path B then A: 0 --B--> 0 --A--> 1 (Sheet 2: Emerald-Jade Sanctuary!)
 *   Visually: on Sheet 0, Silver Hoop B looks completely empty & transparent
 *   until you step through Gold Hoop A onto Sheet 1 — at which point Silver
 *   Hoop B suddenly wakes up as a crystal-clear zero-lensing window into Sheet 2!
 */

import type { Vec3 } from './types';

export type Sheet3 = 0 | 1 | 2;

export interface TwinHoopsConfig {
  centerA: Vec3;
  centerB: Vec3;
  radius: number;
  rimWidth: number;
}

export const DEFAULT_TWIN_HOOPS_CONFIG: TwinHoopsConfig = {
  centerA: [-2.15, 1.56, 0],
  centerB: [2.15, 1.56, 0],
  radius: 1.42,
  rimWidth: 0.09,
};

/** Apply S_3 transposition for Gold Hoop A = (0 1) or Silver Hoop B = (1 2). */
export function applyTwinHoopMonodromy(sheet: Sheet3, hoop: 'A' | 'B'): Sheet3 {
  if (hoop === 'A') {
    if (sheet === 0) return 1;
    if (sheet === 1) return 0;
    return 2;
  }
  if (sheet === 1) return 2;
  if (sheet === 2) return 1;
  return 0;
}

export function resolveTwinHoopsTransition(
  cfg: TwinHoopsConfig,
  p0: Vec3,
  p1: Vec3,
  sheet: Sheet3,
): { pos: Vec3; sheet: Sheet3; crossedHoop: 'A' | 'B' | null } {
  const z0 = p0[2];
  const z1 = p1[2];
  if (!((z0 <= 0 && z1 > 0) || (z0 >= 0 && z1 < 0))) {
    return { pos: [...p1], sheet, crossedHoop: null };
  }
  const dz = z1 - z0;
  if (Math.abs(dz) < 1e-9) return { pos: [...p1], sheet, crossedHoop: null };
  const t = -z0 / dz;
  if (t < 0 || t > 1) return { pos: [...p1], sheet, crossedHoop: null };

  const hx = p0[0] + (p1[0] - p0[0]) * t;
  const hy = p0[1] + (p1[1] - p0[1]) * t;

  const checkHoop = (c: Vec3, label: 'A' | 'B') => {
    const rho = Math.hypot(hx - c[0], hy - c[1]);
    if (rho >= cfg.radius - 0.16 && rho <= cfg.radius + cfg.rimWidth + 0.16) {
      return { blocked: true, hit: false, label };
    }
    if (rho < cfg.radius - 0.16) {
      return { blocked: false, hit: true, label };
    }
    return { blocked: false, hit: false, label };
  };

  const a = checkHoop(cfg.centerA, 'A');
  if (a.blocked) return { pos: [...p0], sheet, crossedHoop: null };
  if (a.hit) {
    const nextSheet = applyTwinHoopMonodromy(sheet, 'A');
    return { pos: [...p1], sheet: nextSheet, crossedHoop: nextSheet !== sheet ? 'A' : null };
  }

  const b = checkHoop(cfg.centerB, 'B');
  if (b.blocked) return { pos: [...p0], sheet, crossedHoop: null };
  if (b.hit) {
    const nextSheet = applyTwinHoopMonodromy(sheet, 'B');
    return { pos: [...p1], sheet: nextSheet, crossedHoop: nextSheet !== sheet ? 'B' : null };
  }

  return { pos: [...p1], sheet, crossedHoop: null };
}

export function rayHitTwinHoopDisk(
  ro: Vec3,
  rd: Vec3,
  cfg: TwinHoopsConfig,
): { t: number; hoop: 'A' | 'B' | null } {
  if (Math.abs(rd[2]) < 1e-8) return { t: Infinity, hoop: null };
  const t = -ro[2] / rd[2];
  if (t <= 1e-4) return { t: Infinity, hoop: null };
  const hx = ro[0] + rd[0] * t;
  const hy = ro[1] + rd[1] * t;
  const r2 = cfg.radius * cfg.radius;
  const dA = (hx - cfg.centerA[0]) ** 2 + (hy - cfg.centerA[1]) ** 2;
  if (dA < r2) return { t, hoop: 'A' };
  const dB = (hx - cfg.centerB[0]) ** 2 + (hy - cfg.centerB[1]) ** 2;
  if (dB < r2) return { t, hoop: 'B' };
  return { t: Infinity, hoop: null };
}
