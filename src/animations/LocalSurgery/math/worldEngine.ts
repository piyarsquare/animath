/**
 * Multi-anomaly flat-R^3 world engine: hosts any of the four localized surgery
 * prototypes on one unified chart-atlas simulation core:
 *   - 'wormhole' : Smooth C^2 2-mouth wormhole throat (non-orientable or orientable)
 *   - 'rp3'      : RP^3 Antipodal Sphere (1 mouth, G = -Id, det = +1, upside-down flip)
 *   - 'bag'      : Bigger-Inside-Than-Outside Bubble (Wheeler Bag of Gold, 20x-100x interior)
 *   - 'pillar'   : Vertical column defect (2-Sheet Branched Cover OR Cosmic-String Cone Defect)
 *
 * Completely independent of React and WebGL so all physics, geodesics,
 * orientation reversal, inversion, volume ratios, branching, and rotational
 * holonomy are unit-tested directly in Vitest.
 */

import {
  addScaled3,
  combineFrameVec,
  dot3,
  frameDeterminant,
  frameHandedness,
  identityFrame,
  len3,
  norm3,
  orthonormalizeFrame,
  rotateFrameYaw,
  sub3,
  type LocalizedAnomaly,
  type PlacedMarker,
  type SpatialChart,
  type TrailPoint,
  type Vec3,
} from './types';
import { evalThroatRadius, rotateThroatFrameYaw } from './throatMetric';
import { SmoothWormholeAnomaly, type WormholeConfig } from './wormholeAnomaly';
import { RP3AntipodalAnomaly, type RP3Config } from './rp3Anomaly';
import { BagOfGoldAnomaly, evalBagRadius, type BagConfig } from './bagAnomaly';
import {
  DEFAULT_PILLAR_CONFIG,
  resolvePillarTransition,
  type PillarConfig,
} from './pillarAnomaly';

export type AnomalyKind = 'wormhole' | 'rp3' | 'bag' | 'pillar';

export const EYE_HEIGHT = 1.56;
export const COURTYARD_HALF = 17.0;
export const MAX_MARKERS = 8;
const MAX_TRAIL_POINTS = 600;

/** Pavilion exterior masonry bounds in flat R^3 (matching the GLSL ray-tracer!). */
export const PAVILION_BOUNDS = {
  outerHalfX: 2.75,
  outerMaxY: 4.3,
  outerHalfZ: 5.65,
  portalHalfX: 1.56,
  portalMaxY: 3.12,
};

/** Solid courtyard landmark footprints (minX, maxX, minZ, maxZ) for exterior collision. */
export const LANDMARK_FOOTPRINTS: ReadonlyArray<[number, number, number, number]> = [
  [-11.2, -7.8, -3.7, -0.3], // West clock tower
  [8.2, 10.8, 0.2, 2.8],     // East brass armillary pedestal
  [-4.6, -3.0, -12.3, -10.7],// North-West cobalt obelisk
  [5.4, 7.0, -10.8, -9.2],   // North-East cedar planter
];

export interface MoveInput {
  dt: number;
  fwd: number;
  strafe: number;
  rise: number;
  speed: number;
  grounded: boolean;
}

export interface DiagnosticSnapshot {
  anomalyKind: AnomalyKind;
  chartKind: 'exterior' | 'throat';
  pos: Vec3;
  ell: number | null;
  localRadius: number | null;
  handedness: 1 | -1;
  inverted: boolean;
  sheet: 0 | 1;
  holonomyDeg: number;
  frameDet: number;
  crossings: number;
  markerCount: number;
  properLength: number;
  minCircumference: number;
  maxCircumference: number;
  mouthCircumference: number;
  volumeRatio: number | null;
}

function segmentSphereEntryT(p0: Vec3, p1: Vec3, center: Vec3, radius: number): number | null {
  const d = sub3(p1, p0);
  const f = sub3(p0, center);
  const a = dot3(d, d);
  if (a < 1e-12) return null;
  const b = 2 * dot3(f, d);
  const c = dot3(f, f) - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  const t1 = (-b - sq) / (2 * a);
  if (t1 >= 0 && t1 <= 1) return t1;
  const t2 = (-b + sq) / (2 * a);
  if (t2 >= 0 && t2 <= 1) return t2;
  return null;
}

