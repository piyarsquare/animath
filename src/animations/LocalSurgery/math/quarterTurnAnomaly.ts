/**
 * Open-Air Escher "Relativity" Courtyard (Quarter-Turn 90° Roll, Order-4) in flat R^3:
 *
 *   A monumental 16.8 m × 16.8 m × 32.0 m sunlit 4-deck Escher courtyard running along Z:
 *     x in [-8.4, +8.4], y in [-8.4, +8.4], z in [-16.0, +16.0]
 *
 *   All four faces are wide, fully walkable sunlit plazas with zero invisible cage walls:
 *     - Side 0 (y = -8.4, Floor):   Terracotta & Cream Travertine (up = ( 0, +1, 0))
 *     - Side 1 (x = +8.4, East):    Cobalt Blue & Gold            (up = (-1,  0, 0))
 *     - Side 2 (y = +8.4, Ceiling): Emerald Jade & Silver         (up = ( 0, -1, 0))
 *     - Side 3 (x = -8.4, West):    Warm Ochre & Bronze           (up = (+1,  0, 0))
 *
 *   Every deck carries SIX freestanding 3.12 m × 3.12 m bronze 90° portal archways forming
 *   TWO orthogonal endless Order-4 loops with zero dead ends:
 *     1) Main Center Pair (S at z = +3.6 <-> N at z = -3.6):
 *        Walking North through S rolls +90° (Side k -> Side (k+1) mod 4) emerging from N.
 *        Walking South through N rolls -90° (Side k -> Side (k-1) mod 4) emerging from S.
 *     2) Outer Loop Pair (N2 at z = -11.4 <-> S2 at z = +11.4):
 *        Keep walking straight North past N into N2 -> rolls +90° again, emerging from S2
 *        heading North toward S! Holding W loops smoothly through all 4 gravity decks forever.
 *     3) Lateral Corner-Turn Pair (E at u = +3.9, z = 0 <-> W at u = -3.9, z = 0):
 *        Turn East (+u) on any deck and step through E -> rolls +90° onto the adjacent
 *        vertical wall emerging at W (u = -3.9) with 12.3 m of open plaza straight ahead!
 *        Walking West (-u) through W is the exact -90° inverse.
 *
 *   All portals are rigid, flat Euclidean isometries (det = +1, zero curved-metric warp,
 *   zero forced horizon roll) so traversal stays completely comfortable and nausea-free.
 */

import { orthonormalizeFrame, type Frame3, type Vec3 } from './types';

export interface QuarterTurnConfig {
  /** Half-width of the square Escher courtyard cross-section (8.4 m -> 16.8 m × 16.8 m). */
  atriumHalf: number;
  /** Half-length of the courtyard along Z (16.0 m -> 32.0 m long). */
  atriumHalfZ: number;
  /** Z planes of the inner South (+3.6) and inner North (-3.6) central portals. */
  zSouth: number;
  zNorth: number;
  /** Z planes of the outer South (+11.4) and outer North (-11.4) forward-loop portals. */
  zOuterSouth: number;
  zOuterNorth: number;
  /** Lateral offset (±3.9 m from center at z = 0) of the East/West 90° corner-turn portals. */
  lateralU: number;
  /** Square bronze doorway width & height (3.12 m). */
  doorSize: number;
}

export const DEFAULT_QUARTER_TURN_CONFIG: QuarterTurnConfig = {
  atriumHalf: 8.4,
  atriumHalfZ: 16.0,
  zSouth: 3.6,
  zNorth: -3.6,
  zOuterSouth: 11.4,
  zOuterNorth: -11.4,
  lateralU: 3.9,
  doorSize: 3.12,
};

/** Exact 90° roll around Z: sgn = +1 gives (x, y) -> (-y, +x); sgn = -1 gives (+y, -x). */
export function rollZ90(v: Vec3, sgn: 1 | -1): Vec3 {
  return sgn > 0 ? [-v[1], v[0], v[2]] : [v[1], -v[0], v[2]];
}

