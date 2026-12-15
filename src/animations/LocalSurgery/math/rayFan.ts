/**
 * Pure-TypeScript horizontal geodesic ray-bundle tracer for the Diagnostic map.
 *
 * Traces real light rays fanning out from the walker's eye through the EXACT
 * same C^2 throat metric (`rk4StepRay`) and boundary gluing (`applyGluing`) as
 * the WebGL2 shader, classifying each ray into:
 *   - 'miss'        (never enters a mouth; straight line in flat R^3)
 *   - 'transmitted' (impact parameter b < rMin; crosses Mouth A <-> Mouth B)
 *   - 'deflected'   (impact parameter b > rMin; bends around the waist and
 *                    boomerangs back out the SAME mouth — creating Einstein rings!)
 */

import { evalThroatRadius, rk4StepRay, type RayThroatState } from './throatMetric';
import { addScaled3, dot3, len3, norm3, sub3, type Vec3 } from './types';
import { applyGluing, type SmoothWormholeAnomaly } from './wormholeAnomaly';
import { COURTYARD_HALF } from './worldEngine';

export type RayOutcome = 'miss' | 'transmitted' | 'deflected';

export interface TracedFanRay {
  outcome: RayOutcome;
  /** Conserved angular momentum b = rOut * |vPerp| at mouth entry, or null if missed. */
  impactB: number | null;
  /** Exterior 2D (x, z) polyline segments before and after mouth transit. */
  exteriorSegments: Array<Array<[number, number]>>;
  /** Schematic interior connector curve in 2D (x, z) showing how the ray routed inside the throat. */
  interiorCurve: Array<[number, number]>;
}

/** Distance to first hit of ray (ro, rd) with sphere (center, rad), or Infinity. */
function raySphereEntry(ro: Vec3, rd: Vec3, center: Vec3, rad: number): number {
  const oc = sub3(ro, center);
  const b = dot3(oc, rd);
  const c = dot3(oc, oc) - rad * rad;
  const h = b * b - c;
  if (h < 0) return Infinity;
  const t = -b - Math.sqrt(h);
  return t > 1e-4 ? t : Infinity;
}

/** Distance from (ro.x, ro.z) along horizontal unit rd until hitting the courtyard boundary wall. */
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

/**
 * Trace one horizontal geodesic ray starting in exterior flat R^3 at `origin` in unit direction `dir`.
 */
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
    return {
      outcome: 'miss',
      impactB: null,
      exteriorSegments: [[[ro[0], ro[2]], [end[0], end[2]]]],
      interiorCurve: [],
    };
  }

  const enteredA = tA <= tB;
  const enterCenter = enteredA ? cfg.mouthACenter : cfg.mouthBCenter;
  const mp = addScaled3(ro, rd, tMouth);

  // Convert exterior entry into throat state (matching SmoothWormholeAnomaly & GLSL shader)
  let ray: RayThroatState;
  if (enteredA) {
    const u = norm3(sub3(mp, cfg.mouthACenter));
    const rad = dot3(rd, u);
    const vPerp = addScaled3(rd, u, -rad);
    ray = { ell: -co.halfLength + 1e-3, u, vEll: -rad, vPerp };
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
    return {
      outcome: 'deflected',
      impactB,
      exteriorSegments: [[[ro[0], ro[2]], [mp[0], mp[2]]]],
      interiorCurve: [[mp[0], mp[2]]],
    };
  }

  // Reconstruct exact exterior exit point and direction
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

  // Schematic 2D curve inside the mouth(s) connecting entry point to exit point
  const interiorCurve: Array<[number, number]> = [];
  if (outcome === 'deflected') {
    // Boomerang inside the entered sphere: map local radius proportionally inside the mouth circle
    for (const s of throatSamples) {
      const { r } = evalThroatRadius(co, s.ell);
      const uMap = enteredA ? s.u : applyGluing(g, s.u);
      const radVis = Math.max(0.18, r);
      interiorCurve.push([enterCenter[0] + uMap[0] * radVis, enterCenter[2] + uMap[2] * radVis]);
    }
  } else {
    // Transmitted: smooth curve bridging Mouth A entry to Mouth B exit through the waist
    const pStart: [number, number] = [mp[0], mp[2]];
    const pEnd: [number, number] = [outPos[0], outPos[2]];
    const midX = (pStart[0] + pEnd[0]) * 0.25;
    const midZ = (cfg.mouthACenter[2] + cfg.mouthBCenter[2]) * 0.5;
    const segs = 12;
    for (let k = 0; k <= segs; k++) {
      const t = k / segs;
      const it = 1 - t;
      // Quadratic Bezier pinching toward the throat center
      const x = it * it * pStart[0] + 2 * it * t * midX + t * t * pEnd[0];
      const z = it * it * pStart[1] + 2 * it * t * midZ + t * t * pEnd[1];
      interiorCurve.push([x, z]);
    }
  }

  const tOutWall = rayToCourtyardWall(outPos, outDir);
  // Stop emerging ray early if it would re-enter the other mouth cleanly
  const otherCenter = exitedSide === 'A' ? cfg.mouthBCenter : cfg.mouthACenter;
  const tOther = raySphereEntry(outPos, outDir, otherCenter, cfg.rOut);
  const tFinal = Math.min(tOutWall, tOther);
  const outEnd = addScaled3(outPos, outDir, tFinal);

  return {
    outcome,
    impactB,
    exteriorSegments: [
      [[ro[0], ro[2]], [mp[0], mp[2]]],
      [[outPos[0], outPos[2]], [outEnd[0], outEnd[2]]],
    ],
    interiorCurve,
  };
}

/**
 * Trace a fan of `rayCount` horizontal rays across `halfFovRad` around the camera's forward direction.
 * Only traces when the walker is in exterior flat R^3 (returns empty array inside throat).
 */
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
    const frac = (i / (n - 1)) * 2 - 1; // -1 .. +1
    const ang = frac * halfFovRad;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const dir: Vec3 = [
      ca * fHoriz[0] + sa * rHoriz[0],
      0,
      ca * fHoriz[2] + sa * rHoriz[2],
    ];
    rays.push(traceSingleHorizontalRay(wh, eyePos, dir));
  }
  return rays;
}