export class LocalSurgeryWorld {
  private kind: AnomalyKind = 'wormhole';
  private primaryWormhole: SmoothWormholeAnomaly;
  private rp3Anomaly: RP3AntipodalAnomaly;
  private bagAnomaly: BagOfGoldAnomaly;
  private pillarCfg: PillarConfig;

  private chart: SpatialChart;
  private pitch = 0;
  private sheet: 0 | 1 = 0;
  private holonomyDeg = 0;
  private markers: PlacedMarker[] = [];
  private nextMarkerId = 1;
  private trail: TrailPoint[] = [];
  private crossings = 0;
  private enteredMouthSide: 'A' | 'B' | null = null;
  private lastTrailPos: Vec3 | null = null;

  constructor(wormholeConfig?: Partial<WormholeConfig>) {
    this.primaryWormhole = new SmoothWormholeAnomaly(wormholeConfig);
    this.rp3Anomaly = new RP3AntipodalAnomaly();
    this.bagAnomaly = new BagOfGoldAnomaly();
    this.pillarCfg = { ...DEFAULT_PILLAR_CONFIG };
    this.chart = {
      kind: 'exterior',
      pos: [0, EYE_HEIGHT, 12.2],
      frame: identityFrame(),
    };
    this.recordTrail(true);
  }

  get anomalyKind(): AnomalyKind {
    return this.kind;
  }

  get wormhole(): SmoothWormholeAnomaly {
    return this.primaryWormhole;
  }

  get rp3(): RP3AntipodalAnomaly {
    return this.rp3Anomaly;
  }

  get bag(): BagOfGoldAnomaly {
    return this.bagAnomaly;
  }

  get pillar(): PillarConfig {
    return this.pillarCfg;
  }

  private activeRadialAnomaly(): LocalizedAnomaly | null {
    if (this.kind === 'wormhole') return this.primaryWormhole;
    if (this.kind === 'rp3') return this.rp3Anomaly;
    if (this.kind === 'bag') return this.bagAnomaly;
    return null;
  }

  getState(): {
    anomalyKind: AnomalyKind;
    chart: SpatialChart;
    pitch: number;
    sheet: 0 | 1;
    holonomyDeg: number;
    markers: readonly PlacedMarker[];
    trail: readonly TrailPoint[];
    crossings: number;
  } {
    return {
      anomalyKind: this.kind,
      chart: this.chart,
      pitch: this.pitch,
      sheet: this.sheet,
      holonomyDeg: this.holonomyDeg,
      markers: this.markers,
      trail: this.trail,
      crossings: this.crossings,
    };
  }

  /** Switch the active localized anomaly and place the walker cleanly at its courtyard vantage point. */
  setAnomalyKind(kind: AnomalyKind, startPos?: Vec3): void {
    this.kind = kind;
    this.sheet = 0;
    this.holonomyDeg = 0;
    this.crossings = 0;
    this.enteredMouthSide = null;
    this.markers = [];
    if (startPos) {
      this.recenter(startPos, 0, 0);
      return;
    }
    if (kind === 'wormhole') {
      this.recenter([0, EYE_HEIGHT, this.primaryWormhole.config.pavilionWalls ? 12.2 : 8.6], 0, 0);
    } else if (kind === 'pillar') {
      if (this.pillarCfg.mode === 'branch') {
        // Vantage East of the marble column aiming straight past it toward the West tower:
        // left of the column (z > +0.58) shows Sheet 1's Terracotta Clock Tower,
        // right of the column (z < -0.58) crosses the invisible cut into Sheet 2's Emerald-Jade Pagoda & Ziggurat!
        this.recenter([6.5, EYE_HEIGHT, 1.4], 1.38, 0);
      } else {
        // Vantage framing both the direct West Clock Tower on the left AND its cosmic-string double image behind the column!
        this.recenter([0, EYE_HEIGHT, 13.0], 0, 0);
      }
    } else {
      // Single-mouth floating sphere (RP^3 or Bag of Gold)
      this.recenter([0, EYE_HEIGHT, 6.2], 0, 0);
    }
  }

