/**
 * Freestanding Flat Bronze Doorframe Surgeries (Visser Thin-Shell Handles, Zero Lensing):
 *
 * Powers two mathematically distinct flat-doorway surgeries in the sunlit courtyard:
 *
 *   1. 'scale-portal' — Scale-Shift Similarity Surgery (Sim(3) holonomy):
 *        Two freestanding rectangular bronze doorways in flat R^3:
 *          Portal A (South, z = +4.0): full-size opening (halfW = 1.65 m, height = 3.30 m)
 *          Portal B (North, z = -4.0): scaled opening   (halfW / lambda, height / lambda)
 *        Glued isometrically up to similarity factor lambda in [1.5, 3.0] (default 2.0x):
 *          A -> B divides (x, y, walkerScale) by lambda (you SHRINK to half-size!)
 *          B -> A multiplies (x, y, walkerScale) by lambda (you GROW to double-size!)
 *        Every pixel looking through Portal A sees the North courtyard at half eye height
 *        (making landmarks loom 2x taller with ZERO lensing distortion!), and every dropped
 *        F-marker preserves the walker's scale at the moment it was placed!
 *
 *   2. 'flat-mirror' — Zero-Lensing Freestanding Mirror Doorway (R^3 # (S^2 x~ S^1) thin-shell):
 *        Two equal-sized freestanding bronze doorframes (halfW = 1.55 m, height = 3.15 m)
 *        at z = +3.6 and z = -3.6 with all curvature pushed onto the thin bronze frame edges.
 *        Crossing A <-> B reflects horizontally (x -> -x, frame.right -> -frame.right in
 *        non-orientable mode; det = -1) with ZERO optical lensing distortion!
 */

import { orthonormalizeFrame, type Frame3, type Vec3 } from './types';
import type { WormholeGluing } from './wormholeAnomaly';

export interface ScalePortalConfig {
  zA: number;
  zB: number;
  halfWA: number;
  heightA: number;
  /** Similarity scaling ratio lambda = size(A) / size(B), in [1.5, 3.0] (default 2.0). */
  scaleFactor: number;
}

export interface FlatMirrorConfig {
  zA: number;
  zB: number;
  halfW: number;
  height: number;
  gluing: WormholeGluing;
}

export const DEFAULT_SCALE_PORTAL_CONFIG: ScalePortalConfig = {
  zA: 4.0,
  zB: -4.0,
  halfWA: 1.65,
  heightA: 3.30,
  scaleFactor: 2.0,
};

export const DEFAULT_FLAT_MIRROR_CONFIG: FlatMirrorConfig = {
  zA: 3.6,
  zB: -3.6,
  halfW: 1.55,
  height: 3.15,
  gluing: 'non-orientable',
};

export const MIN_WALKER_SCALE = 0.125;
export const MAX_WALKER_SCALE = 4.0;

/**
 * Analytic ray hit on a rectangular doorway aperture at z = zPlane,
 * x in [-halfW, +halfW], y in [0, height]. Returns hit distance t > 1e-4 or Infinity.
 */
export function rayHitRectPortal(
  ro: Vec3,
  rd: Vec3,
  zPlane: number,
  halfW: number,
  height: number,
): number {
  if (Math.abs(rd[2]) < 1e-8) return Infinity;
  const t = (zPlane - ro[2]) / rd[2];
  if (t <= 1e-4) return Infinity;
  const hx = ro[0] + rd[0] * t;
  const hy = ro[1] + rd[1] * t;
  return Math.abs(hx) < halfW && hy > 0.001 && hy < height ? t : Infinity;
}

/**
 * Resolve walker crossing through either the Large South doorway (A) or Small North doorway (B)
 * of the Scale-Shift Similarity Portal.
 */
