/**
 * Pure-TypeScript horizontal geodesic ray-bundle tracer for the Diagnostic map,
 * supporting all four localized anomaly families:
 *   - Wormhole (2 mouths): teal = transmitted A<->B (b < rMin), amber = boomerang (b > rMin)
 *   - RP^3 Antipodal Sphere (1 mouth): teal = antipodal exit (b < rMin), amber = boomerang (b > rMin)
 *   - Bag of Gold (1 mouth): teal = enters giant interior dome (b < rNeck), amber = collar deflect
 *   - Pillar (Branch / Cosmic String): teal = crosses branch cut onto Sheet 2 OR jumps across excised wedge!
 */

import { evalThroatRadius, rk4StepRay, type RayThroatState } from './throatMetric';
import { traceSmoothTwistPhoton } from './smoothTwistAnomaly';
import { addScaled3, dot3, len3, norm3, scale3, sub3, type Vec3 } from './types';
import { applyGluing, type SmoothWormholeAnomaly } from './wormholeAnomaly';
import type { RP3AntipodalAnomaly } from './rp3Anomaly';
import { evalBagRadius, type BagOfGoldAnomaly } from './bagAnomaly';
import {
  rayHitHalfPlane,
  rotateAroundYTheta,
  type PillarConfig,
} from './pillarAnomaly';
import { rayHitRingDisk, type RingConfig } from './ringAnomaly';
import type { ScrewConfig } from './screwAnomaly';
import {
  rayHitRectPortal,
  type FlatMirrorConfig,
  type ScalePortalConfig,
} from './flatPortalAnomaly';
import {
  applyTwinHoopMonodromy,
  rayHitTwinHoopDisk,
  type Sheet3,
  type TwinHoopsConfig,
} from './twinHoopsAnomaly';
import {
  saddleGlueRotRad,
  type SaddlePillarConfig,
} from './saddlePillarAnomaly';
import {
  hitQuarterTurnAperture,
  lateralPortalCenterAndNormal,
  mapLateralPortalPoint,
  rollZ90,
  wallUpVec,
  type QuarterTurnConfig,
} from './quarterTurnAnomaly';
import type { ArboretumConfig } from './arboretumAnomaly';
import { COURTYARD_HALF, type LocalSurgeryWorld } from './worldEngine';

export type RayOutcome = 'miss' | 'transmitted' | 'deflected';

export interface TracedFanRay {
  outcome: RayOutcome;
  impactB: number | null;
  exteriorSegments: Array<Array<[number, number]>>;
  interiorCurve: Array<[number, number]>;
}

function raySphereEntry(ro: Vec3, rd: Vec3, center: Vec3, rad: number): number {
  const oc = sub3(ro, center);
  const b = dot3(oc, rd);
  const c = dot3(oc, oc) - rad * rad;
  const h = b * b - c;
  if (h < 0) return Infinity;
  const t = -b - Math.sqrt(h);
  return t > 1e-4 ? t : Infinity;
}

function rayCircle2DEntry(ro: Vec3, rd: Vec3, rad: number): number {
  const a = rd[0] * rd[0] + rd[2] * rd[2];
  if (a < 1e-8) return Infinity;
  const b = ro[0] * rd[0] + ro[2] * rd[2];
  const c = ro[0] * ro[0] + ro[2] * ro[2] - rad * rad;
  const h = b * b - a * c;
  if (h < 0) return Infinity;
  const t = (-b - Math.sqrt(h)) / a;
  return t > 1e-4 ? t : Infinity;
}

function rayToCourtyardWall(ro: Vec3, rd: Vec3): number {
  const lim = COURTYARD_HALF + 0.3;
  let best = 36;
  if (Math.abs(rd[0]) > 1e-6) {
    const tx = ((rd[0] > 0 ? lim : -lim) - ro[0]) / rd[0];
    if (tx > 0 && tx < best) best = tx;
  }
  if (Math.abs(rd[2]) > 1e-6) {
    const tz = ((rd[2] > 0 ? lim : -lim) - ro[2]) / rd[2];
    if (tz > 0 && tz < best) best = tz;
  }
  return best;
}