  updateWormhole(patch: Partial<WormholeConfig>): void {
    const oldL = this.primaryWormhole.coeffs.halfLength;
    const merged: WormholeConfig = { ...this.primaryWormhole.config, ...patch };
    this.primaryWormhole = new SmoothWormholeAnomaly(merged);
    if (this.kind === 'wormhole' && this.chart.kind === 'throat') {
      const frac = Math.max(-0.98, Math.min(0.98, this.chart.ell / oldL));
      this.chart = { ...this.chart, ell: frac * this.primaryWormhole.coeffs.halfLength };
    }
  }

  updateRP3(patch: Partial<RP3Config>): void {
    const oldL = this.rp3Anomaly.coeffs.halfLength;
    this.rp3Anomaly = new RP3AntipodalAnomaly({ ...this.rp3Anomaly.config, ...patch });
    if (this.kind === 'rp3' && this.chart.kind === 'throat') {
      const frac = Math.max(-0.98, Math.min(0.98, this.chart.ell / oldL));
      this.chart = { ...this.chart, ell: frac * this.rp3Anomaly.coeffs.halfLength };
    }
  }

  updateBag(patch: Partial<BagConfig>): void {
    const oldL = this.bagAnomaly.coeffs.lTotal;
    this.bagAnomaly = new BagOfGoldAnomaly({ ...this.bagAnomaly.config, ...patch });
    if (this.kind === 'bag' && this.chart.kind === 'throat') {
      const frac = Math.max(0.02, Math.min(0.98, this.chart.ell / oldL));
      this.chart = { ...this.chart, ell: frac * this.bagAnomaly.coeffs.lTotal };
    }
  }

  updatePillar(patch: Partial<PillarConfig>): void {
    const modeChanged = patch.mode && patch.mode !== this.pillarCfg.mode;
    this.pillarCfg = { ...this.pillarCfg, ...patch };
    if (modeChanged) {
      this.sheet = 0;
      this.holonomyDeg = 0;
      this.crossings = 0;
      this.trail = [];
      this.lastTrailPos = null;
      this.recordTrail(true);
    }
  }

  recenter(pos: Vec3 = [0, EYE_HEIGHT, 12.2], yaw = 0, pitch = 0): void {
    this.chart = {
      kind: 'exterior',
      pos: [...pos],
      frame: rotateFrameYaw(identityFrame(), yaw),
    };
    this.pitch = Math.max(-1.42, Math.min(1.42, pitch));
    this.sheet = 0;
    this.holonomyDeg = 0;
    this.enteredMouthSide = null;
    this.trail = [];
    this.lastTrailPos = null;
    this.recordTrail(true);
  }

  /** Directly place the walker inside the active radial anomaly (for debug poses & screenshots). */
  setThroatPose(ellFrac: number, yaw = 0, pitch = 0): void {
    if (this.kind === 'bag') {
      const L = this.bagAnomaly.coeffs.lTotal;
      const ell = Math.max(0.08, Math.min(0.96, ellFrac)) * L;
      const u: Vec3 = [0, 0, 1];
      // Facing inward (-ell) toward the center origin medallion
      let tf = {
        right: { vEll: 0, vPerp: [1, 0, 0] as Vec3 },
        up: { vEll: 0, vPerp: [0, 1, 0] as Vec3 },
        back: { vEll: 1, vPerp: [0, 0, 0] as Vec3 },
      };
      if (Math.abs(yaw) > 1e-8) tf = rotateThroatFrameYaw(u, tf, yaw);
      this.chart = { kind: 'throat', anomalyId: this.bagAnomaly.id, ell, u, frame: tf };
      this.pitch = Math.max(-1.42, Math.min(1.42, pitch));
      this.recordTrail(true);
      return;
    }

    const anom = this.kind === 'rp3' ? this.rp3Anomaly : this.primaryWormhole;
    const L = anom.coeffs.halfLength;
    const ell = Math.max(-0.98, Math.min(0.98, ellFrac)) * L;
    const u: Vec3 = [0, 0, 1];
    let tf = {
      right: { vEll: 0, vPerp: [1, 0, 0] as Vec3 },
      up: { vEll: 0, vPerp: [0, 1, 0] as Vec3 },
      back: { vEll: -1, vPerp: [0, 0, 0] as Vec3 },
    };
    if (Math.abs(yaw) > 1e-8) tf = rotateThroatFrameYaw(u, tf, yaw);
    this.chart = { kind: 'throat', anomalyId: anom.id, ell, u, frame: tf };
    this.pitch = Math.max(-1.42, Math.min(1.42, pitch));
    this.enteredMouthSide = 'A';
    this.recordTrail(true);
  }

