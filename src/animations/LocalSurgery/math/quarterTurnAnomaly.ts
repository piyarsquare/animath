/**
 * Quarter-Turn Wall-Walk Doorway (90° Roll, Order-4 Escher Atrium) in flat R^3:
 *
 *   A 4-fold symmetric square stone atrium running along the Z axis:
 *     x in [-5.0, +5.0], y in [-5.0, +5.0], z in [-15.5, +15.5]
 *   All four long walls are walkable travertine surfaces with distinct color themes:
 *     - Side 0 (y = -5.0, Floor):   Terracotta Red & Cream (up = ( 0, +1, 0))
 *     - Side 1 (x = +5.0, East):    Cobalt Blue & Gold     (up = (-1,  0, 0))
 *     - Side 2 (y = +5.0, Ceiling): Emerald Jade & Silver  (up = ( 0, -1, 0))
 *     - Side 3 (x = -5.0, West):    Warm Ochre & Bronze    (up = (+1,  0, 0))
 *
 *   Each wall carries a pair of freestanding 3.12m x 3.12m square bronze doorframes
 *   at z = +3.5 (South ring) and z = -3.5 (North ring), glued by exact 90° roll around Z:
 *     R_z(+90°): (x, y) -> (-y, +x)   (South z = +3.5 -> North z = -3.5 on Side (k+1) mod 4!)
 *     R_z(-90°): (x, y) -> (+y, -x)   (North z = -3.5 -> South z = +3.5 on Side (k-1) mod 4!)
 *
 *   Walking straight through rotates you smoothly 90° onto the next wall (det = +1);
 *   four passes complete a full 360° cycle back to upright. Markers stay anchored
 *   perpendicular to whichever wall you dropped them on!
 */

import { orthonormalizeFrame, type Frame3, type Vec3 } from './types';

export interface QuarterTurnConfig {
  /** Half-width of the square Escher atrium cross-section (5.0 m -> 10m x 10m gallery). */
  atriumHalf: number;
  /** Half-length of the gallery along Z (15.5 m). */
  atriumHalfZ: number;
  /** Z planes of the South (+3.5) and North (-3.5) square doorframe rings. */
  zSouth: number;
  zNorth: number;
  /** Square doorway width & height (3.12 m). */
  doorSize: number;
}

export const DEFAULT_QUARTER_TURN_CONFIG: QuarterTurnConfig = {
  atriumHalf: 5.0,
  atriumHalfZ: 15.5,
  zSouth: 3.5,
  zNorth: -3.5,
  doorSize: 3.12,
};

/** Exact 90° roll around Z: sgn = +1 gives (x, y) -> (-y, +x); sgn = -1 gives (+y, -x). */
export function rollZ90(v: Vec3, sgn: 1 | -1): Vec3 {
  return sgn > 0 ? [-v[1], v[0], v[2]] : [v[1], -v[0], v[2]];
}

export function rollFrameZ90(f: Frame3, sgn: 1 | -1): Frame3 {
  return orthonormalizeFrame({
    right: rollZ90(f.right, sgn),
    up: rollZ90(f.up, sgn),
    back: rollZ90(f.back, sgn),
  });
}

/** Determine which of the 4 walkable walls (0=Floor, 1=East, 2=Ceiling, 3=West) matches a walker's `up` vector. */
export function wallSideFromUp(up: Vec3): 0 | 1 | 2 | 3 {
  if (Math.abs(up[1]) >= Math.abs(up[0])) {
    return up[1] >= 0 ? 0 : 2;
  }
  return up[0] <= 0 ? 1 : 3;
}

/** Canonical unit inward normal (`up`) for wall side k in {0, 1, 2, 3}. */
export function wallUpVec(side: 0 | 1 | 2 | 3): Vec3 {
  if (side === 0) return [0, 1, 0];
  if (side === 1) return [-1, 0, 0];
  if (side === 2) return [0, -1, 0];
  return [1, 0, 0];
}

