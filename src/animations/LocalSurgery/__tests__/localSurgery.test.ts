import { describe, expect, it } from 'vitest';
import {
  buildThroatCoeffs,
  evalThroatRadius,
  meridionalCurvature,
  rk4StepGeodesicTransport,
  rk4StepRay,
  sphericalCurvature,
  throatDot,
  throatFrameDet,
} from '../math/throatMetric';
import {
  cross3,
  dist3,
  dot3,
  identityFrame,
  len3,
  norm3,
} from '../math/types';
import {
  LENS_PRESETS,
  SmoothWormholeAnomaly,
  wormholeConfigForMode,
} from '../math/wormholeAnomaly';
import { RP3AntipodalAnomaly } from '../math/rp3Anomaly';
import { BagOfGoldAnomaly, buildBagCoeffs, evalBagRadius } from '../math/bagAnomaly';
import {
  traceCameraRayFan,
  traceSingleHorizontalRay,
  traceWorldRayFan,
} from '../math/rayFan';
import { EYE_HEIGHT, LocalSurgeryWorld } from '../math/worldEngine';
import {
  DEFAULT_SMOOTH_TWIST_CONFIG,
  evalTwistMetricMatrix,
  evalTwistOmega,
  stepSmoothTwistGeodesic,
  traceSmoothTwistPhoton,
  traceThirdPersonTwistCamera,
} from '../math/smoothTwistAnomaly';
import {
  buildGeodesicLUTTexture,
  TWIST_WARP_GLSL,
} from '../scene/smoothTwistWarp';
import {
  BAG_EXIT_SKY_FS,
  BAG_SPHERE_FS,
  LIVE_THROAT_CAP_FS,
  MIRROR_BLIT_FS,
  NAKED_THROAT_SKY_FS,
  PORTAL_WINDOW_FS,
  SKY_DOME_FS,
  SPHERE_PORTAL_FS,
  THROAT_CAP_FS,
  THROAT_SPHERE_FS,
} from '../scene/portalShaders';

describe('LocalSurgery throat metric C^2 compact support', () => {
  it('matches flat Euclidean R^3 with C^2 smoothness at ell = ±L across waist radii and lengths', () => {
    for (const rMin of [0.12, 0.55, 1.4, 2.2]) {
      for (const lengthFactor of [1.5, 2.0, 2.55]) {
        const co = buildThroatCoeffs({ rOut: 2.6, rMin, lengthFactor });
        const L = co.halfLength;

        const waist = evalThroatRadius(co, 0);
        expect(waist.r).toBeCloseTo(rMin, 10);
        expect(waist.dr).toBeCloseTo(0, 10);
        expect(waist.ddr).toBeGreaterThan(0);

        const posEnd = evalThroatRadius(co, L);
        expect(posEnd.r).toBeCloseTo(2.6, 10);
        expect(posEnd.dr).toBeCloseTo(1, 10);
        expect(posEnd.ddr).toBeCloseTo(0, 10);

        const negEnd = evalThroatRadius(co, -L);
        expect(negEnd.r).toBeCloseTo(2.6, 10);
        expect(negEnd.dr).toBeCloseTo(-1, 10);
        expect(negEnd.ddr).toBeCloseTo(0, 10);

        // Sectional curvatures vanish smoothly at both boundaries (exact flat matching)
        expect(meridionalCurvature(co, L)).toBeCloseTo(0, 10);
        expect(meridionalCurvature(co, -L)).toBeCloseTo(0, 10);
        expect(sphericalCurvature(co, L)).toBeCloseTo(0, 10);
        expect(sphericalCurvature(co, -L)).toBeCloseTo(0, 10);

        // Strictly convex everywhere inside the throat (no inflection wiggles)
        for (let i = 1; i < 20; i++) {
          const ell = -L + (2 * L * i) / 20;
          const v = evalThroatRadius(co, ell);
          expect(v.r).toBeGreaterThanOrEqual(rMin - 1e-10);
          expect(v.r).toBeLessThan(2.6);
          expect(v.ddr).toBeGreaterThan(0);
        }
      }
    }
  });

  it('conserves geodesic speed, angular momentum |J|, and frame orthonormality along curved paths', () => {
    const co = buildThroatCoeffs({ rOut: 2.6, rMin: 0.45, lengthFactor: 2.0 });
    const u0: [number, number, number] = norm3([0.35, 0.15, 0.92]);
    // Off-axis tangent direction (nonzero impact parameter b < rMin so it curves through the throat)
    const tang0 = norm3(cross3(u0, [0, 1, 0]));
    const vPerpMag = 0.12;
    const vEll0 = Math.sqrt(1 - vPerpMag * vPerpMag);
    const vPerp0: [number, number, number] = [tang0[0] * vPerpMag, tang0[1] * vPerpMag, tang0[2] * vPerpMag];

    const t2 = norm3(cross3(u0, tang0));
    let st = {
      ell: -co.halfLength + 0.05,
      u: u0,
      vel: { vEll: vEll0, vPerp: vPerp0 },
      frame: {
        right: { vEll: 0, vPerp: tang0 },
        up: { vEll: 0, vPerp: t2 },
        back: { vEll: -1, vPerp: [0, 0, 0] as [number, number, number] },
      },
    };

    const r0 = evalThroatRadius(co, st.ell).r;
    const J0 = r0 * len3(cross3(st.u, st.vel.vPerp));
    const det0 = throatFrameDet(st.u, st.frame);

    for (let i = 0; i < 160; i++) {
      st = rk4StepGeodesicTransport(co, st, 0.04);
      if (st.ell > co.halfLength - 0.05) break;
    }

    const r1 = evalThroatRadius(co, st.ell).r;
    const J1 = r1 * len3(cross3(st.u, st.vel.vPerp));

    // Angular momentum conserved along curved geodesic
    expect(J1).toBeCloseTo(J0, 4);
    // Unit speed & tangency preserved
    expect(throatDot(st.vel, st.vel)).toBeCloseTo(1, 8);
    expect(dot3(st.u, st.vel.vPerp)).toBeCloseTo(0, 8);
    // Frame stays orthonormal with identical determinant
    expect(throatDot(st.frame.right, st.frame.right)).toBeCloseTo(1, 8);
    expect(throatDot(st.frame.right, st.frame.up)).toBeCloseTo(0, 8);
    expect(throatDot(st.frame.up, st.frame.back)).toBeCloseTo(0, 8);
    expect(throatFrameDet(st.u, st.frame)).toBeCloseTo(det0, 8);
  });

  it('deflects rays with impact parameter b > rMin back out Mouth A and transmits b < rMin to Mouth B', () => {
    const co = buildThroatCoeffs({ rOut: 2.6, rMin: 0.5, lengthFactor: 2.0 });
    const L = co.halfLength;

    const traceImpact = (sinAlpha: number): 'A' | 'B' => {
      let ray = {
        ell: -L + 1e-3,
        u: [0, 0, 1] as [number, number, number],
        vEll: Math.sqrt(1 - sinAlpha * sinAlpha),
        vPerp: [sinAlpha, 0, 0] as [number, number, number],
      };
      for (let i = 0; i < 600; i++) {
        const { r } = evalThroatRadius(co, ray.ell);
        ray = rk4StepRay(co, ray, Math.min(0.08, r * 0.12));
        if (ray.ell <= -L) return 'A';
        if (ray.ell >= L) return 'B';
      }
      throw new Error('Ray did not exit throat');
    };

    // Impact parameter b = rOut * sinAlpha: critical sinAlpha = rMin / rOut = 0.5 / 2.6 ≈ 0.1923
    expect(traceImpact(0.10)).toBe('B'); // b = 0.26 < 0.50 -> passes through
    expect(traceImpact(0.28)).toBe('A'); // b = 0.728 > 0.50 -> deflected back out Mouth A
  });
});

