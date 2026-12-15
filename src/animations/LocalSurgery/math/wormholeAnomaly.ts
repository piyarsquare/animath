/**
 * Smooth compactly supported wormhole chamber anomaly in flat R^3:
 *   - Non-orientable (default): R^3 # (S^2 ~x S^1), gluing G = diag(-1, +1, -1)
 *     Since det(G) = +1 and radial direction flips from inward at Mouth A to
 *     outward at Mouth B, the 3D chart transition has determinant -det(G) = -1:
 *     walking once through the chamber mirror-reverses you in exterior R^3!
 *   - Orientable (comparison mode): R^3 # (S^2 x S^1), gluing G = diag(+1, +1, -1)
 *     Here det(G) = -1, so -det(G) = +1: same felt constriction, no mirror flip.
 */

import {
  buildThroatCoeffs,
  combineThroatFrameDir,
  evalThroatRadius,
  orthonormalizeThroatFrame,
  projectTangentS2,
  rk4StepGeodesicTransport,
  type ThroatProfileCoeffs,
} from './throatMetric';
import {
  addScaled3,
  dist3,
  dot3,
  norm3,
  orthonormalizeFrame,
  sub3,
  type AnomalyMouth,
  type AnomalyStepResult,
  type Frame3,
  type LocalizedAnomaly,
  type SpatialChart,
  type ThroatFrame,
  type ThroatTangent,
  type Vec3,
} from './types';

export type WormholeGluing = 'non-orientable' | 'orientable';

export interface WormholeConfig {
  id?: string;
  /** Center of Mouth A (South entrance) in exterior flat R^3. */
  mouthACenter: Vec3;
  /** Center of Mouth B (North exit) in exterior flat R^3. */
  mouthBCenter: Vec3;
  /** Exterior mouth radius R_out (must be < half the distance between mouths). */
  rOut: number;
  /** Minimum throat waist radius r_min at ell = 0. */
  rMin: number;
  /** Dimensionless throat length ratio L / (rOut - rMin), default 2.0. */
  lengthFactor: number;
  /** Gluing orientation: non-orientable (mirror) or orientable. */
  gluing: WormholeGluing;
  /** Half-aperture |u_x|, |u_y| of the interior pavilion walls (when pavilion casing is enabled). */
  corridorAperture: number;
  /** Whether the interior corridor walls constrain movement laterally. */
  pavilionWalls: boolean;
}

export const ROOM_R_OUT = 2.6;
export const NAKED_R_OUT = 1.5;

export type LensPresetId = 'window' | 'lens' | 'pinch';

export interface LensPreset {
  id: LensPresetId;
  label: string;
  /** Ratio rMin / rOut (equals the critical sine sin(alpha_crit) separating transmitted vs deflected light!). */
  waistRatio: number;
  lengthFactor: number;
  note: string;
}

export const LENS_PRESETS: Record<LensPresetId, LensPreset> = {
  window: {
    id: 'window',
    label: 'Window',
    waistRatio: 0.86,
    lengthFactor: 1.55,
    note: 'Thin curved collar: 86% of the mouth shows a clear view through, with lensing confined to a narrow rim.',
  },
  lens: {
    id: 'lens',
    label: 'Lens',
    waistRatio: 0.6,
    lengthFactor: 1.85,
    note: 'Balanced throat: inner 60% looks through to the other side; outer halo bends light from your own side around the waist.',
  },
  pinch: {
    id: 'pinch',
    label: 'Pinch',
    waistRatio: 0.18,
    lengthFactor: 2.15,
    note: 'Deep near-pinch throat: strong multi-orbit Einstein rings outside, tight physical squeeze inside.',
  },
};