  look(dYaw: number, dPitch: number): void {
    this.pitch = Math.max(-1.42, Math.min(1.42, this.pitch + dPitch));
    if (Math.abs(dYaw) < 1e-10) return;
    if (this.chart.kind === 'exterior') {
      this.chart = { ...this.chart, frame: rotateFrameYaw(this.chart.frame, dYaw) };
    } else {
      this.chart = { ...this.chart, frame: rotateThroatFrameYaw(this.chart.u, this.chart.frame, dYaw) };
    }
  }

  dropMarker(): PlacedMarker | null {
    if (this.chart.kind !== 'exterior') return null;
    const { pos, frame } = this.chart;
    const fwdRaw: Vec3 = [-frame.back[0], 0, -frame.back[2]];
    const fwd = len3(fwdRaw) > 1e-5 ? norm3(fwdRaw) : ([0, 0, -1] as Vec3);
    const rRaw: Vec3 = [frame.right[0], 0, frame.right[2]];
    const right = len3(rRaw) > 1e-5 ? norm3(rRaw) : ([1, 0, 0] as Vec3);
    const marker: PlacedMarker = {
      id: this.nextMarkerId++,
      pos: [pos[0], 0, pos[2]],
      fwd,
      right,
      handedness: frameHandedness(frame),
      sheet: this.sheet,
    };
    if (this.markers.length >= MAX_MARKERS) this.markers.shift();
    this.markers.push(marker);
    return marker;
  }

  clearMarkers(): void {
    this.markers = [];
  }

  clearTrail(): void {
    this.trail = [];
    this.lastTrailPos = null;
    this.recordTrail(true);
  }

  private resolveExteriorCollision(prevPos: Vec3, nextPos: Vec3, grounded: boolean): Vec3 {
    const p: Vec3 = [...nextPos];
    const margin = 0.35;

    p[0] = Math.max(-COURTYARD_HALF + margin, Math.min(COURTYARD_HALF - margin, p[0]));
    p[2] = Math.max(-COURTYARD_HALF + margin, Math.min(COURTYARD_HALF - margin, p[2]));
    if (this.kind === 'pillar' && this.pillarCfg.mode === 'cosmic-string') {
      const r = Math.hypot(p[0], p[2]);
      const maxR = COURTYARD_HALF - margin;
      if (r > maxR && r > 1e-6) {
        p[0] = (p[0] / r) * maxR;
        p[2] = (p[2] / r) * maxR;
      }
    }
    if (grounded) {
      p[1] = EYE_HEIGHT;
    } else {
      p[1] = Math.max(0.45, Math.min(11.0, p[1]));
    }

    // Pavilion exterior masonry walls (ONLY in wormhole + Stone Room mode)
    if (this.kind === 'wormhole' && this.primaryWormhole.config.pavilionWalls) {
      const b = PAVILION_BOUNDS;
      const inOuterX = Math.abs(p[0]) < b.outerHalfX + margin;
      const inOuterY = p[1] < b.outerMaxY + margin;
      const inOuterZ = Math.abs(p[2]) < b.outerHalfZ + margin;
      if (inOuterX && inOuterY && inOuterZ) {
        const inPortalX = Math.abs(p[0]) < b.portalHalfX - 0.18;
        const inPortalY = p[1] < b.portalMaxY - 0.18;
        if (!(inPortalX && inPortalY)) {
          if (Math.abs(prevPos[0]) >= b.outerHalfX + margin - 0.05) {
            p[0] = Math.sign(prevPos[0] || 1) * (b.outerHalfX + margin);
          } else if (Math.abs(prevPos[2]) >= b.outerHalfZ + margin - 0.05) {
            if (Math.abs(prevPos[0]) < b.portalHalfX - 0.18 && prevPos[1] < b.portalMaxY - 0.18) {
              p[0] = Math.max(-(b.portalHalfX - 0.18), Math.min(b.portalHalfX - 0.18, p[0]));
            } else {
              p[2] = Math.sign(prevPos[2] || 1) * (b.outerHalfZ + margin);
            }
          } else if (Math.abs(prevPos[0]) < b.portalHalfX) {
            p[0] = Math.max(-(b.portalHalfX - 0.18), Math.min(b.portalHalfX - 0.18, p[0]));
            if (!grounded && p[1] > b.portalMaxY - 0.18) p[1] = b.portalMaxY - 0.18;
          } else {
            p[0] = prevPos[0];
            p[2] = prevPos[2];
          }
        }
      }
    }

    for (const [minX, maxX, minZ, maxZ] of LANDMARK_FOOTPRINTS) {
      if (p[0] > minX - margin && p[0] < maxX + margin && p[2] > minZ - margin && p[2] < maxZ + margin) {
        const dxMin = Math.abs(p[0] - (minX - margin));
        const dxMax = Math.abs(p[0] - (maxX + margin));
        const dzMin = Math.abs(p[2] - (minZ - margin));
        const dzMax = Math.abs(p[2] - (maxZ + margin));
        const m = Math.min(dxMin, dxMax, dzMin, dzMax);
        if (m === dxMin) p[0] = minX - margin;
        else if (m === dxMax) p[0] = maxX + margin;
        else if (m === dzMin) p[2] = minZ - margin;
        else p[2] = maxZ + margin;
      }
    }

    return p;
  }

