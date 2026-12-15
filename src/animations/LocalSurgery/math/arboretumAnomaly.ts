/**
 * Portal Arboretum (4-Specimen Open-World Multi-Surgery Courtyard):
 *
 * Demonstrates genuine compositional local surgery in ONE shared flat R^3 courtyard.
 * Four strictly disjoint localized anomalies coexist cleanly on the same sunlit grounds:
 *
 *   1. South-West (-3.8, 1.56, +3.6): Hovering Bronze Branched Ring (R = 1.42 m)
 *        Zero-lensing sheet toggle (Sheet 1 <-> Sheet 2).
 *   2. South-East (+3.8, 0.0, +4.6 <-> +0.2): Freestanding Flat Mirror Doorway
 *        Zero-lensing orientation-reversing handle (det: +1 <-> -1).
 *   3. North-West (-3.8, 1.56, -3.8): Floating RP^3 Antipodal Sphere (R = 1.42 m)
 *        Single-mouth antipodal surgery (G = -Id, upside-down 180° roll, det = +1).
 *   4. North-East (+3.8, 1.56, -3.8): Floating Bigger-Inside Bubble (Bag of Gold, R = 1.42 m)
 *        Modest exterior ball opening into a ~71x-volume vaulted 12-pillar rotunda!
 *
 * Walk freely between all four specimens and combine their topological effects
 * (e.g., enter Sheet 2 via the Hoop, invert upside down via RP^3, mirror left/right
 * via the Bronze Doorway, then step inside the Bag of Gold!).
 */

import { orthonormalizeFrame, type Frame3, type Vec3 } from './types';
import type { Sheet3 } from './twinHoopsAnomaly';

export interface ArboretumConfig {
  ringCenter: Vec3;
  ringRadius: number;
  ringRimWidth: number;
  doorCenterX: number;
  doorZA: number;
  doorZB: number;
  doorHalfW: number;
  doorHeight: number;
  rp3Center: Vec3;
  bagCenter: Vec3;
  sphereRadius: number;
}

export const DEFAULT_ARBORETUM_CONFIG: ArboretumConfig = {
  ringCenter: [-3.8, 1.56, 3.6],
  ringRadius: 1.42,
  ringRimWidth: 0.09,
  doorCenterX: 3.8,
  doorZA: 4.6,
  doorZB: 0.2,
  doorHalfW: 1.38,
  doorHeight: 2.95,
  rp3Center: [-3.8, 1.56, -3.8],
  bagCenter: [3.8, 1.56, -3.8],
  sphereRadius: 1.42,
};

/** Resolve flat-specimen crossings (SW Branched Ring & SE Mirror Doorway) inside the Arboretum. */
export function resolveArboretumFlatTransition(
  cfg: ArboretumConfig,
  p0: Vec3,
  p1: Vec3,
  frame: Frame3,
  sheet: Sheet3,
): { pos: Vec3; frame: Frame3; sheet: Sheet3; crossed: 'ring' | 'mirror' | null } {
  // 1. SW Branched Ring in plane z = ringCenter[2]
  const rz0 = p0[2] - cfg.ringCenter[2];
  const rz1 = p1[2] - cfg.ringCenter[2];
  if ((rz0 <= 0 && rz1 > 0) || (rz0 >= 0 && rz1 < 0)) {
    const dz = rz1 - rz0;
    if (Math.abs(dz) > 1e-9) {
      const t = -rz0 / dz;
      if (t >= 0 && t <= 1) {
        const hx = p0[0] + (p1[0] - p0[0]) * t - cfg.ringCenter[0];
        const hy = p0[1] + (p1[1] - p0[1]) * t - cfg.ringCenter[1];
        const rho = Math.hypot(hx, hy);
        if (rho >= cfg.ringRadius - 0.16 && rho <= cfg.ringRadius + cfg.ringRimWidth + 0.16) {
          return { pos: [...p0], frame, sheet, crossed: null };
        }
        if (rho < cfg.ringRadius - 0.16) {
          const nextSheet: Sheet3 = sheet === 0 ? 1 : 0;
          return { pos: [...p1], frame, sheet: nextSheet, crossed: 'ring' };
        }
      }
    }
  }

  // 2. SE Flat Mirror Doorway (centered at x = doorCenterX, zA = +4.6 <-> zB = +0.2)
  const cx = cfg.doorCenterX;
  const tryMirrorDoor = (zSrc: number, zDst: number) => {
    const dz0 = p0[2] - zSrc;
    const dz1 = p1[2] - zSrc;
    if (!((dz0 <= 0 && dz1 > 0) || (dz0 >= 0 && dz1 < 0))) return null;
    const dz = dz1 - dz0;
    if (Math.abs(dz) < 1e-9) return null;
    const t = -dz0 / dz;
    if (t < 0 || t > 1) return null;
    const lx = p0[0] + (p1[0] - p0[0]) * t - cx;
    const hy = p0[1] + (p1[1] - p0[1]) * t;
    if (Math.abs(lx) >= cfg.doorHalfW - 0.12 && Math.abs(lx) <= cfg.doorHalfW + 0.30 && hy < cfg.doorHeight + 0.30) {
      return { pos: [...p0] as Vec3, frame, sheet, crossed: null as 'ring' | 'mirror' | null };
    }
    if (Math.abs(lx) < cfg.doorHalfW - 0.12 && hy > 0.02 && hy < cfg.doorHeight) {
      const remZ = p1[2] - zSrc;
      const eps = remZ >= 0 ? Math.max(remZ, 0.03) : Math.min(remZ, -0.03);
      const outX = cx - (p1[0] - cx);
      const nextFrame = orthonormalizeFrame({
        right: [-frame.right[0], frame.right[1], frame.right[2]],
        up: [-frame.up[0], frame.up[1], frame.up[2]],
        back: [-frame.back[0], frame.back[1], frame.back[2]],
      });
      return {
        pos: [outX, p1[1], zDst + eps] as Vec3,
        frame: nextFrame,
        sheet,
        crossed: 'mirror' as const,
      };
    }
    return null;
  };

  const hitA = tryMirrorDoor(cfg.doorZA, cfg.doorZB);
  if (hitA) return hitA;
  const hitB = tryMirrorDoor(cfg.doorZB, cfg.doorZA);
  if (hitB) return hitB;

  return { pos: [...p1], frame, sheet, crossed: null };
}