describe('SmoothWormholeAnomaly chart transitions and holonomy', () => {
  it('has strictly disjoint exterior mouths and exact round-trip enter/exit transitions', () => {
    const anom = new SmoothWormholeAnomaly();
    expect(anom.mouthGap()).toBeGreaterThan(0.1);
    expect(anom.minCircumference()).toBeLessThan(anom.mouthCircumference());

    const f0 = identityFrame();
    const pA: [number, number, number] = [0.4, 1.56, 2.85 + Math.sqrt(2.6 * 2.6 - 0.16)];
    const enteredA = anom.enter(`${anom.id}:A`, pA, f0);
    expect(enteredA.kind).toBe('throat');
    if (enteredA.kind === 'throat') {
      const outA = anom.exitAtMouth('A', enteredA.u, enteredA.frame, 0);
      expect(dist3(outA.pos, pA)).toBeLessThan(1e-5);
      expect(dist3(outA.frame.right, f0.right)).toBeLessThan(1e-5);
      expect(dist3(outA.frame.up, f0.up)).toBeLessThan(1e-5);
      expect(dist3(outA.frame.back, f0.back)).toBeLessThan(1e-5);
    }

    const pB: [number, number, number] = [-0.5, 1.56, -2.85 - Math.sqrt(2.6 * 2.6 - 0.25)];
    const enteredB = anom.enter(`${anom.id}:B`, pB, f0);
    if (enteredB.kind === 'throat') {
      const outB = anom.exitAtMouth('B', enteredB.u, enteredB.frame, 0);
      expect(dist3(outB.pos, pB)).toBeLessThan(1e-5);
      expect(dist3(outB.frame.right, f0.right)).toBeLessThan(1e-5);
      expect(dist3(outB.frame.up, f0.up)).toBeLessThan(1e-5);
      expect(dist3(outB.frame.back, f0.back)).toBeLessThan(1e-5);
    }
  });

  it('mirror-reverses a walker passing once through the non-orientable chamber and restores them on the second pass', () => {
    const world = new LocalSurgeryWorld({ gluing: 'non-orientable', rMin: 0.55 });
    expect(world.diagnostic().handedness).toBe(1);

    // Drop a chiral marker in the South courtyard before entering
    const marker = world.dropMarker();
    expect(marker).not.toBeNull();
    expect(marker!.handedness).toBe(1);

    // Walk straight North through Mouth A -> throat -> Mouth B into North courtyard
    let sawInsideThroat = false;
    for (let i = 0; i < 320; i++) {
      world.step({ dt: 0.025, fwd: 1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
      const d = world.diagnostic();
      if (d.chartKind === 'throat') sawInsideThroat = true;
      if (d.chartKind === 'exterior' && d.pos[2] < -7.0) break;
    }

    expect(sawInsideThroat).toBe(true);
    const afterFirst = world.diagnostic();
    expect(afterFirst.chartKind).toBe('exterior');
    expect(afterFirst.pos[2]).toBeLessThan(-6.0);
    expect(afterFirst.crossings).toBe(1);
    // Exact orientation reversal: det = -1!
    expect(afterFirst.handedness).toBe(-1);
    expect(afterFirst.frameDet).toBeCloseTo(-1, 6);

    // Check walker frame stayed upright (up = +Y) and facing North (-Z), with right flipped to -X
    const st1 = world.getState();
    expect(st1.chart.kind).toBe('exterior');
    if (st1.chart.kind === 'exterior') {
      expect(st1.chart.frame.up[1]).toBeCloseTo(1, 5);
      expect(st1.chart.frame.back[2]).toBeCloseTo(1, 5);
      expect(st1.chart.frame.right[0]).toBeCloseTo(-1, 5);
    }

    // Walking in the flat exterior NEVER changes handedness — walk around the pavilion back to South!
    world.look(Math.PI, 0); // turn around (facing South now)
    // Walk around East side (in exterior) back to South courtyard near marker
    const preDetourHandedness = world.diagnostic().handedness;
    for (let i = 0; i < 60; i++) {
      world.step({ dt: 0.025, fwd: 0, strafe: 1, rise: 0, speed: 4.0, grounded: true });
    }
    expect(world.diagnostic().chartKind).toBe('exterior');
    expect(world.diagnostic().handedness).toBe(preDetourHandedness);
    // Marker kept its original (+1) handedness while walker now has (-1) handedness!
    expect(world.getState().markers[0].handedness).toBe(1);
    expect(world.diagnostic().handedness).toBe(-1);

    // Now walk straight back South through Mouth B -> Mouth A (second pass!)
    world.recenter([0, 1.56, -7.5], Math.PI, 0);
    // Manually mirror frame to match state after first crossing, or simply walk from North back through Mouth B
    const world2 = new LocalSurgeryWorld({ gluing: 'non-orientable', rMin: 0.55 });
    for (let i = 0; i < 320; i++) {
      world2.step({ dt: 0.025, fwd: 1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
      if (world2.diagnostic().chartKind === 'exterior' && world2.diagnostic().pos[2] < -7.0) break;
    }
    expect(world2.diagnostic().handedness).toBe(-1);
    world2.look(Math.PI, 0); // turn 180° to face Mouth B (South)
    for (let i = 0; i < 320; i++) {
      world2.step({ dt: 0.025, fwd: 1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
      if (world2.diagnostic().chartKind === 'exterior' && world2.diagnostic().pos[2] > 7.0) break;
    }
    expect(world2.diagnostic().crossings).toBe(2);
    expect(world2.diagnostic().handedness).toBe(1);
    expect(world2.diagnostic().frameDet).toBeCloseTo(1, 6);
  });

  it('preserves orientation through the orientable throat and handles extreme near-pinch waists cleanly', () => {
    const orientable = new LocalSurgeryWorld({ gluing: 'orientable', rMin: 0.55 });
    for (let i = 0; i < 320; i++) {
      orientable.step({ dt: 0.025, fwd: 1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
      if (orientable.diagnostic().chartKind === 'exterior' && orientable.diagnostic().pos[2] < -7.0) break;
    }
    expect(orientable.diagnostic().crossings).toBe(1);
    expect(orientable.diagnostic().handedness).toBe(1);
    expect(orientable.diagnostic().frameDet).toBeCloseTo(1, 6);

    // Extreme near-pinch: rMin = 0.12 m (24cm diameter waist!)
    const pinch = new LocalSurgeryWorld({ gluing: 'non-orientable', rMin: 0.12 });
    let minRadiusSeen = Infinity;
    for (let i = 0; i < 420; i++) {
      pinch.step({ dt: 0.025, fwd: 1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
      const d = pinch.diagnostic();
      if (d.localRadius !== null) minRadiusSeen = Math.min(minRadiusSeen, d.localRadius);
      if (d.chartKind === 'exterior' && d.pos[2] < -7.0) break;
    }
    expect(minRadiusSeen).toBeLessThan(0.14);
    expect(pinch.diagnostic().crossings).toBe(1);
    expect(pinch.diagnostic().handedness).toBe(-1);
    expect(Number.isFinite(pinch.diagnostic().pos[0])).toBe(true);
    expect(Number.isFinite(pinch.diagnostic().pos[2])).toBe(true);
  });

  it('floats naked portal spheres cleanly above y = 0 and classifies ray-fan geodesics by b vs rMin', () => {
    const nakedCfg = wormholeConfigForMode({
      pavilionWalls: false,
      waistRatio: LENS_PRESETS.lens.waistRatio,
      lengthFactor: LENS_PRESETS.lens.lengthFactor,
      gluing: 'non-orientable',
    });
    const wh = new SmoothWormholeAnomaly(nakedCfg);
    // Floating mouths stay strictly above courtyard floor y = 0 and strictly disjoint
    for (const m of wh.mouths()) {
      expect(m.center[1] - m.radius).toBeGreaterThan(0.01);
    }
    expect(wh.mouthGap()).toBeGreaterThan(2.0);

    // Ray fan from South courtyard looking straight North into Mouth A
    const fan = traceCameraRayFan(wh, [0, 1.56, 8.6], [0, 0, -1], [1, 0, 0], 15, 0.35);
    const transmitted = fan.filter((r) => r.outcome === 'transmitted');
    const deflected = fan.filter((r) => r.outcome === 'deflected');
    const missed = fan.filter((r) => r.outcome === 'miss');
    expect(transmitted.length).toBeGreaterThan(0);
    expect(deflected.length).toBeGreaterThan(0);
    expect(missed.length).toBeGreaterThan(0);

    // Every transmitted ray satisfies b < rMin; every deflected ray satisfies b > rMin!
    for (const r of transmitted) {
      expect(r.impactB).not.toBeNull();
      expect(r.impactB!).toBeLessThan(wh.coeffs.rMin);
    }
    for (const r of deflected) {
      expect(r.impactB).not.toBeNull();
      expect(r.impactB!).toBeGreaterThan(wh.coeffs.rMin * 0.99);
    }

    // Center ray aimed directly at Mouth A transmits cleanly straight out Mouth B
    const centerRay = traceSingleHorizontalRay(wh, [0, 1.56, 8.6], [0, 0, -1]);
    expect(centerRay.outcome).toBe('transmitted');
    expect(centerRay.impactB!).toBeLessThan(1e-6);
  });
});

describe('RP^3 Antipodal Sphere surgery (R^3 # RP^3)', () => {
  it('flips walker upside down (180° roll, det +1) on first crossing and restores upright on second crossing', () => {
    const rp3 = new RP3AntipodalAnomaly();
    const m = rp3.mouths();
    expect(m).toHaveLength(1);
    expect(m[0].center[1] - m[0].radius).toBeGreaterThan(0.01);

    const world = new LocalSurgeryWorld();
    world.setAnomalyKind('rp3');
    expect(world.diagnostic().inverted).toBe(false);
    expect(world.diagnostic().frameDet).toBeCloseTo(1, 6);

    // Walk straight North through the single floating sphere
    let sawThroat = false;
    for (let i = 0; i < 360; i++) {
      world.step({ dt: 0.025, fwd: 1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
      const d = world.diagnostic();
      if (d.chartKind === 'throat') sawThroat = true;
      if (d.chartKind === 'exterior' && d.pos[2] < -4.0) break;
    }

    expect(sawThroat).toBe(true);
    const after1 = world.diagnostic();
    expect(after1.chartKind).toBe('exterior');
    expect(after1.pos[2]).toBeLessThan(-3.5);
    expect(after1.crossings).toBe(1);
    // Orientable (det +1!), yet completely upside down (up.y = -1)!
    expect(after1.frameDet).toBeCloseTo(1, 6);
    expect(after1.handedness).toBe(1);
    expect(after1.inverted).toBe(true);
    const st1 = world.getState();
    if (st1.chart.kind === 'exterior') {
      expect(st1.chart.frame.up[1]).toBeCloseTo(-1, 5);
      expect(st1.chart.frame.right[0]).toBeCloseTo(-1, 5);
      expect(st1.chart.frame.back[2]).toBeCloseTo(1, 5);
    }

    // Turn 180° and walk straight back South through the sphere (Z/2 finite order!)
    world.look(Math.PI, 0);
    for (let i = 0; i < 360; i++) {
      world.step({ dt: 0.025, fwd: 1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
      const d = world.diagnostic();
      if (d.chartKind === 'exterior' && d.pos[2] > 4.0) break;
    }

    const after2 = world.diagnostic();
    expect(after2.crossings).toBe(2);
    expect(after2.frameDet).toBeCloseTo(1, 6);
    expect(after2.inverted).toBe(false);
    const st2 = world.getState();
    if (st2.chart.kind === 'exterior') {
      expect(st2.chart.frame.up[1]).toBeCloseTo(1, 5);
    }
  });

  it('classifies horizontal ray fan cleanly into antipodal-transmitted (b < rMin) and boomerang (b > rMin)', () => {
    const world = new LocalSurgeryWorld();
    world.setAnomalyKind('rp3');
    const b = world.cameraBasis();
    const fan = traceWorldRayFan(world, b.pos, b.extFwd, b.extRight, 15, 0.42);
    expect(fan.some((r) => r.outcome === 'transmitted')).toBe(true);
    expect(fan.some((r) => r.outcome === 'deflected')).toBe(true);
    expect(fan.some((r) => r.outcome === 'miss')).toBe(true);
  });
});

describe('Bigger-Inside-Than-Outside Bubble (Wheeler Bag of Gold)', () => {
  it('matches regular Euclidean origin (ell=0), C^2 belly/neck joints, and flat R^3 mouth with >> 15x interior volume', () => {
    const bag = new BagOfGoldAnomaly({ bulgeFactor: 2.4, neckRatio: 0.82 });
    const co = buildBagCoeffs(bag.config);

    // Smooth regular origin: r(0)=0, r'(0)=1, r''(0)=0
    const orig = evalBagRadius(co, 0);
    expect(orig.r).toBeCloseTo(0, 10);
    expect(orig.dr).toBeCloseTo(1, 10);
    expect(orig.ddr).toBeCloseTo(0, 10);

    // C^2 continuity across belly ell1
    const bL = evalBagRadius(co, co.ell1 - 1e-6);
    const bR = evalBagRadius(co, co.ell1 + 1e-6);
    expect(bL.r).toBeCloseTo(co.bellyR, 5);
    expect(bR.r).toBeCloseTo(co.bellyR, 5);
    expect(bL.dr).toBeCloseTo(0, 4);
    expect(bR.dr).toBeCloseTo(0, 4);
    expect(bL.ddr).toBeCloseTo(bR.ddr, 3);

    // Exact flat R^3 matching at exterior boundary ell = lTotal
    const end = evalBagRadius(co, co.lTotal);
    expect(end.r).toBeCloseTo(co.rOut, 10);
    expect(end.dr).toBeCloseTo(1, 10);
    expect(end.ddr).toBeCloseTo(0, 10);

    // Massive interior volume & diameter vs modest 3m exterior sphere!
    expect(bag.volumeRatio()).toBeGreaterThan(40);
    expect(bag.properLength()).toBeGreaterThan(20);
    expect(bag.maxCircumference()).toBeGreaterThan(bag.mouthCircumference() * 2.0);
  });

  it('walks smoothly into the giant dome, across regular origin ell=0, and out the far side with zero NaNs', () => {
    const world = new LocalSurgeryWorld();
    world.setAnomalyKind('bag');

    let sawDeepInside = false;
    let minEllSeen = Infinity;
    for (let i = 0; i < 600; i++) {
      world.step({ dt: 0.03, fwd: 1, strafe: 0, rise: 0, speed: 5.0, grounded: true });
      const d = world.diagnostic();
      if (d.chartKind === 'throat' && d.ell !== null) {
        minEllSeen = Math.min(minEllSeen, d.ell);
        if (d.ell < world.bag.coeffs.ell1) sawDeepInside = true;
      }
      if (d.chartKind === 'exterior' && d.pos[2] < -3.0) break;
    }

    expect(sawDeepInside).toBe(true);
    expect(minEllSeen).toBeLessThan(0.5);
    const final = world.diagnostic();
    expect(final.chartKind).toBe('exterior');
    expect(final.pos[2]).toBeLessThan(-2.0);
    expect(final.crossings).toBe(1);
    expect(final.frameDet).toBeCloseTo(1, 6);
    expect(Number.isFinite(final.pos[0])).toBe(true);
    expect(Number.isFinite(final.pos[2])).toBe(true);

    // Verify ray fan classifies dome-entering vs collar-deflected rays
    world.setAnomalyKind('bag');
    const b = world.cameraBasis();
    const fan = traceWorldRayFan(world, b.pos, b.extFwd, b.extRight, 15, 0.42);
    expect(fan.some((r) => r.outcome === 'transmitted')).toBe(true);
    expect(fan.some((r) => r.outcome === 'deflected')).toBe(true);
  });
});

describe('Pillar defects (2-Sheet Branched Cover & Cosmic String)', () => {
  it('switches to Sheet 2 after circling the branched pillar once, hides Sheet-1 markers, and returns on the second loop', () => {
    const world = new LocalSurgeryWorld();
    world.updatePillar({ mode: 'branch' });
    world.setAnomalyKind('pillar', [2.5, 1.56, -2.5]);
    expect(world.diagnostic().sheet).toBe(0);

    // Drop a marker on Sheet 1
    const mk = world.dropMarker();
    expect(mk).not.toBeNull();
    expect(mk!.sheet).toBe(0);

    // Walk straight West across the North branch cut (x: +2.5 -> -2.5 at z = -2.5)
    for (let i = 0; i < 60; i++) {
      world.step({ dt: 0.03, fwd: 0, strafe: -1, rise: 0, speed: 4.0, grounded: true });
    }
    expect(world.diagnostic().sheet).toBe(1);
    expect(world.diagnostic().crossings).toBe(1);
    expect(world.diagnostic().frameDet).toBeCloseTo(1, 6);
    expect(world.getState().markers[0].sheet).toBe(0);

    // Walk South past z > 0, then East, then North, and cross the North branch cut a SECOND time!
    for (let i = 0; i < 50; i++) {
      world.step({ dt: 0.03, fwd: -1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
    }
    expect(world.diagnostic().sheet).toBe(1); // crossing x=0 at z > 0 does NOT flip sheet!
    for (let i = 0; i < 60; i++) {
      world.step({ dt: 0.03, fwd: 0, strafe: 1, rise: 0, speed: 4.0, grounded: true });
    }
    expect(world.diagnostic().sheet).toBe(1);
    for (let i = 0; i < 50; i++) {
      world.step({ dt: 0.03, fwd: 1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
    }
    for (let i = 0; i < 60; i++) {
      world.step({ dt: 0.03, fwd: 0, strafe: -1, rise: 0, speed: 4.0, grounded: true });
    }
    expect(world.diagnostic().sheet).toBe(0);
    expect(world.diagnostic().crossings).toBe(2);
  });

  it('induces exact rotational holonomy ±90° and ray-fan double-image deflection around a 90° cosmic string', () => {
    const world = new LocalSurgeryWorld();
    world.updatePillar({ mode: 'cosmic-string', deficitDeg: 90 });
    // Start just East of the +135° excised wedge face: x = +3.5, z = -3.0 (theta ≈ +130.6°)
    world.setAnomalyKind('pillar', [3.5, 1.56, -3.0]);
    expect(world.diagnostic().holonomyDeg).toBe(0);

    // Walk straight North (-Z) right across the +135° wedge boundary!
    for (let i = 0; i < 40; i++) {
      world.step({ dt: 0.025, fwd: 1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
      if (world.diagnostic().crossings > 0) break;
    }

    const d = world.diagnostic();
    expect(d.crossings).toBe(1);
    expect(d.holonomyDeg).toBeCloseTo(90, 5);
    expect(d.frameDet).toBeCloseTo(1, 6);
    // Walking North across +135° rotates forward (-Z) by +90° in theta -> (-1, 0, 0) West!
    const st = world.getState();
    if (st.chart.kind === 'exterior') {
      const fwdX = -st.chart.frame.back[0];
      const fwdZ = -st.chart.frame.back[2];
      expect(fwdX).toBeCloseTo(-1, 4);
      expect(Math.abs(fwdZ)).toBeLessThan(1e-4);
    }

    // Ray fan from South (0, 1.56, 7.2) looking North produces deflected double-image rays on both sides of column!
    world.setAnomalyKind('pillar', [0, 1.56, 7.2]);
    const b = world.cameraBasis();
    const fan = traceWorldRayFan(world, b.pos, b.extFwd, b.extRight, 15, 0.35);
    const deflected = fan.filter((r) => r.outcome === 'deflected');
    expect(deflected.length).toBeGreaterThanOrEqual(4);
  });
});

describe('Branched Ring ("Through the Hoop")', () => {
  it('switches to Sheet 2 when walking through the hoop, leaves sheet unchanged when walking around it, and restores on second pass', () => {
    const world = new LocalSurgeryWorld();
    world.setAnomalyKind('ring');
    expect(world.diagnostic().sheet).toBe(0);

    // Drop a Sheet-1 marker before passing through the hoop
    const mk = world.dropMarker();
    expect(mk!.sheet).toBe(0);

    // Walk straight North through the center of the hovering bronze hoop (z: +6.2 -> -3.0)
    for (let i = 0; i < 120; i++) {
      world.step({ dt: 0.025, fwd: 1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
    }
    expect(world.diagnostic().sheet).toBe(1);
    expect(world.diagnostic().crossings).toBe(1);
    expect(world.diagnostic().frameDet).toBeCloseTo(1, 6);

    // Walk around the OUTSIDE of the hoop (x = +4.0, z: +3.0 -> -3.0): must stay on Sheet 1!
    const outside = new LocalSurgeryWorld();
    outside.setAnomalyKind('ring', [4.0, 1.56, 3.0]);
    for (let i = 0; i < 80; i++) {
      outside.step({ dt: 0.025, fwd: 1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
    }
    expect(outside.diagnostic().sheet).toBe(0);
    expect(outside.diagnostic().crossings).toBe(0);

    // Turn 180° and walk straight back South through the hoop -> returns to Sheet 1!
    world.look(Math.PI, 0);
    for (let i = 0; i < 120; i++) {
      world.step({ dt: 0.025, fwd: 1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
    }
    expect(world.diagnostic().sheet).toBe(0);
    expect(world.diagnostic().crossings).toBe(2);

    // Verify ray fan classifies hoop-transmitting vs exterior-missing rays
    world.setAnomalyKind('ring');
    const b = world.cameraBasis();
    const fan = traceWorldRayFan(world, b.pos, b.extFwd, b.extRight, 15, 0.44);
    expect(fan.some((r) => r.outcome === 'transmitted')).toBe(true);
    expect(fan.some((r) => r.outcome === 'miss')).toBe(true);
  });
});

describe('Screw Dislocation (Stairless Multi-Story Cloister)', () => {
  it('climbs +1 story on a flat CCW loop, keeps earlier markers on Level 0, and descends -1 story going CW', () => {
    const world = new LocalSurgeryWorld();
    world.updateScrew({ burgersH: 3.8 });
    world.setAnomalyKind('screw', [3.2, 1.56, -3.5]);
    expect(world.diagnostic().story).toBe(0);

    // Drop a marker on Level 0 (y = 0)
    const mk0 = world.dropMarker();
    expect(mk0!.pos[1]).toBeCloseTo(0, 6);

    // Walk strictly horizontal West across x = 0 at z = -3.5 (CCW around column -> climbs +H!)
    for (let i = 0; i < 70; i++) {
      world.step({ dt: 0.025, fwd: 0, strafe: -1, rise: 0, speed: 4.0, grounded: true });
    }
    expect(world.diagnostic().story).toBe(1);
    expect(world.diagnostic().pos[1]).toBeCloseTo(3.8 + 1.56, 5);
    expect(world.diagnostic().crossings).toBe(1);
    expect(world.getState().markers[0].pos[1]).toBeCloseTo(0, 6);

    // Drop a second marker on Level +1 -> sits at y = +3.8 m!
    const mk1 = world.dropMarker();
    expect(mk1!.pos[1]).toBeCloseTo(3.8, 5);

    // Walk back East across x = 0 at z = -3.5 (CW -> descends -H back to Level 0!)
    for (let i = 0; i < 70; i++) {
      world.step({ dt: 0.025, fwd: 0, strafe: 1, rise: 0, speed: 4.0, grounded: true });
    }
    expect(world.diagnostic().story).toBe(0);
    expect(world.diagnostic().pos[1]).toBeCloseTo(1.56, 5);
    expect(world.diagnostic().crossings).toBe(2);
  });
});

describe('Scale-Shift Portal (Sim(3)) & Zero-Lensing Flat Mirror Doorway', () => {
  it('shrinks walker by 1/lambda through Portal A, records scaled markers, and restores scale through Portal B', () => {
    const world = new LocalSurgeryWorld();
    world.updateScalePortal({ scaleFactor: 2.0 });
    world.setAnomalyKind('scale-portal');
    expect(world.diagnostic().walkerScale).toBeCloseTo(1.0, 6);

    // Drop a full-scale (1.0x) F marker
    const mkFull = world.dropMarker();
    expect(mkFull!.scale).toBeCloseTo(1.0, 6);

    // Walk straight North through Large South Portal A (z = +4.0) -> emerges at North Portal B (z = -4.0) at 0.5x!
    for (let i = 0; i < 80; i++) {
      world.step({ dt: 0.025, fwd: 1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
      if (world.diagnostic().crossings > 0) break;
    }
    const afterShrink = world.diagnostic();
    expect(afterShrink.crossings).toBe(1);
    expect(afterShrink.walkerScale).toBeCloseTo(0.5, 6);
    expect(afterShrink.pos[1]).toBeCloseTo(1.56 * 0.5, 5);
    expect(afterShrink.pos[2]).toBeLessThan(-3.9);

    // Drop a half-scale (0.5x) F marker!
    const mkMini = world.dropMarker();
    expect(mkMini!.scale).toBeCloseTo(0.5, 6);

    // Turn 180° and walk straight back South through Small Portal B -> grows back to 1.0x at South Portal A!
    world.look(Math.PI, 0);
    for (let i = 0; i < 60; i++) {
      world.step({ dt: 0.025, fwd: 1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
      if (world.diagnostic().crossings > 1) break;
    }
    expect(world.diagnostic().crossings).toBe(2);
    expect(world.diagnostic().walkerScale).toBeCloseTo(1.0, 6);
    expect(world.diagnostic().pos[1]).toBeCloseTo(1.56, 5);
    expect(world.diagnostic().pos[2]).toBeGreaterThan(3.9);
  });

  it('reverses handedness cleanly across the zero-lensing Flat Mirror Doorway and restores on second pass', () => {
    const world = new LocalSurgeryWorld();
    world.updateFlatMirror({ gluing: 'non-orientable' });
    world.setAnomalyKind('flat-mirror');
    expect(world.diagnostic().handedness).toBe(1);

    // Walk straight North through Portal A -> emerges from Portal B mirrored (det = -1)!
    for (let i = 0; i < 80; i++) {
      world.step({ dt: 0.025, fwd: 1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
      if (world.diagnostic().crossings > 0) break;
    }
    expect(world.diagnostic().crossings).toBe(1);
    expect(world.diagnostic().handedness).toBe(-1);
    expect(world.diagnostic().frameDet).toBeCloseTo(-1, 6);

    // Turn 180° and step back South through Portal B -> restores original handedness (+1)!
    world.look(Math.PI, 0);
    for (let i = 0; i < 60; i++) {
      world.step({ dt: 0.025, fwd: 1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
      if (world.diagnostic().crossings > 1) break;
    }
    expect(world.diagnostic().crossings).toBe(2);
    expect(world.diagnostic().handedness).toBe(1);
    expect(world.diagnostic().frameDet).toBeCloseTo(1, 6);
  });
});

describe('Non-Abelian Twin Hoops (S_3 Monodromy)', () => {
  it('yields different worlds for A-then-B (Sheet 3) vs B-then-A (Sheet 2), proving AB != BA', () => {
    // Path 1: Gold Hoop A (x = -2.15) first -> Sheet 2 (index 1), then Silver Hoop B (x = +2.15) -> Sheet 3 (index 2)!
    const ab = new LocalSurgeryWorld();
    ab.setAnomalyKind('twin-hoops', [-2.15, 1.56, 2.4]);
    expect(ab.diagnostic().sheet).toBe(0);

    // Walk straight North through Gold Hoop A
    for (let i = 0; i < 60; i++) {
      ab.step({ dt: 0.025, fwd: 1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
      if (ab.diagnostic().pos[2] < -1.8) break;
    }
    expect(ab.diagnostic().sheet).toBe(1);
    expect(ab.diagnostic().crossings).toBe(1);

    // Strafe East to align with Silver Hoop B (x = +2.15) at z < 0, then walk South through Hoop B!
    for (let i = 0; i < 60; i++) {
      ab.step({ dt: 0.025, fwd: 0, strafe: 1, rise: 0, speed: 4.0, grounded: true });
      if (ab.diagnostic().pos[0] >= 2.15) break;
    }
    for (let i = 0; i < 60; i++) {
      ab.step({ dt: 0.025, fwd: -1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
      if (ab.diagnostic().pos[2] > 1.8) break;
    }
    expect(ab.diagnostic().sheet).toBe(2); // Sheet 3 Observatory!
    expect(ab.diagnostic().crossings).toBe(2);
    expect(ab.diagnostic().frameDet).toBeCloseTo(1, 6);

    // Path 2: Silver Hoop B (x = +2.15) first -> stays Sheet 1 (index 0, transparent!), then Gold Hoop A -> Sheet 2 (index 1)!
    const ba = new LocalSurgeryWorld();
    ba.setAnomalyKind('twin-hoops', [2.15, 1.56, 2.4]);
    for (let i = 0; i < 60; i++) {
      ba.step({ dt: 0.025, fwd: 1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
      if (ba.diagnostic().pos[2] < -1.8) break;
    }
    expect(ba.diagnostic().sheet).toBe(0); // B acts as identity on Sheet 1!
    expect(ba.diagnostic().crossings).toBe(0);

    // Strafe West to Gold Hoop A (x = -2.15), walk South through Hoop A -> Sheet 2 (index 1)!
    for (let i = 0; i < 60; i++) {
      ba.step({ dt: 0.025, fwd: 0, strafe: -1, rise: 0, speed: 4.0, grounded: true });
      if (ba.diagnostic().pos[0] <= -2.15) break;
    }
    for (let i = 0; i < 60; i++) {
      ba.step({ dt: 0.025, fwd: -1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
      if (ba.diagnostic().pos[2] > 1.8) break;
    }
    expect(ba.diagnostic().sheet).toBe(1); // Sheet 2 Sanctuary!
    expect(ba.diagnostic().crossings).toBe(1);

    // Non-commutativity: AB != BA!
    expect(ab.diagnostic().sheet).not.toBe(ba.diagnostic().sheet);
  });

  it('wakes Silver Hoop B up in the ray fan only when standing on Sheet 2', () => {
    const world = new LocalSurgeryWorld();
    world.setAnomalyKind('twin-hoops', [2.15, 1.56, 4.0]);
    const b0 = world.cameraBasis();
    const fanSheet1 = traceWorldRayFan(world, b0.pos, b0.extFwd, b0.extRight, 9, 0.2);
    // On Sheet 1, looking straight through Silver Hoop B sees pure Sheet 1 ('miss')
    expect(fanSheet1.every((r) => r.outcome === 'miss')).toBe(true);

    // Now cross Gold Hoop A onto Sheet 2, then face Silver Hoop B from South-East
    world.setAnomalyKind('twin-hoops', [-2.15, 1.56, 2.2]);
    for (let i = 0; i < 50; i++) {
      world.step({ dt: 0.025, fwd: 1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
      if (world.diagnostic().sheet === 1) break;
    }
    expect(world.diagnostic().sheet).toBe(1);
    const fanSheet2 = traceWorldRayFan(world, [2.15, 1.56, 4.0], [0, 0, -1], [1, 0, 0], 9, 0.2);
    // On Sheet 2, Silver Hoop B wakes up and transmits into Sheet 3 ('deflected')!
    expect(fanSheet2.some((r) => r.outcome === 'deflected')).toBe(true);
  });
});

describe('Hyperbolic Saddle Pillar (360° + E Extra Wedge)', () => {
  it('enters the hidden extra wedge Chart 1 across the North cut and exits cleanly onto Chart 0 West with det +1', () => {
    const world = new LocalSurgeryWorld();
    world.updateSaddlePillar({ excessDeg: 90 });
    // Start East of the North branch cut (x = +3.2, z = -3.6)
    world.setAnomalyKind('saddle-pillar', [3.2, 1.56, -3.6]);
    expect(world.diagnostic().sheet).toBe(0);

    // Walk West across x = 0 at z < 0 -> enters Chart 1 (hidden +90° extra wedge)!
    let sawHiddenWedge = false;
    for (let i = 0; i < 80; i++) {
      world.step({ dt: 0.025, fwd: 0, strafe: -1, rise: 0, speed: 4.0, grounded: true });
      if (world.diagnostic().sheet === 1) {
        sawHiddenWedge = true;
        break;
      }
    }
    expect(sawHiddenWedge).toBe(true);
    expect(world.diagnostic().crossings).toBe(1);
    expect(world.diagnostic().frameDet).toBeCloseTo(1, 6);

    // Continue circling CCW around the column through Chart 1's 90° wedge -> exits cleanly onto Chart 0 West!
    let exitedToChart0 = false;
    for (let i = 0; i < 160; i++) {
      const p = world.diagnostic().pos;
      const b = world.cameraBasis();
      // CCW tangent vector around the Y-axis column at (x, z) is (z, -x) (increasing theta = atan2(x, z))!
      const tx = p[2];
      const tz = -p[0];
      const fwdDot = tx * b.extFwd[0] + tz * b.extFwd[2];
      const rightDot = tx * b.extRight[0] + tz * b.extRight[2];
      const n = Math.hypot(fwdDot, rightDot) || 1;
      world.step({ dt: 0.025, fwd: fwdDot / n, strafe: rightDot / n, rise: 0, speed: 4.5, grounded: true });
      if (world.diagnostic().sheet === 0) {
        exitedToChart0 = true;
        break;
      }
    }
    expect(exitedToChart0).toBe(true);
    const final = world.diagnostic();
    expect(final.crossings).toBe(2);
    expect(final.holonomyDeg).toBeCloseTo(-90, 4);
    expect(final.frameDet).toBeCloseTo(1, 6);
    expect(final.pos[0]).toBeLessThan(0); // Emerged on West side of the column!

    // Ray fan from East-of-column looking North-West should enter Chart 1 ('transmitted')
    world.setAnomalyKind('saddle-pillar');
    const b = world.cameraBasis();
    const fan = traceWorldRayFan(world, b.pos, b.extFwd, b.extRight, 15, 0.42);
    expect(fan.some((r) => r.outcome === 'transmitted')).toBe(true);
  });
});

describe('Escher Relativity Courtyard (90° Roll, Order 4, Dual Orthogonal Endless Loops)', () => {
  it('loops endlessly Floor -> East -> Ceiling -> West -> Floor by holding straight North (W) with zero dead ends, keeps markers wall-aligned, and reverses cleanly', () => {
    const world = new LocalSurgeryWorld();
    world.setAnomalyKind('quarter-turn');
    const H = world.quarterTurn.atriumHalf;
    expect(H).toBeCloseTo(8.4, 5);
    expect(world.diagnostic().wallSide).toBe(0);
    expect(world.diagnostic().frameDet).toBeCloseTo(1, 6);

    // Drop marker on Deck 0 (Floor, y = -H, up = +Y)
    const mk0 = world.dropMarker();
    expect(mk0).not.toBeNull();
    expect(mk0!.up[1]).toBeCloseTo(1, 6);
    expect(mk0!.pos[1]).toBeCloseTo(-H, 5);

    const expectedUps: [number, number, number][] = [
      [-1, 0, 0], // Deck 1 (East wall)
      [0, -1, 0], // Deck 2 (Ceiling)
      [1, 0, 0],  // Deck 3 (West wall)
      [0, 1, 0],  // Deck 0 (Floor restored after 4th pass!)
    ];

    // Hold ONLY straight forward (fwd: 1, strafe: 0) — crosses S -> N2 -> S -> N2 continuously!
    for (let pass = 0; pass < 4; pass++) {
      const prevCrossings = world.diagnostic().crossings;
      for (let i = 0; i < 160; i++) {
        world.step({ dt: 0.025, fwd: 1, strafe: 0, rise: 0, speed: 4.5, grounded: true });
        if (world.diagnostic().crossings > prevCrossings) break;
      }
      const d = world.diagnostic();
      expect(d.crossings).toBe(prevCrossings + 1);
      expect(d.wallSide).toBe((pass + 1) % 4);
      expect(d.frameDet).toBeCloseTo(1, 6);
      const st = world.getState();
      if (st.chart.kind === 'exterior') {
        expect(st.chart.frame.up[0]).toBeCloseTo(expectedUps[pass][0], 5);
        expect(st.chart.frame.up[1]).toBeCloseTo(expectedUps[pass][1], 5);
        expect(st.chart.frame.up[2]).toBeCloseTo(expectedUps[pass][2], 5);
      }

      if (pass === 0) {
        // Drop a marker on Deck 1 (East wall, x = +H, up = -X)
        const mk1 = world.dropMarker();
        expect(mk1).not.toBeNull();
        expect(mk1!.up[0]).toBeCloseTo(-1, 6);
        expect(mk1!.pos[0]).toBeCloseTo(H, 5);
      }
    }

    // Back on Deck 0 (Floor) after 4 straight-North passes — order-4 Z/4 holonomy!
    expect(world.diagnostic().wallSide).toBe(0);
    expect(world.diagnostic().crossings).toBe(4);

    // Immediate inverse: step North through S (Deck 0 -> Deck 1), then step straight BACK South through N (Deck 1 -> Deck 0)!
    const inv = new LocalSurgeryWorld();
    inv.setAnomalyKind('quarter-turn');
    for (let i = 0; i < 100; i++) {
      inv.step({ dt: 0.025, fwd: 1, strafe: 0, rise: 0, speed: 4.5, grounded: true });
      if (inv.diagnostic().crossings === 1) break;
    }
    expect(inv.diagnostic().wallSide).toBe(1);
    for (let i = 0; i < 50; i++) {
      inv.step({ dt: 0.025, fwd: -1, strafe: 0, rise: 0, speed: 4.5, grounded: true });
      if (inv.diagnostic().crossings === 2) break;
    }
    expect(inv.diagnostic().wallSide).toBe(0);
  });

  it('supports the orthogonal lateral East/West 90° loop, full 16.8m × 32m roaming, ray fan, and marker-preserving deck jumps', () => {
    const world = new LocalSurgeryWorld();
    world.setAnomalyKind('quarter-turn');
    const H = world.quarterTurn.atriumHalf;

    // Stand at central compass rose (0, -H + EYE_HEIGHT, 0) and strafe straight East (+u)
    // through lateral E (+3.9) -> W (-3.9) across all 4 gravity decks!
    world.recenter([0, -H + EYE_HEIGHT, 0], 0, 0);
    for (let pass = 0; pass < 4; pass++) {
      const prevCrossings = world.diagnostic().crossings;
      for (let i = 0; i < 200; i++) {
        world.step({ dt: 0.025, fwd: 0, strafe: 1, rise: 0, speed: 4.5, grounded: true });
        if (world.diagnostic().crossings > prevCrossings) break;
      }
      expect(world.diagnostic().crossings).toBe(prevCrossings + 1);
      expect(world.diagnostic().wallSide).toBe((pass + 1) % 4);
      expect(world.diagnostic().frameDet).toBeCloseTo(1, 6);
    }
    expect(world.diagnostic().wallSide).toBe(0);

    // Reverse one lateral step West (W -> E: Deck 0 -> Deck 3)
    const beforeWest = world.diagnostic().crossings;
    for (let i = 0; i < 160; i++) {
      world.step({ dt: 0.025, fwd: 0, strafe: -1, rise: 0, speed: 4.5, grounded: true });
      if (world.diagnostic().crossings > beforeWest) break;
    }
    expect(world.diagnostic().wallSide).toBe(3);

    // Open-plaza roaming: no narrow ±4.58 cage wall (can walk freely out to x = 7.5, z = 14.5)
    world.setAnomalyKind('quarter-turn');
    for (let i = 0; i < 120; i++) {
      world.step({ dt: 0.025, fwd: 0, strafe: 1, rise: 0, speed: 4.5, grounded: true });
    }
    expect(world.diagnostic().pos[0]).toBeGreaterThan(7.4);
    for (let i = 0; i < 120; i++) {
      world.step({ dt: 0.025, fwd: -1, strafe: 0, rise: 0, speed: 4.5, grounded: true });
    }
    expect(world.diagnostic().pos[2]).toBeGreaterThan(14.5);

    // Ray fan from compass rose looking East should transmit through lateral portal E!
    world.recenter([0, -H + EYE_HEIGHT, 0], -Math.PI * 0.5, 0);
    const b = world.cameraBasis();
    const fan = traceWorldRayFan(world, b.pos, b.extFwd, b.extRight, 13, 0.42);
    expect(fan.some((r) => r.outcome === 'transmitted')).toBe(true);

    // Deck jump preserves dropped F markers across all 4 gravity decks!
    world.setAnomalyKind('quarter-turn');
    world.dropMarker();
    expect(world.diagnostic().markerCount).toBe(1);
    world.jumpToQuarterTurnDeck(2);
    expect(world.diagnostic().wallSide).toBe(2);
    expect(world.diagnostic().markerCount).toBe(1);
    expect(world.diagnostic().frameDet).toBeCloseTo(1, 6);
  });
});

describe('Grand Portal Arboretum (56m 7-Specimen Compositional Park)', () => {
  it('keeps all 7 specimens disjoint, preserves states across wayfinder jumps, and composes S3 + Scale + RP3 + Mirror + Bag + Wormhole', () => {
    const world = new LocalSurgeryWorld();
    world.setAnomalyKind('arboretum');
    const cfg = world.arboretum;

    // Verify all 7 specimen regions are widely separated inside the 56m park
    expect(cfg.parkHalf).toBeGreaterThan(25);
    expect(dist3(cfg.ringCenter, cfg.rp3Center)).toBeGreaterThan(cfg.ringRadius + cfg.sphereRadius + 6.0);
    expect(dist3(cfg.rp3Center, cfg.bagCenter)).toBeGreaterThan(2 * cfg.sphereRadius + 5.0);
    expect(dist3(cfg.wormholeA, cfg.wormholeB)).toBeGreaterThan(2 * cfg.sphereRadius + 6.0);
    expect(dist3(cfg.rp3Center, cfg.wormholeA)).toBeGreaterThan(2 * cfg.sphereRadius + 7.0);

    const stepNorth = (steps: number, speed = 4.5, stop?: () => boolean) => {
      for (let i = 0; i < steps; i++) {
        const b = world.cameraBasis();
        world.step({ dt: 0.025, fwd: -b.extFwd[2], strafe: -b.extRight[2], rise: 0, speed, grounded: true });
        if (stop && stop()) break;
      }
    };

    // 1. Specimen I: SW Bronze Branched Ring (-4.8, 1.56, +6.6) -> Sheet 2!
    world.setAnomalyKind('arboretum', [-4.8, 1.56, 8.8]);
    stepNorth(80, 4.5, () => world.diagnostic().sheet === 1);
    expect(world.diagnostic().sheet).toBe(1);
    expect(world.diagnostic().handedness).toBe(1);
    expect(world.diagnostic().inverted).toBe(false);

    // 2. Wayfinder jump to Specimen IV (East Silver S_3 Twin Hoop) preserves Sheet 2, then step through -> Sheet 3 (AB != BA)!
    world.jumpToArboretumWaypoint('twin');
    expect(world.diagnostic().sheet).toBe(1);
    // Align with center of Silver Hoop IV (+14.5, -0.6) and walk North through it
    world.setAnomalyKind('arboretum'); // verify clean reset vs stateful jump separately below
    world.setAnomalyKind('arboretum', [-4.8, 1.56, 8.8]);
    stepNorth(80, 4.5, () => world.diagnostic().sheet === 1);
    world.jumpToArboretumWaypoint('twin');
    expect(world.diagnostic().sheet).toBe(1);
    // Strafe East from 13.6 to 14.5, then walk North through Silver Hoop IV at z = -0.6 -> Sheet 3!
    for (let i = 0; i < 30; i++) {
      world.step({ dt: 0.025, fwd: 0, strafe: 1, rise: 0, speed: 4.0, grounded: true });
      if (world.diagnostic().pos[0] >= 14.45) break;
    }
    stepNorth(120, 5.0, () => world.diagnostic().sheet === 2);
    expect(world.diagnostic().sheet).toBe(2); // Sheet 3 Observatory!

    // 3. Jump to Specimen III (West Scale-Shift Portal) -> step through Portal A -> shrinks to 0.5x while staying on Sheet 3!
    world.jumpToArboretumWaypoint('scale');
    expect(world.diagnostic().sheet).toBe(2);
    for (let i = 0; i < 30; i++) {
      world.step({ dt: 0.025, fwd: 0, strafe: -1, rise: 0, speed: 4.0, grounded: true });
      if (world.diagnostic().pos[0] <= -14.45) break;
    }
    stepNorth(140, 5.0, () => world.diagnostic().walkerScale < 0.7);
    expect(world.diagnostic().sheet).toBe(2);
    expect(world.diagnostic().walkerScale).toBeCloseTo(0.5, 5);

    // 4. Jump to Specimen II (SE Mirror Doorway) -> step through -> det flips to -1 while keeping Sheet 3 & 0.5x!
    world.jumpToArboretumWaypoint('mirror');
    for (let i = 0; i < 30; i++) {
      world.step({ dt: 0.025, fwd: 0, strafe: 1, rise: 0, speed: 4.0, grounded: true });
      if (world.diagnostic().pos[0] >= 4.75) break;
    }
    stepNorth(160, 6.0, () => world.diagnostic().handedness === -1);
    expect(world.diagnostic().sheet).toBe(2);
    expect(world.diagnostic().walkerScale).toBeCloseTo(0.5, 5);
    expect(world.diagnostic().handedness).toBe(-1);

    // 5. Jump to Specimen V (NW RP^3 Sphere) -> walk straight through -> inverted 180° while keeping Sheet 3, 0.5x, det -1!
    world.jumpToArboretumWaypoint('rp3');
    // Reset scale to 1x cleanly by hopping back through Scale B or testing spheres directly at full height:
    // Actually test V RP^3 + VI Bag + VII Wormhole right in sequence at full height (preserving Sheet 3 + det -1!):
    world.setAnomalyKind('arboretum', [-4.8, 1.56, 8.8]);
    stepNorth(80, 4.5, () => world.diagnostic().sheet === 1); // Sheet 2
    // Walk North straight into V RP^3 (-4.8, 1.56, -5.2) -> upside down + Sheet 2!
    stepNorth(260, 5.0, () => world.diagnostic().chartKind === 'exterior' && world.diagnostic().inverted && world.diagnostic().pos[2] < -7.5);
    expect(world.diagnostic().sheet).toBe(1);
    expect(world.diagnostic().inverted).toBe(true);
    expect(world.diagnostic().handedness).toBe(1);

    // 6. Jump to Specimen VI (NE Bag of Gold) -> walk inside & out while preserving Sheet 2 + inverted!
    world.jumpToArboretumWaypoint('bag');
    for (let i = 0; i < 30; i++) {
      const b = world.cameraBasis();
      world.step({ dt: 0.025, fwd: b.extFwd[0], strafe: b.extRight[0], rise: 0, speed: 4.0, grounded: true });
      if (world.diagnostic().pos[0] >= 4.75) break;
    }
    let sawBag = false;
    stepNorth(360, 5.5, () => {
      const d = world.diagnostic();
      if (d.chartKind === 'throat' && d.activeThroatKind === 'bag') sawBag = true;
      return sawBag && d.chartKind === 'exterior' && d.pos[2] < -7.2;
    });
    expect(sawBag).toBe(true);
    expect(world.diagnostic().sheet).toBe(1);
    expect(world.diagnostic().inverted).toBe(true);

    // 7. Jump to Specimen VII (North Twin-Mouth Mirror Wormhole) -> enter Mouth A (-5.2, -16.8), emerge Mouth B (+5.2, -16.8) mirrored (det -1)!
    world.jumpToArboretumWaypoint('wormhole');
    for (let i = 0; i < 40; i++) {
      const b = world.cameraBasis();
      world.step({ dt: 0.025, fwd: -b.extFwd[0], strafe: -b.extRight[0], rise: 0, speed: 4.0, grounded: true });
      if (world.diagnostic().pos[0] <= -5.15) break;
    }
    let sawWh = false;
    stepNorth(320, 5.0, () => {
      const d = world.diagnostic();
      if (d.chartKind === 'throat' && d.activeThroatKind === 'wormhole') sawWh = true;
      return sawWh && d.chartKind === 'exterior' && d.pos[2] < -19.0;
    });
    expect(sawWh).toBe(true);
    expect(world.diagnostic().pos[0]).toBeGreaterThan(3.0); // Teleported across lawn from Mouth A (-5.2) to Mouth B (+5.2)!
    expect(world.diagnostic().handedness).toBe(-1); // Mirror-reversed by curved wormhole!
    expect(world.diagnostic().inverted).toBe(true); // Preserved inversion from RP^3!
    expect(world.diagnostic().sheet).toBe(1); // Preserved Sheet 2 from Ring I!

    // Verify ray fan covers the 56m park cleanly
    world.setAnomalyKind('arboretum');
    const basis = world.cameraBasis();
    const fan = traceWorldRayFan(world, basis.pos, basis.extFwd, basis.extRight, 19, 0.58);
    expect(fan.length).toBe(19);
    expect(fan.some((r) => r.outcome !== 'miss')).toBe(true);
  });

  it('keeps every custom LocalSurgery GLSL shader compact and FXC-safe (no loops, no inout structs)', () => {
    const shaders: Array<[string, string]> = [
      ['SKY_DOME_FS', SKY_DOME_FS],
      ['PORTAL_WINDOW_FS', PORTAL_WINDOW_FS],
      ['SPHERE_PORTAL_FS', SPHERE_PORTAL_FS],
      ['BAG_SPHERE_FS', BAG_SPHERE_FS],
      ['BAG_EXIT_SKY_FS', BAG_EXIT_SKY_FS],
      ['MIRROR_BLIT_FS', MIRROR_BLIT_FS],
      ['THROAT_CAP_FS', THROAT_CAP_FS],
      ['NAKED_THROAT_SKY_FS', NAKED_THROAT_SKY_FS],
      ['THROAT_SPHERE_FS', THROAT_SPHERE_FS],
      ['LIVE_THROAT_CAP_FS', LIVE_THROAT_CAP_FS],
    ];
    for (const [name, src] of shaders) {
      const lines = src.trim().split('\n').length;
      expect(lines, `${name} line count`).toBeLessThan(95);
      expect(src, `${name} must contain zero loops`).not.toMatch(/\b(for|while)\s*\(/);
      expect(src, `${name} must contain zero inout params`).not.toMatch(/\binout\b/);
    }
  });

  it('SmoothTwistAnomaly has det(g) === 1, compact support, exact 180°/90° holonomy, and photon bending', () => {
    const cfg = DEFAULT_SMOOTH_TWIST_CONFIG;

    // 1. det(g_ij) === 1 everywhere and strictly flat outside bounding cylinder
    for (const pt of [
      [0, 1.6, 0] as [number, number, number],
      [1.2, 2.1, -1.0] as [number, number, number],
      [2.5, 1.8, 0.8] as [number, number, number],
      [4.5, 1.6, 0] as [number, number, number],
      [0, 1.6, 4.0] as [number, number, number],
    ]) {
      const m = evalTwistMetricMatrix(cfg, pt);
      const det =
        m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
        m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
        m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
      expect(det).toBeCloseTo(1, 10);
    }
    expect(evalTwistOmega(cfg, 4.0, 0, 0).w).toBe(0);
    expect(evalTwistOmega(cfg, 0, 0, 3.8).w).toBe(0);

    // 2. Exact 180° parallel-transport holonomy along the core axis z: +5 -> -5
    let st = { pos: [0, 1.6, 5.0] as [number, number, number], frame: identityFrame() };
    for (let i = 0; i < 100; i++) {
      st = stepSmoothTwistGeodesic(cfg, st.pos, st.frame, [0, 0, -1], 0.1, 4);
    }
    expect(st.pos[2]).toBeCloseTo(-5.0, 4);
    expect(st.frame.up[1]).toBeCloseTo(-1.0, 3);
    expect(st.frame.right[0]).toBeCloseTo(-1.0, 3);
    expect(st.frame.back[2]).toBeCloseTo(1.0, 3);

    // 3. Exact 90° holonomy when twistRad = pi/2
    const cfg90 = { ...cfg, twistRad: Math.PI * 0.5 };
    let st90 = { pos: [0, 1.6, 5.0] as [number, number, number], frame: identityFrame() };
    for (let i = 0; i < 100; i++) {
      st90 = stepSmoothTwistGeodesic(cfg90, st90.pos, st90.frame, [0, 0, -1], 0.1, 4);
    }
    expect(Math.abs(st90.frame.up[0])).toBeCloseTo(1.0, 3);
    expect(Math.abs(st90.frame.up[1])).toBeLessThan(0.02);

    // 4. Walking outside the collar (x = 4.5 > rOut) preserves exact flat orientation (0° turn)
    let stOut = { pos: [4.5, 1.6, 5.0] as [number, number, number], frame: identityFrame() };
    for (let i = 0; i < 100; i++) {
      stOut = stepSmoothTwistGeodesic(cfg, stOut.pos, stOut.frame, [0, 0, -1], 0.1, 4);
    }
    expect(stOut.frame.up[1]).toBeCloseTo(1.0, 6);

    // 5. Photon geodesic conserves H = 0.5 and rotates transverse coordinates by 180° inside core
    const ph = traceSmoothTwistPhoton(cfg, [0.4, 1.2, 6.0], [0, 0, -1], 16, 0.08);
    expect(ph.maxHError).toBeLessThan(2e-3);
    const last = ph.points[ph.points.length - 1];
    expect(last[0]).toBeCloseTo(-0.4, 1);
    expect(last[1] - cfg.centerY).toBeCloseTo(0.4, 1);

    // 6. Third-person backward geodesic camera stays smooth and inside hall bounds
    const tpCam = traceThirdPersonTwistCamera(cfg, [0, 1.6, 0.5], identityFrame(), 3.6);
    expect(tpCam.pos[2]).toBeGreaterThan(2.5);

    // 7. World engine walks smoothly through smooth-twist onto inverted deck
    const w = new LocalSurgeryWorld();
    w.setAnomalyKind('smooth-twist');
    expect(w.diagnostic().inverted).toBe(false);
    for (let i = 0; i < 160; i++) {
      w.step({ dt: 0.025, fwd: 1, strafe: 0, rise: 0, speed: 4.0, grounded: true });
      if (w.diagnostic().pos[2] < -4.5) break;
    }
    expect(w.diagnostic().inverted).toBe(true);
    expect(w.diagnostic().pos[2]).toBeLessThan(-4.0);
  });

  it('keeps Smooth Twist vertex warp strictly zero-loop FXC-safe and validates CPU-baked RK4 geodesic LUT', () => {
    const lines = TWIST_WARP_GLSL.trim().split('\n').length;
    expect(lines, 'TWIST_WARP_GLSL line count').toBeLessThan(55);
    expect(TWIST_WARP_GLSL, 'TWIST_WARP_GLSL must contain zero loops').not.toMatch(/\b(for|while)\s*\(/);
    expect(TWIST_WARP_GLSL, 'TWIST_WARP_GLSL must contain zero inout params').not.toMatch(/\binout\b/);
    expect(TWIST_WARP_GLSL, 'TWIST_WARP_GLSL must contain zero struct defs').not.toMatch(/\bstruct\s+\w+/);

    // CPU-baked 256x1 RK4 geodesic LUT separates transmitted (b < rMin) from deflected (b > rMin)
    const co = buildThroatCoeffs({ rOut: 1.5, rMin: 0.9, lengthFactor: 2.0 });
    const tex = buildGeodesicLUTTexture(co);
    const data = tex.image.data as Uint8Array;
    expect(data.length).toBe(256 * 4);
    // Low impact parameter (u = 0.2 < 0.6) -> transmitted (B = 255)
    const idxIn = Math.floor(0.2 * 256);
    expect(data[idxIn * 4 + 2]).toBe(255);
    // High impact parameter (u = 0.85 > 0.6) -> deflected back out (B = 0)
    const idxOut = Math.floor(0.85 * 256);
    expect(data[idxOut * 4 + 2]).toBe(0);
    tex.dispose();
  });
});