export function wormholeConfigForMode(opts: {
  pavilionWalls: boolean;
  waistRatio: number;
  lengthFactor: number;
  gluing: WormholeGluing;
}): WormholeConfig {
  const rOut = opts.pavilionWalls ? ROOM_R_OUT : NAKED_R_OUT;
  const ratio = Math.max(0.08, Math.min(0.92, opts.waistRatio));
  return {
    ...DEFAULT_WORMHOLE_CONFIG,
    rOut,
    rMin: Math.max(0.08, Math.min(rOut - 0.08, rOut * ratio)),
    lengthFactor: opts.lengthFactor,
    gluing: opts.gluing,
    pavilionWalls: opts.pavilionWalls,
  };
}

export const DEFAULT_WORMHOLE_CONFIG: WormholeConfig = {
  id: 'chamber-1',
  mouthACenter: [0, 1.56, 2.85],
  mouthBCenter: [0, 1.56, -2.85],
  rOut: ROOM_R_OUT,
  rMin: 0.55,
  lengthFactor: 2.0,
  gluing: 'non-orientable',
  corridorAperture: 0.6,
  pavilionWalls: true,
};

/**
 * Diagonal gluing map G on S^2:
 *   non-orientable: diag(-1, +1, -1) -> det(G) = +1 -> 3D holonomy = -det(G) = -1
 *   orientable:     diag(+1, +1, -1) -> det(G) = -1 -> 3D holonomy = -det(G) = +1
 * Both satisfy G^T = G = G^-1, G(0,1,0) = (0,1,0) (up stays up), and
 * G(0,0,+1) = (0,0,-1) (enter South facing North -> exit North facing North).
 */
export function gluingDiag(gluing: WormholeGluing): Vec3 {
  return gluing === 'non-orientable' ? [-1, 1, -1] : [1, 1, -1];
}

export function applyGluing(g: Vec3, v: Vec3): Vec3 {
  return [g[0] * v[0], g[1] * v[1], g[2] * v[2]];
}

export class SmoothWormholeAnomaly implements LocalizedAnomaly {
  readonly id: string;
  readonly label: string;
  private cfg: WormholeConfig;
  private co: ThroatProfileCoeffs;
  private gDiag: Vec3;

  constructor(config: Partial<WormholeConfig> = {}) {
    this.cfg = { ...DEFAULT_WORMHOLE_CONFIG, ...config };
    this.id = this.cfg.id ?? 'chamber-1';
    this.label = this.cfg.gluing === 'non-orientable'
      ? 'Non-Orientable Throat Chamber'
      : 'Orientable Throat Chamber';
    this.co = buildThroatCoeffs({
      rOut: this.cfg.rOut,
      rMin: this.cfg.rMin,
      lengthFactor: this.cfg.lengthFactor,
    });
    this.gDiag = gluingDiag(this.cfg.gluing);
  }

  get config(): WormholeConfig {
    return this.cfg;
  }

  get coeffs(): ThroatProfileCoeffs {
    return this.co;
  }

  get gluingSign(): Vec3 {
    return this.gDiag;
  }

  mouths(): AnomalyMouth[] {
    return [
      { id: `${this.id}:A`, center: this.cfg.mouthACenter, radius: this.cfg.rOut },
      { id: `${this.id}:B`, center: this.cfg.mouthBCenter, radius: this.cfg.rOut },
    ];
  }

  hitMouth(pos: Vec3): AnomalyMouth | null {
    const r2 = this.cfg.rOut * this.cfg.rOut;
    const dA = sub3(pos, this.cfg.mouthACenter);
    if (dot3(dA, dA) < r2) {
      return { id: `${this.id}:A`, center: this.cfg.mouthACenter, radius: this.cfg.rOut };
    }
    const dB = sub3(pos, this.cfg.mouthBCenter);
    if (dot3(dB, dB) < r2) {
      return { id: `${this.id}:B`, center: this.cfg.mouthBCenter, radius: this.cfg.rOut };
    }
    return null;
  }

  /**
   * Convert an exterior vector V at Mouth A (unit radial u) into throat components.
   * Since r'(-L) = -1, dPsi_A(d/dell) = -u, so vEll = -V . u and vPerp = V - (V.u) u.
   */
  private exteriorVecToThroatA(u: Vec3, v: Vec3): ThroatTangent {
    const rad = dot3(v, u);
    return { vEll: -rad, vPerp: addScaled3(v, u, -rad) };
  }