/** Trace one horizontal ray through the 2-mouth SmoothWormholeAnomaly. */
export function traceSingleHorizontalRay(
  wh: SmoothWormholeAnomaly,
  origin: Vec3,
  dir: Vec3,
): TracedFanRay {
  const cfg = wh.config;
  const co = wh.coeffs;
  const g = wh.gluingSign;
  const rd = norm3([dir[0], 0, dir[2]]);
  const ro: Vec3 = [origin[0], cfg.mouthACenter[1], origin[2]];

  const tA = raySphereEntry(ro, rd, cfg.mouthACenter, cfg.rOut);
  const tB = raySphereEntry(ro, rd, cfg.mouthBCenter, cfg.rOut);
  const tWall = rayToCourtyardWall(ro, rd);
  const tMouth = Math.min(tA, tB);

  if (tMouth >= tWall || !Number.isFinite(tMouth)) {
    const end = addScaled3(ro, rd, tWall);
    return { outcome: 'miss', impactB: null, exteriorSegments: [[[ro[0], ro[2]], [end[0], end[2]]]], interiorCurve: [] };
  }

  const enteredA = tA <= tB;
  const enterCenter = enteredA ? cfg.mouthACenter : cfg.mouthBCenter;
  const mp = addScaled3(ro, rd, tMouth);

  let ray: RayThroatState;
  if (enteredA) {
    const u = norm3(sub3(mp, cfg.mouthACenter));
    const rad = dot3(rd, u);
    ray = { ell: -co.halfLength + 1e-3, u, vEll: -rad, vPerp: addScaled3(rd, u, -rad) };
  } else {
    const nB = norm3(sub3(mp, cfg.mouthBCenter));
    const rad = dot3(rd, nB);
    const tang = addScaled3(rd, nB, -rad);
    ray = { ell: co.halfLength - 1e-3, u: applyGluing(g, nB), vEll: rad, vPerp: applyGluing(g, tang) };
  }

  const impactB = cfg.rOut * len3(ray.vPerp);
  const L = co.halfLength;
  const throatSamples: Array<{ ell: number; u: Vec3 }> = [{ ell: ray.ell, u: [...ray.u] }];

  let exitedSide: 'A' | 'B' | null = null;
  for (let i = 0; i < 420; i++) {
    const { r } = evalThroatRadius(co, ray.ell);
    const h = Math.max(0.015, Math.min(0.14, r * 0.14));
    const nxt = rk4StepRay(co, ray, h);
    if (nxt.ell <= -L || nxt.ell >= L) {
      exitedSide = nxt.ell <= -L ? 'A' : 'B';
      const bnd = exitedSide === 'A' ? -L : L;
      const frac = Math.max(0, Math.min(1, (bnd - ray.ell) / ((nxt.ell - ray.ell) || 1e-9)));
      ray = rk4StepRay(co, ray, h * frac);
      throatSamples.push({ ell: bnd, u: [...ray.u] });
      break;
    }
    ray = nxt;
    if (i % 3 === 0) throatSamples.push({ ell: ray.ell, u: [...ray.u] });
  }

  if (!exitedSide) {
    return { outcome: 'deflected', impactB, exteriorSegments: [[[ro[0], ro[2]], [mp[0], mp[2]]]], interiorCurve: [[mp[0], mp[2]]] };
  }

  let outPos: Vec3;
  let outDir: Vec3;
  if (exitedSide === 'A') {
    outPos = addScaled3(cfg.mouthACenter, ray.u, cfg.rOut + 0.01);
    outDir = norm3(addScaled3(ray.vPerp, ray.u, -ray.vEll));
  } else {
    const nB = applyGluing(g, ray.u);
    outPos = addScaled3(cfg.mouthBCenter, nB, cfg.rOut + 0.01);
    outDir = norm3(addScaled3(applyGluing(g, ray.vPerp), nB, ray.vEll));
  }

  const outcome: RayOutcome = (enteredA && exitedSide === 'B') || (!enteredA && exitedSide === 'A')
    ? 'transmitted'
    : 'deflected';

  const interiorCurve: Array<[number, number]> = [];
  if (outcome === 'deflected') {
    for (const s of throatSamples) {
      const { r } = evalThroatRadius(co, s.ell);
      const uMap = enteredA ? s.u : applyGluing(g, s.u);
      interiorCurve.push([enterCenter[0] + uMap[0] * Math.max(0.18, r), enterCenter[2] + uMap[2] * Math.max(0.18, r)]);
    }
  } else {
    const pStart: [number, number] = [mp[0], mp[2]];
    const pEnd: [number, number] = [outPos[0], outPos[2]];
    const midX = (pStart[0] + pEnd[0]) * 0.25;
    const midZ = (cfg.mouthACenter[2] + cfg.mouthBCenter[2]) * 0.5;
    for (let k = 0; k <= 12; k++) {
      const t = k / 12;
      const it = 1 - t;
      interiorCurve.push([
        it * it * pStart[0] + 2 * it * t * midX + t * t * pEnd[0],
        it * it * pStart[1] + 2 * it * t * midZ + t * t * pEnd[1],
      ]);
    }
  }

  const otherCenter = exitedSide === 'A' ? cfg.mouthBCenter : cfg.mouthACenter;
  const tFinal = Math.min(rayToCourtyardWall(outPos, outDir), raySphereEntry(outPos, outDir, otherCenter, cfg.rOut));
  const outEnd = addScaled3(outPos, outDir, tFinal);
  return {
    outcome,
    impactB,
    exteriorSegments: [[[ro[0], ro[2]], [mp[0], mp[2]]], [[outPos[0], outPos[2]], [outEnd[0], outEnd[2]]]],
    interiorCurve,
  };
}

/** Trace one horizontal ray through the single-mouth RP^3 Antipodal Sphere. */
export function traceSingleRP3Ray(
  rp3: RP3AntipodalAnomaly,
  origin: Vec3,
  dir: Vec3,
): TracedFanRay {
  const cfg = rp3.config;
  const co = rp3.coeffs;
  const rd = norm3([dir[0], 0, dir[2]]);
  const ro: Vec3 = [origin[0], cfg.center[1], origin[2]];
  const tM = raySphereEntry(ro, rd, cfg.center, cfg.rOut);
  const tWall = rayToCourtyardWall(ro, rd);
  if (tM >= tWall || !Number.isFinite(tM)) {
    const end = addScaled3(ro, rd, tWall);
    return { outcome: 'miss', impactB: null, exteriorSegments: [[[ro[0], ro[2]], [end[0], end[2]]]], interiorCurve: [] };
  }

  const mp = addScaled3(ro, rd, tM);
  const u0 = norm3(sub3(mp, cfg.center));
  const rad0 = dot3(rd, u0);
  let ray: RayThroatState = { ell: -co.halfLength + 1e-3, u: u0, vEll: -rad0, vPerp: addScaled3(rd, u0, -rad0) };
  const impactB = cfg.rOut * len3(ray.vPerp);
  const L = co.halfLength;
  const samples: Array<{ ell: number; u: Vec3 }> = [{ ell: ray.ell, u: [...ray.u] }];

  let crossed = false;
  let exited = false;
  for (let i = 0; i < 420; i++) {
    const { r } = evalThroatRadius(co, ray.ell);
    const h = Math.max(0.015, Math.min(0.14, r * 0.14));
    const nxt = rk4StepRay(co, ray, h);
    if (nxt.ell <= -L || nxt.ell >= L) {
      crossed = nxt.ell >= L;
      const bnd = crossed ? L : -L;
      const frac = Math.max(0, Math.min(1, (bnd - ray.ell) / ((nxt.ell - ray.ell) || 1e-9)));
      ray = rk4StepRay(co, ray, h * frac);
      samples.push({ ell: bnd, u: [...ray.u] });
      exited = true;
      break;
    }
    ray = nxt;
    if (i % 3 === 0) samples.push({ ell: ray.ell, u: [...ray.u] });
  }

  if (!exited) {
    return { outcome: 'deflected', impactB, exteriorSegments: [[[ro[0], ro[2]], [mp[0], mp[2]]]], interiorCurve: [] };
  }

  const outU = crossed ? scale3(ray.u, -1) : ray.u;
  const outPos = addScaled3(cfg.center, outU, cfg.rOut + 0.01);
  const outDir = crossed
    ? norm3(addScaled3(scale3(ray.vPerp, -1), outU, ray.vEll))
    : norm3(addScaled3(ray.vPerp, ray.u, -ray.vEll));

  const interiorCurve: Array<[number, number]> = samples.map((s) => {
    const frac = -s.ell / L; // +1 at entry -> 0 at waist -> -1 at antipode
    return [cfg.center[0] + s.u[0] * cfg.rOut * frac, cfg.center[2] + s.u[2] * cfg.rOut * frac];
  });

  const outEnd = addScaled3(outPos, outDir, rayToCourtyardWall(outPos, outDir));
  return {
    outcome: crossed ? 'transmitted' : 'deflected',
    impactB,
    exteriorSegments: [[[ro[0], ro[2]], [mp[0], mp[2]]], [[outPos[0], outPos[2]], [outEnd[0], outEnd[2]]]],
    interiorCurve,
  };
}