  step(input: MoveInput): void {
    const { dt, fwd, strafe, rise, speed, grounded } = input;
    const mag = Math.hypot(strafe, grounded ? 0 : rise, fwd);
    if (mag < 1e-6 || dt <= 0) return;

    const ds = Math.min(1.0, mag) * speed * dt;
    const lr = strafe;
    let lu = grounded ? 0 : rise;
    let lb = -fwd;
    if (!grounded && Math.abs(this.pitch) > 1e-6) {
      const cp = Math.cos(this.pitch);
      const sp = Math.sin(this.pitch);
      const f = -lb;
      lb = -(f * cp);
      lu = lu + f * sp;
    }
    const localDir = norm3([lr, lu, lb]);

    if (this.chart.kind === 'exterior') {
      const worldDir = norm3(combineFrameVec(this.chart.frame, localDir));
      const p0 = this.chart.pos;
      const rawNext = addScaled3(p0, worldDir, ds);
      const p1 = this.resolveExteriorCollision(p0, rawNext, grounded);

      // Pillar anomaly (strictly flat exterior R^3 with branch cut or cosmic-string wedge)
      if (this.kind === 'pillar') {
        const res = resolvePillarTransition(this.pillarCfg, p0, p1, this.chart.frame, this.sheet);
        const upSign = res.frame.up[1] < 0 ? -1 : 1;
        const nextFrame = grounded
          ? orthonormalizeFrame({ right: res.frame.right, up: [0, upSign, 0], back: res.frame.back })
          : res.frame;
        this.chart = { kind: 'exterior', pos: res.pos, frame: nextFrame };
        this.sheet = res.sheet;
        if (res.crossed) {
          this.crossings += 1;
          this.holonomyDeg += res.deltaHolonomyDeg;
        }
        this.recordTrail(false);
        return;
      }

      // Radial spherical-mouth anomalies (Wormhole, RP^3, Bag of Gold)
      const anom = this.activeRadialAnomaly();
      let bestT = 2;
      let hitMouthId: string | null = null;
      if (anom) {
        for (const m of anom.mouths()) {
          const t = segmentSphereEntryT(p0, p1, m.center, m.radius);
          if (t !== null && t < bestT) {
            bestT = t;
            hitMouthId = m.id;
          }
        }
      }

      if (anom && hitMouthId) {
        const entryPos = addScaled3(p0, sub3(p1, p0), bestT);
        const enterChart = anom.enter(hitMouthId, entryPos, this.chart.frame);
        this.enteredMouthSide = hitMouthId.endsWith(':A') ? 'A' : 'B';
        const remaining = ds * Math.max(0, 1 - bestT);
        if (remaining > 1e-6) {
          const res = anom.stepGeodesic(enterChart, localDir, remaining, grounded);
          this.chart = res.chart;
          if (res.exitedMouthId) {
            if (this.kind === 'wormhole') {
              const exitSide = res.exitedMouthId.endsWith(':A') ? 'A' : 'B';
              if (this.enteredMouthSide && exitSide !== this.enteredMouthSide) this.crossings += 1;
            } else if (res.crossedThrough) {
              this.crossings += 1;
            }
            this.enteredMouthSide = null;
          }
        } else {
          this.chart = enterChart;
        }
      } else {
        const upSign = this.chart.frame.up[1] < 0 ? -1 : 1;
        const nextFrame = grounded
          ? orthonormalizeFrame({ right: this.chart.frame.right, up: [0, upSign, 0], back: this.chart.frame.back })
          : this.chart.frame;
        this.chart = { kind: 'exterior', pos: p1, frame: nextFrame };
      }
    } else {
      const anom = this.activeRadialAnomaly();
      if (anom) {
        const res = anom.stepGeodesic(this.chart, localDir, ds, grounded);
        this.chart = res.chart;
        if (res.exitedMouthId) {
          if (this.kind === 'wormhole') {
            const exitSide = res.exitedMouthId.endsWith(':A') ? 'A' : 'B';
            if (this.enteredMouthSide && exitSide !== this.enteredMouthSide) this.crossings += 1;
          } else if (res.crossedThrough) {
            this.crossings += 1;
          }
          this.enteredMouthSide = null;
        }
      }
    }

    this.recordTrail(false);
  }