  /** Inverse at Mouth A: V = -vEll * u + vPerp. */
  private throatVecToExteriorA(u: Vec3, w: ThroatTangent): Vec3 {
    return addScaled3(w.vPerp, u, -w.vEll);
  }

  /**
   * Convert an exterior vector V at Mouth B (unit radial nB = G u) into throat components.
   * Since r'(+L) = +1, dPsi_B(d/dell) = +nB and dPsi_B(vPerp) = G vPerp,
   * so vEll = +V . nB and vPerp = G^T (V - (V . nB) nB).
   */
  private exteriorVecToThroatB(nB: Vec3, v: Vec3): ThroatTangent {
    const rad = dot3(v, nB);
    const tang = addScaled3(v, nB, -rad);
    return { vEll: rad, vPerp: applyGluing(this.gDiag, tang) };
  }

  /** Inverse at Mouth B: V = +vEll * nB + G vPerp. */
  private throatVecToExteriorB(u: Vec3, w: ThroatTangent): Vec3 {
    const nB = applyGluing(this.gDiag, u);
    return addScaled3(applyGluing(this.gDiag, w.vPerp), nB, w.vEll);
  }

  enter(mouthId: string, pos: Vec3, frame: Frame3): SpatialChart {
    const L = this.co.halfLength;
    if (mouthId === `${this.id}:A`) {
      const u = norm3(sub3(pos, this.cfg.mouthACenter));
      const tf: ThroatFrame = orthonormalizeThroatFrame(u, {
        right: this.exteriorVecToThroatA(u, frame.right),
        up: this.exteriorVecToThroatA(u, frame.up),
        back: this.exteriorVecToThroatA(u, frame.back),
      });
      return { kind: 'throat', anomalyId: this.id, ell: -L + 1e-4, u, frame: tf };
    }
    const nB = norm3(sub3(pos, this.cfg.mouthBCenter));
    const u = applyGluing(this.gDiag, nB);
    const tf: ThroatFrame = orthonormalizeThroatFrame(u, {
      right: this.exteriorVecToThroatB(nB, frame.right),
      up: this.exteriorVecToThroatB(nB, frame.up),
      back: this.exteriorVecToThroatB(nB, frame.back),
    });
    return { kind: 'throat', anomalyId: this.id, ell: L - 1e-4, u, frame: tf };
  }

  exitAtMouth(mouthSide: 'A' | 'B', u: Vec3, tf: ThroatFrame, epsOut = 1e-3): { pos: Vec3; frame: Frame3 } {
    const r = this.cfg.rOut + epsOut;
    if (mouthSide === 'A') {
      const pos = addScaled3(this.cfg.mouthACenter, u, r);
      const frame = orthonormalizeFrame({
        right: this.throatVecToExteriorA(u, tf.right),
        up: this.throatVecToExteriorA(u, tf.up),
        back: this.throatVecToExteriorA(u, tf.back),
      });
      return { pos, frame };
    }
    const nB = applyGluing(this.gDiag, u);
    const pos = addScaled3(this.cfg.mouthBCenter, nB, r);
    const frame = orthonormalizeFrame({
      right: this.throatVecToExteriorB(u, tf.right),
      up: this.throatVecToExteriorB(u, tf.up),
      back: this.throatVecToExteriorB(u, tf.back),
    });
    return { pos, frame };
  }

