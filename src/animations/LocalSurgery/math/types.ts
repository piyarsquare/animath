/**
 * Pure-TypeScript spatial types and lightweight linear algebra for
 * localized spatial anomalies embedded in flat R^3.
 *
 * Design principle: every anomaly has strictly compact support inside one or
 * more disjoint exterior bounding spheres in R^3. Outside those spheres the
 * metric is identically flat Euclidean R^3, so independent anomalies compose
 * cleanly without interfering with exterior geometry.
 */

export type Vec3 = [number, number, number];

/**
 * Orthonormal 3x3 frame stored as three unit column vectors:
 *   right   — walker's local +X
 *   up      — walker's local +Y
 *   back    — walker's local +Z (forward is -back, matching Three.js/OpenGL)
 *
 * Handedness is NOT stored as an ad-hoc flag that could drift out of sync:
 * it is literally `frameDeterminant(frame)` in {+1, -1}, preserved by smooth
 * Levi-Civita parallel transport and flipped only by an orientation-reversing
 * chart transition.
 */
export interface Frame3 {
  right: Vec3;
  up: Vec3;
  back: Vec3;
}

/** An anomaly's exterior spherical mouth in flat R^3. */
export interface AnomalyMouth {
  id: string;
  center: Vec3;
  radius: number;
}

/** Interior chart coordinates for a wormhole-throat anomaly. */
export interface ThroatCoords {
  kind: 'throat';
  anomalyId: string;
  /** Proper radial coordinate along the throat, in [-halfLength, +halfLength]. */
  ell: number;
  /** Unit vector on S^2 (pole-free chart coordinate). */
  u: Vec3;
}

/** A walker's tangent vector decomposed into local throat components (vEll along d/dell, vPerp in T_u S^2). */
export interface ThroatTangent {
  vEll: number;
  vPerp: Vec3;
}

/** Full orthonormal frame in throat coordinates (each basis vector decomposed into (wEll, wPerp)). */
export interface ThroatFrame {
  right: ThroatTangent;
  up: ThroatTangent;
  back: ThroatTangent;
}

export type SpatialChart =
  | { kind: 'exterior'; pos: Vec3; frame: Frame3 }
  | { kind: 'throat'; anomalyId: string; ell: number; u: Vec3; frame: ThroatFrame };

/** Result of advancing a geodesic step inside an anomaly's interior chart. */
export interface AnomalyStepResult {
  chart: SpatialChart;
  /** True if the walker crossed from one mouth to the opposite mouth during this step. */
  crossedThrough: boolean;
  /** Mouth id exited from if the walker left the interior chart into exterior R^3. */
  exitedMouthId: string | null;
}

/**
 * Extensible contract for any compactly supported localized anomaly in flat R^3.
 *
 * Adding a new anomaly (e.g., an RP^3 antipodal chamber, a bigger-inside metric
 * bubble, a smoothed cone defect, or a branched ring) means implementing this
 * interface and registering an instance in the world's anomaly list.
 */
export interface LocalizedAnomaly {
  readonly id: string;
  readonly label: string;
  /** Exterior bounding spheres outside which this anomaly's metric is strictly flat R^3. */
  mouths(): AnomalyMouth[];
  /** Check whether a flat-R^3 point lies strictly inside one of this anomaly's mouths. */
  hitMouth(pos: Vec3): AnomalyMouth | null;
  /** Convert an exterior point + orthonormal frame at a mouth boundary into interior chart coordinates. */
  enter(mouthId: string, pos: Vec3, frame: Frame3): SpatialChart;
  /** Convert an interior state back to exterior flat R^3 coordinates (for visualization/markers if near boundary). */
  toExteriorPreview(chart: SpatialChart): { pos: Vec3; frame: Frame3 } | null;
  /**
   * Advance the walker along a geodesic of this anomaly's intrinsic metric by
   * proper distance `ds` in the unit direction given by local frame coefficients
   * `(dirRight, dirUp, dirBack)`, parallel-transporting the full frame via the
   * Levi-Civita connection.
   */
  stepGeodesic(
    chart: SpatialChart,
    localDir: Vec3,
    ds: number,
    constrainEquator: boolean,
  ): AnomalyStepResult;
  /** Proper length through the anomaly between its mouths. */
  properLength(): number;
  /** Minimum cross-sectional circumference inside the anomaly (metric constriction metric). */
  minCircumference(): number;
  /** Exterior mouth circumference 2*pi*R_out. */
  mouthCircumference(): number;
  /** Whether a single pass through the anomaly reverses 3D orientation (det = -1). */
  reversesOrientation(): boolean;
}