  cameraBasis(): {
    inThroat: boolean;
    pos: Vec3;
    ell: number;
    u: Vec3;
    extRight: Vec3;
    extUp: Vec3;
    extFwd: Vec3;
    thRightEll: number;
    thRightPerp: Vec3;
    thUpEll: number;
    thUpPerp: Vec3;
    thFwdEll: number;
    thFwdPerp: Vec3;
  } {
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);

    if (this.chart.kind === 'exterior') {
      const f = this.chart.frame;
      const fwd0: Vec3 = [-f.back[0], -f.back[1], -f.back[2]];
      const fwd: Vec3 = [
        cp * fwd0[0] + sp * f.up[0],
        cp * fwd0[1] + sp * f.up[1],
        cp * fwd0[2] + sp * f.up[2],
      ];
      const up: Vec3 = [
        -sp * fwd0[0] + cp * f.up[0],
        -sp * fwd0[1] + cp * f.up[1],
        -sp * fwd0[2] + cp * f.up[2],
      ];
      return {
        inThroat: false,
        pos: this.chart.pos,
        ell: 0,
        u: [0, 0, 1],
        extRight: f.right,
        extUp: up,
        extFwd: fwd,
        thRightEll: 0,
        thRightPerp: [1, 0, 0],
        thUpEll: 0,
        thUpPerp: [0, 1, 0],
        thFwdEll: 1,
        thFwdPerp: [0, 0, 0],
      };
    }

