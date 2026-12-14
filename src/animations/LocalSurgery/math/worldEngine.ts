/**
 * Multi-anomaly flat-R^3 world engine: manages the walker's exact spatial state
 * (chart, position, orthonormal frame, look pitch), persistent chiral markers,
 * exterior courtyard collisions, and diagnostic trail recording.
 *
 * Completely independent of React and WebGL so all physics, geodesics,
 * orientation reversal, and marker persistence can be unit-tested in Vitest.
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
  /** Forward/backward input in [-1, 1]. */
  fwd: number;
  /** Right/left strafe input in [-1, 1]. */
  strafe: number;
  /** Up/down input in [-1, 1] (used in fly mode). */
  rise: number;
  /** Walking/flying speed in meters per second. */
  speed: number;
  /** True for grounded walking (equatorial plane inside throat), false for free 3D flight. */
  grounded: boolean;
}

export interface DiagnosticSnapshot {
  chartKind: 'exterior' | 'throat';
  pos: Vec3;
  ell: number | null;
  localRadius: number | null;
  handedness: 1 | -1;
  frameDet: number;
  crossings: number;
  markerCount: number;
  properLength: number;
  minCircumference: number;
  mouthCircumference: number;
}

/** Ray-sphere entry intersection for segment p0 -> p1 entering sphere (center, radius). */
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
  private anomalies: LocalizedAnomaly[];
  private primaryWormhole: SmoothWormholeAnomaly;
  private chart: SpatialChart;
  private pitch = 0;
  private markers: PlacedMarker[] = [];
  private nextMarkerId = 1;
  private trail: TrailPoint[] = [];
  private crossings = 0;
  private enteredMouthSide: 'A' | 'B' | null = null;
  private lastTrailPos: Vec3 | null = null;

  constructor(wormholeConfig?: Partial<WormholeConfig>) {
    this.primaryWormhole = new SmoothWormholeAnomaly(wormholeConfig);
    this.anomalies = [this.primaryWormhole];
    this.chart = {
      kind: 'exterior',
      pos: [0, EYE_HEIGHT, 12.2],
      frame: identityFrame(),
    };
    this.recordTrail(true);
  }

  get wormhole(): SmoothWormholeAnomaly {
    return this.primaryWormhole;
  }

  getState(): { chart: SpatialChart; pitch: number; markers: readonly PlacedMarker[]; trail: readonly TrailPoint[]; crossings: number } {
    return {
      chart: this.chart,
      pitch: this.pitch,
      markers: this.markers,
      trail: this.trail,
      crossings: this.crossings,
    };
  }

  /** Replace the primary wormhole configuration cleanly (if walker is inside, rescale ell proportionally). */
  updateWormhole(patch: Partial<WormholeConfig>): void {
    const oldL = this.primaryWormhole.coeffs.halfLength;
    const merged: WormholeConfig = { ...this.primaryWormhole.config, ...patch };
    this.primaryWormhole = new SmoothWormholeAnomaly(merged);
    this.anomalies = [this.primaryWormhole];
    if (this.chart.kind === 'throat' && this.chart.anomalyId === this.primaryWormhole.id) {
      const frac = Math.max(-0.98, Math.min(0.98, this.chart.ell / oldL));
      this.chart = {
        ...this.chart,
        ell: frac * this.primaryWormhole.coeffs.halfLength,
      };
    }
  }

  /** Reset walker to the South courtyard entrance facing North with right-handed frame. */
  recenter(pos: Vec3 = [0, EYE_HEIGHT, 12.2], yaw = 0, pitch = 0): void {
    this.chart = {
      kind: 'exterior',
      pos: [...pos],
      frame: rotateFrameYaw(identityFrame(), yaw),
    };
    this.pitch = Math.max(-1.42, Math.min(1.42, pitch));
    this.enteredMouthSide = null;
    this.trail = [];
    this.lastTrailPos = null;
    this.recordTrail(true);
  }

  /** Directly place the walker inside the throat (for debug poses, screenshots, and tests). */
  setThroatPose(ellFrac: number, yaw = 0, pitch = 0): void {
    const L = this.primaryWormhole.coeffs.halfLength;
    const ell = Math.max(-0.98, Math.min(0.98, ellFrac)) * L;
    // Standard frame at Mouth A entering North along +ell:
    //   right = (0, (1,0,0)), up = (0, (0,1,0)), back = (-1, (0,0,0))
    const u: Vec3 = [0, 0, 1];
    let tf = {
      right: { vEll: 0, vPerp: [1, 0, 0] as Vec3 },
      up: { vEll: 0, vPerp: [0, 1, 0] as Vec3 },
      back: { vEll: -1, vPerp: [0, 0, 0] as Vec3 },
    };
    if (Math.abs(yaw) > 1e-8) {
      tf = rotateThroatFrameYaw(u, tf, yaw);
    }
    this.chart = {
      kind: 'throat',
      anomalyId: this.primaryWormhole.id,
      ell,
      u,
      frame: tf,
    };
    this.pitch = Math.max(-1.42, Math.min(1.42, pitch));
    this.enteredMouthSide = 'A';
    this.recordTrail(true);
  }

  /** Turn the walker intrinsically (positive dYaw turns toward the walker's own left hand). */
  look(dYaw: number, dPitch: number): void {
    this.pitch = Math.max(-1.42, Math.min(1.42, this.pitch + dPitch));
    if (Math.abs(dYaw) < 1e-10) return;
    if (this.chart.kind === 'exterior') {
      this.chart = {
        ...this.chart,
        frame: rotateFrameYaw(this.chart.frame, dYaw),
      };
    } else {
      this.chart = {
        ...this.chart,
        frame: rotateThroatFrameYaw(this.chart.u, this.chart.frame, dYaw),
      };
    }
  }

  /** Place a persistent chiral F-marker at the walker's current exterior courtyard position. */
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
    };
    if (this.markers.length >= MAX_MARKERS) {
      this.markers.shift();
    }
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

  /** Exterior solid collision clamp (courtyard walls, pavilion exterior casing, landmark bases). */
  private resolveExteriorCollision(prevPos: Vec3, nextPos: Vec3, grounded: boolean): Vec3 {
    const p: Vec3 = [...nextPos];
    const margin = 0.35;

    // Courtyard perimeter walls
    p[0] = Math.max(-COURTYARD_HALF + margin, Math.min(COURTYARD_HALF - margin, p[0]));
    p[2] = Math.max(-COURTYARD_HALF + margin, Math.min(COURTYARD_HALF - margin, p[2]));
    if (grounded) {
      p[1] = EYE_HEIGHT;
    } else {
      p[1] = Math.max(0.45, Math.min(11.0, p[1]));
    }

    // Pavilion exterior masonry walls (only when pavilionWalls enabled)
    if (this.primaryWormhole.config.pavilionWalls) {
      const b = PAVILION_BOUNDS;
      const inOuterX = Math.abs(p[0]) < b.outerHalfX + margin;
      const inOuterY = p[1] < b.outerMaxY + margin;
      const inOuterZ = Math.abs(p[2]) < b.outerHalfZ + margin;
      if (inOuterX && inOuterY && inOuterZ) {
        // Inside the open entrance tunnel? Allow smooth passage into Mouth A or Mouth B!
        const inPortalX = Math.abs(p[0]) < b.portalHalfX - 0.18;
        const inPortalY = p[1] < b.portalMaxY - 0.18;
        if (!(inPortalX && inPortalY)) {
          // Push out smoothly along the axis that was outside in prevPos
          if (Math.abs(prevPos[0]) >= b.outerHalfX + margin - 0.05) {
            p[0] = Math.sign(prevPos[0] || 1) * (b.outerHalfX + margin);
          } else if (Math.abs(prevPos[2]) >= b.outerHalfZ + margin - 0.05) {
            // Near archway jambs: if approaching the portal opening, guide into the opening or stop at jamb
            if (Math.abs(prevPos[0]) < b.portalHalfX - 0.18 && prevPos[1] < b.portalMaxY - 0.18) {
              p[0] = Math.max(-(b.portalHalfX - 0.18), Math.min(b.portalHalfX - 0.18, p[0]));
            } else {
              p[2] = Math.sign(prevPos[2] || 1) * (b.outerHalfZ + margin);
            }
          } else if (Math.abs(prevPos[0]) < b.portalHalfX) {
            // Inside the portal alcove hitting the side jamb wall
            p[0] = Math.max(-(b.portalHalfX - 0.18), Math.min(b.portalHalfX - 0.18, p[0]));
            if (!grounded && p[1] > b.portalMaxY - 0.18) p[1] = b.portalMaxY - 0.18;
          } else {
            p[0] = prevPos[0];
            p[2] = prevPos[2];
          }
        }
      }
    }

    // Solid courtyard landmark bases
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

  /** Advance the walker by one simulation step along exact geodesics. */
  step(input: MoveInput): void {
    const { dt, fwd, strafe, rise, speed, grounded } = input;
    const mag = Math.hypot(strafe, grounded ? 0 : rise, fwd);
    if (mag < 1e-6 || dt <= 0) return;

    const ds = Math.min(1.0, mag) * speed * dt;
    // Local direction in frame coordinates (right, up, back) where forward = -back:
    const lr = strafe;
    let lu = grounded ? 0 : rise;
    let lb = -fwd;
    if (!grounded && Math.abs(this.pitch) > 1e-6) {
      // In fly mode, pitch tilts forward/up
      const cp = Math.cos(this.pitch);
      const sp = Math.sin(this.pitch);
      const f = -lb;
      const newF = f * cp;
      const newU = lu + f * sp;
      lb = -newF;
      lu = newU;
    }
    const localDir = norm3([lr, lu, lb]);

    if (this.chart.kind === 'exterior') {
      const worldDir = norm3(combineFrameVec(this.chart.frame, localDir));
      const p0 = this.chart.pos;
      const rawNext = addScaled3(p0, worldDir, ds);
      const p1 = this.resolveExteriorCollision(p0, rawNext, grounded);

      // Check whether the segment p0 -> p1 enters any localized anomaly mouth!
      let bestT = 2;
      let hitAnomaly: LocalizedAnomaly | null = null;
      let hitMouthId: string | null = null;
      for (const anom of this.anomalies) {
        for (const m of anom.mouths()) {
          const t = segmentSphereEntryT(p0, p1, m.center, m.radius);
          if (t !== null && t < bestT) {
            bestT = t;
            hitAnomaly = anom;
            hitMouthId = m.id;
          }
        }
      }

      if (hitAnomaly && hitMouthId) {
        const entryPos = addScaled3(p0, sub3(p1, p0), bestT);
        const enterChart = hitAnomaly.enter(hitMouthId, entryPos, this.chart.frame);
        this.enteredMouthSide = hitMouthId.endsWith(':A') ? 'A' : 'B';
        const remaining = ds * Math.max(0, 1 - bestT);
        if (remaining > 1e-6) {
          const res = hitAnomaly.stepGeodesic(enterChart, localDir, remaining, grounded);
          this.chart = res.chart;
          if (res.exitedMouthId) {
            const exitSide = res.exitedMouthId.endsWith(':A') ? 'A' : 'B';
            if (this.enteredMouthSide && exitSide !== this.enteredMouthSide) this.crossings += 1;
            this.enteredMouthSide = null;
          }
        } else {
          this.chart = enterChart;
        }
      } else {
        // Stay cleanly in exterior flat R^3
        const nextFrame = grounded
          ? orthonormalizeFrame({ right: this.chart.frame.right, up: [0, 1, 0], back: this.chart.frame.back })
          : this.chart.frame;
        this.chart = { kind: 'exterior', pos: p1, frame: nextFrame };
      }
    } else {
      const curChart = this.chart;
      const anom = this.anomalies.find((a) => a.id === curChart.anomalyId);
      if (anom) {
        const res = anom.stepGeodesic(curChart, localDir, ds, grounded);
        this.chart = res.chart;
        if (res.exitedMouthId) {
          const exitSide = res.exitedMouthId.endsWith(':A') ? 'A' : 'B';
          if (this.enteredMouthSide && exitSide !== this.enteredMouthSide) this.crossings += 1;
          this.enteredMouthSide = null;
        }
      }
    }

    this.recordTrail(false);
  }

  /**
   * Compute the camera's exact orthonormal basis (including pitch around local `right`)
   * in the walker's current chart, ready to feed straight into the geodesic ray-tracer.
   */
  cameraBasis(): {
    inThroat: boolean;
    pos: Vec3;
    ell: number;
    u: Vec3;
    /** For exterior: right/up/fwd in R^3. For throat: encoded as (wEll, wPerp) for each axis. */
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
    if (this.chart.kind === 'exterior') {
      const det = frameDeterminant(this.chart.frame);
      return {
        chartKind: 'exterior',
        pos: [...this.chart.pos],
        ell: null,
        localRadius: null,
        handedness: det >= 0 ? 1 : -1,
        frameDet: det,
        crossings: this.crossings,
        markerCount: this.markers.length,
        properLength: this.primaryWormhole.properLength(),
        minCircumference: this.primaryWormhole.minCircumference(),
        mouthCircumference: this.primaryWormhole.mouthCircumference(),
      };
    }
    const prev = this.primaryWormhole.toExteriorPreview(this.chart);
    const parity = this.primaryWormhole.localChartParity(this.chart.u, this.chart.frame, this.chart.ell);
    const r = evalThroatRadius(this.primaryWormhole.coeffs, this.chart.ell).r;
    return {
      chartKind: 'throat',
      pos: prev ? prev.pos : [0, EYE_HEIGHT, 0],
      ell: this.chart.ell,
      localRadius: r,
      handedness: parity,
      frameDet: parity,
      crossings: this.crossings,
      markerCount: this.markers.length,
      properLength: this.primaryWormhole.properLength(),
      minCircumference: this.primaryWormhole.minCircumference(),
      mouthCircumference: this.primaryWormhole.mouthCircumference(),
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
    });
    if (this.trail.length > MAX_TRAIL_POINTS) {
      this.trail.shift();
    }
  }
}
