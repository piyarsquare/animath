/**
 * Smooth compactly supported RP^3 Antipodal Sphere surgery in flat R^3:
 *   M = R^3 # RP^3
 *
 * Excises ONE open ball B^3(C, rOut) centered at C = (0, 1.56, 0) (floating cleanly
 * above the courtyard paving at y = +0.06m) and glues its boundary sphere antipodally
 * across a smooth C^2 throat ds^2 = d(ell)^2 + r(ell)^2 dOmega^2, ell in [-L, +L]:
 *   G = -Id = diag(-1, -1, -1)
 *
 * Orientation check:
 *   det(G) = (-1)^3 = -1, and radial reversal across the throat gives another -1,
 *   so total 3D chart transition determinant = -det(G) = +1 (ORIENTABLE!).
 *
 * Subjective experience:
 *   Walk straight North into the South face of the single floating sphere; you
 *   emerge out the North face of the SAME sphere still heading North — completely
 *   UPSIDE DOWN (180-degree roll around your walking axis, sky below, floor above,
 *   signs upside down but NOT mirrored!). Walk through a second time to return upright
 *   (pi_1(RP^3) = Z/2: finite-order loop).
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
  dot3,
  norm3,
  orthonormalizeFrame,
  scale3,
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
import { NAKED_R_OUT, ROOM_R_OUT } from './wormholeAnomaly';

export interface RP3Config {
  id?: string;
  center: Vec3;
  rOut: number;
  rMin: number;
  lengthFactor: number;
  pavilionWalls: boolean;
  corridorAperture: number;
}

export const DEFAULT_RP3_CONFIG: RP3Config = {
  id: 'rp3-1',
  center: [0, 1.56, 0],
  rOut: NAKED_R_OUT,
  rMin: NAKED_R_OUT * 0.62,
  lengthFactor: 1.85,
  pavilionWalls: false,
  corridorAperture: 0.6,
};

export function rp3ConfigForMode(opts: {
  pavilionWalls: boolean;
  waistRatio: number;
  lengthFactor: number;
}): RP3Config {
  const rOut = opts.pavilionWalls ? ROOM_R_OUT : NAKED_R_OUT;
  const ratio = Math.max(0.08, Math.min(0.92, opts.waistRatio));
  return {
    ...DEFAULT_RP3_CONFIG,
    rOut,
    rMin: Math.max(0.08, Math.min(rOut - 0.08, rOut * ratio)),
    lengthFactor: opts.lengthFactor,
    pavilionWalls: opts.pavilionWalls,
  };
}

export class RP3AntipodalAnomaly implements LocalizedAnomaly {
  readonly id: string;
  readonly label = 'ℝP³ Antipodal Sphere';
  private cfg: RP3Config;
  private co: ThroatProfileCoeffs;

  constructor(config: Partial<RP3Config> = {}) {
    this.cfg = { ...DEFAULT_RP3_CONFIG, ...config };
    this.id = this.cfg.id ?? 'rp3-1';
    this.co = buildThroatCoeffs({
      rOut: this.cfg.rOut,
      rMin: this.cfg.rMin,
      lengthFactor: this.cfg.lengthFactor,
    });
  }

  get config(): RP3Config {
    return this.cfg;
  }

  get coeffs(): ThroatProfileCoeffs {
    return this.co;
  }

  /** Gluing G = -Id = diag(-1, -1, -1). */
  get gluingSign(): Vec3 {
    return [-1, -1, -1];
  }

  mouths(): AnomalyMouth[] {
    return [{ id: `${this.id}:S`, center: this.cfg.center, radius: this.cfg.rOut }];
  }

  hitMouth(pos: Vec3): AnomalyMouth | null {
    const d = sub3(pos, this.cfg.center);
    if (dot3(d, d) < this.cfg.rOut * this.cfg.rOut) {
      return { id: `${this.id}:S`, center: this.cfg.center, radius: this.cfg.rOut };
    }
    return null;
  }

  private exteriorToThroatEntry(u: Vec3, v: Vec3): ThroatTangent {
    const rad = dot3(v, u);
    return { vEll: -rad, vPerp: addScaled3(v, u, -rad) };
  }

  private throatToExteriorA(u: Vec3, w: ThroatTangent): Vec3 {
    return addScaled3(w.vPerp, u, -w.vEll);
  }

  /** Exit at ell = +L via antipodal map G = -Id: nB = -u, V = vEll * (-u) + (-vPerp). */
  private throatToExteriorAntipode(u: Vec3, w: ThroatTangent): Vec3 {
    const nB = scale3(u, -1);
    return addScaled3(scale3(w.vPerp, -1), nB, w.vEll);
  }

  enter(_mouthId: string, pos: Vec3, frame: Frame3): SpatialChart {
    const L = this.co.halfLength;
    const u = norm3(sub3(pos, this.cfg.center));
    const tf: ThroatFrame = orthonormalizeThroatFrame(u, {
      right: this.exteriorToThroatEntry(u, frame.right),
      up: this.exteriorToThroatEntry(u, frame.up),
      back: this.exteriorToThroatEntry(u, frame.back),
    });
    return { kind: 'throat', anomalyId: this.id, ell: -L + 1e-4, u, frame: tf };
  }

  exitAtSide(side: 'enter' | 'antipode', u: Vec3, tf: ThroatFrame, epsOut = 1e-3): { pos: Vec3; frame: Frame3 } {
    const r = this.cfg.rOut + epsOut;
    if (side === 'enter') {
      const pos = addScaled3(this.cfg.center, u, r);
      const frame = orthonormalizeFrame({
        right: this.throatToExteriorA(u, tf.right),
        up: this.throatToExteriorA(u, tf.up),
        back: this.throatToExteriorA(u, tf.back),
      });
      return { pos, frame };
    }
    const nB = scale3(u, -1);
    const pos = addScaled3(this.cfg.center, nB, r);
    const frame = orthonormalizeFrame({
      right: this.throatToExteriorAntipode(u, tf.right),
      up: this.throatToExteriorAntipode(u, tf.up),
      back: this.throatToExteriorAntipode(u, tf.back),
    });
    return { pos, frame };
  }

  toExteriorPreview(chart: SpatialChart): { pos: Vec3; frame: Frame3 } | null {
    if (chart.kind !== 'throat' || chart.anomalyId !== this.id) return null;
    // Map ell in [-L, +L] smoothly across the single sphere diameter from +u to -u
    const frac = -chart.ell / this.co.halfLength; // +1 at entry, 0 at waist, -1 at antipode
    const r = this.cfg.rOut * frac;
    const ex = this.exitAtSide(chart.ell < 0 ? 'enter' : 'antipode', chart.u, chart.frame, 0);
    return {
      pos: addScaled3(this.cfg.center, chart.u, r),
      frame: ex.frame,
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
    let ell = chart.ell;
    let u: Vec3 = [...chart.u];
    let frame: ThroatFrame = chart.frame;
    // Preserve whether walker entered upright (+1) or inverted (-1)
    const upSign = frame.up.vPerp[1] < 0 ? -1 : 1;
    let vel = combineThroatFrameDir(frame, localDir);

    if (constrainEquator) {
      u = norm3([u[0], 0, u[2]]);
      const vp = projectTangentS2([vel.vPerp[0], 0, vel.vPerp[2]], u);
      const l = Math.hypot(vel.vEll, vp[0], vp[1], vp[2]) || 1;
      vel = { vEll: vel.vEll / l, vPerp: [vp[0] / l, 0, vp[2] / l] };
    }

    let rem = ds;
    for (let step = 0; step < 32 && rem > 1e-9; step++) {
      const { r } = evalThroatRadius(this.co, ell);
      const h = Math.min(rem, Math.max(0.015, r * 0.14));
      const next = rk4StepGeodesicTransport(this.co, { ell, u, vel, frame }, h);

      if (constrainEquator) {
        next.u = norm3([next.u[0], 0, next.u[2]]);
        next.frame = orthonormalizeThroatFrame(next.u, {
          right: next.frame.right,
          up: { vEll: 0, vPerp: [0, upSign, 0] },
          back: next.frame.back,
        });
        const vp = projectTangentS2([next.vel.vPerp[0], 0, next.vel.vPerp[2]], next.u);
        const vl = Math.hypot(next.vel.vEll, vp[0], vp[1], vp[2]) || 1;
        next.vel = { vEll: next.vel.vEll / vl, vPerp: [vp[0] / vl, 0, vp[2] / vl] };
      }

      if (next.ell <= -L || next.ell >= L) {
        const crossedAntipode = next.ell >= L;
        const bnd = crossedAntipode ? L : -L;
        const denom = next.ell - ell;
        const frac = Math.abs(denom) > 1e-12 ? Math.max(0, Math.min(1, (bnd - ell) / denom)) : 1;
        const atB = frac > 1e-6 && frac < 1
          ? rk4StepGeodesicTransport(this.co, { ell, u, vel, frame }, h * frac)
          : next;

        const out = this.exitAtSide(crossedAntipode ? 'antipode' : 'enter', atB.u, atB.frame, 1e-3);
        const leftOver = Math.max(0, rem - h * frac);
        if (leftOver > 1e-7) {
          const outVel = crossedAntipode
            ? this.throatToExteriorAntipode(atB.u, atB.vel)
            : this.throatToExteriorA(atB.u, atB.vel);
          const vN = norm3(constrainEquator ? [outVel[0], 0, outVel[2]] : outVel);
          out.pos = addScaled3(out.pos, vN, leftOver);
          if (constrainEquator) out.pos[1] = this.cfg.center[1];
        }
        return {
          chart: { kind: 'exterior', pos: out.pos, frame: out.frame },
          crossedThrough: crossedAntipode,
          exitedMouthId: `${this.id}:${crossedAntipode ? 'antipode' : 'enter'}`,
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
    return 2 * Math.PI * this.cfg.rOut;
  }

  reversesOrientation(): boolean {
    return false;
  }
}