  /**
   * Return the walker's exterior-equivalent parity (handedness) while inside the throat.
   * At Mouth A (ell = -L), exterior det = -throatFrameDet; at Mouth B (ell = +L),
   * exterior det = det(G) * throatFrameDet. Notice those agree ONLY when det(G) = -1
   * (orientable); for non-orientable (det(G) = +1), there is no global parity inside
   * the loop, so we report parity relative to the mouth the walker is closer to.
   */
  localChartParity(u: Vec3, tf: ThroatFrame, ell: number): 1 | -1 {
    const side = ell < 0 ? 'A' : 'B';
    const ex = this.exitAtMouth(side, u, tf, 0);
    const det = ex.frame.right[0] * (ex.frame.up[1] * ex.frame.back[2] - ex.frame.up[2] * ex.frame.back[1])
      - ex.frame.right[1] * (ex.frame.up[0] * ex.frame.back[2] - ex.frame.up[2] * ex.frame.back[0])
      + ex.frame.right[2] * (ex.frame.up[0] * ex.frame.back[1] - ex.frame.up[1] * ex.frame.back[0]);
    return det >= 0 ? 1 : -1;
  }

  toExteriorPreview(chart: SpatialChart): { pos: Vec3; frame: Frame3 } | null {
    if (chart.kind !== 'throat' || chart.anomalyId !== this.id) return null;
    // Schematic interpolation between Mouth A and Mouth B along the pavilion axis for top-down map display
    const t = (chart.ell + this.co.halfLength) / (2 * this.co.halfLength);
    const rNow = evalThroatRadius(this.co, chart.ell).r;
    const cx = this.cfg.mouthACenter[0] * (1 - t) + this.cfg.mouthBCenter[0] * t;
    const cy = this.cfg.mouthACenter[1] * (1 - t) + this.cfg.mouthBCenter[1] * t;
    const cz = this.cfg.mouthACenter[2] * (1 - t) + this.cfg.mouthBCenter[2] * t;
    const exSide = this.exitAtMouth(chart.ell < 0 ? 'A' : 'B', chart.u, chart.frame, 0);
    return {
      pos: [cx + chart.u[0] * rNow * (chart.ell < 0 ? 1 : this.gDiag[0]), cy + chart.u[1] * rNow, cz],
      frame: exSide.frame,
    };
  }