/** Trace one horizontal ray through the Bigger-Inside Bag-of-Gold Bubble. */
export function traceSingleBagRay(
  bag: BagOfGoldAnomaly,
  origin: Vec3,
  dir: Vec3,
): TracedFanRay {
  const cfg = bag.config;
  const co = bag.coeffs;
  const rd = norm3([dir[0], 0, dir[2]]);
  const ro: Vec3 = [origin[0], cfg.center[1], origin[2]];
  const tM = raySphereEntry(ro, rd, cfg.center, cfg.rOut);
  const tWall = rayToCourtyardWall(ro, rd);
  if (tM >= tWall || !Number.isFinite(tM)) {
    const end = addScaled3(ro, rd, tWall);
    return { outcome: 'miss', impactB: null, exteriorSegments: [[[ro[0], ro[2]], [end[0], end[2]]]], interiorCurve: [] };
  }

  const mp = addScaled3(ro, rd, tM);
  const u0 = norm3(sub3(mp, cfg.center));
  const rad0 = dot3(rd, u0);
  const vPerp0 = addScaled3(rd, u0, -rad0);
  const vpMag = len3(vPerp0);
  const b = cfg.rOut * vpMag;
  const b2 = b * b;
  const e1 = u0;
  const e2 = vpMag > 1e-6 ? scale3(vPerp0, 1 / vpMag) : ([0, 0, 0] as Vec3);

  let ell = co.lTotal - 1e-3;
  let vEll = rad0; // inward (< 0)
  let phi = 0;
  let enteredDome = false;
  const curve: Array<[number, number]> = [[mp[0], mp[2]]];

  for (let i = 0; i < 420; i++) {
    const p0 = evalBagRadius(co, ell);
    const rNow = Math.max(0.05, p0.r);
    const h = Math.max(0.02, Math.min(0.18, rNow * 0.14));
    const a0 = p0.dr * b2 / (rNow * rNow * rNow);
    const ellMid = Math.max(0.02, ell + 0.5 * h * vEll + 0.125 * h * h * a0);
    const pMid = evalBagRadius(co, ellMid);
    const rMid = Math.max(0.05, pMid.r);
    const aMid = pMid.dr * b2 / (rMid * rMid * rMid);

    let nxtEll = ell + h * (vEll + 0.5 * h * a0);
    let nxtVEll = vEll + h * aMid;
    let nxtPhi = phi + (h * b) / (rMid * rMid);

    // Handle exact radial pass through smooth center origin ell = 0
    if (nxtEll < 0) {
      nxtEll = -nxtEll;
      nxtVEll = -nxtVEll;
      nxtPhi += Math.PI;
    }
    if (nxtEll < co.ell2) enteredDome = true;

    if (nxtEll >= co.lTotal && nxtVEll > 0) {
      const frac = Math.max(0, Math.min(1, (co.lTotal - ell) / ((nxtEll - ell) || 1e-9)));
      phi = phi + (nxtPhi - phi) * frac;
      vEll = vEll + (nxtVEll - vEll) * frac;
      const uEx = norm3(addScaled3(scale3(e1, Math.cos(phi)), e2, Math.sin(phi)));
      curve.push([cfg.center[0] + uEx[0] * cfg.rOut, cfg.center[2] + uEx[2] * cfg.rOut]);
      break;
    }

    ell = nxtEll;
    vEll = nxtVEll;
    phi = nxtPhi;
    if (i % 4 === 0) {
      const uS = addScaled3(scale3(e1, Math.cos(phi)), e2, Math.sin(phi));
      const visR = cfg.rOut * (ell / co.lTotal);
      curve.push([cfg.center[0] + uS[0] * visR, cfg.center[2] + uS[2] * visR]);
    }
  }

  const uEx = norm3(addScaled3(scale3(e1, Math.cos(phi)), e2, Math.sin(phi)));
  const tEx = addScaled3(scale3(e1, -Math.sin(phi)), e2, Math.cos(phi));
  const outPos = addScaled3(cfg.center, uEx, cfg.rOut + 0.01);
  const outDir = norm3(addScaled3(scale3(tEx, b / cfg.rOut), uEx, Math.max(0, vEll)));
  const outEnd = addScaled3(outPos, outDir, rayToCourtyardWall(outPos, outDir));

  return {
    outcome: enteredDome ? 'transmitted' : 'deflected',
    impactB: b,
    exteriorSegments: [[[ro[0], ro[2]], [mp[0], mp[2]]], [[outPos[0], outPos[2]], [outEnd[0], outEnd[2]]]],
    interiorCurve: curve,
  };
}

