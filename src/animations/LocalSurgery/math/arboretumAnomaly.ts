/**
 * Grand Portal Arboretum (56m x 56m Open-World Museum of 7 Local Surgeries):
 *
 * Demonstrates genuine compositional local surgery across a grand sunlit
 * botanical sculpture park (`x, z in [-28, +28]`). Seven strictly disjoint
 * localized surgeries — each accompanied by its own carved limestone & bronze
 * museum specimen plaque — coexist seamlessly in ONE shared flat R^3 park:
 *
 *   I.   SW Front (-4.8, 1.56, +6.6):  Bronze Branched Ring (R = 1.45 m)
 *          Transposition A = (0 1): swaps Sheet 1 <-> Sheet 2 (zero lensing).
 *   II.  SE Front (+4.8, 0, +7.6 <-> +2.4): Flat Mirror Doorway
 *          Zero-lensing orientation-reversing handle (det: +1 <-> -1).
 *   III. West Wing (-14.5, 0, +2.4 <-> -3.6): Scale-Shift Portal (Sim(3))
 *          Shrinks by 0.5x going North through Portal A; grows 2x going South through B.
 *   IV.  East Wing (+14.5, 1.56, -0.6): Silver S_3 Twin Hoop (R = 1.48 m)
 *          Transposition B = (1 2): swaps Sheet 2 <-> Sheet 3 (fixes Sheet 1 —
 *          looks empty until you pass Specimen I first! AB != BA).
 *   V.   NW Gallery (-4.8, 1.56, -5.2): Floating RP^3 Antipodal Sphere (R = 1.48 m)
 *          Single-mouth antipodal surgery (G = -Id, 180° upside-down roll, det +1).
 *   VI.  NE Gallery (+4.8, 1.56, -5.2): Floating Bigger-Inside Bubble (Bag of Gold)
 *          Modest 3m sphere outside opening into a ~71x-volume 12-pillar vaulted rotunda!
 *   VII. North Lawns (-5.2, 1.56, -16.8) <-> (+5.2, 1.56, -16.8): Curved Mirror Wormhole
 *          Twin naked gravitationally-lensed spheres connected by a smooth C^2
 *          non-orientable throat (det: +1 <-> -1).
 *
 * Walk freely between all seven specimens (or use the wayfinder pills) and
 * stack all four independent topological states simultaneously:
 *   Sheet (1 / 2 / 3)  x  Handedness (+1 / -1)  x  Orientation (Upright / Inverted)  x  Scale (Sim(3))!
 */

import { orthonormalizeFrame, type Frame3, type Vec3 } from './types';
import { applyTwinHoopMonodromy, type Sheet3 } from './twinHoopsAnomaly';

export type ArboretumSpecimenId =
  | 'plaza'
  | 'ring'
  | 'mirror'
  | 'scale'
  | 'twin'
  | 'rp3'
  | 'bag'
  | 'wormhole';

export interface ArboretumWaypoint {
  id: ArboretumSpecimenId;
  shortLabel: string;
  title: string;
  pos: Vec3;
  yaw: number;
}

export interface ArboretumConfig {
  parkHalf: number;
  // Specimen I: SW Bronze Branched Ring (0 1)
  ringCenter: Vec3;
  ringRadius: number;
  ringRimWidth: number;
  // Specimen II: SE Flat Mirror Doorway
  doorCenterX: number;
  doorZA: number;
  doorZB: number;
  doorHalfW: number;
  doorHeight: number;
  // Specimen III: West Scale-Shift Portal (Sim(3))
  scaleCenterX: number;
  scaleZA: number;
  scaleZB: number;
  scaleHalfWA: number;
  scaleHeightA: number;
  scaleFactor: number;
  // Specimen IV: East Silver S_3 Twin Hoop (1 2)
  twinCenter: Vec3;
  twinRadius: number;
  // Specimens V, VI, VII: Spherical metric anomalies (all share sphereRadius = 1.48 m)
  rp3Center: Vec3;
  bagCenter: Vec3;
  wormholeA: Vec3;
  wormholeB: Vec3;
  sphereRadius: number;
  throatRMin: number;
  throatLengthFactor: number;
}