    const tf = this.chart.frame;
    const fwdEll0 = -tf.back.vEll;
    const fwdPerp0: Vec3 = [-tf.back.vPerp[0], -tf.back.vPerp[1], -tf.back.vPerp[2]];
    const fwdEll = cp * fwdEll0 + sp * tf.up.vEll;
    const fwdPerp: Vec3 = [
      cp * fwdPerp0[0] + sp * tf.up.vPerp[0],
      cp * fwdPerp0[1] + sp * tf.up.vPerp[1],
      cp * fwdPerp0[2] + sp * tf.up.vPerp[2],
    ];
    const upEll = -sp * fwdEll0 + cp * tf.up.vEll;
    const upPerp: Vec3 = [
      -sp * fwdPerp0[0] + cp * tf.up.vPerp[0],
      -sp * fwdPerp0[1] + cp * tf.up.vPerp[1],
      -sp * fwdPerp0[2] + cp * tf.up.vPerp[2],
    ];
    return {
      inThroat: true,
      pos: [0, EYE_HEIGHT, 0],
      ell: this.chart.ell,
      u: this.chart.u,
      extRight: [1, 0, 0],
      extUp: [0, 1, 0],
      extFwd: [0, 0, -1],
      thRightEll: tf.right.vEll,
      thRightPerp: tf.right.vPerp,
      thUpEll: upEll,
      thUpPerp: upPerp,
      thFwdEll: fwdEll,
      thFwdPerp: fwdPerp,
    };
  }

  diagnostic(): DiagnosticSnapshot {
    const anom = this.activeRadialAnomaly();
    const properLength = anom ? anom.properLength() : 0;
    const minCirc = anom ? anom.minCircumference() : 2 * Math.PI * this.pillarCfg.coreRadius;
    const maxCirc = this.kind === 'bag' ? this.bagAnomaly.maxCircumference() : (anom ? anom.mouthCircumference() : 2 * Math.PI * this.pillarCfg.coreRadius);
    const mouthCirc = anom ? anom.mouthCircumference() : 2 * Math.PI * this.pillarCfg.coreRadius;
    const volumeRatio = this.kind === 'bag' ? this.bagAnomaly.volumeRatio() : null;

    if (this.chart.kind === 'exterior') {
      const det = frameDeterminant(this.chart.frame);
      return {
        anomalyKind: this.kind,
        chartKind: 'exterior',
        pos: [...this.chart.pos],
        ell: null,
        localRadius: null,
        handedness: det >= 0 ? 1 : -1,
        inverted: this.chart.frame.up[1] < -0.2,
        sheet: this.sheet,
        holonomyDeg: this.holonomyDeg,
        frameDet: det,
        crossings: this.crossings,
        markerCount: this.markers.length,
        properLength,
        minCircumference: minCirc,
        maxCircumference: maxCirc,
        mouthCircumference: mouthCirc,
        volumeRatio,
      };
    }

    const prev = anom ? anom.toExteriorPreview(this.chart) : null;
    const pos = prev ? prev.pos : ([0, EYE_HEIGHT, 0] as Vec3);
    let rNow = 1;
    let handedness: 1 | -1 = 1;
    let inverted = false;

    if (this.kind === 'wormhole') {
      rNow = evalThroatRadius(this.primaryWormhole.coeffs, this.chart.ell).r;
      handedness = this.primaryWormhole.localChartParity(this.chart.u, this.chart.frame, this.chart.ell);
    } else if (this.kind === 'rp3') {
      rNow = evalThroatRadius(this.rp3Anomaly.coeffs, this.chart.ell).r;
      handedness = 1;
      inverted = prev ? prev.frame.up[1] < -0.2 : false;
    } else if (this.kind === 'bag') {
      rNow = evalBagRadius(this.bagAnomaly.coeffs, this.chart.ell).r;
      handedness = 1;
    }

    return {
      anomalyKind: this.kind,
      chartKind: 'throat',
      pos,
      ell: this.chart.ell,
      localRadius: rNow,
      handedness,
      inverted,
      sheet: this.sheet,
      holonomyDeg: this.holonomyDeg,
      frameDet: handedness,
      crossings: this.crossings,
      markerCount: this.markers.length,
      properLength,
      minCircumference: minCirc,
      maxCircumference: maxCirc,
      mouthCircumference: mouthCirc,
      volumeRatio,
    };
  }

  private recordTrail(force: boolean): void {
    const diag = this.diagnostic();
    if (!force && this.lastTrailPos) {
      const dx = diag.pos[0] - this.lastTrailPos[0];
      const dz = diag.pos[2] - this.lastTrailPos[2];
      if (dx * dx + dz * dz < 0.08 * 0.08) return;
    }
    this.lastTrailPos = [...diag.pos];
    this.trail.push({
      chartKind: diag.chartKind,
      pos: [...diag.pos],
      ell: diag.ell,
      handedness: diag.handedness,
      sheet: diag.sheet,
      inverted: diag.inverted,
    });
    if (this.trail.length > MAX_TRAIL_POINTS) this.trail.shift();
  }
}