/** Trace one horizontal ray around the Branched / Cosmic-String Pillar. */
export function traceSinglePillarRay(
  cfg: PillarConfig,
  origin: Vec3,
  dir: Vec3,
): TracedFanRay {
  const rd = norm3([dir[0], 0, dir[2]]);
  const ro: Vec3 = [origin[0], 1.56, origin[2]];
  const tCore = rayCircle2DEntry(ro, rd, cfg.coreRadius);
  const tWall = rayToCourtyardWall(ro, rd);
  const tStop = Math.min(tCore, tWall);

  if (cfg.mode === 'branch') {
    const tCut = rayHitHalfPlane(ro, rd, Math.PI, cfg.coreRadius);
    if (tCut < tStop) {
      const hp = addScaled3(ro, rd, tCut);
      const end = addScaled3(ro, rd, tStop);
      return {
        outcome: 'transmitted',
        impactB: Math.hypot(hp[0], hp[2]),
        exteriorSegments: [[[ro[0], ro[2]], [hp[0], hp[2]]], [[hp[0], hp[2]], [end[0], end[2]]]],
        interiorCurve: [],
      };
    }
    const end = addScaled3(ro, rd, tStop);
    return { outcome: 'miss', impactB: null, exteriorSegments: [[[ro[0], ro[2]], [end[0], end[2]]]], interiorCurve: [] };
  }

  // Cosmic string: check hit against East (+thetaLim) or West (-thetaLim) wedge face
  const defRad = (Math.max(15, Math.min(120, cfg.deficitDeg)) * Math.PI) / 180;
  const thetaLim = Math.PI - 0.5 * defRad;
  const tPos = rayHitHalfPlane(ro, rd, thetaLim, cfg.coreRadius);
  const tNeg = rayHitHalfPlane(ro, rd, -thetaLim, cfg.coreRadius);
  const tCut = Math.min(tPos, tNeg);

  if (tCut < tStop) {
    const hitPosFace = tPos <= tNeg;
    const rotRad = (hitPosFace ? 1 : -1) * defRad;
    const hp = addScaled3(ro, rd, tCut);
    const rotPos = rotateAroundYTheta(hp, rotRad);
    const rotDir = rotateAroundYTheta(rd, rotRad);
    const t2 = Math.min(rayCircle2DEntry(rotPos, rotDir, cfg.coreRadius), rayToCourtyardWall(rotPos, rotDir));
    const end2 = addScaled3(rotPos, rotDir, t2);
    return {
      outcome: 'deflected',
      impactB: Math.hypot(hp[0], hp[2]),
      exteriorSegments: [[[ro[0], ro[2]], [hp[0], hp[2]]], [[rotPos[0], rotPos[2]], [end2[0], end2[2]]]],
      interiorCurve: [[hp[0], hp[2]], [rotPos[0], rotPos[2]]],
    };
  }

  const end = addScaled3(ro, rd, tStop);
  return { outcome: 'miss', impactB: null, exteriorSegments: [[[ro[0], ro[2]], [end[0], end[2]]]], interiorCurve: [] };
}

/** Trace one horizontal ray through the Branched Ring ("Through the Hoop"). */
export function traceSingleRingRay(cfg: RingConfig, origin: Vec3, dir: Vec3): TracedFanRay {
  const rd = norm3([dir[0], 0, dir[2]]);
  const ro: Vec3 = [origin[0], cfg.center[1], origin[2]];
  const tWall = rayToCourtyardWall(ro, rd);
  const tDisk = rayHitRingDisk(ro, rd, cfg);
  if (tDisk < tWall) {
    const hp = addScaled3(ro, rd, tDisk);
    const end = addScaled3(ro, rd, tWall);
    return {
      outcome: 'transmitted',
      impactB: Math.abs(hp[0]),
      exteriorSegments: [[[ro[0], ro[2]], [hp[0], hp[2]]], [[hp[0], hp[2]], [end[0], end[2]]]],
      interiorCurve: [],
    };
  }
  const end = addScaled3(ro, rd, tWall);
  return { outcome: 'miss', impactB: null, exteriorSegments: [[[ro[0], ro[2]], [end[0], end[2]]]], interiorCurve: [] };
}

/** Trace one horizontal ray around the Screw Dislocation central column & half-plane shift cut. */
export function traceSingleScrewRay(cfg: ScrewConfig, origin: Vec3, dir: Vec3): TracedFanRay {
  const rd = norm3([dir[0], 0, dir[2]]);
  const ro: Vec3 = [origin[0], origin[1], origin[2]];
  const tCore = rayCircle2DEntry(ro, rd, cfg.coreRadius);
  // Outer circular cloister wall at outerRadius
  const a = rd[0] * rd[0] + rd[2] * rd[2];
  const b = ro[0] * rd[0] + ro[2] * rd[2];
  const c = ro[0] * ro[0] + ro[2] * ro[2] - cfg.outerRadius * cfg.outerRadius;
  const disc = b * b - a * c;
  const tOuter = disc >= 0 && a > 1e-8 ? (-b + Math.sqrt(disc)) / a : 24;
  const tStop = Math.min(tCore, Math.max(0.1, tOuter));
  const tCut = rayHitHalfPlane(ro, rd, Math.PI, cfg.coreRadius);
  if (tCut < tStop) {
    const hp = addScaled3(ro, rd, tCut);
    const end = addScaled3(ro, rd, tStop);
    return {
      outcome: 'transmitted',
      impactB: Math.hypot(hp[0], hp[2]),
      exteriorSegments: [[[ro[0], ro[2]], [hp[0], hp[2]]], [[hp[0], hp[2]], [end[0], end[2]]]],
      interiorCurve: [],
    };
  }
  const end = addScaled3(ro, rd, tStop);
  return { outcome: 'miss', impactB: null, exteriorSegments: [[[ro[0], ro[2]], [end[0], end[2]]]], interiorCurve: [] };
}

