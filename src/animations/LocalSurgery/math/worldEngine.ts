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
import {
  DEFAULT_RING_CONFIG,
  resolveRingTransition,
  type RingConfig,
} from './ringAnomaly';
import {
  DEFAULT_SCREW_CONFIG,
  resolveScrewTransition,
  screwStoryIndex,
  type ScrewConfig,
} from './screwAnomaly';
import {
  DEFAULT_FLAT_MIRROR_CONFIG,
  DEFAULT_SCALE_PORTAL_CONFIG,
  resolveFlatMirrorTransition,
  resolveScalePortalTransition,
  type FlatMirrorConfig,
  type ScalePortalConfig,
} from './flatPortalAnomaly';
import {
  DEFAULT_TWIN_HOOPS_CONFIG,
  resolveTwinHoopsTransition,
  type Sheet3,
  type TwinHoopsConfig,
} from './twinHoopsAnomaly';
import {
  DEFAULT_SADDLE_PILLAR_CONFIG,
  resolveSaddlePillarTransition,
  type SaddlePillarConfig,
} from './saddlePillarAnomaly';
import {
  DEFAULT_QUARTER_TURN_CONFIG,
  resolveQuarterTurnTransition,
  rotateZQuarterSteps,
  wallSideFromUp,
  wallUpVec,
  type QuarterTurnConfig,
} from './quarterTurnAnomaly';
import {
  ARBORETUM_OBSTACLES,
  ARBORETUM_WAYPOINTS,
  DEFAULT_ARBORETUM_CONFIG,
  resolveArboretumFlatTransition,
  type ArboretumConfig,
  type ArboretumSpecimenId,
} from './arboretumAnomaly';
import {
  DEFAULT_SMOOTH_TWIST_CONFIG,
  stepSmoothTwistGeodesic,
  TWIST_HALL_HALF_X,
  TWIST_HALL_HALF_Z,
  TWIST_HALL_HEIGHT,
  type SmoothTwistConfig,
} from './smoothTwistAnomaly';

