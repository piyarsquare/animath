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
import { traceCameraRayFan, traceSingleHorizontalRay } from '../math/rayFan';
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