/** Trace one horizontal ray through the Scale-Shift Similarity Doorways (A <-> B). */
export function traceSingleScalePortalRay(cfg: ScalePortalConfig, origin: Vec3, dir: Vec3): TracedFanRay {
  const rd = norm3([dir[0], 0, dir[2]]);
  const ro: Vec3 = [origin[0], origin[1], origin[2]];
  const lam = Math.max(1.25, Math.min(3.5, cfg.scaleFactor));
  const tWall = rayToCourtyardWall(ro, rd);
  const tA = rayHitRectPortal(ro, rd, cfg.zA, cfg.halfWA, cfg.heightA);
  const tB = rayHitRectPortal(ro, rd, cfg.zB, cfg.halfWA / lam, cfg.heightA / lam);
  const tHit = Math.min(tA, tB);
  if (tHit < tWall) {
    const hitA = tA <= tB;
    const hp = addScaled3(ro, rd, tHit);
    const mult = hitA ? 1 / lam : lam;
    const outZ = hitA ? cfg.zB : cfg.zA;
    const eps = rd[2] >= 0 ? 0.02 : -0.02;
    const outPos: Vec3 = [hp[0] * mult, hp[1] * mult, outZ + eps];
    const t2 = rayToCourtyardWall(outPos, rd);
    const end2 = addScaled3(outPos, rd, t2);
    return {
      outcome: 'transmitted',
      impactB: Math.abs(hp[0]),
      exteriorSegments: [[[ro[0], ro[2]], [hp[0], hp[2]]], [[outPos[0], outPos[2]], [end2[0], end2[2]]]],
      interiorCurve: [[hp[0], hp[2]], [outPos[0], outPos[2]]],
    };
  }
  const end = addScaled3(ro, rd, tWall);
  return { outcome: 'miss', impactB: null, exteriorSegments: [[[ro[0], ro[2]], [end[0], end[2]]]], interiorCurve: [] };
}

/** Trace one horizontal ray through the Zero-Lensing Freestanding Mirror Doorways (A <-> B). */
export function traceSingleFlatMirrorRay(cfg: FlatMirrorConfig, origin: Vec3, dir: Vec3): TracedFanRay {
  const rd = norm3([dir[0], 0, dir[2]]);
  const ro: Vec3 = [origin[0], origin[1], origin[2]];
  const tWall = rayToCourtyardWall(ro, rd);
  const tA = rayHitRectPortal(ro, rd, cfg.zA, cfg.halfW, cfg.height);
  const tB = rayHitRectPortal(ro, rd, cfg.zB, cfg.halfW, cfg.height);
  const tHit = Math.min(tA, tB);
  if (tHit < tWall) {
    const hitA = tA <= tB;
    const hp = addScaled3(ro, rd, tHit);
    const mirrorX = cfg.gluing === 'non-orientable' ? -1 : 1;
    const outZ = hitA ? cfg.zB : cfg.zA;
    const eps = rd[2] >= 0 ? 0.02 : -0.02;
    const outPos: Vec3 = [mirrorX * hp[0], hp[1], outZ + eps];
    const outDir: Vec3 = [mirrorX * rd[0], 0, rd[2]];
    const t2 = rayToCourtyardWall(outPos, outDir);
    const end2 = addScaled3(outPos, outDir, t2);
    return {
      outcome: 'transmitted',
      impactB: Math.abs(hp[0]),
      exteriorSegments: [[[ro[0], ro[2]], [hp[0], hp[2]]], [[outPos[0], outPos[2]], [end2[0], end2[2]]]],
      interiorCurve: [[hp[0], hp[2]], [outPos[0], outPos[2]]],
    };
  }
  const end = addScaled3(ro, rd, tWall);
  return { outcome: 'miss', impactB: null, exteriorSegments: [[[ro[0], ro[2]], [end[0], end[2]]]], interiorCurve: [] };
}

/** Trace one horizontal ray through the Non-Abelian Twin Hoops (S_3 3-sheet cover). */
export function traceSingleTwinHoopsRay(
  cfg: TwinHoopsConfig,
  sheet: Sheet3,
  origin: Vec3,
  dir: Vec3,
): TracedFanRay {
  const rd = norm3([dir[0], 0, dir[2]]);
  const ro: Vec3 = [origin[0], cfg.centerA[1], origin[2]];
  const tWall = rayToCourtyardWall(ro, rd);
  const hit = rayHitTwinHoopDisk(ro, rd, cfg);
  if (hit.hoop && hit.t < tWall) {
    const nextSheet = applyTwinHoopMonodromy(sheet, hit.hoop);
    const hp = addScaled3(ro, rd, hit.t);
    const end = addScaled3(ro, rd, tWall);
    // Highlight only if the hoop actually switches sheets from the current sheet!
    return {
      outcome: nextSheet !== sheet ? (nextSheet === 2 ? 'deflected' : 'transmitted') : 'miss',
      impactB: Math.abs(hp[0]),
      exteriorSegments: [[[ro[0], ro[2]], [hp[0], hp[2]]], [[hp[0], hp[2]], [end[0], end[2]]]],
      interiorCurve: [],
    };
  }
  const end = addScaled3(ro, rd, tWall);
  return { outcome: 'miss', impactB: null, exteriorSegments: [[[ro[0], ro[2]], [end[0], end[2]]]], interiorCurve: [] };
}