/** Rotate a 3D point/vector by side * 90° around Z (maps Side 0 canonical coords to Side `side`). */
export function rotateZQuarterSteps(v: Vec3, steps: number): Vec3 {
  const k = ((steps % 4) + 4) % 4;
  if (k === 0) return [v[0], v[1], v[2]];
  if (k === 1) return [-v[1], v[0], v[2]];
  if (k === 2) return [-v[0], -v[1], v[2]];
  return [v[1], -v[0], v[2]];
}

export function rollFrameZ90(f: Frame3, sgn: 1 | -1): Frame3 {
  return orthonormalizeFrame({
    right: rollZ90(f.right, sgn),
    up: rollZ90(f.up, sgn),
    back: rollZ90(f.back, sgn),
  });
}

/** Determine which of the 4 walkable decks (0=Floor, 1=East, 2=Ceiling, 3=West) matches `up`. */
export function wallSideFromUp(up: Vec3): 0 | 1 | 2 | 3 {
  if (Math.abs(up[1]) >= Math.abs(up[0])) {
    return up[1] >= 0 ? 0 : 2;
  }
  return up[0] <= 0 ? 1 : 3;
}

/** Canonical unit inward normal (`up`) for deck side k in {0, 1, 2, 3}. */
export function wallUpVec(side: 0 | 1 | 2 | 3): Vec3 {
  if (side === 0) return [0, 1, 0];
  if (side === 1) return [-1, 0, 0];
  if (side === 2) return [0, -1, 0];
  return [1, 0, 0];
}

/** Canonical local +u (East / Right when facing North -Z) unit vector on deck side k. */
export function wallRightVec(side: 0 | 1 | 2 | 3): Vec3 {
  return rotateZQuarterSteps([1, 0, 0], side);
}

/**
 * Compute world center and plane normal for a Lateral Corner-Turn doorway
 * (`tag = 'E'` at local u = +lateralU, or `tag = 'W'` at local u = -lateralU, z = 0)
 * on deck `side`.
 */
export function lateralPortalCenterAndNormal(
  cfg: QuarterTurnConfig,
  side: 0 | 1 | 2 | 3,
  tag: 'E' | 'W',
): { center: Vec3; normal: Vec3 } {
  const H = cfg.atriumHalf;
  const uSign = tag === 'E' ? 1 : -1;
  // On Side 0: center = (uSign * lateralU, -H + doorSize/2, 0), normal = (+1, 0, 0)
  const c0: Vec3 = [uSign * cfg.lateralU, -H + cfg.doorSize * 0.5, 0];
  const n0: Vec3 = [1, 0, 0];
  return {
    center: rotateZQuarterSteps(c0, side),
    normal: rotateZQuarterSteps(n0, side),
  };
}

/**
 * Exact rigid Euclidean isometry for crossing a lateral portal:
 *   - Crossing E on `side` -> emerges at W on `(side + 1) % 4` with R_z(+90°).
 *   - Crossing W on `side` -> emerges at E on `(side + 3) % 4` with R_z(-90°).
 */
export function mapLateralPortalPoint(
  cfg: QuarterTurnConfig,
  p: Vec3,
  srcSide: 0 | 1 | 2 | 3,
  srcTag: 'E' | 'W',
): Vec3 {
  const sgn: 1 | -1 = srcTag === 'E' ? 1 : -1;
  const dstSide = ((srcSide + (sgn > 0 ? 1 : 3)) % 4) as 0 | 1 | 2 | 3;
  const dstTag: 'E' | 'W' = srcTag === 'E' ? 'W' : 'E';
  const cSrc = lateralPortalCenterAndNormal(cfg, srcSide, srcTag).center;
  const cDst = lateralPortalCenterAndNormal(cfg, dstSide, dstTag).center;
  const rel: Vec3 = [p[0] - cSrc[0], p[1] - cSrc[1], p[2] - cSrc[2]];
  const rot = rollZ90(rel, sgn);
  return [cDst[0] + rot[0], cDst[1] + rot[1], cDst[2] + rot[2]];
}

/** Check if 2D point (x, y) lies inside one of the 4 Z-plane square doorways (returns side 0..3 or -1). */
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

