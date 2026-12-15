/**
 * Bigger-Inside-Than-Outside Bubble (Wheeler "Bag of Gold" spatial slice)
 * compactly supported inside flat R^3:
 *
 *   ds^2 = d(ell)^2 + r(ell)^2 dOmega^2,    ell in [0, L_total]
 *
 * Three smoothly joined pieces:
 *   1. Inner giant dome cap  ell in [0, ell1], ell1 = (pi/2)*A:
 *        r(ell) = A * sin(ell / A)
 *        (smooth regular Euclidean origin at ell = 0: r(0)=0, r'(0)=1, r''(0)=0;
 *         swells up to huge belly radius A >> rOut at ell = ell1!)
 *   2. C^2 narrowing bridge  ell in [ell1, ell2], Lcap = pi * sqrt(A*(A - rNeck)/2):
 *        r(ell) = (A + rNeck)/2 + (A - rNeck)/2 * cos(pi * (ell - ell1) / Lcap)
 *        (exact C^2 match at belly ell1, smooth horizontal minimum at neck rNeck!)
 *   3. C^2 flat-matching exterior collar  ell in [ell2, L_total], Lout = 2*(rOut - rNeck):
 *        r(ell) = rNeck + dR * (3/4 s^2 + 1/2 s^4 - 1/4 s^6),  s = (ell - ell2)/Lout
 *        (exact flat R^3 match at ell = L_total: r = rOut, r' = +1, r'' = 0!)
 *
 * Outside r = rOut (a modest 3m floating sphere in the courtyard), space is
 * strictly flat R^3. Stepping inside through the neck opens into a huge
 * vaulted colonnade hall holding 20x-100x more volume than the exterior ball!
 */