/** Check if 2D point (x, y) lies inside one of the 4 wall-mounted square doorways (returns side 0..3 or -1). */
export function hitQuarterTurnAperture(x: number, y: number, cfg: QuarterTurnConfig): -1 | 0 | 1 | 2 | 3 {
  const H = cfg.atriumHalf;
  const hw = 0.5 * cfg.doorSize;
  const ds = cfg.doorSize;
  if (Math.abs(x) < hw && y > -H + 0.01 && y < -H + ds) return 0; // Floor doorway
  if (Math.abs(y) < hw && x < H - 0.01 && x > H - ds) return 1;   // East-wall doorway
  if (Math.abs(x) < hw && y < H - 0.01 && y > H - ds) return 2;   // Ceiling doorway
  if (Math.abs(y) < hw && x > -H + 0.01 && x < -H + ds) return 3; // West-wall doorway
  return -1;
}

/** Clamp a walker position to stay cleanly inside the square atrium (and grounded to their active wall). */
export function clampQuarterTurnPos(
  pos: Vec3,
  up: Vec3,
  cfg: QuarterTurnConfig,
  grounded: boolean,
  eyeHeight: number,
): Vec3 {
  const H = cfg.atriumHalf;
  const margin = 0.42;
  const side = wallSideFromUp(up);
  const p: Vec3 = [
    Math.max(-H + margin, Math.min(H - margin, pos[0])),
    Math.max(-H + margin, Math.min(H - margin, pos[1])),
    Math.max(-cfg.atriumHalfZ + margin, Math.min(cfg.atriumHalfZ - margin, pos[2])),
  ];
  if (grounded) {
    if (side === 0) p[1] = -H + eyeHeight;
    else if (side === 1) p[0] = H - eyeHeight;
    else if (side === 2) p[1] = H - eyeHeight;
    else p[0] = -H + eyeHeight;
  }
  return p;
}

export function resolveQuarterTurnTransition(
  cfg: QuarterTurnConfig,
  p0: Vec3,
  p1: Vec3,
  frame: Frame3,
  grounded: boolean,
  eyeHeight: number,
): { pos: Vec3; frame: Frame3; crossed: boolean; wallSide: 0 | 1 | 2 | 3 } {
  const tryPlane = (zSrc: number, zDst: number, sgn: 1 | -1) => {
    const dz0 = p0[2] - zSrc;
    const dz1 = p1[2] - zSrc;
    if (!((dz0 <= 0 && dz1 > 0) || (dz0 >= 0 && dz1 < 0))) return null;
    const dz = dz1 - dz0;
    if (Math.abs(dz) < 1e-9) return null;
    const t = -dz0 / dz;
    if (t < 0 || t > 1) return null;
    const hx = p0[0] + (p1[0] - p0[0]) * t;
    const hy = p0[1] + (p1[1] - p0[1]) * t;
    const side = hitQuarterTurnAperture(hx, hy, cfg);
    if (side >= 0) {
      const remZ = p1[2] - zSrc;
      const eps = remZ >= 0 ? Math.max(remZ, 0.03) : Math.min(remZ, -0.03);
      const rolled = rollZ90([p1[0], p1[1], zDst + eps], sgn);
      const nextFrame = rollFrameZ90(frame, sgn);
      const nextSide = wallSideFromUp(nextFrame.up);
      return {
        pos: clampQuarterTurnPos(rolled, nextFrame.up, cfg, grounded, eyeHeight),
        frame: grounded
          ? orthonormalizeFrame({ right: nextFrame.right, up: wallUpVec(nextSide), back: nextFrame.back })
          : nextFrame,
        crossed: true,
        wallSide: nextSide,
      };
    }
    return null;
  };

  // Crossing South ring (z = +3.5) -> North ring (z = -3.5) rolls +90° (Floor -> East -> Ceiling -> West)
  const hitS = tryPlane(cfg.zSouth, cfg.zNorth, 1);
  if (hitS) return hitS;
  // Crossing North ring (z = -3.5) -> South ring (z = +3.5) rolls -90° (exact inverse!)
  const hitN = tryPlane(cfg.zNorth, cfg.zSouth, -1);
  if (hitN) return hitN;

  const side = wallSideFromUp(frame.up);
  return {
    pos: clampQuarterTurnPos(p1, frame.up, cfg, grounded, eyeHeight),
    frame: grounded
      ? orthonormalizeFrame({ right: frame.right, up: wallUpVec(side), back: frame.back })
      : frame,
    crossed: false,
    wallSide: side,
  };
}