export const DEFAULT_ARBORETUM_CONFIG: ArboretumConfig = {
  parkHalf: 27.2,
  ringCenter: [-4.8, 1.56, 6.6],
  ringRadius: 1.45,
  ringRimWidth: 0.09,
  doorCenterX: 4.8,
  doorZA: 7.6,
  doorZB: 2.4,
  doorHalfW: 1.42,
  doorHeight: 3.0,
  scaleCenterX: -14.5,
  scaleZA: 2.4,
  scaleZB: -3.6,
  scaleHalfWA: 1.65,
  scaleHeightA: 3.3,
  scaleFactor: 2.0,
  twinCenter: [14.5, 1.56, -0.6],
  twinRadius: 1.48,
  rp3Center: [-4.8, 1.56, -5.2],
  bagCenter: [4.8, 1.56, -5.2],
  wormholeA: [-5.2, 1.56, -16.8],
  wormholeB: [5.2, 1.56, -16.8],
  sphereRadius: 1.48,
  throatRMin: 0.9,
  throatLengthFactor: 1.85,
};

/** Solid specimen plaque plinths & central fountain footprints for clean exterior collision in the Arboretum. */
export const ARBORETUM_OBSTACLES: ReadonlyArray<[number, number, number, number]> = [
  // Welcome stele & 7 specimen plaque pedestals
  [-3.38, -2.02, 11.20, 11.60], // Welcome stele
  [-3.22, -1.88, 8.20, 8.60],   // Plaque I (Branched Ring)
  [1.88, 3.22, 8.20, 8.60],     // Plaque II (Mirror Door)
  [-12.47, -11.13, 3.40, 3.80], // Plaque III (Scale Portal)
  [11.13, 12.47, 1.00, 1.40],   // Plaque IV (S_3 Twin Hoop)
  [-3.22, -1.88, -3.20, -2.80], // Plaque V (RP^3 Sphere)
  [1.88, 3.22, -3.20, -2.80],   // Plaque VI (Bag of Gold)
  [-0.67, 0.67, -14.40, -14.00],// Plaque VII (Mirror Wormhole)
  // Central reflection pool between Mid Gallery and North Lawns
  [-2.2, 2.2, -11.8, -8.6],
  // Outer sheet-1 landmarks pushed out to the grand perimeter avenues
  [-24.8, -21.2, -3.8, -0.2],   // West Clock Tower / Jade Pagoda / Sapphire Observatory
  [21.6, 24.4, 0.4, 3.4],       // East Armillary / Obsidian Arch / Crimson Arch
  [-13.0, -11.0, -23.0, -21.0], // NW Obelisk / Ziggurat / Orrery
  [11.0, 13.0, -23.0, -21.0],   // NE Cedar Grove / Obsidian Obelisk
];

/** Quick-jump museum wayfinder positions facing each specimen & its plaque. */
export const ARBORETUM_WAYPOINTS: ReadonlyArray<ArboretumWaypoint> = [
  { id: 'plaza',    shortLabel: 'Plaza',   title: 'Grand South Arrival Terrace',       pos: [0, 1.56, 15.8],     yaw: 0 },
  { id: 'ring',     shortLabel: 'I Ring',  title: 'I · Branched Ring (Sheet 1 ↔ 2)',   pos: [-4.2, 1.56, 11.4],  yaw: 0 },
  { id: 'mirror',   shortLabel: 'II Mir',  title: 'II · Flat Mirror Doorway (det -1)', pos: [4.2, 1.56, 12.2],   yaw: 0 },
  { id: 'scale',    shortLabel: 'III Sim', title: 'III · Scale-Shift Portal (2×/0.5×)',pos: [-13.6, 1.56, 7.6],  yaw: 0 },
  { id: 'twin',     shortLabel: 'IV S₃',   title: 'IV · Non-Abelian S₃ Hoop (2 ↔ 3)',  pos: [13.6, 1.56, 4.6],   yaw: 0 },
  { id: 'rp3',      shortLabel: 'V RP³',   title: 'V · RP³ Antipodal Sphere (180°)',   pos: [-4.2, 1.56, 0.2],   yaw: 0 },
  { id: 'bag',      shortLabel: 'VI Bag',  title: 'VI · Bigger-Inside Bubble (~71×)',  pos: [4.2, 1.56, 0.2],    yaw: 0 },
  { id: 'wormhole', shortLabel: 'VII Wh',  title: 'VII · Curved Mirror Wormhole',      pos: [-2.6, 1.56, -11.8], yaw: 0 },
];

