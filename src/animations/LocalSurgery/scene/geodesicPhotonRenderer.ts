/**
 * Dedicated lightweight geodesic photon renderer for curved-metric Local Surgery worlds:
 *   - 'smooth-twist' : Smooth Localized Twist Metric (Hamiltonian / Cartan geodesics)
 *   - 'rp3'          : RP^3 Antipodal Sphere (C^2 spherical throat geodesics)
 *   - 'wormhole'     : Curved Mirror Wormhole (C^2 2-mouth throat geodesics)
 *
 * Lazy-compiles each single-world shader only when first opened, reuses the main
 * WebGLRenderer + crisp HELLO CanvasTexture, and shoots true backward geodesics for
 * Third-Person camera tracking so there is ZERO threshold jump anywhere.
 */

import * as THREE from 'three';
import {
  addScaled3,
  combineFrameVec,
  dot3,
  norm3,
  orthonormalizeFrame,
  sub3,
  type Frame3,
  type LocalizedAnomaly,
  type SpatialChart,
  type ThroatFrame,
  type ThroatTangent,
  type Vec3,
} from '../math/types';
import { traceThirdPersonTwistCamera } from '../math/smoothTwistAnomaly';
import type { LocalSurgeryWorld } from '../math/worldEngine';
import type { SurgeryLookId } from './looks';
import {
  GEODESIC_QUAD_VS,
  SPHERE_GEODESIC_FS,
  TWIST_GEODESIC_FS,
} from './geodesicPhotonShaders';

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
  return null;
}

function pitchExteriorFrame(f: Frame3, rad: number): Frame3 {
  if (Math.abs(rad) < 1e-5) return f;
  const ct = Math.cos(rad);
  const st = Math.sin(rad);
  const u0 = f.up;
  const b0 = f.back;
  return orthonormalizeFrame({
    right: f.right,
    up: [u0[0] * ct - b0[0] * st, u0[1] * ct - b0[1] * st, u0[2] * ct - b0[2] * st],
    back: [b0[0] * ct + u0[0] * st, b0[1] * ct + u0[1] * st, b0[2] * ct + u0[2] * st],
  });
}

function pitchThroatFrame(f: ThroatFrame, rad: number): ThroatFrame {
  if (Math.abs(rad) < 1e-5) return f;
  const ct = Math.cos(rad);
  const st = Math.sin(rad);
  const blend = (a: ThroatTangent, ca: number, b: ThroatTangent, cb: number): ThroatTangent => ({
    vEll: a.vEll * ca + b.vEll * cb,
    vPerp: [
      a.vPerp[0] * ca + b.vPerp[0] * cb,
      a.vPerp[1] * ca + b.vPerp[1] * cb,
      a.vPerp[2] * ca + b.vPerp[2] * cb,
    ],
  });
  return {
    right: f.right,
    up: blend(f.up, ct, f.back, -st),
    back: blend(f.back, ct, f.up, st),
  };
}

/**
 * Compute exact third-person trailing camera state in the spherical throat atlas
 * (RP^3 or Mirror Wormhole) by shooting a true backward geodesic from the walker's
 * current chart state (automatically crossing r = R in either direction!).
 */
function traceThirdPersonSphereCamera(
  anom: LocalizedAnomaly,
  startChart: SpatialChart,
  isRP3: boolean,
  camDist: number,
): SpatialChart {
  const dirLocal: Vec3 = norm3([0, 0.08, 1]);
  const totalDist = Math.min(camDist, isRP3 ? 3.4 : 3.8);
  const steps = 16;
  const h = totalDist / steps;
  const mouths = anom.mouths();

  const maxX = isRP3 ? 10.9 : 15.8;
  const maxZ = isRP3 ? 13.9 : 15.8;
  const minY = 0.34;
  const maxY = isRP3 ? 2.86 : 12.0;

  let chart: SpatialChart = startChart;

  for (let i = 0; i < steps; i++) {
    if (chart.kind === 'exterior') {
      const extFrame = chart.frame;
      const worldDir = norm3(combineFrameVec(extFrame, dirLocal));
      const p0 = chart.pos;
      const p1 = addScaled3(p0, worldDir, h);

      // Check if backward geodesic enters a sphere mouth!
      let entered = false;
      for (const m of mouths) {
        const tHit = segmentSphereEntryT(p0, p1, m.center, m.radius);
        if (tHit !== null) {
          const pEntry = addScaled3(p0, worldDir, h * tHit);
          const rem = Math.max(0.01, h * (1 - tHit));
          const inChart = anom.enter(m.id, pEntry, extFrame);
          const stepped = anom.stepGeodesic(inChart, dirLocal, rem, false);
          chart = stepped.chart;
          entered = true;
          break;
        }
      }
      if (entered) continue;

      if (
        Math.abs(p1[0]) > maxX ||
        Math.abs(p1[2]) > maxZ ||
        p1[1] < minY ||
        p1[1] > maxY
      ) {
        break;
      }
      chart = { kind: 'exterior', pos: p1, frame: extFrame };
    } else {
      const stepped = anom.stepGeodesic(chart, dirLocal, h, false);
      chart = stepped.chart;
    }
  }

  // Gentle downward pitch so the avatar sits cleanly in lower-center foreground
  const tilt = isRP3 ? 0.095 : 0.115;
  if (chart.kind === 'exterior') {
    return { ...chart, frame: pitchExteriorFrame(chart.frame, tilt) };
  }
  return { ...chart, frame: pitchThroatFrame(chart.frame, tilt) };
}