/** Clamp a walker position cleanly to the full walkable 16.8 m × 32 m courtyard decks. */
export function clampQuarterTurnPos(
  pos: Vec3,
  up: Vec3,
  cfg: QuarterTurnConfig,
  grounded: boolean,
  eyeHeight: number,
): Vec3 {
  const H = cfg.atriumHalf;
  const margin = 0.45;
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
  const tryZPlane = (zSrc: number, zDst: number, sgn: 1 | -1) => {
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

  // 1. Inner Z pair: South (+3.6) -> North (-3.6) rolls +90°; North (-3.6) -> South (+3.6) rolls -90°
  const hitS = tryZPlane(cfg.zSouth, cfg.zNorth, 1);
  if (hitS) return hitS;
  const hitN = tryZPlane(cfg.zNorth, cfg.zSouth, -1);
  if (hitN) return hitN;

  // 2. Outer Z loop pair: North2 (-11.4) -> South2 (+11.4) rolls +90°; South2 (+11.4) -> North2 (-11.4) rolls -90°
  const hitN2 = tryZPlane(cfg.zOuterNorth, cfg.zOuterSouth, 1);
  if (hitN2) return hitN2;
  const hitS2 = tryZPlane(cfg.zOuterSouth, cfg.zOuterNorth, -1);
  if (hitS2) return hitS2;

  // 3. Lateral East/West corner-turn portals on the walker's current deck (at local u = ±lateralU, z = 0)
  const curSide = wallSideFromUp(frame.up);
  const hw = 0.5 * cfg.doorSize;
  const ds = cfg.doorSize;
  const H = cfg.atriumHalf;

  for (const tag of ['E', 'W'] as const) {
    const { center, normal } = lateralPortalCenterAndNormal(cfg, curSide, tag);
    const s0 = (p0[0] - center[0]) * normal[0] + (p0[1] - center[1]) * normal[1];
    const s1 = (p1[0] - center[0]) * normal[0] + (p1[1] - center[1]) * normal[1];
    if (!((s0 <= 0 && s1 > 0) || (s0 >= 0 && s1 < 0))) continue;
    const denom = s1 - s0;
    if (Math.abs(denom) < 1e-9) continue;
    const t = -s0 / denom;
    if (t < 0 || t > 1) continue;
    const hx = p0[0] + (p1[0] - p0[0]) * t;
    const hy = p0[1] + (p1[1] - p0[1]) * t;
    const hz = p0[2] + (p1[2] - p0[2]) * t;
    // Check aperture bounds in local deck coordinates (|z| < hw and height above deck in (0, ds))
    const upV = wallUpVec(curSide);
    const heightAboveDeck = (hx * upV[0] + hy * upV[1]) + H;
    if (Math.abs(hz) < hw && heightAboveDeck > 0.01 && heightAboveDeck < ds) {
      const sgn: 1 | -1 = tag === 'E' ? 1 : -1;
      const epsN = s1 >= 0 ? Math.max(s1, 0.03) : Math.min(s1, -0.03);
      const nudged: Vec3 = [
        p1[0] + (epsN - s1) * normal[0],
        p1[1] + (epsN - s1) * normal[1],
        p1[2],
      ];
      const mapped = mapLateralPortalPoint(cfg, nudged, curSide, tag);
      const nextFrame = rollFrameZ90(frame, sgn);
      const nextSide = wallSideFromUp(nextFrame.up);
      return {
        pos: clampQuarterTurnPos(mapped, nextFrame.up, cfg, grounded, eyeHeight),
        frame: grounded
          ? orthonormalizeFrame({ right: nextFrame.right, up: wallUpVec(nextSide), back: nextFrame.back })
          : nextFrame,
        crossed: true,
        wallSide: nextSide,
      };
    }
  }

  return {
    pos: clampQuarterTurnPos(p1, frame.up, cfg, grounded, eyeHeight),
    frame: grounded
      ? orthonormalizeFrame({ right: frame.right, up: wallUpVec(curSide), back: frame.back })
      : frame,
    crossed: false,
    wallSide: curSide,
  };
}