/** Trace one horizontal ray in the Hyperbolic Saddle Pillar (excess angle 360° + E). */
export function traceSingleSaddlePillarRay(
  cfg: SaddlePillarConfig,
  sheet: Sheet3,
  origin: Vec3,
  dir: Vec3,
): TracedFanRay {
  const rd = norm3([dir[0], 0, dir[2]]);
  const ro: Vec3 = [origin[0], 1.56, origin[2]];
  const tCore = rayCircle2DEntry(ro, rd, cfg.coreRadius);
  const tWall = rayToCourtyardWall(ro, rd);
  const tStop = Math.min(tCore, tWall);
  const rot = saddleGlueRotRad(cfg.excessDeg);

  if (sheet === 0) {
    const tCut = rayHitHalfPlane(ro, rd, Math.PI, cfg.coreRadius);
    if (tCut < tStop) {
      const hp = addScaled3(ro, rd, tCut);
      const sgn = rd[0] < 0 ? 1 : -1;
      const rPos = rotateAroundYTheta(hp, sgn * rot);
      const rDir = rotateAroundYTheta(rd, sgn * rot);
      const t2 = Math.min(rayCircle2DEntry(rPos, rDir, cfg.coreRadius), rayToCourtyardWall(rPos, rDir));
      const end2 = addScaled3(rPos, rDir, t2);
      return {
        outcome: 'transmitted',
        impactB: Math.hypot(hp[0], hp[2]),
        exteriorSegments: [[[ro[0], ro[2]], [hp[0], hp[2]]], [[rPos[0], rPos[2]], [end2[0], end2[2]]]],
        interiorCurve: [],
      };
    }
  } else {
    const halfE = ((Math.max(30, Math.min(180, cfg.excessDeg)) * Math.PI) / 180) * 0.5;
    const tPos = rayHitHalfPlane(ro, rd, halfE, cfg.coreRadius);
    const tNeg = rayHitHalfPlane(ro, rd, -halfE, cfg.coreRadius);
    const tCut = Math.min(tPos, tNeg);
    if (tCut < tStop) {
      const hp = addScaled3(ro, rd, tCut);
      const sgn = tPos <= tNeg ? 1 : -1;
      const rPos = rotateAroundYTheta(hp, sgn * rot);
      const rDir = rotateAroundYTheta(rd, sgn * rot);
      const t2 = Math.min(rayCircle2DEntry(rPos, rDir, cfg.coreRadius), rayToCourtyardWall(rPos, rDir));
      const end2 = addScaled3(rPos, rDir, t2);
      return {
        outcome: 'deflected',
        impactB: Math.hypot(hp[0], hp[2]),
        exteriorSegments: [[[ro[0], ro[2]], [hp[0], hp[2]]], [[rPos[0], rPos[2]], [end2[0], end2[2]]]],
        interiorCurve: [],
      };
    }
  }
  const end = addScaled3(ro, rd, tStop);
  return { outcome: 'miss', impactB: null, exteriorSegments: [[[ro[0], ro[2]], [end[0], end[2]]]], interiorCurve: [] };
}

/** Trace one ray in the Open-Air Escher Relativity Courtyard (all 24 Z-plane + lateral 90° portals). */
export function traceSingleQuarterTurnRay(
  cfg: QuarterTurnConfig,
  origin: Vec3,
  dir: Vec3,
): TracedFanRay {
  const rd = norm3(dir);
  const ro: Vec3 = [...origin];
  const limX = cfg.atriumHalf;
  const limZ = cfg.atriumHalfZ;
  let tWall = 40;
  if (Math.abs(rd[0]) > 1e-6) {
    const tx = ((rd[0] > 0 ? limX : -limX) - ro[0]) / rd[0];
    if (tx > 0 && tx < tWall) tWall = tx;
  }
  if (Math.abs(rd[1]) > 1e-6) {
    const ty = ((rd[1] > 0 ? limX : -limX) - ro[1]) / rd[1];
    if (ty > 0 && ty < tWall) tWall = ty;
  }
  if (Math.abs(rd[2]) > 1e-6) {
    const tz = ((rd[2] > 0 ? limZ : -limZ) - ro[2]) / rd[2];
    if (tz > 0 && tz < tWall) tWall = tz;
  }

  let tHit = Infinity;
  let bestOutPos: Vec3 | null = null;
  let bestOutDir: Vec3 | null = null;

  // 1. All 4 Z-plane portal rings (inner S/N + outer N2/S2)
  if (Math.abs(rd[2]) > 1e-7) {
    const zSpecs: Array<[number, number, 1 | -1]> = [
      [cfg.zSouth, cfg.zNorth, 1],
      [cfg.zNorth, cfg.zSouth, -1],
      [cfg.zOuterNorth, cfg.zOuterSouth, 1],
      [cfg.zOuterSouth, cfg.zOuterNorth, -1],
    ];
    for (const [zSrc, zDst, sgn] of zSpecs) {
      const t = (zSrc - ro[2]) / rd[2];
      if (t > 1e-4 && t < tHit && t < tWall) {
        const hx = ro[0] + rd[0] * t;
        const hy = ro[1] + rd[1] * t;
        if (hitQuarterTurnAperture(hx, hy, cfg) >= 0) {
          tHit = t;
          bestOutPos = rollZ90([hx, hy, zDst + (rd[2] >= 0 ? 0.02 : -0.02)], sgn);
          bestOutDir = rollZ90(rd, sgn);
        }
      }
    }
  }

  // 2. All 8 lateral East/West corner-turn portals across the 4 decks
  const hw = 0.5 * cfg.doorSize;
  const ds = cfg.doorSize;
  const H = cfg.atriumHalf;
  for (let side = 0; side < 4; side++) {
    const sIdx = side as 0 | 1 | 2 | 3;
    const upV = wallUpVec(sIdx);
    for (const tag of ['E', 'W'] as const) {
      const { center, normal } = lateralPortalCenterAndNormal(cfg, sIdx, tag);
      const denom = rd[0] * normal[0] + rd[1] * normal[1];
      if (Math.abs(denom) < 1e-7) continue;
      const t = ((center[0] - ro[0]) * normal[0] + (center[1] - ro[1]) * normal[1]) / denom;
      if (t > 1e-4 && t < tHit && t < tWall) {
        const hx = ro[0] + rd[0] * t;
        const hy = ro[1] + rd[1] * t;
        const hz = ro[2] + rd[2] * t;
        const heightAboveDeck = (hx * upV[0] + hy * upV[1]) + H;
        if (Math.abs(hz) < hw && heightAboveDeck > 0.01 && heightAboveDeck < ds) {
          const sgn: 1 | -1 = tag === 'E' ? 1 : -1;
          const nudge = denom >= 0 ? 0.02 : -0.02;
          const nudged: Vec3 = [hx + nudge * normal[0], hy + nudge * normal[1], hz];
          tHit = t;
          bestOutPos = mapLateralPortalPoint(cfg, nudged, sIdx, tag);
          bestOutDir = rollZ90(rd, sgn);
        }
      }
    }
  }

  if (Number.isFinite(tHit) && bestOutPos && bestOutDir) {
    const hp = addScaled3(ro, rd, tHit);
    const end2 = addScaled3(bestOutPos, bestOutDir, 10);
    return {
      outcome: 'transmitted',
      impactB: 0,
      exteriorSegments: [[[ro[0], ro[2]], [hp[0], hp[2]]], [[bestOutPos[0], bestOutPos[2]], [end2[0], end2[2]]]],
      interiorCurve: [[hp[0], hp[2]], [bestOutPos[0], bestOutPos[2]]],
    };
  }
  const end = addScaled3(ro, rd, tWall);
  return { outcome: 'miss', impactB: null, exteriorSegments: [[[ro[0], ro[2]], [end[0], end[2]]]], interiorCurve: [] };
}