export class GeodesicPhotonPass {
  private quadScene: THREE.Scene;
  private quadCam: THREE.OrthographicCamera;
  private quadMesh: THREE.Mesh;
  private twistMat: THREE.ShaderMaterial | null = null;
  private sphereMat: THREE.ShaderMaterial | null = null;
  private signTex: THREE.Texture;

  constructor(signTex: THREE.Texture) {
    this.signTex = signTex;
    this.quadScene = new THREE.Scene();
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const geo = new THREE.PlaneGeometry(2, 2);
    this.quadMesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
    this.quadMesh.frustumCulled = false;
    this.quadScene.add(this.quadMesh);
  }

  private ensureTwistMat(): THREE.ShaderMaterial {
    if (this.twistMat) return this.twistMat;
    this.twistMat = new THREE.ShaderMaterial({
      vertexShader: GEODESIC_QUAD_VS,
      fragmentShader: TWIST_GEODESIC_FS,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        uSignTex: { value: this.signTex },
        uCamPos: { value: new THREE.Vector3() },
        uCamR: { value: new THREE.Vector3(1, 0, 0) },
        uCamU: { value: new THREE.Vector3(0, 1, 0) },
        uCamB: { value: new THREE.Vector3(0, 0, 1) },
        uTanHalfFov: { value: 0.5 },
        uAspect: { value: 1.6 },
        uTwistRad: { value: Math.PI },
        uHalfLen: { value: 3.4 },
        uRIn: { value: 1.68 },
        uROut: { value: 3.55 },
        uCenterY: { value: 1.6 },
        uShowHalo: { value: 0.0 },
        uAvPos: { value: new THREE.Vector3() },
        uAvR: { value: new THREE.Vector3(1, 0, 0) },
        uAvU: { value: new THREE.Vector3(0, 1, 0) },
        uAvB: { value: new THREE.Vector3(0, 0, 1) },
        uShowAv: { value: 0.0 },
        uLookMode: { value: 0.0 },
      },
    });
    return this.twistMat;
  }

  private ensureSphereMat(): THREE.ShaderMaterial {
    if (this.sphereMat) return this.sphereMat;
    this.sphereMat = new THREE.ShaderMaterial({
      vertexShader: GEODESIC_QUAD_VS,
      fragmentShader: SPHERE_GEODESIC_FS,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        uSignTex: { value: this.signTex },
        uCamPos: { value: new THREE.Vector3() },
        uCamR: { value: new THREE.Vector3(1, 0, 0) },
        uCamU: { value: new THREE.Vector3(0, 1, 0) },
        uCamB: { value: new THREE.Vector3(0, 0, 1) },
        uTanHalfFov: { value: 0.5 },
        uAspect: { value: 1.6 },
        uMode: { value: 1.0 },
        uMouthA: { value: new THREE.Vector3() },
        uMouthB: { value: new THREE.Vector3() },
        uGluing: { value: new THREE.Vector3(-1, -1, -1) },
        uPoly: { value: new THREE.Vector4(0.9, 0.5, 0, 0) },
        uHalfLen: { value: 2.0 },
        uROut: { value: 1.5 },
        uRMin: { value: 0.9 },
        uShowCritRing: { value: 0.0 },
        uCamInThroat: { value: 0.0 },
        uCamEll: { value: 0.0 },
        uCamThU: { value: new THREE.Vector3(0, 0, 1) },
        uCamThR: { value: new THREE.Vector3(1, 0, 0) },
        uCamThUp: { value: new THREE.Vector3(0, 1, 0) },
        uCamThBack: { value: new THREE.Vector3(0, 0, 0) },
        uCamThEll: { value: new THREE.Vector3(0, 0, 1) },
        uAvInThroat: { value: 0.0 },
        uAvEll: { value: 0.0 },
        uAvThU: { value: new THREE.Vector3(0, 0, 1) },
        uAvPos: { value: new THREE.Vector3() },
        uAvR: { value: new THREE.Vector3(1, 0, 0) },
        uAvU: { value: new THREE.Vector3(0, 1, 0) },
        uAvB: { value: new THREE.Vector3(0, 0, 1) },
        uShowAv: { value: 0.0 },
        uLookMode: { value: 0.0 },
      },
    });
    return this.sphereMat;
  }

  render(
    renderer: THREE.WebGLRenderer,
    world: LocalSurgeryWorld,
    lookId: SurgeryLookId,
    fovDeg: number,
    aspect: number,
    showGuide: boolean,
    thirdPerson: boolean,
    camDist: number,
  ): void {
    const state = world.getState();
    const basis = world.cameraBasis();
    const kind = state.anomalyKind;
    const tanHalfFov = Math.tan((fovDeg * Math.PI) / 360);
    const lookMode = lookId === 'twilight' ? 2.0 : lookId === 'golden' ? 1.0 : 0.0;

    if (kind === 'smooth-twist') {
      const mat = this.ensureTwistMat();
      const cfg = world.smoothTwist;
      const u = mat.uniforms;

      const avPos: Vec3 = state.chart.kind === 'exterior' ? state.chart.pos : basis.pos;
      const avFrame: Frame3 = state.chart.kind === 'exterior'
        ? state.chart.frame
        : {
            right: basis.extRight,
            up: basis.extUp,
            back: [-basis.extFwd[0], -basis.extFwd[1], -basis.extFwd[2]],
          };
      const pitchedFrame: Frame3 = {
        right: basis.extRight,
        up: basis.extUp,
        back: [-basis.extFwd[0], -basis.extFwd[1], -basis.extFwd[2]],
      };

      const cam = thirdPerson
        ? traceThirdPersonTwistCamera(cfg, avPos, pitchedFrame, Math.min(camDist, 4.0))
        : { pos: avPos, frame: pitchedFrame };

      u.uCamPos.value.set(cam.pos[0], cam.pos[1], cam.pos[2]);
      u.uCamR.value.set(cam.frame.right[0], cam.frame.right[1], cam.frame.right[2]);
      u.uCamU.value.set(cam.frame.up[0], cam.frame.up[1], cam.frame.up[2]);
      u.uCamB.value.set(cam.frame.back[0], cam.frame.back[1], cam.frame.back[2]);
      u.uTanHalfFov.value = tanHalfFov;
      u.uAspect.value = aspect;
      u.uTwistRad.value = cfg.twistRad;
      u.uHalfLen.value = cfg.halfLength;
      u.uRIn.value = cfg.rIn;
      u.uROut.value = cfg.rOut;
      u.uCenterY.value = cfg.centerY;
      u.uShowHalo.value = showGuide ? 1.0 : 0.0;
      u.uAvPos.value.set(avPos[0], avPos[1], avPos[2]);
      u.uAvR.value.set(avFrame.right[0], avFrame.right[1], avFrame.right[2]);
      u.uAvU.value.set(avFrame.up[0], avFrame.up[1], avFrame.up[2]);
      u.uAvB.value.set(avFrame.back[0], avFrame.back[1], avFrame.back[2]);
      u.uShowAv.value = thirdPerson ? 1.0 : 0.0;
      u.uLookMode.value = lookMode;

      this.quadMesh.material = mat;
      renderer.setRenderTarget(null);
      renderer.clear();
      renderer.render(this.quadScene, this.quadCam);
      return;
    }

    // Spherical C^2 Geodesic Photon Pass for RP^3 and Curved Mirror Wormhole
    const isRP3 = kind === 'rp3';
    const mat = this.ensureSphereMat();
    const u = mat.uniforms;
    const anom = isRP3 ? world.rp3 : world.wormhole;
    const co = isRP3 ? world.rp3.coeffs : world.wormhole.coeffs;
    const mouthA = isRP3 ? world.rp3.config.center : world.wormhole.config.mouthACenter;
    const mouthB = isRP3 ? world.rp3.config.center : world.wormhole.config.mouthBCenter;
    const gluing: Vec3 = isRP3 ? [-1, -1, -1] : world.wormhole.gluingSign;

    // Build walker's pitched chart state as starting point for first-person OR backward third-person geodesic!
    let pitchedChart: SpatialChart;
    if (state.chart.kind === 'exterior') {
      pitchedChart = {
        kind: 'exterior',
        pos: state.chart.pos,
        frame: {
          right: basis.extRight,
          up: basis.extUp,
          back: [-basis.extFwd[0], -basis.extFwd[1], -basis.extFwd[2]],
        },
      };
    } else {
      pitchedChart = {
        kind: 'throat',
        anomalyId: state.chart.anomalyId,
        ell: state.chart.ell,
        u: state.chart.u,
        frame: {
          right: { vEll: basis.thRightEll, vPerp: basis.thRightPerp },
          up: { vEll: basis.thUpEll, vPerp: basis.thUpPerp },
          back: {
            vEll: -basis.thFwdEll,
            vPerp: [-basis.thFwdPerp[0], -basis.thFwdPerp[1], -basis.thFwdPerp[2]],
          },
        },
      };
    }

    const camChart = thirdPerson
      ? traceThirdPersonSphereCamera(anom, pitchedChart, isRP3, camDist)
      : pitchedChart;

    u.uTanHalfFov.value = tanHalfFov;
    u.uAspect.value = aspect;
    u.uMode.value = isRP3 ? 1.0 : 0.0;
    u.uMouthA.value.set(mouthA[0], mouthA[1], mouthA[2]);
    u.uMouthB.value.set(mouthB[0], mouthB[1], mouthB[2]);
    u.uGluing.value.set(gluing[0], gluing[1], gluing[2]);
    u.uPoly.value.set(co.rMin, co.a, co.b, co.c);
    u.uHalfLen.value = co.halfLength;
    u.uROut.value = co.rOut;
    u.uRMin.value = co.rMin;
    u.uShowCritRing.value = showGuide ? 1.0 : 0.0;
    u.uLookMode.value = lookMode;

    if (camChart.kind === 'exterior') {
      u.uCamInThroat.value = 0.0;
      u.uCamPos.value.set(camChart.pos[0], camChart.pos[1], camChart.pos[2]);
      u.uCamR.value.set(camChart.frame.right[0], camChart.frame.right[1], camChart.frame.right[2]);
      u.uCamU.value.set(camChart.frame.up[0], camChart.frame.up[1], camChart.frame.up[2]);
      u.uCamB.value.set(camChart.frame.back[0], camChart.frame.back[1], camChart.frame.back[2]);
    } else {
      u.uCamInThroat.value = 1.0;
      u.uCamEll.value = camChart.ell;
      u.uCamThU.value.set(camChart.u[0], camChart.u[1], camChart.u[2]);
      u.uCamThR.value.set(camChart.frame.right.vPerp[0], camChart.frame.right.vPerp[1], camChart.frame.right.vPerp[2]);
      u.uCamThUp.value.set(camChart.frame.up.vPerp[0], camChart.frame.up.vPerp[1], camChart.frame.up.vPerp[2]);
      u.uCamThBack.value.set(camChart.frame.back.vPerp[0], camChart.frame.back.vPerp[1], camChart.frame.back.vPerp[2]);
      u.uCamThEll.value.set(camChart.frame.right.vEll, camChart.frame.up.vEll, camChart.frame.back.vEll);
    }

    if (thirdPerson && state.chart.kind === 'exterior') {
      u.uShowAv.value = 1.0;
      u.uAvInThroat.value = 0.0;
      u.uAvPos.value.set(state.chart.pos[0], state.chart.pos[1], state.chart.pos[2]);
      u.uAvR.value.set(state.chart.frame.right[0], state.chart.frame.right[1], state.chart.frame.right[2]);
      u.uAvU.value.set(state.chart.frame.up[0], state.chart.frame.up[1], state.chart.frame.up[2]);
      u.uAvB.value.set(state.chart.frame.back[0], state.chart.frame.back[1], state.chart.frame.back[2]);
    } else if (thirdPerson && state.chart.kind === 'throat') {
      u.uShowAv.value = 0.0;
      u.uAvInThroat.value = 1.0;
      u.uAvEll.value = state.chart.ell;
      u.uAvThU.value.set(state.chart.u[0], state.chart.u[1], state.chart.u[2]);
    } else {
      u.uShowAv.value = 0.0;
      u.uAvInThroat.value = 0.0;
    }

    this.quadMesh.material = mat;
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(this.quadScene, this.quadCam);
  }

  dispose(): void {
    this.quadMesh.geometry.dispose();
    if (this.quadMesh.material instanceof THREE.Material && this.quadMesh.material !== this.twistMat && this.quadMesh.material !== this.sphereMat) {
      this.quadMesh.material.dispose();
    }
    this.twistMat?.dispose();
    this.sphereMat?.dispose();
  }
}