export type AnomalyKind =
  | 'arboretum'
  | 'smooth-twist'
  | 'wormhole'
  | 'flat-mirror'
  | 'rp3'
  | 'bag'
  | 'scale-portal'
  | 'ring'
  | 'twin-hoops'
  | 'screw'
  | 'quarter-turn'
  | 'saddle-pillar'
  | 'pillar';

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
  sheet: Sheet3;
  holonomyDeg: number;
  story: number;
  walkerScale: number;
  wallSide: 0 | 1 | 2 | 3;
  activeThroatKind: 'none' | 'wormhole' | 'rp3' | 'bag';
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
  private arbRp3Anomaly: RP3AntipodalAnomaly;
  private arbBagAnomaly: BagOfGoldAnomaly;
  private arbWormholeAnomaly: SmoothWormholeAnomaly;
  private pillarCfg: PillarConfig;
  private ringCfg: RingConfig;
  private screwCfg: ScrewConfig;
  private scalePortalCfg: ScalePortalConfig;
  private flatMirrorCfg: FlatMirrorConfig;
  private twinHoopsCfg: TwinHoopsConfig;
  private saddlePillarCfg: SaddlePillarConfig;
  private quarterTurnCfg: QuarterTurnConfig;
  private arboretumCfg: ArboretumConfig;
  private smoothTwistCfg: SmoothTwistConfig;

  private chart: SpatialChart;
  private pitch = 0;
  private sheet: Sheet3 = 0;
  private holonomyDeg = 0;
  private walkerScale = 1.0;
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
    this.arboretumCfg = { ...DEFAULT_ARBORETUM_CONFIG };
    this.arbRp3Anomaly = new RP3AntipodalAnomaly({
      id: 'arb-rp3',
      center: this.arboretumCfg.rp3Center,
      rOut: this.arboretumCfg.sphereRadius,
      rMin: this.arboretumCfg.throatRMin,
      lengthFactor: this.arboretumCfg.throatLengthFactor,
    });
    this.arbBagAnomaly = new BagOfGoldAnomaly({
      id: 'arb-bag',
      center: this.arboretumCfg.bagCenter,
      rOut: this.arboretumCfg.sphereRadius,
      bulgeFactor: 2.35,
      neckRatio: 0.82,
    });
    this.arbWormholeAnomaly = new SmoothWormholeAnomaly({
      id: 'arb-wormhole',
      mouthACenter: this.arboretumCfg.wormholeA,
      mouthBCenter: this.arboretumCfg.wormholeB,
      rOut: this.arboretumCfg.sphereRadius,
      rMin: this.arboretumCfg.throatRMin,
      lengthFactor: this.arboretumCfg.throatLengthFactor,
      gluing: 'non-orientable',
      pavilionWalls: false,
    });
    this.pillarCfg = { ...DEFAULT_PILLAR_CONFIG };
    this.ringCfg = { ...DEFAULT_RING_CONFIG };
    this.screwCfg = { ...DEFAULT_SCREW_CONFIG };
    this.scalePortalCfg = { ...DEFAULT_SCALE_PORTAL_CONFIG };
    this.flatMirrorCfg = { ...DEFAULT_FLAT_MIRROR_CONFIG };
    this.twinHoopsCfg = { ...DEFAULT_TWIN_HOOPS_CONFIG };
    this.saddlePillarCfg = { ...DEFAULT_SADDLE_PILLAR_CONFIG };
    this.quarterTurnCfg = { ...DEFAULT_QUARTER_TURN_CONFIG };
    this.smoothTwistCfg = { ...DEFAULT_SMOOTH_TWIST_CONFIG };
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

  get arbRp3(): RP3AntipodalAnomaly {
    return this.arbRp3Anomaly;
  }

  get arbBag(): BagOfGoldAnomaly {
    return this.arbBagAnomaly;
  }

  get arbWormhole(): SmoothWormholeAnomaly {
    return this.arbWormholeAnomaly;
  }

  get pillar(): PillarConfig {
    return this.pillarCfg;
  }

  get ring(): RingConfig {
    return this.ringCfg;
  }

  get screw(): ScrewConfig {
    return this.screwCfg;
  }

  get scalePortal(): ScalePortalConfig {
    return this.scalePortalCfg;
  }

  get flatMirror(): FlatMirrorConfig {
    return this.flatMirrorCfg;
  }

  get twinHoops(): TwinHoopsConfig {
    return this.twinHoopsCfg;
  }

  get saddlePillar(): SaddlePillarConfig {
    return this.saddlePillarCfg;
  }

  get quarterTurn(): QuarterTurnConfig {
    return this.quarterTurnCfg;
  }

  get arboretum(): ArboretumConfig {
    return this.arboretumCfg;
  }

  get smoothTwist(): SmoothTwistConfig {
    return this.smoothTwistCfg;
  }

  private activeRadialAnomalies(): LocalizedAnomaly[] {
    if (this.kind === 'wormhole') return [this.primaryWormhole];
    if (this.kind === 'rp3') return [this.rp3Anomaly];
    if (this.kind === 'bag') return [this.bagAnomaly];
    if (this.kind === 'arboretum') return [this.arbRp3Anomaly, this.arbBagAnomaly, this.arbWormholeAnomaly];
    return [];
  }

  private anomalyById(id: string): LocalizedAnomaly | null {
    if (id === this.primaryWormhole.id) return this.primaryWormhole;
    if (id === this.rp3Anomaly.id) return this.rp3Anomaly;
    if (id === this.bagAnomaly.id) return this.bagAnomaly;
    if (id === this.arbRp3Anomaly.id) return this.arbRp3Anomaly;
    if (id === this.arbBagAnomaly.id) return this.arbBagAnomaly;
    if (id === this.arbWormholeAnomaly.id) return this.arbWormholeAnomaly;
    return null;
  }

  private activeRadialAnomaly(): LocalizedAnomaly | null {
    if (this.chart.kind === 'throat') return this.anomalyById(this.chart.anomalyId);
    const list = this.activeRadialAnomalies();
    return list.length > 0 ? list[0] : null;
  }

  getState(): {
    anomalyKind: AnomalyKind;
    chart: SpatialChart;
    pitch: number;
    sheet: Sheet3;
    holonomyDeg: number;
    walkerScale: number;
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
      walkerScale: this.walkerScale,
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
    this.walkerScale = 1.0;
    this.crossings = 0;
    this.enteredMouthSide = null;
    this.markers = [];
    if (startPos) {
      this.recenter(startPos, 0, 0);
      return;
    }
    if (kind === 'arboretum') {
      // Grand South Arrival Terrace overlooking the 56m x 56m 7-specimen Portal Arboretum!
      this.recenter([0, EYE_HEIGHT, 15.8], 0, 0);
    } else if (kind === 'smooth-twist') {
      // Standing in flat R^3 facing the smooth localized twist metric centered at (0, 1.60, 0)
      this.recenter([0, TWIST_HALL_HEIGHT * 0.5, 7.6], 0, 0);
    } else if (kind === 'wormhole') {
      this.recenter([0, EYE_HEIGHT, this.primaryWormhole.config.pavilionWalls ? 12.2 : 8.6], 0, 0);
    } else if (kind === 'flat-mirror') {
      this.recenter([0, EYE_HEIGHT, 8.6], 0, 0);
    } else if (kind === 'scale-portal') {
      this.recenter([0, EYE_HEIGHT, 9.2], 0, 0);
    } else if (kind === 'ring') {
      this.recenter([0, EYE_HEIGHT, 6.2], 0, 0);
    } else if (kind === 'twin-hoops') {
      // Wide vantage framing BOTH Gold Hoop A (left, showing Sheet 2) & Silver Hoop B (right, transparent until crossed!)
      this.recenter([0, EYE_HEIGHT, 7.6], 0, 0);
    } else if (kind === 'screw') {
      this.recenter([4.8, EYE_HEIGHT, 4.4], 0.80, -0.06);
    } else if (kind === 'quarter-turn') {
      // Standing on Side 0 (Terracotta Floor y = -8.4, eye y = -6.84) at z = 7.6:
      // 4.0 m South of portal S (+3.6) and 3.8 m North of S2 (+11.4) so third-person cam starts clean!
      this.recenter([0, -this.quarterTurnCfg.atriumHalf + EYE_HEIGHT, 7.6], 0, 0);
    } else if (kind === 'saddle-pillar') {
      // Vantage slightly East looking past the marble column directly into the Hidden 5th Wedge!
      this.recenter([5.4, EYE_HEIGHT, 1.8], 1.18, 0);
    } else if (kind === 'pillar') {
      if (this.pillarCfg.mode === 'branch') {
        this.recenter([6.5, EYE_HEIGHT, 1.4], 1.38, 0);
      } else {
        this.recenter([0, EYE_HEIGHT, 13.0], 0, 0);
      }
    } else {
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

  updateRing(patch: Partial<RingConfig>): void {
    this.ringCfg = { ...this.ringCfg, ...patch };
  }

  updateScrew(patch: Partial<ScrewConfig>): void {
    const oldH = this.screwCfg.burgersH;
    this.screwCfg = { ...this.screwCfg, ...patch };
    if (this.kind === 'screw' && this.chart.kind === 'exterior' && Math.abs(this.screwCfg.burgersH - oldH) > 1e-6) {
      const st = screwStoryIndex(this.chart.pos[1], EYE_HEIGHT, oldH);
      this.chart = {
        ...this.chart,
        pos: [this.chart.pos[0], st * this.screwCfg.burgersH + EYE_HEIGHT, this.chart.pos[2]],
      };
    }
  }

  updateScalePortal(patch: Partial<ScalePortalConfig>): void {
    this.scalePortalCfg = { ...this.scalePortalCfg, ...patch };
  }

  updateFlatMirror(patch: Partial<FlatMirrorConfig>): void {
    this.flatMirrorCfg = { ...this.flatMirrorCfg, ...patch };
  }

  updateSmoothTwist(patch: Partial<SmoothTwistConfig>): void {
    this.smoothTwistCfg = { ...this.smoothTwistCfg, ...patch };
  }

  updateSaddlePillar(patch: Partial<SaddlePillarConfig>): void {
    this.saddlePillarCfg = { ...this.saddlePillarCfg, ...patch };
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
    this.walkerScale = 1.0;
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

  /** Jump straight in front of a named Arboretum specimen & plaque while preserving stacked topological states! */
  jumpToArboretumWaypoint(id: ArboretumSpecimenId): void {
    if (this.kind !== 'arboretum') return;
    const wp = ARBORETUM_WAYPOINTS.find((w) => w.id === id);
    if (!wp) return;
    // Preserve current handedness, inversion (up sign), sheet, and walkerScale!
    let upSign = 1;
    let hand: 1 | -1 = 1;
    if (this.chart.kind === 'exterior') {
      upSign = this.chart.frame.up[1] < 0 ? -1 : 1;
      hand = frameHandedness(this.chart.frame);
    }
    const baseFrame = orthonormalizeFrame({
      right: [hand * upSign, 0, 0],
      up: [0, upSign, 0],
      back: [0, 0, 1],
    });
    const frame = Math.abs(wp.yaw) > 1e-6 ? rotateFrameYaw(baseFrame, wp.yaw) : baseFrame;
    this.chart = {
      kind: 'exterior',
      pos: [wp.pos[0], EYE_HEIGHT * this.walkerScale, wp.pos[2]],
      frame,
    };
    this.pitch = 0;
    this.enteredMouthSide = null;
    this.recordTrail(true);
  }

  /** Jump straight onto one of the 4 Escher gravity decks while keeping dropped F markers intact. */
  jumpToQuarterTurnDeck(side: 0 | 1 | 2 | 3): void {
    if (this.kind !== 'quarter-turn') return;
    const H = this.quarterTurnCfg.atriumHalf;
    const pos = rotateZQuarterSteps([0, -H + EYE_HEIGHT, 7.6], side);
    const id = identityFrame();
    const frame = orthonormalizeFrame({
      right: rotateZQuarterSteps(id.right, side),
      up: wallUpVec(side),
      back: rotateZQuarterSteps(id.back, side),
    });
    this.chart = { kind: 'exterior', pos, frame };
    this.pitch = 0;
    this.enteredMouthSide = null;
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

    if (this.kind === 'quarter-turn') {
      const side = wallSideFromUp(frame.up);
      const mUp = wallUpVec(side);
      const H = this.quarterTurnCfg.atriumHalf;
      const mPos: Vec3 = side === 0 ? [pos[0], -H, pos[2]]
        : side === 1 ? [H, pos[1], pos[2]]
        : side === 2 ? [pos[0], H, pos[2]]
        : [-H, pos[1], pos[2]];
      const rawFwd: Vec3 = [-frame.back[0], -frame.back[1], -frame.back[2]];
      const fwdProj = addScaled3(rawFwd, mUp, -dot3(rawFwd, mUp));
      const fwd = len3(fwdProj) > 1e-5 ? norm3(fwdProj) : ([0, 0, -1] as Vec3);
      const rProj = addScaled3(frame.right, mUp, -dot3(frame.right, mUp));
      const right = len3(rProj) > 1e-5 ? norm3(rProj) : ([1, 0, 0] as Vec3);
      const marker: PlacedMarker = {
        id: this.nextMarkerId++,
        pos: mPos,
        fwd,
        right,
        up: mUp,
        handedness: frameHandedness(frame),
        sheet: 0,
        scale: 1.0,
      };
      if (this.markers.length >= MAX_MARKERS) this.markers.shift();
      this.markers.push(marker);
      return marker;
    }

    const fwdRaw: Vec3 = [-frame.back[0], 0, -frame.back[2]];
    const fwd = len3(fwdRaw) > 1e-5 ? norm3(fwdRaw) : ([0, 0, -1] as Vec3);
    const rRaw: Vec3 = [frame.right[0], 0, frame.right[2]];
    const right = len3(rRaw) > 1e-5 ? norm3(rRaw) : ([1, 0, 0] as Vec3);
    const inverted = frame.up[1] < -0.2;
    const floorY = this.kind === 'screw'
      ? screwStoryIndex(pos[1], EYE_HEIGHT, this.screwCfg.burgersH) * this.screwCfg.burgersH
      : (this.kind === 'rp3' && inverted
        ? 2 * EYE_HEIGHT
        : (this.kind === 'smooth-twist' && inverted ? TWIST_HALL_HEIGHT : 0));
    const marker: PlacedMarker = {
      id: this.nextMarkerId++,
      pos: [pos[0], floorY, pos[2]],
      fwd,
      right,
      up: [0, (this.kind === 'rp3' || this.kind === 'smooth-twist') && inverted ? -1 : 1, 0],
      handedness: frameHandedness(frame),
      sheet: this.sheet,
      scale: this.kind === 'scale-portal' || this.kind === 'arboretum' ? this.walkerScale : 1.0,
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
    if (this.kind === 'screw' || this.kind === 'quarter-turn') {
      if (this.kind === 'screw' && !grounded) p[1] = Math.max(-24, Math.min(28, p[1]));
      return p;
    }

    const scale = this.kind === 'scale-portal' || this.kind === 'arboretum' ? this.walkerScale : 1.0;
    const margin = 0.35 * Math.min(1.0, Math.max(0.35, scale));
    const halfBound = this.kind === 'arboretum'
      ? this.arboretumCfg.parkHalf
      : this.kind === 'rp3'
        ? 16.0
        : COURTYARD_HALF;

    p[0] = Math.max(-halfBound + margin, Math.min(halfBound - margin, p[0]));
    p[2] = Math.max(-halfBound + margin, Math.min(halfBound - margin, p[2]));
    if ((this.kind === 'pillar' && this.pillarCfg.mode === 'cosmic-string') || this.kind === 'saddle-pillar') {
      const r = Math.hypot(p[0], p[2]);
      const maxR = COURTYARD_HALF - margin;
      if (r > maxR && r > 1e-6) {
        p[0] = (p[0] / r) * maxR;
        p[2] = (p[2] / r) * maxR;
      }
    }
    if (grounded) {
      p[1] = EYE_HEIGHT * scale;
    } else if (this.kind === 'rp3') {
      p[1] = Math.max(0.26, Math.min(2 * EYE_HEIGHT - 0.26, p[1]));
    } else {
      p[1] = Math.max(0.18 * scale, Math.min(14.0, p[1]));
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

    const rp3Columns: ReadonlyArray<[number, number, number, number]> = [
      [-6.85, -5.95, -10.45, -9.55], [-6.85, -5.95, -4.05, -3.15],
      [-6.85, -5.95, 3.15, 4.05], [-6.85, -5.95, 9.55, 10.45],
      [5.95, 6.85, -10.45, -9.55], [5.95, 6.85, -4.05, -3.15],
      [5.95, 6.85, 3.15, 4.05], [5.95, 6.85, 9.55, 10.45],
    ];
    const footprints = this.kind === 'arboretum'
      ? ARBORETUM_OBSTACLES
      : this.kind === 'rp3'
        ? rp3Columns
        : LANDMARK_FOOTPRINTS;
    for (const [minX, maxX, minZ, maxZ] of footprints) {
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

    const speedScale = this.kind === 'scale-portal' || this.kind === 'arboretum' ? this.walkerScale : 1.0;
    const ds = Math.min(1.0, mag) * speed * speedScale * dt;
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
      // Smooth Localized Twist Metric: integrate exact geodesic + Cartan Levi-Civita parallel transport!
      if (this.kind === 'smooth-twist') {
        const prevZ = this.chart.pos[2];
        const stepped = stepSmoothTwistGeodesic(
          this.smoothTwistCfg,
          this.chart.pos,
          this.chart.frame,
          localDir,
          ds,
          4,
        );
        const pNext: Vec3 = [
          Math.max(-TWIST_HALL_HALF_X + 0.55, Math.min(TWIST_HALL_HALF_X - 0.55, stepped.pos[0])),
          Math.max(0.36, Math.min(TWIST_HALL_HEIGHT - 0.36, stepped.pos[1])),
          Math.max(-TWIST_HALL_HALF_Z + 0.55, Math.min(TWIST_HALL_HALF_Z - 0.55, stepped.pos[2])),
        ];
        const rhoNext = Math.hypot(pNext[0], pNext[1] - this.smoothTwistCfg.centerY);
        const inZone = Math.abs(pNext[2]) < this.smoothTwistCfg.halfLength && rhoNext < this.smoothTwistCfg.rOut;
        if (grounded && !inZone && Math.abs(stepped.frame.up[1]) > 0.72) {
          pNext[1] += (this.smoothTwistCfg.centerY - pNext[1]) * 0.25;
        }
        if (rhoNext < this.smoothTwistCfg.rOut && ((prevZ >= 0 && pNext[2] < 0) || (prevZ <= 0 && pNext[2] > 0))) {
          this.crossings += 1;
        }
        const rollAngleDeg = Math.atan2(stepped.frame.up[0], stepped.frame.up[1]) * (180 / Math.PI);
        this.holonomyDeg = ((rollAngleDeg % 360) + 360) % 360;
        this.chart = { kind: 'exterior', pos: pNext, frame: stepped.frame };
        this.recordTrail(false);
        return;
      }

      const worldDir = norm3(combineFrameVec(this.chart.frame, localDir));
      const p0 = this.chart.pos;
      const rawNext = addScaled3(p0, worldDir, ds);
      const p1 = this.resolveExteriorCollision(p0, rawNext, grounded);

      // Pillar anomaly (strictly flat exterior R^3 with branch cut or cosmic-string wedge)
      if (this.kind === 'pillar') {
        const res = resolvePillarTransition(this.pillarCfg, p0, p1, this.chart.frame, this.sheet === 1 ? 1 : 0);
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

      // Hyperbolic Saddle Pillar (excess angle 360° + E via 2-chart isometric atlas)
      if (this.kind === 'saddle-pillar') {
        const res = resolveSaddlePillarTransition(this.saddlePillarCfg, p0, p1, this.chart.frame, this.sheet);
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

      // Branched Ring ("Through the Hoop"): strictly flat R^3 with circular disk sheet toggle
      if (this.kind === 'ring') {
        const res = resolveRingTransition(this.ringCfg, p0, p1, this.sheet === 1 ? 1 : 0);
        const upSign = this.chart.frame.up[1] < 0 ? -1 : 1;
        const nextFrame = grounded
          ? orthonormalizeFrame({ right: this.chart.frame.right, up: [0, upSign, 0], back: this.chart.frame.back })
          : this.chart.frame;
        this.chart = { kind: 'exterior', pos: res.pos, frame: nextFrame };
        this.sheet = res.sheet;
        if (res.crossed) this.crossings += 1;
        this.recordTrail(false);
        return;
      }

      // Non-Abelian Twin Hoops (S_3 3-sheet cover: Gold A=(0 1), Silver B=(1 2), AB != BA!)
      if (this.kind === 'twin-hoops') {
        const res = resolveTwinHoopsTransition(this.twinHoopsCfg, p0, p1, this.sheet);
        const upSign = this.chart.frame.up[1] < 0 ? -1 : 1;
        const nextFrame = grounded
          ? orthonormalizeFrame({ right: this.chart.frame.right, up: [0, upSign, 0], back: this.chart.frame.back })
          : this.chart.frame;
        this.chart = { kind: 'exterior', pos: res.pos, frame: nextFrame };
        this.sheet = res.sheet;
        if (res.crossedHoop) this.crossings += 1;
        this.recordTrail(false);
        return;
      }

      // Screw Dislocation: strictly flat multi-story cloister with vertical ±H translation across North cut
      if (this.kind === 'screw') {
        const res = resolveScrewTransition(this.screwCfg, p0, p1, grounded, EYE_HEIGHT);
        const upSign = this.chart.frame.up[1] < 0 ? -1 : 1;
        const nextFrame = grounded
          ? orthonormalizeFrame({ right: this.chart.frame.right, up: [0, upSign, 0], back: this.chart.frame.back })
          : this.chart.frame;
        this.chart = { kind: 'exterior', pos: res.pos, frame: nextFrame };
        if (res.crossed) this.crossings += 1;
        this.recordTrail(false);
        return;
      }

      // Quarter-Turn Wall-Walk Doorway (90° roll, order-4 Escher Atrium!)
      if (this.kind === 'quarter-turn') {
        const res = resolveQuarterTurnTransition(this.quarterTurnCfg, p0, p1, this.chart.frame, grounded, EYE_HEIGHT);
        this.chart = { kind: 'exterior', pos: res.pos, frame: res.frame };
        if (res.crossed) this.crossings += 1;
        this.recordTrail(false);
        return;
      }

      // Scale-Shift Portal (Sim(3) similarity doorways)
      if (this.kind === 'scale-portal') {
        const res = resolveScalePortalTransition(this.scalePortalCfg, p0, p1, this.walkerScale);
        this.walkerScale = res.walkerScale;
        const upSign = this.chart.frame.up[1] < 0 ? -1 : 1;
        const nextFrame = grounded
          ? orthonormalizeFrame({ right: this.chart.frame.right, up: [0, upSign, 0], back: this.chart.frame.back })
          : this.chart.frame;
        const nextPos: Vec3 = grounded ? [res.pos[0], EYE_HEIGHT * this.walkerScale, res.pos[2]] : res.pos;
        this.chart = { kind: 'exterior', pos: nextPos, frame: nextFrame };
        if (res.crossed) this.crossings += 1;
        this.recordTrail(false);
        return;
      }

      // Zero-Lensing Freestanding Mirror Doorway
      if (this.kind === 'flat-mirror') {
        const res = resolveFlatMirrorTransition(this.flatMirrorCfg, p0, p1, this.chart.frame);
        const upSign = res.frame.up[1] < 0 ? -1 : 1;
        const nextFrame = grounded
          ? orthonormalizeFrame({ right: res.frame.right, up: [0, upSign, 0], back: res.frame.back })
          : res.frame;
        this.chart = { kind: 'exterior', pos: res.pos, frame: nextFrame };
        if (res.crossed) this.crossings += 1;
        this.recordTrail(false);
        return;
      }

      // Portal Arboretum: check all 4 flat specimens (I Ring, II Mirror, III Scale, IV S_3 Hoop) first, then V/VI/VII spheres!
      let arbPos = p1;
      let arbFrame = this.chart.frame;
      if (this.kind === 'arboretum') {
        const flatRes = resolveArboretumFlatTransition(
          this.arboretumCfg,
          p0,
          p1,
          this.chart.frame,
          this.sheet,
          this.walkerScale,
        );
        arbPos = flatRes.pos;
        arbFrame = flatRes.frame;
        this.sheet = flatRes.sheet;
        this.walkerScale = flatRes.walkerScale;
        if (flatRes.crossed) {
          this.crossings += 1;
          const upSign = arbFrame.up[1] < 0 ? -1 : 1;
          const nextFrame = grounded
            ? orthonormalizeFrame({ right: arbFrame.right, up: [0, upSign, 0], back: arbFrame.back })
            : arbFrame;
          const nextPos: Vec3 = grounded
            ? [arbPos[0], EYE_HEIGHT * this.walkerScale, arbPos[2]]
            : arbPos;
          this.chart = { kind: 'exterior', pos: nextPos, frame: nextFrame };
          this.recordTrail(false);
          return;
        }
      }

      // Radial spherical-mouth anomalies (Wormhole, RP^3, Bag of Gold, and Arboretum spheres V/VI/VII)
      const radials = this.activeRadialAnomalies();
      let bestT = 2;
      let hitAnom: LocalizedAnomaly | null = null;
      let hitMouthId: string | null = null;
      for (const anom of radials) {
        for (const m of anom.mouths()) {
          const t = segmentSphereEntryT(p0, arbPos, m.center, m.radius);
          if (t !== null && t < bestT) {
            bestT = t;
            hitAnom = anom;
            hitMouthId = m.id;
          }
        }
      }

      if (hitAnom && hitMouthId) {
        const entryPos = addScaled3(p0, sub3(arbPos, p0), bestT);
        const enterChart = hitAnom.enter(hitMouthId, entryPos, arbFrame);
        this.enteredMouthSide = hitMouthId.endsWith(':A') ? 'A' : 'B';
        const remaining = ds * Math.max(0, 1 - bestT);
        const keepEq = grounded && (this.kind !== 'arboretum' || Math.abs(this.walkerScale - 1.0) < 0.05);
        if (remaining > 1e-6) {
          const res = hitAnom.stepGeodesic(enterChart, localDir, remaining, keepEq);
          this.chart = res.chart;
          if (res.exitedMouthId) {
            if (hitAnom.id === this.primaryWormhole.id || hitAnom.id === this.arbWormholeAnomaly.id) {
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
        const upSign = arbFrame.up[1] < 0 ? -1 : 1;
        const nextFrame = grounded
          ? orthonormalizeFrame({ right: arbFrame.right, up: [0, upSign, 0], back: arbFrame.back })
          : arbFrame;
        this.chart = { kind: 'exterior', pos: arbPos, frame: nextFrame };
      }
    } else {
      const anom = this.activeRadialAnomaly();
      if (anom) {
        const keepEq = grounded && (this.kind !== 'arboretum' || Math.abs(this.walkerScale - 1.0) < 0.05);
        const res = anom.stepGeodesic(this.chart, localDir, ds, keepEq);
        this.chart = res.chart;
        if (res.exitedMouthId) {
          if (anom.id === this.primaryWormhole.id || anom.id === this.arbWormholeAnomaly.id) {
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
      const story = this.kind === 'screw'
        ? screwStoryIndex(this.chart.pos[1], EYE_HEIGHT, this.screwCfg.burgersH)
        : 0;
      const wallSide = this.kind === 'quarter-turn' ? wallSideFromUp(this.chart.frame.up) : 0;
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
        story,
        walkerScale: this.walkerScale,
        wallSide,
        activeThroatKind: 'none',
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
    let activeThroatKind: 'none' | 'wormhole' | 'rp3' | 'bag' = 'none';

    if (this.chart.anomalyId === this.primaryWormhole.id || this.chart.anomalyId === this.arbWormholeAnomaly.id) {
      const wh = this.chart.anomalyId === this.arbWormholeAnomaly.id ? this.arbWormholeAnomaly : this.primaryWormhole;
      rNow = evalThroatRadius(wh.coeffs, this.chart.ell).r;
      handedness = wh.localChartParity(this.chart.u, this.chart.frame, this.chart.ell);
      inverted = prev ? prev.frame.up[1] < -0.2 : false;
      activeThroatKind = 'wormhole';
    } else if (this.chart.anomalyId === this.rp3Anomaly.id || this.chart.anomalyId === this.arbRp3Anomaly.id) {
      const rp = this.chart.anomalyId === this.arbRp3Anomaly.id ? this.arbRp3Anomaly : this.rp3Anomaly;
      rNow = evalThroatRadius(rp.coeffs, this.chart.ell).r;
      handedness = prev ? frameHandedness(prev.frame) : 1;
      inverted = prev ? prev.frame.up[1] < -0.2 : false;
      activeThroatKind = 'rp3';
    } else if (this.chart.anomalyId === this.bagAnomaly.id || this.chart.anomalyId === this.arbBagAnomaly.id) {
      const bg = this.chart.anomalyId === this.arbBagAnomaly.id ? this.arbBagAnomaly : this.bagAnomaly;
      rNow = evalBagRadius(bg.coeffs, this.chart.ell).r;
      handedness = prev ? frameHandedness(prev.frame) : 1;
      activeThroatKind = 'bag';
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
      story: 0,
      walkerScale: this.walkerScale,
      wallSide: 0,
      activeThroatKind,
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
      story: diag.story,
      scale: diag.walkerScale,
      wallSide: diag.wallSide,
    });
    if (this.trail.length > MAX_TRAIL_POINTS) this.trail.shift();
  }
}