/** Distance to axis-aligned square park wall at ±half. */
function rayToBoxWall(ro: Vec3, rd: Vec3, half: number): number {
  let best = 75;
  if (Math.abs(rd[0]) > 1e-7) {
    const tx = ((rd[0] > 0 ? half : -half) - ro[0]) / rd[0];
    if (tx > 0 && tx < best) best = tx;
  }
  if (Math.abs(rd[2]) > 1e-7) {
    const tz = ((rd[2] > 0 ? half : -half) - ro[2]) / rd[2];
    if (tz > 0 && tz < best) best = tz;
  }
  return best;
}

/** Trace one horizontal ray inside the 56m 7-Specimen Grand Portal Arboretum. */
export function traceSingleArboretumRay(
  world: LocalSurgeryWorld,
  cfg: ArboretumConfig,
  origin: Vec3,
  dir: Vec3,
): TracedFanRay {
  const rd = norm3([dir[0], 0, dir[2]]);
  const ro: Vec3 = [origin[0], Math.max(0.25, origin[1]), origin[2]];
  const sheet = world.getState().sheet;
  const bound = cfg.parkHalf;
  const tWall = rayToBoxWall(ro, rd, bound);

  const hitDiskAt = (ctr: Vec3, rad: number): number => {
    if (Math.abs(rd[2]) < 1e-7) return Infinity;
    const t = (ctr[2] - ro[2]) / rd[2];
    if (t <= 1e-4) return Infinity;
    const dx = ro[0] + rd[0] * t - ctr[0];
    return Math.abs(dx) < rad ? t : Infinity;
  };

  // I. SW Ring, II. SE Mirror A/B, III. West Scale A/B, IV. East S_3 Hoop, V. RP^3, VI. Bag, VII. Wormhole A/B
  const tRing = hitDiskAt(cfg.ringCenter, cfg.ringRadius);
  const tTwin = hitDiskAt(cfg.twinCenter, cfg.twinRadius);
  const tDoorA = rayHitRectPortal([ro[0] - cfg.doorCenterX, ro[1], ro[2]], rd, cfg.doorZA, cfg.doorHalfW, cfg.doorHeight);
  const tDoorB = rayHitRectPortal([ro[0] - cfg.doorCenterX, ro[1], ro[2]], rd, cfg.doorZB, cfg.doorHalfW, cfg.doorHeight);
  const lam = cfg.scaleFactor;
  const tScaleA = rayHitRectPortal([ro[0] - cfg.scaleCenterX, ro[1], ro[2]], rd, cfg.scaleZA, cfg.scaleHalfWA, cfg.scaleHeightA);
  const tScaleB = rayHitRectPortal([ro[0] - cfg.scaleCenterX, ro[1], ro[2]], rd, cfg.scaleZB, cfg.scaleHalfWA / lam, cfg.scaleHeightA / lam);
  const tRP3 = raySphereEntry([ro[0], cfg.rp3Center[1], ro[2]], rd, cfg.rp3Center, cfg.sphereRadius);
  const tBag = raySphereEntry([ro[0], cfg.bagCenter[1], ro[2]], rd, cfg.bagCenter, cfg.sphereRadius);
  const tWhA = raySphereEntry([ro[0], cfg.wormholeA[1], ro[2]], rd, cfg.wormholeA, cfg.sphereRadius);
  const tWhB = raySphereEntry([ro[0], cfg.wormholeB[1], ro[2]], rd, cfg.wormholeB, cfg.sphereRadius);
  const tWh = Math.min(tWhA, tWhB);
  const tMin = Math.min(tRing, tTwin, tDoorA, tDoorB, tScaleA, tScaleB, tRP3, tBag, tWh);

  if (tMin >= tWall || !Number.isFinite(tMin)) {
    const end = addScaled3(ro, rd, tWall);
    return { outcome: 'miss', impactB: null, exteriorSegments: [[[ro[0], ro[2]], [end[0], end[2]]]], interiorCurve: [] };
  }
  if (tMin === tRP3) return traceSingleRP3Ray(world.arbRp3, [ro[0], cfg.rp3Center[1], ro[2]], rd);
  if (tMin === tBag) return traceSingleBagRay(world.arbBag, [ro[0], cfg.bagCenter[1], ro[2]], rd);
  if (tMin === tWh) return traceSingleHorizontalRay(world.arbWormhole, [ro[0], cfg.wormholeA[1], ro[2]], rd);
  if (tMin === tRing || tMin === tTwin) {
    const isRing = tMin === tRing;
    const hp = addScaled3(ro, rd, tMin);
    const end = addScaled3(ro, rd, tWall);
    const nextSheet = applyTwinHoopMonodromy(sheet, isRing ? 'A' : 'B');
    return {
      outcome: nextSheet !== sheet ? (nextSheet === 2 ? 'deflected' : 'transmitted') : 'miss',
      impactB: Math.abs(hp[0] - (isRing ? cfg.ringCenter[0] : cfg.twinCenter[0])),
      exteriorSegments: [[[ro[0], ro[2]], [hp[0], hp[2]]], [[hp[0], hp[2]], [end[0], end[2]]]],
      interiorCurve: [],
    };
  }
  if (tMin === tScaleA || tMin === tScaleB) {
    const hitA = tScaleA <= tScaleB;
    const hp = addScaled3(ro, rd, tMin);
    const mult = hitA ? 1 / lam : lam;
    const outZ = hitA ? cfg.scaleZB : cfg.scaleZA;
    const outPos: Vec3 = [
      cfg.scaleCenterX + (hp[0] - cfg.scaleCenterX) * mult,
      hp[1] * mult,
      outZ + (rd[2] >= 0 ? 0.02 : -0.02),
    ];
    const end2 = addScaled3(outPos, rd, rayToBoxWall(outPos, rd, bound));
    return {
      outcome: 'transmitted',
      impactB: Math.abs(hp[0] - cfg.scaleCenterX),
      exteriorSegments: [[[ro[0], ro[2]], [hp[0], hp[2]]], [[outPos[0], outPos[2]], [end2[0], end2[2]]]],
      interiorCurve: [[hp[0], hp[2]], [outPos[0], outPos[2]]],
    };
  }
  // II. SE Mirror Doorway A <-> B
  const hitA = tDoorA <= tDoorB;
  const hp = addScaled3(ro, rd, hitA ? tDoorA : tDoorB);
  const outZ = hitA ? cfg.doorZB : cfg.doorZA;
  const outPos: Vec3 = [cfg.doorCenterX - (hp[0] - cfg.doorCenterX), hp[1], outZ + (rd[2] >= 0 ? 0.02 : -0.02)];
  const outDir: Vec3 = [-rd[0], 0, rd[2]];
  const end2 = addScaled3(outPos, outDir, rayToBoxWall(outPos, outDir, bound));
  return {
    outcome: 'deflected',
    impactB: Math.abs(hp[0] - cfg.doorCenterX),
    exteriorSegments: [[[ro[0], ro[2]], [hp[0], hp[2]]], [[outPos[0], outPos[2]], [end2[0], end2[2]]]],
    interiorCurve: [[hp[0], hp[2]], [outPos[0], outPos[2]]],
  };
}