export type ArboretumFlatCrossing = 'ring' | 'mirror' | 'scale' | 'twin' | null;

/**
 * Resolve all 4 flat-specimen crossings inside the Grand Portal Arboretum:
 *   I.   SW Bronze Branched Ring — applies S_3 transposition A = (0 1)
 *   II.  SE Flat Mirror Doorway  — reflects local x (det: +1 <-> -1)
 *   III. West Scale-Shift Portal — scales walker by 1/lambda or lambda (Sim(3))
 *   IV.  East Silver S_3 Hoop    — applies S_3 transposition B = (1 2)
 */
export function resolveArboretumFlatTransition(
  cfg: ArboretumConfig,
  p0: Vec3,
  p1: Vec3,
  frame: Frame3,
  sheet: Sheet3,
  walkerScale: number,
): {
  pos: Vec3;
  frame: Frame3;
  sheet: Sheet3;
  walkerScale: number;
  crossed: ArboretumFlatCrossing;
} {
  // Helper for hovering circular hoops in plane z = ctr[2]
  const tryHoop = (ctr: Vec3, radius: number, hoop: 'A' | 'B', label: 'ring' | 'twin') => {
    const rz0 = p0[2] - ctr[2];
    const rz1 = p1[2] - ctr[2];
    if (!((rz0 <= 0 && rz1 > 0) || (rz0 >= 0 && rz1 < 0))) return null;
    const dz = rz1 - rz0;
    if (Math.abs(dz) < 1e-9) return null;
    const t = -rz0 / dz;
    if (t < 0 || t > 1) return null;
    const hx = p0[0] + (p1[0] - p0[0]) * t - ctr[0];
    const hy = p0[1] + (p1[1] - p0[1]) * t - ctr[1];
    const rho = Math.hypot(hx, hy);
    if (rho >= radius - 0.16 && rho <= radius + cfg.ringRimWidth + 0.16) {
      return { pos: [...p0] as Vec3, frame, sheet, walkerScale, crossed: null as ArboretumFlatCrossing };
    }
    if (rho < radius - 0.16) {
      const nextSheet = applyTwinHoopMonodromy(sheet, hoop);
      return {
        pos: [...p1] as Vec3,
        frame,
        sheet: nextSheet,
        walkerScale,
        crossed: (nextSheet !== sheet ? label : null) as ArboretumFlatCrossing,
      };
    }
    return null;
  };

  // I. SW Bronze Branched Ring (A = (0 1))
  const hitRing = tryHoop(cfg.ringCenter, cfg.ringRadius, 'A', 'ring');
  if (hitRing) return hitRing;

  // IV. East Silver S_3 Twin Hoop (B = (1 2))
  const hitTwin = tryHoop(cfg.twinCenter, cfg.twinRadius, 'B', 'twin');
  if (hitTwin) return hitTwin;

  // II. SE Flat Mirror Doorway (centered at x = doorCenterX, zA <-> zB)
  const cxM = cfg.doorCenterX;
  const tryMirrorDoor = (zSrc: number, zDst: number) => {
    const dz0 = p0[2] - zSrc;
    const dz1 = p1[2] - zSrc;
    if (!((dz0 <= 0 && dz1 > 0) || (dz0 >= 0 && dz1 < 0))) return null;
    const dz = dz1 - dz0;
    if (Math.abs(dz) < 1e-9) return null;
    const t = -dz0 / dz;
    if (t < 0 || t > 1) return null;
    const lx = p0[0] + (p1[0] - p0[0]) * t - cxM;
    const hy = p0[1] + (p1[1] - p0[1]) * t;
    if (Math.abs(lx) >= cfg.doorHalfW - 0.12 && Math.abs(lx) <= cfg.doorHalfW + 0.30 && hy < cfg.doorHeight + 0.30) {
      return { pos: [...p0] as Vec3, frame, sheet, walkerScale, crossed: null as ArboretumFlatCrossing };
    }
    if (Math.abs(lx) < cfg.doorHalfW - 0.12 && hy > 0.02 && hy < cfg.doorHeight) {
      const remZ = p1[2] - zSrc;
      const eps = remZ >= 0 ? Math.max(remZ, 0.03) : Math.min(remZ, -0.03);
      const outX = cxM - (p1[0] - cxM);
      const nextFrame = orthonormalizeFrame({
        right: [-frame.right[0], frame.right[1], frame.right[2]],
        up: [-frame.up[0], frame.up[1], frame.up[2]],
        back: [-frame.back[0], frame.back[1], frame.back[2]],
      });
      return {
        pos: [outX, p1[1], zDst + eps] as Vec3,
        frame: nextFrame,
        sheet,
        walkerScale,
        crossed: 'mirror' as ArboretumFlatCrossing,
      };
    }
    return null;
  };

  const hitMA = tryMirrorDoor(cfg.doorZA, cfg.doorZB);
  if (hitMA) return hitMA;
  const hitMB = tryMirrorDoor(cfg.doorZB, cfg.doorZA);
  if (hitMB) return hitMB;

  // III. West Scale-Shift Portal (Sim(3): Portal A large <-> Portal B 1/lambda)
  const cxS = cfg.scaleCenterX;
  const lam = Math.max(1.25, Math.min(3.0, cfg.scaleFactor));
  const halfWB = cfg.scaleHalfWA / lam;
  const heightB = cfg.scaleHeightA / lam;

  const tryScaleDoor = (
    zSrc: number,
    zDst: number,
    srcHalfW: number,
    srcHeight: number,
    mult: number,
  ) => {
    const dz0 = p0[2] - zSrc;
    const dz1 = p1[2] - zSrc;
    if (!((dz0 <= 0 && dz1 > 0) || (dz0 >= 0 && dz1 < 0))) return null;
    const dz = dz1 - dz0;
    if (Math.abs(dz) < 1e-9) return null;
    const t = -dz0 / dz;
    if (t < 0 || t > 1) return null;
    const lx = p0[0] + (p1[0] - p0[0]) * t - cxS;
    const hy = p0[1] + (p1[1] - p0[1]) * t;
    const postMargin = 0.24 * Math.min(1, srcHalfW / cfg.scaleHalfWA);
    if (Math.abs(lx) >= srcHalfW - 0.08 && Math.abs(lx) <= srcHalfW + postMargin && hy < srcHeight + postMargin) {
      return { pos: [...p0] as Vec3, frame, sheet, walkerScale, crossed: null as ArboretumFlatCrossing };
    }
    if (Math.abs(lx) < srcHalfW - 0.08 && hy > 0.01 && hy < srcHeight) {
      const remZ = p1[2] - zSrc;
      const eps = remZ >= 0 ? Math.max(remZ * mult, 0.03 * mult) : Math.min(remZ * mult, -0.03 * mult);
      const nextScale = Math.max(0.125, Math.min(8.0, walkerScale * mult));
      return {
        pos: [cxS + (p1[0] - cxS) * mult, Math.max(0.12, p1[1] * mult), zDst + eps] as Vec3,
        frame,
        sheet,
        walkerScale: nextScale,
        crossed: 'scale' as ArboretumFlatCrossing,
      };
    }
    return null;
  };

  const hitSA = tryScaleDoor(cfg.scaleZA, cfg.scaleZB, cfg.scaleHalfWA, cfg.scaleHeightA, 1 / lam);
  if (hitSA) return hitSA;
  const hitSB = tryScaleDoor(cfg.scaleZB, cfg.scaleZA, halfWB, heightB, lam);
  if (hitSB) return hitSB;

  return { pos: [...p1], frame, sheet, walkerScale, crossed: null };
}
