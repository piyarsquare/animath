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
import { LocalSurgeryWorld } from '../math/worldEngine';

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