/** A persistent chiral marker dropped by the inhabitant in the flat exterior courtyard. */
export interface PlacedMarker {
  id: number;
  /** Position in exterior flat R^3 (on the ground/wall plane where placed). */
  pos: Vec3;
  /** Forward unit direction tangent to the placement plane. */
  fwd: Vec3;
  /** Right unit direction tangent to the placement plane (encodes marker handedness!). */
  right: Vec3;
  /** Outward surface normal where marker stands ([0,1,0] normally; wall normal in Quarter-Turn!). */
  up: Vec3;
  /** Handedness det([right, up, -fwd]) at the moment the marker was placed. */
  handedness: 1 | -1;
  /** Sheet index (0, 1, or 2) for multi-sheet branched-cover worlds. */
  sheet: 0 | 1 | 2;
  /** Physical scale multiplier when placed (1.0 normally; 0.125..4.0 in Scale-Shift Portal!). */
  scale: number;
}

/** Recorded sample for the optional diagnostic view (kept separate from subjective HUD). */
export interface TrailPoint {
  chartKind: 'exterior' | 'throat';
  /** Exterior R^3 position (when in exterior) or interpolated schematic position (when in throat). */
  pos: Vec3;
  /** Throat coordinate ell when inside a throat, null in exterior. */
  ell: number | null;
  handedness: 1 | -1;
  /** Sheet index (0, 1, or 2), inversion, story level, similarity scale, and atrium wall side. */
  sheet: 0 | 1 | 2;
  inverted: boolean;
  story: number;
  scale: number;
  wallSide: 0 | 1 | 2 | 3;
}

// ── Lightweight Vec3 & Frame3 helpers (zero allocation hot paths where needed) ──

export function v3(x: number, y: number, z: number): Vec3 {
  return [x, y, z];
}

export function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function scale3(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

export function addScaled3(a: Vec3, b: Vec3, s: number): Vec3 {
  return [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
}

export function dot3(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross3(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function len3(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

export function norm3(a: Vec3): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]);
  if (l < 1e-12) return [0, 0, 1];
  return [a[0] / l, a[1] / l, a[2] / l];
}

export function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** Signed volume det([right, up, back]) in {+1, -1} for an orthonormal frame. */
export function frameDeterminant(f: Frame3): number {
  return dot3(f.right, cross3(f.up, f.back));
}

export function frameHandedness(f: Frame3): 1 | -1 {
  return frameDeterminant(f) >= 0 ? 1 : -1;
}

/** Standard right-handed identity frame (right = +X, up = +Y, back = +Z, facing -Z). */
export function identityFrame(): Frame3 {
  return { right: [1, 0, 0], up: [0, 1, 0], back: [0, 0, 1] };
}

/**
 * Gram-Schmidt re-orthonormalization that STRICTLY PRESERVES handedness (det = ±1).
 * Keeps `up` vertical-preferred when possible, or preserves `back` and `up` and
 * fixes the sign of `right` to match the original determinant.
 */
export function orthonormalizeFrame(f: Frame3): Frame3 {
  const sgn = frameDeterminant(f) >= 0 ? 1 : -1;
  const up = norm3(f.up);
  // Orthogonalize back against up
  const bRaw = addScaled3(f.back, up, -dot3(f.back, up));
  const back = norm3(bRaw);
  // Compute right = sgn * (up x back) so det([right, up, back]) == sgn
  const rCross = cross3(up, back);
  const right = scale3(norm3(rCross), sgn);
  return { right, up, back };
}

/**
 * Rotate a frame by local yaw (around its own `up` axis).
 * Positive yaw turns the walker's nose to the walker's intrinsic left
 * (matching Three.js right-handed rotation when det = +1, and automatically
 * mirroring left/right in exterior coordinates when det = -1 so turning left
 * always turns toward your own left hand!).
 */
export function rotateFrameYaw(f: Frame3, dYaw: number): Frame3 {
  const c = Math.cos(dYaw);
  const s = Math.sin(dYaw);
  // Local rotation in the (right, back) plane:
  // forward = -back. Turning toward -right moves forward toward -right:
  //   newForward = c*(-back) + s*(-right)  => newBack = c*back + s*right
  //   newRight   = c*right - s*back
  const right: Vec3 = [
    c * f.right[0] - s * f.back[0],
    c * f.right[1] - s * f.back[1],
    c * f.right[2] - s * f.back[2],
  ];
  const back: Vec3 = [
    s * f.right[0] + c * f.back[0],
    s * f.right[1] + c * f.back[1],
    s * f.right[2] + c * f.back[2],
  ];
  return orthonormalizeFrame({ right, up: f.up, back });
}

/** Combine local frame components (lr, lu, lb) into a world vector. */
export function combineFrameVec(f: Frame3, local: Vec3): Vec3 {
  return [
    f.right[0] * local[0] + f.up[0] * local[1] + f.back[0] * local[2],
    f.right[1] * local[0] + f.up[1] * local[1] + f.back[1] * local[2],
    f.right[2] * local[0] + f.up[2] * local[1] + f.back[2] * local[2],
  ];
}