/** Trace a horizontal ray fan for ANY active anomaly in a LocalSurgeryWorld. */
export function traceWorldRayFan(
  world: LocalSurgeryWorld,
  eyePos: Vec3,
  fwd: Vec3,
  right: Vec3,
  rayCount = 13,
  halfFovRad = 0.44,
): TracedFanRay[] {
  const kind = world.anomalyKind;
  const fVec = kind === 'quarter-turn' ? norm3(fwd) : norm3([fwd[0], 0, fwd[2]]);
  const rVec = kind === 'quarter-turn' ? norm3(right) : norm3([right[0], 0, right[2]]);
  const rays: TracedFanRay[] = [];
  const n = Math.max(3, rayCount);
  const sheet = world.getState().sheet;

  for (let i = 0; i < n; i++) {
    const frac = (i / (n - 1)) * 2 - 1;
    const ang = frac * halfFovRad;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const dir: Vec3 = [
      ca * fVec[0] + sa * rVec[0],
      ca * fVec[1] + sa * rVec[1],
      ca * fVec[2] + sa * rVec[2],
    ];

    if (kind === 'wormhole') rays.push(traceSingleHorizontalRay(world.wormhole, eyePos, dir));
    else if (kind === 'smooth-twist') {
      const tr = traceSmoothTwistPhoton(world.smoothTwist, eyePos, dir, 28, 0.22);
      const pts2d: Array<[number, number]> = tr.points.map((p) => [p[0], p[2]]);
      const entered = tr.points.some(
        (p) => Math.abs(p[2]) < world.smoothTwist.halfLength &&
          Math.hypot(p[0], p[1] - world.smoothTwist.centerY) < world.smoothTwist.rOut,
      );
      rays.push({
        outcome: entered ? 'transmitted' : 'miss',
        impactB: Math.abs(eyePos[0]),
        exteriorSegments: pts2d.length >= 2 ? [[pts2d[0], pts2d[pts2d.length - 1]]] : [],
        interiorCurve: pts2d,
      });
    }
    else if (kind === 'rp3') rays.push(traceSingleRP3Ray(world.rp3, eyePos, dir));
    else if (kind === 'bag') rays.push(traceSingleBagRay(world.bag, eyePos, dir));
    else if (kind === 'ring') rays.push(traceSingleRingRay(world.ring, eyePos, dir));
    else if (kind === 'twin-hoops') rays.push(traceSingleTwinHoopsRay(world.twinHoops, sheet, eyePos, dir));
    else if (kind === 'screw') rays.push(traceSingleScrewRay(world.screw, eyePos, dir));
    else if (kind === 'quarter-turn') rays.push(traceSingleQuarterTurnRay(world.quarterTurn, eyePos, dir));
    else if (kind === 'saddle-pillar') rays.push(traceSingleSaddlePillarRay(world.saddlePillar, sheet, eyePos, dir));
    else if (kind === 'scale-portal') rays.push(traceSingleScalePortalRay(world.scalePortal, eyePos, dir));
    else if (kind === 'flat-mirror') rays.push(traceSingleFlatMirrorRay(world.flatMirror, eyePos, dir));
    else if (kind === 'arboretum') rays.push(traceSingleArboretumRay(world, world.arboretum, eyePos, dir));
    else rays.push(traceSinglePillarRay(world.pillar, eyePos, dir));
  }
  return rays;
}

/** Backwards-compatible helper used directly by wormhole unit tests. */
export function traceCameraRayFan(
  wh: SmoothWormholeAnomaly,
  eyePos: Vec3,
  fwd: Vec3,
  right: Vec3,
  rayCount = 13,
  halfFovRad = 0.44,
): TracedFanRay[] {
  const fHoriz = norm3([fwd[0], 0, fwd[2]]);
  const rHoriz = norm3([right[0], 0, right[2]]);
  const rays: TracedFanRay[] = [];
  const n = Math.max(3, rayCount);
  for (let i = 0; i < n; i++) {
    const frac = (i / (n - 1)) * 2 - 1;
    const ang = frac * halfFovRad;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const dir: Vec3 = [ca * fHoriz[0] + sa * rHoriz[0], 0, ca * fHoriz[2] + sa * rHoriz[2]];
    rays.push(traceSingleHorizontalRay(wh, eyePos, dir));
  }
  return rays;
}