export function resolveScalePortalTransition(
  cfg: ScalePortalConfig,
  p0: Vec3,
  p1: Vec3,
  walkerScale: number,
): { pos: Vec3; walkerScale: number; crossed: boolean } {
  const lam = Math.max(1.25, Math.min(3.5, cfg.scaleFactor));
  const halfWB = cfg.halfWA / lam;
  const heightB = cfg.heightA / lam;

  const tryDoor = (
    zSrc: number,
    zDst: number,
    halfWSrc: number,
    heightSrc: number,
    mult: number,
  ): { pos: Vec3; walkerScale: number; crossed: boolean } | null => {
    const dz0 = p0[2] - zSrc;
    const dz1 = p1[2] - zSrc;
    if (!((dz0 <= 0 && dz1 > 0) || (dz0 >= 0 && dz1 < 0))) return null;
    const dz = dz1 - dz0;
    if (Math.abs(dz) < 1e-9) return null;
    const t = -dz0 / dz;
    if (t < 0 || t > 1) return null;
    const hx = p0[0] + (p1[0] - p0[0]) * t;
    const hy = p0[1] + (p1[1] - p0[1]) * t;

    // Solid bronze doorframe pillars (narrow strip outside the aperture)
    const frameThick = 0.22 * (halfWSrc / cfg.halfWA);
    const inFrameBandX = Math.abs(hx) >= halfWSrc - 0.10 && Math.abs(hx) <= halfWSrc + frameThick + 0.14;
    if (inFrameBandX && hy < heightSrc + frameThick + 0.14) {
      return { pos: [...p0], walkerScale, crossed: false };
    }
    if (Math.abs(hx) < halfWSrc - 0.10 && hy > 0.02 && hy < heightSrc) {
      const nextScale = Math.max(MIN_WALKER_SCALE, Math.min(MAX_WALKER_SCALE, walkerScale * mult));
      const actualMult = nextScale / walkerScale;
      const remZ = (p1[2] - zSrc) * actualMult;
      const outX = p1[0] * actualMult;
      const outY = Math.max(0.16, p1[1] * actualMult);
      // Push a hair clear of zDst so next frame doesn't double-trigger
      const eps = remZ >= 0 ? Math.max(remZ, 0.02) : Math.min(remZ, -0.02);
      return {
        pos: [outX, outY, zDst + eps],
        walkerScale: nextScale,
        crossed: true,
      };
    }
    return null;
  };

  // Crossing A -> B shrinks by 1/lam; crossing B -> A grows by lam
  const hitA = tryDoor(cfg.zA, cfg.zB, cfg.halfWA, cfg.heightA, 1 / lam);
  if (hitA) return hitA;
  const hitB = tryDoor(cfg.zB, cfg.zA, halfWB, heightB, lam);
  if (hitB) return hitB;

  return { pos: [...p1], walkerScale, crossed: false };
}

/**
 * Resolve walker crossing through either freestanding doorframe of the Zero-Lensing Mirror Doorway.
 * In non-orientable mode, flips x -> -x and mirrors all frame X components (det: +1 <-> -1).
 */
export function resolveFlatMirrorTransition(
  cfg: FlatMirrorConfig,
  p0: Vec3,
  p1: Vec3,
  frame: Frame3,
): { pos: Vec3; frame: Frame3; crossed: boolean } {
  const mirrorX = cfg.gluing === 'non-orientable' ? -1 : 1;

  const tryDoor = (zSrc: number, zDst: number): { pos: Vec3; frame: Frame3; crossed: boolean } | null => {
    const dz0 = p0[2] - zSrc;
    const dz1 = p1[2] - zSrc;
    if (!((dz0 <= 0 && dz1 > 0) || (dz0 >= 0 && dz1 < 0))) return null;
    const dz = dz1 - dz0;
    if (Math.abs(dz) < 1e-9) return null;
    const t = -dz0 / dz;
    if (t < 0 || t > 1) return null;
    const hx = p0[0] + (p1[0] - p0[0]) * t;
    const hy = p0[1] + (p1[1] - p0[1]) * t;

    // Bronze side pillars
    if (Math.abs(hx) >= cfg.halfW - 0.12 && Math.abs(hx) <= cfg.halfW + 0.34 && hy < cfg.height + 0.34) {
      return { pos: [...p0], frame, crossed: false };
    }
    if (Math.abs(hx) < cfg.halfW - 0.12 && hy > 0.02 && hy < cfg.height) {
      const remZ = p1[2] - zSrc;
      const eps = remZ >= 0 ? Math.max(remZ, 0.02) : Math.min(remZ, -0.02);
      const nextFrame: Frame3 = orthonormalizeFrame({
        right: [mirrorX * frame.right[0], frame.right[1], frame.right[2]],
        up: [mirrorX * frame.up[0], frame.up[1], frame.up[2]],
        back: [mirrorX * frame.back[0], frame.back[1], frame.back[2]],
      });
      return {
        pos: [mirrorX * p1[0], p1[1], zDst + eps],
        frame: nextFrame,
        crossed: true,
      };
    }
    return null;
  };

  const hitA = tryDoor(cfg.zA, cfg.zB);
  if (hitA) return hitA;
  const hitB = tryDoor(cfg.zB, cfg.zA);
  if (hitB) return hitB;

  return { pos: [...p1], frame, crossed: false };
}