  stepGeodesic(
    chart: SpatialChart,
    localDir: Vec3,
    ds: number,
    constrainEquator: boolean,
  ): AnomalyStepResult {
    if (chart.kind !== 'throat' || chart.anomalyId !== this.id || ds <= 1e-10) {
      return { chart, crossedThrough: false, exitedMouthId: null };
    }

    const L = this.co.halfLength;
    const startSign = chart.ell < 0 ? -1 : 1;
    let ell = chart.ell;
    let u: Vec3 = [...chart.u];
    let frame: ThroatFrame = chart.frame;
    let vel = combineThroatFrameDir(frame, localDir);

    // When walking grounded on the chamber floor, stay in the totally geodesic equatorial plane u_y = 0
    if (constrainEquator) {
      u = norm3([u[0], 0, u[2]]);
      const vp: Vec3 = [vel.vPerp[0], 0, vel.vPerp[2]];
      const vpProj = projectTangentS2(vp, u);
      const l = Math.hypot(vel.vEll, vpProj[0], vpProj[1], vpProj[2]) || 1;
      vel = { vEll: vel.vEll / l, vPerp: [vpProj[0] / l, 0, vpProj[2] / l] };
    }

    let rem = ds;
    const maxSubsteps = 32;
    for (let step = 0; step < maxSubsteps && rem > 1e-9; step++) {
      const { r } = evalThroatRadius(this.co, ell);
      // Adaptive step proportional to local throat radius so even razor-tight waists integrate accurately
      const h = Math.min(rem, Math.max(0.015, r * 0.14));
      const next = rk4StepGeodesicTransport(this.co, { ell, u, vel, frame }, h);

      // Pavilion interior corridor wall clamp (only when pavilion walls are active)
      if (this.cfg.pavilionWalls) {
        const wallLim = this.cfg.corridorAperture - 0.07;
        let hitWall = false;
        let clampedU: Vec3 = [...next.u];
        if (Math.abs(clampedU[0]) > wallLim) {
          clampedU[0] = Math.sign(clampedU[0]) * wallLim;
          hitWall = true;
        }
        if (!constrainEquator && Math.abs(clampedU[1]) > wallLim) {
          clampedU[1] = Math.sign(clampedU[1]) * wallLim;
          hitWall = true;
        }
        if (hitWall) {
          // Keep u on the forward hemisphere (u_z > 0) of the corridor
          const remSq = Math.max(0.01, 1 - clampedU[0] * clampedU[0] - clampedU[1] * clampedU[1]);
          clampedU[2] = Math.sign(clampedU[2] || 1) * Math.sqrt(remSq);
          clampedU = norm3(clampedU);
          next.u = clampedU;
          next.frame = orthonormalizeThroatFrame(clampedU, next.frame);
        }
      }

      if (constrainEquator) {
        next.u = norm3([next.u[0], 0, next.u[2]]);
        const upSign = next.frame.up.vPerp[1] < 0 ? -1 : 1;
        next.frame = orthonormalizeThroatFrame(next.u, {
          right: next.frame.right,
          up: { vEll: 0, vPerp: [0, upSign, 0] },
          back: next.frame.back,
        });
        const vp = projectTangentS2([next.vel.vPerp[0], 0, next.vel.vPerp[2]], next.u);
        const vl = Math.hypot(next.vel.vEll, vp[0], vp[1], vp[2]) || 1;
        next.vel = { vEll: next.vel.vEll / vl, vPerp: [vp[0] / vl, 0, vp[2] / vl] };
      }

      // Check exit past Mouth A (ell <= -L) or Mouth B (ell >= +L)
      if (next.ell <= -L || next.ell >= L) {
        const exitSide: 'A' | 'B' = next.ell <= -L ? 'A' : 'B';
        const boundary = exitSide === 'A' ? -L : L;
        const denom = next.ell - ell;
        const frac = Math.abs(denom) > 1e-12 ? Math.max(0, Math.min(1, (boundary - ell) / denom)) : 1;
        const atBoundary = frac > 1e-6 && frac < 1
          ? rk4StepGeodesicTransport(this.co, { ell, u, vel, frame }, h * frac)
          : next;

        const out = this.exitAtMouth(exitSide, atBoundary.u, atBoundary.frame, 1e-3);
        const leftOver = Math.max(0, rem - h * frac);
        if (leftOver > 1e-7) {
          // Continue remaining arc length cleanly along the exited tangent vector in flat R^3
          const outVel = exitSide === 'A'
            ? this.throatVecToExteriorA(atBoundary.u, atBoundary.vel)
            : this.throatVecToExteriorB(atBoundary.u, atBoundary.vel);
          const vNorm = norm3(constrainEquator ? [outVel[0], 0, outVel[2]] : outVel);
          out.pos = addScaled3(out.pos, vNorm, leftOver);
          if (constrainEquator) out.pos[1] = this.cfg.mouthACenter[1];
        }
        const exitSign = exitSide === 'A' ? -1 : 1;
        return {
          chart: { kind: 'exterior', pos: out.pos, frame: out.frame },
          crossedThrough: exitSign !== startSign,
          exitedMouthId: `${this.id}:${exitSide}`,
        };
      }

      ell = next.ell;
      u = next.u;
      vel = next.vel;
      frame = next.frame;
      rem -= h;
    }

    return {
      chart: { kind: 'throat', anomalyId: this.id, ell, u, frame },
      crossedThrough: false,
      exitedMouthId: null,
    };
  }

  properLength(): number {
    return 2 * this.co.halfLength;
  }

  minCircumference(): number {
    return 2 * Math.PI * this.co.rMin;
  }

  mouthCircumference(): number {
    return 2 * Math.PI * this.co.rOut;
  }

  reversesOrientation(): boolean {
    return this.cfg.gluing === 'non-orientable';
  }

  /** Verify exterior mouths are strictly disjoint (positive separation gap). */
  mouthGap(): number {
    return dist3(this.cfg.mouthACenter, this.cfg.mouthBCenter) - 2 * this.cfg.rOut;
  }
}