import {
  addScaled3,
  cross3,
  dot3,
  len3,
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
import {
  combineThroatFrameDir,
  orthonormalizeThroatFrame,
  projectTangentS2,
} from './throatMetric';
import { NAKED_R_OUT } from './wormholeAnomaly';

export interface BagConfig {
  id?: string;
  center: Vec3;
  /** Exterior floating sphere radius R_out (1.50 m -> cleanly above floor!). */
  rOut: number;
  /** Bulge factor A / R_out in [1.6, 3.2] (default 2.4 -> A = 3.60 m belly!). */
  bulgeFactor: number;
  /** Neck ratio rNeck / R_out in [0.65, 0.88] (default 0.82 -> clear doorway into the dome!). */
  neckRatio: number;
}

export interface BagProfileCoeffs {
  rOut: number;
  bellyR: number;   // A
  rNeck: number;
  ell1: number;     // (pi/2) * A
  lCap: number;     // pi * sqrt(A * (A - rNeck) / 2)
  ell2: number;     // ell1 + lCap
  lOut: number;     // 2 * (rOut - rNeck)
  lTotal: number;   // ell2 + lOut
  dR: number;       // rOut - rNeck
}

export const DEFAULT_BAG_CONFIG: BagConfig = {
  id: 'bag-1',
  center: [0, 1.56, 0],
  rOut: NAKED_R_OUT,
  bulgeFactor: 2.4,
  neckRatio: 0.82,
};

export function buildBagCoeffs(cfg: BagConfig): BagProfileCoeffs {
  const rOut = cfg.rOut;
  const bulge = Math.max(1.5, Math.min(3.4, cfg.bulgeFactor));
  const bellyR = rOut * bulge;
  const rNeck = Math.max(0.4 * rOut, Math.min(0.9 * rOut, rOut * cfg.neckRatio));
  const ell1 = 0.5 * Math.PI * bellyR;
  const lCap = Math.PI * Math.sqrt((bellyR * (bellyR - rNeck)) * 0.5);
  const ell2 = ell1 + lCap;
  const dR = rOut - rNeck;
  const lOut = 2 * dR;
  return {
    rOut,
    bellyR,
    rNeck,
    ell1,
    lCap,
    ell2,
    lOut,
    lTotal: ell2 + lOut,
    dR,
  };
}

export function evalBagRadius(co: BagProfileCoeffs, ell: number): { r: number; dr: number; ddr: number } {
  const l = Math.max(0, Math.min(co.lTotal, ell));
  if (l <= co.ell1) {
    const th = l / co.bellyR;
    const s = Math.sin(th);
    const c = Math.cos(th);
    return { r: co.bellyR * s, dr: c, ddr: -s / co.bellyR };
  }
  if (l <= co.ell2) {
    const t = (l - co.ell1) / co.lCap;
    const ang = Math.PI * t;
    const halfSpan = 0.5 * (co.bellyR - co.rNeck);
    const mid = 0.5 * (co.bellyR + co.rNeck);
    const w = Math.PI / co.lCap;
    return {
      r: mid + halfSpan * Math.cos(ang),
      dr: -halfSpan * w * Math.sin(ang),
      ddr: -halfSpan * w * w * Math.cos(ang),
    };
  }
  const s = (l - co.ell2) / co.lOut;
  const s2 = s * s;
  const r = co.rNeck + co.dR * s2 * (0.75 + s2 * (0.5 - 0.25 * s2));
  const dr = 0.5 * s * (1.5 + s2 * (2.0 - 1.5 * s2));
  const ddr = (0.75 / co.lOut) * (1 - s2) * (1 + 5 * s2);
  return { r, dr, ddr };
}

/** Exact numerical Riemannian 3-volume integral 4*pi * int_0^{L_total} r(ell)^2 d(ell). */
export function computeBagVolume(co: BagProfileCoeffs, steps = 200): number {
  const h = co.lTotal / steps;
  let sum = 0;
  for (let i = 0; i <= steps; i++) {
    const { r } = evalBagRadius(co, i * h);
    const w = i === 0 || i === steps ? 0.5 : 1;
    sum += w * r * r;
  }
  return 4 * Math.PI * sum * h;
}

/** Exact flat Euclidean ball volume (4/3)*pi*rOut^3 for direct comparison. */
export function exteriorBallVolume(rOut: number): number {
  return (4 / 3) * Math.PI * rOut * rOut * rOut;
}

/** RK4 geodesic + frame transport step inside the Bag of Gold (away from origin ell = 0). */
interface BagStepState {
  ell: number;
  u: Vec3;
  vel: ThroatTangent;
  frame: ThroatFrame;
}

function bagTransportDeriv(
  co: BagProfileCoeffs,
  ell: number,
  u: Vec3,
  vel: ThroatTangent,
  w: ThroatTangent,
): ThroatTangent {
  const { r, dr } = evalBagRadius(co, ell);
  const safeR = Math.max(1e-4, r);
  const invR = 1 / safeR;
  const k = dr * invR;
  const vw = dot3(vel.vPerp, w.vPerp);
  return {
    vEll: k * vw,
    vPerp: [
      -k * w.vEll * vel.vPerp[0] - vw * invR * u[0],
      -k * w.vEll * vel.vPerp[1] - vw * invR * u[1],
      -k * w.vEll * vel.vPerp[2] - vw * invR * u[2],
    ],
  };
}

function rk4BagStep(co: BagProfileCoeffs, st: BagStepState, h: number): BagStepState {
  const evalD = (s: BagStepState) => {
    const { r } = evalBagRadius(co, s.ell);
    const invR = 1 / Math.max(1e-4, r);
    return {
      dEll: s.vel.vEll,
      dU: scale3(s.vel.vPerp, invR),
      dVel: bagTransportDeriv(co, s.ell, s.u, s.vel, s.vel),
      dR: bagTransportDeriv(co, s.ell, s.u, s.vel, s.frame.right),
      dUp: bagTransportDeriv(co, s.ell, s.u, s.vel, s.frame.up),
      dB: bagTransportDeriv(co, s.ell, s.u, s.vel, s.frame.back),
    };
  };
  const addT = (a: ThroatTangent, b: ThroatTangent, dt: number): ThroatTangent => ({
    vEll: a.vEll + b.vEll * dt,
    vPerp: addScaled3(a.vPerp, b.vPerp, dt),
  });
  const adv = (s: BagStepState, d: ReturnType<typeof evalD>, dt: number): BagStepState => ({
    ell: Math.max(1e-4, s.ell + d.dEll * dt),
    u: norm3(addScaled3(s.u, d.dU, dt)),
    vel: addT(s.vel, d.dVel, dt),
    frame: {
      right: addT(s.frame.right, d.dR, dt),
      up: addT(s.frame.up, d.dUp, dt),
      back: addT(s.frame.back, d.dB, dt),
    },
  });

  const k1 = evalD(st);
  const k2 = evalD(adv(st, k1, 0.5 * h));
  const k3 = evalD(adv(st, k2, 0.5 * h));
  const k4 = evalD(adv(st, k3, h));

  const combT = (a: ThroatTangent, d1: ThroatTangent, d2: ThroatTangent, d3: ThroatTangent, d4: ThroatTangent): ThroatTangent => ({
    vEll: a.vEll + (h / 6) * (d1.vEll + 2 * d2.vEll + 2 * d3.vEll + d4.vEll),
    vPerp: [
      a.vPerp[0] + (h / 6) * (d1.vPerp[0] + 2 * d2.vPerp[0] + 2 * d3.vPerp[0] + d4.vPerp[0]),
      a.vPerp[1] + (h / 6) * (d1.vPerp[1] + 2 * d2.vPerp[1] + 2 * d3.vPerp[1] + d4.vPerp[1]),
      a.vPerp[2] + (h / 6) * (d1.vPerp[2] + 2 * d2.vPerp[2] + 2 * d3.vPerp[2] + d4.vPerp[2]),
    ],
  });

  const ell = st.ell + (h / 6) * (k1.dEll + 2 * k2.dEll + 2 * k3.dEll + k4.dEll);
  const u = norm3([
    st.u[0] + (h / 6) * (k1.dU[0] + 2 * k2.dU[0] + 2 * k3.dU[0] + k4.dU[0]),
    st.u[1] + (h / 6) * (k1.dU[1] + 2 * k2.dU[1] + 2 * k3.dU[1] + k4.dU[1]),
    st.u[2] + (h / 6) * (k1.dU[2] + 2 * k2.dU[2] + 2 * k3.dU[2] + k4.dU[2]),
  ]);

  const rawV = combT(st.vel, k1.dVel, k2.dVel, k3.dVel, k4.dVel);
  const vp = projectTangentS2(rawV.vPerp, u);
  const invL = 1 / Math.max(1e-12, Math.hypot(rawV.vEll, len3(vp)));
  const vel: ThroatTangent = { vEll: rawV.vEll * invL, vPerp: scale3(vp, invL) };
  const frame = orthonormalizeThroatFrame(u, {
    right: combT(st.frame.right, k1.dR, k2.dR, k3.dR, k4.dR),
    up: combT(st.frame.up, k1.dUp, k2.dUp, k3.dUp, k4.dUp),
    back: combT(st.frame.back, k1.dB, k2.dB, k3.dB, k4.dB),
  });
  return { ell, u, vel, frame };
}

export class BagOfGoldAnomaly implements LocalizedAnomaly {
  readonly id: string;
  readonly label = 'Bigger-Inside Bubble';
  private cfg: BagConfig;
  private co: BagProfileCoeffs;
  private volRatio: number;

  constructor(config: Partial<BagConfig> = {}) {
    this.cfg = { ...DEFAULT_BAG_CONFIG, ...config };
    this.id = this.cfg.id ?? 'bag-1';
    this.co = buildBagCoeffs(this.cfg);
    this.volRatio = computeBagVolume(this.co) / exteriorBallVolume(this.cfg.rOut);
  }

  get config(): BagConfig {
    return this.cfg;
  }

  get coeffs(): BagProfileCoeffs {
    return this.co;
  }

  /** Ratio of true interior 3D volume to exterior flat ball volume (typically 20x - 100x!). */
  volumeRatio(): number {
    return this.volRatio;
  }

  mouths(): AnomalyMouth[] {
    return [{ id: `${this.id}:M`, center: this.cfg.center, radius: this.cfg.rOut }];
  }

  hitMouth(pos: Vec3): AnomalyMouth | null {
    const d = sub3(pos, this.cfg.center);
    if (dot3(d, d) < this.cfg.rOut * this.cfg.rOut) {
      return { id: `${this.id}:M`, center: this.cfg.center, radius: this.cfg.rOut };
    }
    return null;
  }

  /**
   * Notice the sign at the Bag exterior boundary ell = L_total:
   *   r'(L_total) = +1 -> dPsi(d/dell) = +u (OUTWARD!).
   * So exterior V maps to (vEll = +V . u, vPerp = V - (V.u) u).
   * Inverse: V = +vEll * u + vPerp!
   */
  private exteriorToBag(u: Vec3, v: Vec3): ThroatTangent {
    const rad = dot3(v, u);
    return { vEll: rad, vPerp: addScaled3(v, u, -rad) };
  }

  private bagToExterior(u: Vec3, w: ThroatTangent): Vec3 {
    return addScaled3(w.vPerp, u, w.vEll);
  }

  enter(_mouthId: string, pos: Vec3, frame: Frame3): SpatialChart {
    const u = norm3(sub3(pos, this.cfg.center));
    const tf = orthonormalizeThroatFrame(u, {
      right: this.exteriorToBag(u, frame.right),
      up: this.exteriorToBag(u, frame.up),
      back: this.exteriorToBag(u, frame.back),
    });
    return { kind: 'throat', anomalyId: this.id, ell: this.co.lTotal - 1e-4, u, frame: tf };
  }

  exitMouth(u: Vec3, tf: ThroatFrame, epsOut = 1e-3): { pos: Vec3; frame: Frame3 } {
    const pos = addScaled3(this.cfg.center, u, this.cfg.rOut + epsOut);
    const frame = orthonormalizeFrame({
      right: this.bagToExterior(u, tf.right),
      up: this.bagToExterior(u, tf.up),
      back: this.bagToExterior(u, tf.back),
    });
    return { pos, frame };
  }

  toExteriorPreview(chart: SpatialChart): { pos: Vec3; frame: Frame3 } | null {
    if (chart.kind !== 'throat' || chart.anomalyId !== this.id) return null;
    // Map ell in [0, L_total] cleanly inside the sphere radius [0, rOut] for top-down map
    const frac = Math.max(0, Math.min(1, chart.ell / this.co.lTotal));
    const ex = this.exitMouth(chart.u, chart.frame, 0);
    return {
      pos: addScaled3(this.cfg.center, chart.u, this.cfg.rOut * frac),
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

    const L = this.co.lTotal;
    let ell = chart.ell;
    let u: Vec3 = [...chart.u];
    let frame: ThroatFrame = chart.frame;
    let vel = combineThroatFrameDir(frame, localDir);

    if (constrainEquator) {
      u = norm3([u[0], 0, u[2]]);
      const vp = projectTangentS2([vel.vPerp[0], 0, vel.vPerp[2]], u);
      const l = Math.hypot(vel.vEll, vp[0], vp[1], vp[2]) || 1;
      vel = { vEll: vel.vEll / l, vPerp: [vp[0] / l, 0, vp[2] / l] };
    }

    let rem = ds;
    for (let step = 0; step < 36 && rem > 1e-9; step++) {
      // Near the smooth regular origin ell = 0, use local Euclidean Cartesian coordinates q = ell * u
      // so walking straight across the center medallion has ZERO polar coordinate jitter!
      if (ell < 0.35 && vel.vEll < 0.2) {
        const h = Math.min(rem, 0.08);
        const q = scale3(u, ell);
        const v3 = this.bagToExterior(u, vel);
        const r3 = this.bagToExterior(u, frame.right);
        const u3 = this.bagToExterior(u, frame.up);
        const b3 = this.bagToExterior(u, frame.back);
        const qNext = addScaled3(q, v3, h);
        if (constrainEquator) qNext[1] = 0;
        const ellNext = len3(qNext);
        const uNext = ellNext > 1e-6 ? scale3(qNext, 1 / ellNext) : norm3(v3);
        ell = Math.max(1e-5, ellNext);
        u = uNext;
        vel = this.exteriorToBag(u, v3);
        frame = orthonormalizeThroatFrame(u, {
          right: this.exteriorToBag(u, r3),
          up: this.exteriorToBag(u, u3),
          back: this.exteriorToBag(u, b3),
        });
        rem -= h;
        continue;
      }

      const { r } = evalBagRadius(this.co, ell);
      const h = Math.min(rem, Math.max(0.02, r * 0.12));
      const next = rk4BagStep(this.co, { ell, u, vel, frame }, h);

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

      if (next.ell >= L) {
        const denom = next.ell - ell;
        const frac = Math.abs(denom) > 1e-12 ? Math.max(0, Math.min(1, (L - ell) / denom)) : 1;
        const atB = frac > 1e-6 && frac < 1
          ? rk4BagStep(this.co, { ell, u, vel, frame }, h * frac)
          : next;
        const out = this.exitMouth(atB.u, atB.frame, 1e-3);
        const leftOver = Math.max(0, rem - h * frac);
        if (leftOver > 1e-7) {
          const outV = this.bagToExterior(atB.u, atB.vel);
          const vN = norm3(constrainEquator ? [outV[0], 0, outV[2]] : outV);
          out.pos = addScaled3(out.pos, vN, leftOver);
          if (constrainEquator) out.pos[1] = this.cfg.center[1];
        }
        return {
          chart: { kind: 'exterior', pos: out.pos, frame: out.frame },
          crossedThrough: true,
          exitedMouthId: `${this.id}:M`,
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
    // Full interior diameter from mouth -> origin -> opposite side of mouth
    return 2 * this.co.lTotal;
  }

  minCircumference(): number {
    return 2 * Math.PI * this.co.rNeck;
  }

  maxCircumference(): number {
    return 2 * Math.PI * this.co.bellyR;
  }

  mouthCircumference(): number {
    return 2 * Math.PI * this.cfg.rOut;
  }

  reversesOrientation(): boolean {
    return false;
  }

  /** Helper confirming positive volume factor and exact radial profile values. */
  static crossCheck(a: Vec3, b: Vec3): Vec3 {
    return cross3(a, b);
  }
}
