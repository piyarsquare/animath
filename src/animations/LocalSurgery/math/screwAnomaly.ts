/**
 * Screw Dislocation (Flat Stairless Multi-Story Cloister) in strictly flat R^3:
 *
 *   Defect line: vertical axis (x = 0, z = 0) surrounded by a fluted marble
 *   column (coreRadius = 0.58 m) and an open circular light-well (wellRadius = 2.30 m).
 *
 *   Metric: strictly flat Euclidean R^3 everywhere outside the defect core
 *   (K = 0, zero lensing distortion!). The North radial half-plane
 *   (x = 0, z < -coreRadius) is glued isometrically with a pure vertical
 *   Burgers-vector translation:
 *     crossing East -> West (x: + -> -, z < 0):  y -> y + H  (climb 1 story!)
 *     crossing West -> East (x: - -> +, z < 0):  y -> y - H  (descend 1 story!)
 *
 *   Because the horizontal gallery floors sit periodically at y = k * H (k in Z),
 *   Level k on the East matches Level (k + 1) on the West with ZERO step and ZERO
 *   slope: walking a flat counter-clockwise circle around the central well brings
 *   you back to the exact same (x, z) one whole story higher, looking straight down
 *   over the marble balustrade onto any marker you dropped on Level 0!
 */

import type { Vec3 } from './types';

export interface ScrewConfig {
  /** Central fluted marble column radius (0.58 m). */
  coreRadius: number;
  /** Open circular atrium light-well inner railing radius (2.30 m). */
  wellRadius: number;
  /** Outer colonnade ring radius (12.2 m). */
  outerRadius: number;
  /** Vertical Burgers-vector story height H in [2.8, 4.8] m (default 3.80 m). */
  burgersH: number;
}

export const DEFAULT_SCREW_CONFIG: ScrewConfig = {
  coreRadius: 0.58,
  wellRadius: 2.30,
  outerRadius: 12.2,
  burgersH: 3.80,
};

/** Integer story index corresponding to an eye position y (Level 0 = ground floor y ~ 1.56 m). */
export function screwStoryIndex(eyeY: number, eyeHeight: number, burgersH: number): number {
  return Math.round((eyeY - eyeHeight) / burgersH);
}

/**
 * Resolve a walker step p0 -> p1 in the Screw Dislocation gallery:
 *  - Keeps walker cleanly on the horizontal gallery ring r in [wellRadius + 0.42, outerRadius - 0.55]
 *    (when grounded) or outside the central column core when flying.
 *  - Crossing the invisible North half-plane (x = 0, z < 0) applies exact vertical translation ±H!
 */
export function resolveScrewTransition(
  cfg: ScrewConfig,
  p0: Vec3,
  p1: Vec3,
  grounded: boolean,
  eyeHeight: number,
): { pos: Vec3; crossed: boolean; deltaStory: number } {
  const pos: Vec3 = [...p1];

  // Keep walker on gallery floor level when grounded
  if (grounded) {
    const curStory = screwStoryIndex(p0[1], eyeHeight, cfg.burgersH);
    pos[1] = curStory * cfg.burgersH + eyeHeight;
  }

  // Clamp radial ring: stay outside the open light-well balustrade (when grounded) or column core (when flying)
  const r = Math.hypot(pos[0], pos[2]);
  const minR = grounded ? cfg.wellRadius + 0.42 : cfg.coreRadius + 0.35;
  const maxR = cfg.outerRadius - 0.55;
  if (r < minR && r > 1e-6) {
    pos[0] = (pos[0] / r) * minR;
    pos[2] = (pos[2] / r) * minR;
  } else if (r > maxR && r > 1e-6) {
    pos[0] = (pos[0] / r) * maxR;
    pos[2] = (pos[2] / r) * maxR;
  }

  // Check segment crossing of North half-plane: x crosses 0 while z < 0
  if ((p0[0] <= 0 && pos[0] > 0) || (p0[0] >= 0 && pos[0] < 0)) {
    const dx = pos[0] - p0[0];
    if (Math.abs(dx) > 1e-9) {
      const t = -p0[0] / dx;
      if (t >= 0 && t <= 1) {
        const zCross = p0[2] + (pos[2] - p0[2]) * t;
        if (zCross < 0) {
          // East (+x) -> West (-x) climbs +H (+1 story); West (-x) -> East (+x) descends -H (-1 story)!
          const deltaStory = dx < 0 ? 1 : -1;
          pos[1] += deltaStory * cfg.burgersH;
          return { pos, crossed: true, deltaStory };
        }
      }
    }
  }

  return { pos, crossed: false, deltaStory: 0 };
}
