import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import Workspace from '../../chrome/workspace/Workspace';
import type { ActionDef, LayoutDef, SectionDef, ViewDef } from '../../chrome/workspace/types';
import { usePhone } from '../../chrome/usePhone';
import { Slider, Pills, Checkbox, Select, Note } from '../../components/ControlPanel';
import { usePersistentState } from '../../lib/usePersistentState';
import { poseParams, pNum, pStr } from '../../lib/debugPose';
import {
  LocalSurgeryWorld,
  type AnomalyKind,
  type DiagnosticSnapshot,
} from './math/worldEngine';
import {
  LENS_PRESETS,
  NAKED_R_OUT,
  ROOM_R_OUT,
  wormholeConfigForMode,
  type LensPresetId,
  type WormholeGluing,
} from './math/wormholeAnomaly';
import { rp3ConfigForMode } from './math/rp3Anomaly';
import type { PillarMode } from './math/pillarAnomaly';
import { ARBORETUM_WAYPOINTS, type ArboretumSpecimenId } from './math/arboretumAnomaly';
import { traceWorldRayFan, type TracedFanRay } from './math/rayFan';
import { createSignAtlasTexture } from './textures';
import {
  GEODESIC_VS,
  SURGERY_LOOKS,
  createGeodesicUniforms,
  getGeodesicFragmentShader,
  shaderModeForAnomaly,
  type GeodesicShaderMode,
  type SurgeryLookId,
} from './shaders/geodesicShader';
import DiagnosticView from './DiagnosticView';
import explainerText from './EXPLAINER.md?raw';
import './LocalSurgery.css';

type MoveKey = 'fwd' | 'back' | 'left' | 'right' | 'up' | 'down';
type QualitySetting = 'auto' | 0 | 1 | 2 | 3;

const QUALITY_LABELS: Record<0 | 1 | 2 | 3, string> = {
  0: 'Draft',
  1: 'Standard',
  2: 'High',
  3: 'Ultra',
};

const DPR_CAPS: Record<0 | 1 | 2 | 3, number> = {
  0: 0.75,
  1: 1.0,
  2: 1.35,
  3: 1.75,
};

const ANOMALY_OPTIONS: { value: AnomalyKind; label: string }[] = [
  { value: 'arboretum', label: 'Grand Portal Arboretum (7 Specimens)' },
  { value: 'twin-hoops', label: 'Non-Abelian Twin Hoops (S₃)' },
  { value: 'saddle-pillar', label: 'Hyperbolic Saddle Pillar (450°)' },
  { value: 'quarter-turn', label: 'Quarter-Turn Wall-Walk (90° Roll)' },
  { value: 'wormhole', label: 'Mirror Wormhole (S² ×̃ S¹)' },
  { value: 'flat-mirror', label: 'Flat Mirror Doorway (Zero Lensing)' },
  { value: 'rp3', label: 'ℝP³ Antipodal Sphere' },
  { value: 'bag', label: 'Bigger-Inside Bubble (Bag of Gold)' },
  { value: 'scale-portal', label: 'Scale-Shift Portal (Sim(3))' },
  { value: 'ring', label: 'Branched Ring ("Through the Hoop")' },
  { value: 'screw', label: 'Screw Dislocation (Stairless Floors)' },
  { value: 'pillar', label: 'Pillar (Branch / Cosmic String)' },
];

const VALID_ANOMALIES = new Set<string>(ANOMALY_OPTIONS.map((o) => o.value));

function lensMmToTanHalfFov(mm: number, aspect: number): number {
  const portraitBoost = aspect < 0.85 ? 1.0 + (0.85 - aspect) * 0.52 : 1.0;
  return (12 / Math.max(16, Math.min(85, mm))) * portraitBoost;
}

export default function LocalSurgery() {
  const pk = (f: string) => `local-surgery:${f}`;
  const phone = usePhone();
  const bootRef = useRef(poseParams());
  const boot = bootRef.current;

  const bootAnomaly = pStr(boot, 'anomaly', '');
  const bootGluing = pStr(boot, 'gluing', '');
  const bootLook = pStr(boot, 'look', '');
  const bootWalls = pStr(boot, 'walls', '');
  const bootMode = pStr(boot, 'mode', '');
  const bootPreset = pStr(boot, 'preset', '');
  const bootDiag = pStr(boot, 'diag', '');
  const bootRing = pStr(boot, 'ring', '');
  const bootPMode = pStr(boot, 'pmode', '');

  // Default to the Portal Arboretum when no ?anomaly= query param is specified (or honor URL param)
  const [anomalyKind, setAnomalyKind] = useState<AnomalyKind>(() =>
    VALID_ANOMALIES.has(bootAnomaly) ? (bootAnomaly as AnomalyKind) : 'arboretum');

  const [gluing, setGluing] = useState<WormholeGluing>(() =>
    bootGluing === 'orientable' ? 'orientable' : 'non-orientable');

  const [pavilionWalls, setPavilionWalls] = useState<boolean>(() => {
    if (bootMode === 'room' || bootWalls === '1') return true;
    if (bootMode === 'naked' || bootWalls === '0') return false;
    return false;
  });

  const initPreset: LensPresetId =
    bootPreset === 'window' || bootPreset === 'pinch' || bootPreset === 'lens' ? bootPreset : 'lens';

  const [waistRatio, setWaistRatio] = useState<number>(() => {
    const ratio = pNum(boot, 'ratio', NaN);
    if (Number.isFinite(ratio)) return Math.max(0.08, Math.min(0.92, ratio));
    const rmin = pNum(boot, 'rmin', NaN);
    if (Number.isFinite(rmin)) {
      const rOut0 = (bootMode === 'room' || bootWalls === '1') ? ROOM_R_OUT : NAKED_R_OUT;
      return Math.max(0.08, Math.min(0.92, rmin / rOut0));
    }
    return LENS_PRESETS[initPreset].waistRatio;
  });

  const [lengthFactor, setLengthFactor] = useState<number>(() => LENS_PRESETS[initPreset].lengthFactor);

  const [bagBulge, setBagBulge] = useState<number>(() => {
    const b = pNum(boot, 'bulge', NaN);
    return Number.isFinite(b) ? Math.max(1.6, Math.min(3.2, b)) : 2.4;
  });
  const [bagNeckRatio, setBagNeckRatio] = useState<number>(() => {
    const nr = pNum(boot, 'neck', NaN);
    return Number.isFinite(nr) ? Math.max(0.65, Math.min(0.88, nr)) : 0.82;
  });

  const [pillarMode, setPillarMode] = useState<PillarMode>(() =>
    bootPMode === 'cosmic-string' || bootPMode === 'string' ? 'cosmic-string' : 'branch');
  const [deficitDeg, setDeficitDeg] = useState<number>(() => {
    const d = pNum(boot, 'deficit', NaN);
    return Number.isFinite(d) ? Math.max(20, Math.min(120, d)) : 90;
  });
  const [excessDeg, setExcessDeg] = useState<number>(() => {
    const e = pNum(boot, 'excess', NaN);
    return Number.isFinite(e) ? Math.max(30, Math.min(180, e)) : 90;
  });
  const [burgersH, setBurgersH] = useState<number>(() => {
    const h = pNum(boot, 'burgers', NaN);
    return Number.isFinite(h) ? Math.max(2.8, Math.min(4.8, h)) : 3.8;
  });
  const [scaleFactor, setScaleFactor] = useState<number>(() => {
    const sc = pNum(boot, 'scale', NaN);
    return Number.isFinite(sc) ? Math.max(1.5, Math.min(3.0, sc)) : 2.0;
  });

  const [showCritRing, setShowCritRing] = useState<boolean>(() => bootRing === '1');
  const [showRayFan, setShowRayFan] = useState<boolean>(true);
  const [lookId, setLookId] = useState<SurgeryLookId>(() =>
    bootLook === 'golden' || bootLook === 'twilight' || bootLook === 'afternoon' ? bootLook : 'afternoon');
  const [lensMm, setLensMm] = useState<number>(() => {
    const v = pNum(boot, 'lens', NaN);
    return Number.isFinite(v) ? Math.max(20, Math.min(65, v)) : 26;
  });
  const [grounded, setGrounded] = useState<boolean>(true);
  const [moveSpeed, setMoveSpeed] = usePersistentState(pk('speed'), 4.2);
  const [qualitySetting, setQualitySetting] = useState<QualitySetting>(() => {
    const q = pNum(boot, 'quality', NaN);
    if (q === 0 || q === 1 || q === 2 || q === 3) return q;
    return 'auto';
  });
  const [autoQuality, setAutoQuality] = useState<0 | 1 | 2 | 3>(() => (phone ? 0 : 1));
  const resolvedQuality: 0 | 1 | 2 | 3 = qualitySetting === 'auto' ? autoQuality : qualitySetting;

  // World engine
  const worldRef = useRef<LocalSurgeryWorld | null>(null);
  if (!worldRef.current) {
    const initCfg = wormholeConfigForMode({ pavilionWalls, waistRatio, lengthFactor, gluing });
    const w = new LocalSurgeryWorld(initCfg);
    w.updateRP3(rp3ConfigForMode({ pavilionWalls: false, waistRatio, lengthFactor }));
    w.updateBag({ bulgeFactor: bagBulge, neckRatio: bagNeckRatio });
    w.updatePillar({ mode: pillarMode, deficitDeg });
    w.updateSaddlePillar({ excessDeg });
    w.updateScrew({ burgersH });
    w.updateScalePortal({ scaleFactor });
    w.updateFlatMirror({ gluing });
    w.setAnomalyKind(anomalyKind);

    const bootJump = pStr(boot, 'jump', '');
    if (anomalyKind === 'arboretum' && bootJump) {
      w.jumpToArboretumWaypoint(bootJump as ArboretumSpecimenId);
    }
    const bx = pNum(boot, 'x', NaN);
    const bz = pNum(boot, 'z', NaN);
    const byaw = pNum(boot, 'yaw', NaN);
    const bpitch = pNum(boot, 'pitch', NaN);
    const bell = pNum(boot, 'ell', NaN);
    if (Number.isFinite(bell) && (anomalyKind === 'wormhole' || anomalyKind === 'rp3' || anomalyKind === 'bag')) {
      w.setThroatPose(bell, Number.isFinite(byaw) ? byaw : 0, Number.isFinite(bpitch) ? bpitch : 0);
    } else if (Number.isFinite(bx) || Number.isFinite(bz) || Number.isFinite(byaw) || Number.isFinite(bpitch)) {
      const cur = w.diagnostic().pos;
      w.recenter(
        [Number.isFinite(bx) ? bx : cur[0], cur[1], Number.isFinite(bz) ? bz : cur[2]],
        Number.isFinite(byaw) ? byaw : 0,
        Number.isFinite(bpitch) ? bpitch : 0,
      );
    }
    if (pStr(boot, 'marker', '') === '1') w.dropMarker();
    worldRef.current = w;
  }

  const dirtyRef = useRef(true);
  const markDirty = useCallback(() => {
    dirtyRef.current = true;
  }, []);

  const refreshDiagnostics = useCallback(() => {
    const w = worldRef.current;
    if (!w) return;
    const b = w.cameraBasis();
    setDiag(w.diagnostic());
    setRayFan(b.inThroat ? [] : traceWorldRayFan(w, b.pos, b.extFwd, b.extRight, 13, 0.44));
    setDiagVersion((v) => v + 1);
    dirtyRef.current = true;
  }, []);

  const [diag, setDiag] = useState<DiagnosticSnapshot>(() => worldRef.current!.diagnostic());
  const [rayFan, setRayFan] = useState<TracedFanRay[]>(() => {
    const w = worldRef.current!;
    const b = w.cameraBasis();
    return b.inThroat ? [] : traceWorldRayFan(w, b.pos, b.extFwd, b.extRight, 13, 0.44);
  });
  const [, setDiagVersion] = useState(0);

  const lookRef = useRef(lookId);
  const lensRef = useRef(lensMm);
  const groundedRef = useRef(grounded);
  const speedRef = useRef(moveSpeed);
  const showCritRingRef = useRef(showCritRing);
  const qualityRef = useRef<0 | 1 | 2 | 3>(resolvedQuality);
  const qualitySettingRef = useRef<QualitySetting>(qualitySetting);
  const keysRef = useRef<Record<MoveKey, boolean>>({
    fwd: false, back: false, left: false, right: false, up: false, down: false,
  });

  useEffect(() => { lookRef.current = lookId; dirtyRef.current = true; }, [lookId]);
  useEffect(() => { lensRef.current = lensMm; dirtyRef.current = true; }, [lensMm]);
  useEffect(() => { groundedRef.current = grounded; dirtyRef.current = true; }, [grounded]);
  useEffect(() => { speedRef.current = moveSpeed; }, [moveSpeed]);
  useEffect(() => { showCritRingRef.current = showCritRing; dirtyRef.current = true; }, [showCritRing]);
  useEffect(() => { qualityRef.current = resolvedQuality; dirtyRef.current = true; }, [resolvedQuality]);
  useEffect(() => { qualitySettingRef.current = qualitySetting; dirtyRef.current = true; }, [qualitySetting]);

  useEffect(() => {
    const w = worldRef.current;
    if (!w) return;
    w.updateWormhole(wormholeConfigForMode({ pavilionWalls, waistRatio, lengthFactor, gluing }));
    w.updateRP3(rp3ConfigForMode({ pavilionWalls: false, waistRatio, lengthFactor }));
    w.updateFlatMirror({ gluing });
    refreshDiagnostics();
  }, [gluing, waistRatio, lengthFactor, pavilionWalls, refreshDiagnostics]);

  useEffect(() => {
    const w = worldRef.current;
    if (!w) return;
    w.updateBag({ bulgeFactor: bagBulge, neckRatio: bagNeckRatio });
    refreshDiagnostics();
  }, [bagBulge, bagNeckRatio, refreshDiagnostics]);

  useEffect(() => {
    const w = worldRef.current;
    if (!w) return;
    w.updatePillar({ mode: pillarMode, deficitDeg });
    refreshDiagnostics();
  }, [pillarMode, deficitDeg, refreshDiagnostics]);

  useEffect(() => {
    const w = worldRef.current;
    if (!w) return;
    w.updateSaddlePillar({ excessDeg });
    refreshDiagnostics();
  }, [excessDeg, refreshDiagnostics]);

  useEffect(() => {
    const w = worldRef.current;
    if (!w) return;
    w.updateScrew({ burgersH });
    refreshDiagnostics();
  }, [burgersH, refreshDiagnostics]);

  useEffect(() => {
    const w = worldRef.current;
    if (!w) return;
    w.updateScalePortal({ scaleFactor });
    refreshDiagnostics();
  }, [scaleFactor, refreshDiagnostics]);

  const handleSelectAnomaly = useCallback((next: AnomalyKind) => {
    setAnomalyKind(next);
    const w = worldRef.current;
    if (!w) return;
    w.setAnomalyKind(next);
    refreshDiagnostics();
  }, [refreshDiagnostics]);

  const handleSelectPillarMode = useCallback((next: PillarMode) => {
    setPillarMode(next);
    const w = worldRef.current;
    if (!w) return;
    w.updatePillar({ mode: next });
    if (w.anomalyKind === 'pillar') w.setAnomalyKind('pillar');
    refreshDiagnostics();
  }, [refreshDiagnostics]);

  const handleDropMarker = useCallback(() => {
    worldRef.current?.dropMarker();
    refreshDiagnostics();
  }, [refreshDiagnostics]);

  const handleClearMarkers = useCallback(() => {
    const w = worldRef.current;
    if (!w) return;
    w.clearMarkers();
    w.clearTrail();
    refreshDiagnostics();
  }, [refreshDiagnostics]);

  const handleJumpArboretum = useCallback((id: ArboretumSpecimenId) => {
    const w = worldRef.current;
    if (!w) return;
    w.jumpToArboretumWaypoint(id);
    refreshDiagnostics();
  }, [refreshDiagnostics]);

  const handleRecenter = useCallback(() => {
    const w = worldRef.current;
    if (!w) return;
    w.setAnomalyKind(w.anomalyKind);
    refreshDiagnostics();
  }, [refreshDiagnostics]);

  useEffect(() => {
    const keyMap: Record<string, MoveKey> = {
      KeyW: 'fwd', ArrowUp: 'fwd',
      KeyS: 'back', ArrowDown: 'back',
      KeyA: 'left', ArrowLeft: 'left',
      KeyD: 'right', ArrowRight: 'right',
      KeyE: 'up', Space: 'up',
      KeyQ: 'down', ShiftLeft: 'down',
    };
    const inForm = () => {
      const t = document.activeElement?.tagName;
      return t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT';
    };
    const onDown = (e: KeyboardEvent) => {
      if (inForm()) return;
      if (e.code === 'KeyM' && !e.repeat) {
        e.preventDefault();
        handleDropMarker();
        return;
      }
      const k = keyMap[e.code];
      if (k) { e.preventDefault(); keysRef.current[k] = true; }
    };
    const onUp = (e: KeyboardEvent) => {
      const k = keyMap[e.code];
      if (k) keysRef.current[k] = false;
    };
    const onBlur = () => {
      for (const k of Object.keys(keysRef.current) as MoveKey[]) keysRef.current[k] = false;
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [handleDropMarker]);

  const [mountEl, setMountEl] = useState<HTMLDivElement | null>(null);
  const dragRef = useRef<{ active: boolean; id: number; x: number; y: number }>({
    active: false, id: -1, x: 0, y: 0,
  });

  useEffect(() => {
    if (!mountEl) return;

    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    renderer.setClearColor(0x000000, 1);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    mountEl.appendChild(renderer.domElement);

    const atlas = createSignAtlasTexture();
    const uniforms = createGeodesicUniforms(atlas);
    const matCache = new Map<GeodesicShaderMode, THREE.ShaderMaterial>();
    const getMatForMode = (mode: GeodesicShaderMode): THREE.ShaderMaterial => {
      let cached = matCache.get(mode);
      if (!cached) {
        cached = new THREE.ShaderMaterial({
          vertexShader: GEODESIC_VS,
          fragmentShader: getGeodesicFragmentShader(mode),
          uniforms,
          depthTest: false,
          depthWrite: false,
        });
        matCache.set(mode, cached);
      }
      return cached;
    };
    let activeMode: GeodesicShaderMode = shaderModeForAnomaly(worldRef.current!.anomalyKind);
    const quadGeo = new THREE.PlaneGeometry(2, 2);
    const quad = new THREE.Mesh(quadGeo, getMatForMode(activeMode));
    const scene = new THREE.Scene();
    scene.add(quad);
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    let lastDpr = -1;
    let cssW = Math.max(1, mountEl.clientWidth);
    let cssH = Math.max(1, mountEl.clientHeight);

    const syncSize = () => {
      const w = mountEl.clientWidth;
      const h = mountEl.clientHeight;
      if (w < 2 || h < 2) return;
      cssW = w;
      cssH = h;
      const targetDpr = Math.min(window.devicePixelRatio || 1, DPR_CAPS[qualityRef.current]);
      if (Math.abs(targetDpr - lastDpr) > 0.01 || renderer.domElement.width !== Math.round(w * targetDpr)) {
        lastDpr = targetDpr;
        renderer.setPixelRatio(targetDpr);
        renderer.setSize(w, h, false);
        uniforms.uResolution.value.set(w * targetDpr, h * targetDpr);
        dirtyRef.current = true;
      }
    };
    syncSize();
    dirtyRef.current = true;

    const ro = new ResizeObserver(() => syncSize());
    ro.observe(mountEl);

    let rafId = 0;
    let lastNow = performance.now();
    let diagAcc = 0;
    let slowFrames = 0;
    let fastFrames = 0;
    let wasMoving = false;
    let renderedAnyFrame = false;

    const tick = (now: number) => {
      const rawDt = (now - lastNow) * 0.001;
      lastNow = now;
      const dt = Math.min(0.05, Math.max(0.001, rawDt));

      syncSize();

      const world = worldRef.current!;
      const k = keysRef.current;
      const fwdIn = (k.fwd ? 1 : 0) - (k.back ? 1 : 0);
      const strafeIn = (k.right ? 1 : 0) - (k.left ? 1 : 0);
      const riseIn = (k.up ? 1 : 0) - (k.down ? 1 : 0);
      const moving = fwdIn !== 0 || strafeIn !== 0 || riseIn !== 0;
      if (moving) {
        world.step({
          dt,
          fwd: fwdIn,
          strafe: strafeIn,
          rise: riseIn,
          speed: speedRef.current,
          grounded: groundedRef.current,
        });
        dirtyRef.current = true;
      }

      if (!dirtyRef.current) {
        if (wasMoving) {
          wasMoving = false;
          const b = world.cameraBasis();
          setDiag(world.diagnostic());
          setRayFan(b.inThroat ? [] : traceWorldRayFan(world, b.pos, b.extFwd, b.extRight, 13, 0.44));
        }
        rafId = requestAnimationFrame(tick);
        return;
      }
      dirtyRef.current = false;

      const basis = world.cameraBasis();
      const state = world.getState();
      const kind = state.anomalyKind;
      const nextMode = shaderModeForAnomaly(kind);
      if (nextMode !== activeMode) {
        activeMode = nextMode;
        quad.material = getMatForMode(activeMode);
      }
      const look = SURGERY_LOOKS[lookRef.current];

      uniforms.uTanHalfFov.value = lensMmToTanHalfFov(lensRef.current, cssW / Math.max(1, cssH));
      uniforms.uQuality.value = qualityRef.current;

      uniforms.uInThroat.value = basis.inThroat ? 1 : 0;
      uniforms.uThroatMode.value = state.chart.kind === 'throat'
        ? (state.chart.anomalyId.includes('bag') ? 1.0 : state.chart.anomalyId.includes('wormhole') ? 2.0 : 0.0)
        : 0.0;
      uniforms.uCamPos.value.set(basis.pos[0], basis.pos[1], basis.pos[2]);
      uniforms.uCamRight.value.set(basis.extRight[0], basis.extRight[1], basis.extRight[2]);
      uniforms.uCamUp.value.set(basis.extUp[0], basis.extUp[1], basis.extUp[2]);
      uniforms.uCamFwd.value.set(basis.extFwd[0], basis.extFwd[1], basis.extFwd[2]);

      uniforms.uCamEll.value = basis.ell;
      uniforms.uCamU.value.set(basis.u[0], basis.u[1], basis.u[2]);
      uniforms.uThRightEll.value = basis.thRightEll;
      uniforms.uThRightPerp.value.set(basis.thRightPerp[0], basis.thRightPerp[1], basis.thRightPerp[2]);
      uniforms.uThUpEll.value = basis.thUpEll;
      uniforms.uThUpPerp.value.set(basis.thUpPerp[0], basis.thUpPerp[1], basis.thUpPerp[2]);
      uniforms.uThFwdEll.value = basis.thFwdEll;
      uniforms.uThFwdPerp.value.set(basis.thFwdPerp[0], basis.thFwdPerp[1], basis.thFwdPerp[2]);

      uniforms.uPavilionWalls.value = 0.0;
      uniforms.uCamSheet.value = 0.0;

      if (kind === 'wormhole') {
        const wh = world.wormhole;
        const co = wh.coeffs;
        const cfg = wh.config;
        const gSign = wh.gluingSign;
        uniforms.uAnomalyKind.value = 0.0;
        uniforms.uMouthA.value.set(cfg.mouthACenter[0], cfg.mouthACenter[1], cfg.mouthACenter[2]);
        uniforms.uMouthB.value.set(cfg.mouthBCenter[0], cfg.mouthBCenter[1], cfg.mouthBCenter[2]);
        uniforms.uROut.value = co.rOut;
        uniforms.uRMin.value = co.rMin;
        uniforms.uHalfL.value = co.halfLength;
        uniforms.uPolyABC.value.set(co.a, co.b, co.c);
        uniforms.uGluing.value.set(gSign[0], gSign[1], gSign[2]);
        uniforms.uPavilionWalls.value = cfg.pavilionWalls ? 1.0 : 0.0;
        uniforms.uAperture.value = cfg.corridorAperture;
      } else if (kind === 'rp3') {
        const rp3 = world.rp3;
        const co = rp3.coeffs;
        const c = rp3.config.center;
        uniforms.uAnomalyKind.value = 1.0;
        uniforms.uMouthA.value.set(c[0], c[1], c[2]);
        uniforms.uMouthB.value.set(c[0], c[1], c[2]);
        uniforms.uROut.value = co.rOut;
        uniforms.uRMin.value = co.rMin;
        uniforms.uHalfL.value = co.halfLength;
        uniforms.uPolyABC.value.set(co.a, co.b, co.c);
        uniforms.uGluing.value.set(-1, -1, -1);
      } else if (kind === 'bag') {
        const bag = world.bag;
        const co = bag.coeffs;
        const c = bag.config.center;
        uniforms.uAnomalyKind.value = 2.0;
        uniforms.uMouthA.value.set(c[0], c[1], c[2]);
        uniforms.uMouthB.value.set(c[0], c[1], c[2]);
        uniforms.uROut.value = co.rOut;
        uniforms.uRMin.value = co.rNeck;
        uniforms.uBagParams.value.set(co.bellyR, co.rNeck, co.ell1, co.lCap);
        uniforms.uBagParams2.value.set(co.ell2, co.lOut, co.lTotal, co.dR);
      } else if (kind === 'pillar') {
        const pil = world.pillar;
        uniforms.uAnomalyKind.value = pil.mode === 'branch' ? 3.0 : 4.0;
        uniforms.uPillarCore.value = pil.coreRadius;
        uniforms.uDeficitRad.value = (pil.deficitDeg * Math.PI) / 180;
        uniforms.uCamSheet.value = state.sheet;
      } else if (kind === 'ring') {
        const rg = world.ring;
        uniforms.uAnomalyKind.value = 5.0;
        uniforms.uRingParams.value.set(rg.radius, rg.rimWidth, rg.center[1]);
        uniforms.uCamSheet.value = state.sheet;
      } else if (kind === 'screw') {
        const sc = world.screw;
        uniforms.uAnomalyKind.value = 6.0;
        uniforms.uPillarCore.value = sc.coreRadius;
        uniforms.uScrewH.value = sc.burgersH;
      } else if (kind === 'scale-portal') {
        const sp = world.scalePortal;
        const lam = Math.max(1.25, Math.min(3.5, sp.scaleFactor));
        uniforms.uAnomalyKind.value = 7.0;
        uniforms.uDoorA.value.set(sp.zA, sp.halfWA, sp.heightA);
        uniforms.uDoorB.value.set(sp.zB, sp.halfWA / lam, sp.heightA / lam);
        uniforms.uDoorScale.value = lam;
        uniforms.uDoorMirror.value = 1.0;
      } else if (kind === 'flat-mirror') {
        const fm = world.flatMirror;
        uniforms.uAnomalyKind.value = 8.0;
        uniforms.uDoorA.value.set(fm.zA, fm.halfW, fm.height);
        uniforms.uDoorB.value.set(fm.zB, fm.halfW, fm.height);
        uniforms.uDoorScale.value = 1.0;
        uniforms.uDoorMirror.value = fm.gluing === 'non-orientable' ? -1.0 : 1.0;
      } else if (kind === 'twin-hoops') {
        const th = world.twinHoops;
        uniforms.uAnomalyKind.value = 9.0;
        uniforms.uRingParams.value.set(th.radius, th.rimWidth, th.centerA[1]);
        uniforms.uCamSheet.value = state.sheet;
      } else if (kind === 'saddle-pillar') {
        const sp = world.saddlePillar;
        uniforms.uAnomalyKind.value = 10.0;
        uniforms.uPillarCore.value = sp.coreRadius;
        uniforms.uDeficitRad.value = (sp.excessDeg * Math.PI) / 180;
        uniforms.uCamSheet.value = state.sheet;
      } else if (kind === 'quarter-turn') {
        uniforms.uAnomalyKind.value = 11.0;
      } else {
        // Portal Arboretum (12): SW Hoop + SE Mirror Doorway + NW RP^3 Sphere + NE Bag of Gold!
        const arb = world.arboretum;
        const rpCo = world.arbRp3.coeffs;
        const bgCo = world.arbBag.coeffs;
        uniforms.uAnomalyKind.value = 12.0;
        uniforms.uMouthA.value.set(arb.rp3Center[0], arb.rp3Center[1], arb.rp3Center[2]);
        uniforms.uMouthB.value.set(arb.bagCenter[0], arb.bagCenter[1], arb.bagCenter[2]);
        uniforms.uROut.value = arb.sphereRadius;
        uniforms.uRMin.value = rpCo.rMin;
        uniforms.uHalfL.value = rpCo.halfLength;
        uniforms.uPolyABC.value.set(rpCo.a, rpCo.b, rpCo.c);
        uniforms.uGluing.value.set(-1, -1, -1);
        uniforms.uBagParams.value.set(bgCo.bellyR, bgCo.rNeck, bgCo.ell1, bgCo.lCap);
        uniforms.uBagParams2.value.set(bgCo.ell2, bgCo.lOut, bgCo.lTotal, bgCo.dR);
        uniforms.uRingParams.value.set(arb.ringRadius, arb.ringRimWidth, arb.ringCenter[1]);
        uniforms.uDoorA.value.set(arb.doorZA, arb.doorHalfW, arb.doorHeight);
        uniforms.uDoorB.value.set(arb.doorZB, arb.doorHalfW, arb.doorHeight);
        uniforms.uDoorScale.value = 1.0;
        uniforms.uDoorMirror.value = -1.0;
        uniforms.uCamSheet.value = state.sheet;
      }

      uniforms.uShowCritRing.value = showCritRingRef.current ? 1 : 0;

      uniforms.uSunDir.value.set(look.sunDir[0], look.sunDir[1], look.sunDir[2]).normalize();
      uniforms.uSunCol.value.set(look.sunCol[0], look.sunCol[1], look.sunCol[2]);
      uniforms.uSkyZenith.value.set(look.skyZenith[0], look.skyZenith[1], look.skyZenith[2]);
      uniforms.uSkyHorizon.value.set(look.skyHorizon[0], look.skyHorizon[1], look.skyHorizon[2]);
      uniforms.uAmbientCol.value.set(look.ambientCol[0], look.ambientCol[1], look.ambientCol[2]);
      uniforms.uSconceGain.value = look.sconceGain;
      uniforms.uExposure.value = look.exposure;

      const markers = state.markers;
      uniforms.uMarkerCount.value = markers.length;
      for (let i = 0; i < markers.length && i < 8; i++) {
        const m = markers[i];
        uniforms.uMarkerPos.value[i].set(m.pos[0], m.pos[1], m.pos[2]);
        uniforms.uMarkerFwd.value[i].set(m.fwd[0], m.fwd[1], m.fwd[2]);
        uniforms.uMarkerRight.value[i].set(m.right[0], m.right[1], m.right[2]);
        uniforms.uMarkerUp.value[i].set(m.up[0], m.up[1], m.up[2]);
        uniforms.uMarkerSheet.value[i] = m.sheet;
        uniforms.uMarkerScale.value[i] = m.scale;
      }

      const drawT0 = performance.now();
      renderer.render(scene, camera);
      const drawMs = performance.now() - drawT0;

      if (renderedAnyFrame && qualitySettingRef.current === 'auto' && moving) {
        if (drawMs > 42 || rawDt > 0.055) {
          slowFrames++;
          fastFrames = 0;
          if (slowFrames >= 3 && qualityRef.current > 0) {
            const nextQ = (qualityRef.current - 1) as 0 | 1 | 2 | 3;
            qualityRef.current = nextQ;
            setAutoQuality(nextQ);
            slowFrames = 0;
          }
        } else if (drawMs < 14 && rawDt < 0.022) {
          fastFrames++;
          slowFrames = 0;
          if (fastFrames >= 90 && qualityRef.current < 2) {
            const nextQ = (qualityRef.current + 1) as 0 | 1 | 2 | 3;
            qualityRef.current = nextQ;
            setAutoQuality(nextQ);
            fastFrames = 0;
          }
        } else {
          slowFrames = Math.max(0, slowFrames - 1);
          fastFrames = 0;
        }
      }
      renderedAnyFrame = true;

      if (moving) {
        wasMoving = true;
        diagAcc += dt;
        if (diagAcc >= 0.12) {
          diagAcc = 0;
          setDiag(world.diagnostic());
          setRayFan(basis.inThroat ? [] : traceWorldRayFan(world, basis.pos, basis.extFwd, basis.extRight, 13, 0.44));
        }
      }

      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      quadGeo.dispose();
      for (const m of matCache.values()) m.dispose();
      matCache.clear();
      atlas.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mountEl) {
        mountEl.removeChild(renderer.domElement);
      }
    };
  }, [mountEl]);

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { active: true, id: e.pointerId, x: e.clientX, y: e.clientY };
  }, []);

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    d.x = e.clientX;
    d.y = e.clientY;
    worldRef.current?.look(-dx * 0.0045, -dy * 0.0042);
    markDirty();
  }, [markDirty]);

  const onPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.id === e.pointerId) {
      dragRef.current.active = false;
      refreshDiagnostics();
    }
  }, [refreshDiagnostics]);

  const holdKey = (key: MoveKey) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.stopPropagation();
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      keysRef.current[key] = true;
    },
    onPointerUp: (e: React.PointerEvent) => {
      e.stopPropagation();
      keysRef.current[key] = false;
    },
    onPointerCancel: () => { keysRef.current[key] = false; },
    onPointerLeave: () => { keysRef.current[key] = false; },
  });

  const activeLook = SURGERY_LOOKS[lookId];
  const rootStyle = useMemo<React.CSSProperties>(() => {
    const ch = activeLook.chrome;
    const isLight = ch.scheme === 'light';
    return {
      colorScheme: ch.scheme,
      ['--bg' as string]: ch.bg,
      ['--viz-bg' as string]: ch.vizBg,
      ['--panel' as string]: ch.panel,
      ['--panel-solid' as string]: ch.panelSolid,
      ['--panel-2' as string]: ch.panel2,
      ['--fg' as string]: ch.fg,
      ['--dim' as string]: ch.dim,
      ['--dim-2' as string]: ch.dim2,
      ['--accent' as string]: ch.accent,
      ['--accent-fg' as string]: ch.accentFg,
      ['--accent-soft' as string]: ch.accentSoft,
      ['--border' as string]: ch.border,
      ['--border-strong' as string]: ch.borderStrong,
      ['--hover' as string]: ch.hover,
      ['--active' as string]: ch.active,
      ['--track' as string]: ch.track,
      ['--data-1' as string]: isLight ? '#2362c4' : '#64b2ff',
      ['--data-4' as string]: isLight ? '#b0780c' : '#ffd059',
      ['--data-6' as string]: isLight ? '#c23468' : '#ff6fa4',
    };
  }, [activeLook]);

  const w = worldRef.current!;
  const activeROut = anomalyKind === 'wormhole' && pavilionWalls ? ROOM_R_OUT : NAKED_R_OUT;
  const activeRMin = Math.max(0.08, Math.min(activeROut - 0.08, activeROut * waistRatio));
  const matchedPreset: LensPresetId | 'custom' =
    Math.abs(waistRatio - LENS_PRESETS.window.waistRatio) < 0.03 ? 'window'
    : Math.abs(waistRatio - LENS_PRESETS.lens.waistRatio) < 0.03 ? 'lens'
    : Math.abs(waistRatio - LENS_PRESETS.pinch.waistRatio) < 0.03 ? 'pinch'
    : 'custom';

  const applyLensPreset = (id: LensPresetId) => {
    const p = LENS_PRESETS[id];
    setWaistRatio(p.waistRatio);
    setLengthFactor(p.lengthFactor);
  };

  const bagVolRatio = w.bag.volumeRatio();

  const chamberNode = (
    <>
      <Select
        label="Localized surgery"
        value={anomalyKind}
        onChange={(v) => handleSelectAnomaly(v as AnomalyKind)}
        options={ANOMALY_OPTIONS}
      />

      {anomalyKind === 'arboretum' && (
        <>
          <div className="ls-wayfinder">
            <span className="ls-wayfinder-label">Jump to specimen (keeps state)</span>
            <div className="ls-wayfinder-grid">
              {ARBORETUM_WAYPOINTS.map((wp) => (
                <button
                  key={wp.id}
                  type="button"
                  className="ls-wayfinder-btn"
                  title={wp.title}
                  onClick={() => handleJumpArboretum(wp.id)}
                >
                  {wp.shortLabel}
                </button>
              ))}
            </div>
          </div>
          <Checkbox
            label="Photon / neck rings on spheres"
            checked={showCritRing}
            onChange={setShowCritRing}
          />
          <Note>
            56m × 56m sculpture park with <strong>7 live local surgeries</strong> &amp; carved specimen plaques: <strong>I Ring</strong> (S1↔2), <strong>II Mirror</strong> (det −1), <strong>III Scale</strong> (2×/0.5×), <strong>IV S₃ Hoop</strong> (S2↔3), <strong>V ℝP³</strong> (180°), <strong>VI Bag</strong> (~71×), and <strong>VII Wormhole</strong>. Walk or jump between them to stack all 4 states!
          </Note>
        </>
      )}

      {anomalyKind === 'twin-hoops' && (
        <Note>
          <strong>Non-abelian S₃ cover (AB ≠ BA):</strong> Gold Hoop A swaps <strong>Sheet 1 ↔ 2</strong>; Silver Hoop B swaps <strong>Sheet 2 ↔ 3</strong>. Notice Silver Hoop B looks completely empty from Sheet 1 — step through Gold Hoop A onto Sheet 2 and watch Silver Hoop B wake up as a window into <strong>Sheet 3 (Crimson Observatory)</strong>!
        </Note>
      )}

      {anomalyKind === 'saddle-pillar' && (
        <>
          <Slider
            label="Excess angle (+E)"
            value={excessDeg}
            min={30}
            max={180}
            step={15}
            onChange={setExcessDeg}
            format={(v) => `+${Math.round(v)}° (total ${360 + Math.round(v)}°)`}
          />
          <Note>
            Negative-curvature dual of the Cosmic String: an extra <strong>+{excessDeg}°</strong> wedge of flat space is tucked seamlessly behind the marble column, hiding a <strong>5th Jade-Gold Sanctuary Pavilion</strong> inside a {360 + excessDeg}° loop!
          </Note>
        </>
      )}

      {anomalyKind === 'quarter-turn' && (
        <Note>
          Four-wall Escher atrium with zero-lensing <strong>90° roll</strong> bronze doorways. Step through to land smoothly on the <strong>Cobalt East Wall</strong> (your earlier <strong>F</strong> markers stick straight out sideways from the wall!); four passes complete a full 360° cycle.
        </Note>
      )}

      {anomalyKind === 'wormhole' && (
        <>
          <Pills
            label="Portal form"
            options={[
              { value: 'naked', label: 'Naked sphere' },
              { value: 'room', label: 'Stone room' },
            ]}
            value={pavilionWalls ? 'room' : 'naked'}
            onChange={(v) => setPavilionWalls(v === 'room')}
          />
          <Pills
            label="Lensing profile"
            options={[
              { value: 'window', label: 'Window' },
              { value: 'lens', label: 'Lens' },
              { value: 'pinch', label: 'Pinch' },
            ]}
            value={matchedPreset === 'custom' ? 'lens' : matchedPreset}
            onChange={(v) => applyLensPreset(v as LensPresetId)}
          />
          <Slider
            label="Waist opening (rₘᵢₙ / R)"
            value={waistRatio}
            min={0.08}
            max={0.92}
            step={0.02}
            onChange={setWaistRatio}
            format={(v) => `${Math.round(v * 100)}% (${(v * activeROut).toFixed(2)} m)`}
          />
          <Pills
            label="Gluing across throat"
            options={[
              { value: 'non-orientable', label: 'Non-orientable' },
              { value: 'orientable', label: 'Orientable' },
            ]}
            value={gluing}
            onChange={(v) => setGluing(v as WormholeGluing)}
          />
          <Checkbox label="Photon sphere ring (b = rₘᵢₙ)" checked={showCritRing} onChange={setShowCritRing} />
          <Note>
            Two mouths connected by a smooth throat ({activeRMin.toFixed(2)} m waist). Walk through to flip left and right.
          </Note>
        </>
      )}

      {anomalyKind === 'flat-mirror' && (
        <>
          <Pills
            label="Gluing across doorway"
            options={[
              { value: 'non-orientable', label: 'Non-orientable' },
              { value: 'orientable', label: 'Orientable' },
            ]}
            value={gluing}
            onChange={(v) => setGluing(v as WormholeGluing)}
          />
          <Note>
            Visser thin-shell handle: two freestanding bronze frames with <strong>zero lensing</strong>. Step through to mirror left and right, or walk around the freestanding frame.
          </Note>
        </>
      )}

      {anomalyKind === 'rp3' && (
        <>
          <Pills
            label="Lensing profile"
            options={[
              { value: 'window', label: 'Window' },
              { value: 'lens', label: 'Lens' },
              { value: 'pinch', label: 'Pinch' },
            ]}
            value={matchedPreset === 'custom' ? 'lens' : matchedPreset}
            onChange={(v) => applyLensPreset(v as LensPresetId)}
          />
          <Slider
            label="Waist opening (rₘᵢₙ / R)"
            value={waistRatio}
            min={0.08}
            max={0.92}
            step={0.02}
            onChange={setWaistRatio}
            format={(v) => `${Math.round(v * 100)}% (${(v * NAKED_R_OUT).toFixed(2)} m)`}
          />
          <Checkbox label="Photon sphere ring (b = rₘᵢₙ)" checked={showCritRing} onChange={setShowCritRing} />
          <Note>
            One floating sphere glued antipodally (<strong>G = −Id</strong>, orientable). Walk straight in to emerge <strong>upside down</strong>; cross twice to return upright.
          </Note>
        </>
      )}

      {anomalyKind === 'bag' && (
        <>
          <Slider
            label="Interior bulge (belly / R)"
            value={bagBulge}
            min={1.6}
            max={3.2}
            step={0.1}
            onChange={setBagBulge}
            format={(v) => `${v.toFixed(1)}× (~${Math.round(bagVolRatio)}× vol)`}
          />
          <Slider
            label="Neck doorway (rₙₑcₖ / R)"
            value={bagNeckRatio}
            min={0.65}
            max={0.88}
            step={0.01}
            onChange={setBagNeckRatio}
            format={(v) => `${Math.round(v * 100)}% (${(v * NAKED_R_OUT).toFixed(2)} m)`}
          />
          <Checkbox label="Neck capture ring (b = rₙₑcₖ)" checked={showCritRing} onChange={setShowCritRing} />
          <Note>
            A modest 3 m sphere holding a vaulted 12-pillar rotunda with <strong>{bagVolRatio.toFixed(0)}× more volume</strong> inside.
          </Note>
        </>
      )}

      {anomalyKind === 'scale-portal' && (
        <>
          <Slider
            label="Scale ratio (λ)"
            value={scaleFactor}
            min={1.5}
            max={3.0}
            step={0.1}
            onChange={setScaleFactor}
            format={(v) => `${v.toFixed(1)}× (shrink 1/${v.toFixed(1)})`}
          />
          <Note>
            Step through Portal A to shrink <strong>{scaleFactor.toFixed(1)}×</strong> (current scale: <strong>{diag.walkerScale.toFixed(2)}×</strong>). Dropped <strong>F</strong> markers remember your scale!
          </Note>
        </>
      )}

      {anomalyKind === 'ring' && (
        <Note>
          Hovering bronze hoop with <strong>zero lensing</strong>. Walk around to stay on Sheet 1; step through into Sheet 2 (Jade Sanctuary).
        </Note>
      )}

      {anomalyKind === 'screw' && (
        <>
          <Slider
            label="Story height (H)"
            value={burgersH}
            min={2.8}
            max={4.8}
            step={0.2}
            onChange={setBurgersH}
            format={(v) => `${v.toFixed(1)} m / turn`}
          />
          <Note>
            Flat multi-story cloister around a central light-well. Drop a marker (<strong>M</strong>), walk a flat CCW circle around the column, and look over the railing straight down onto your marker!
          </Note>
        </>
      )}

      {anomalyKind === 'pillar' && (
        <>
          <Pills
            label="Defect type"
            options={[
              { value: 'branch', label: '2-Sheet Branch' },
              { value: 'cosmic-string', label: 'Cosmic String' },
            ]}
            value={pillarMode}
            onChange={(v) => handleSelectPillarMode(v as PillarMode)}
          />
          {pillarMode === 'cosmic-string' && (
            <Slider
              label="Deficit angle (Δθ)"
              value={deficitDeg}
              min={20}
              max={120}
              step={5}
              onChange={setDeficitDeg}
              format={(v) => `${Math.round(v)}° (cone ${360 - Math.round(v)}°)`}
            />
          )}
          <Note>
            {pillarMode === 'branch'
              ? 'Circle the marble column once to move onto Sheet 2 (Sheet-1 markers vanish until a second full loop).'
              : `Excises a ${deficitDeg}° wedge behind the column, producing crisp double images and ±${deficitDeg}° holonomy.`}
          </Note>
        </>
      )}
    </>
  );

  const walkNode = (
    <>
      <Pills
        label="Movement"
        options={[
          { value: 'walk', label: 'Walk' },
          { value: 'fly', label: 'Fly' },
        ]}
        value={grounded ? 'walk' : 'fly'}
        onChange={(v) => setGrounded(v === 'walk')}
      />
      <Slider
        label="Speed"
        value={moveSpeed}
        min={1.5}
        max={9.0}
        step={0.3}
        onChange={setMoveSpeed}
        format={(v) => `${v.toFixed(1)} m/s`}
      />
      <Note>
        <strong>WASD / Arrows</strong> move, drag to look, <strong>M</strong> drops a chiral <strong>F</strong> marker on your current floor/wall, sheet, and scale.
      </Note>
    </>
  );

  const viewNode = (
    <>
      <Select
        label="Lighting"
        value={lookId}
        onChange={(v) => setLookId(v as SurgeryLookId)}
        options={Object.values(SURGERY_LOOKS).map((l) => ({ value: l.id, label: l.label }))}
      />
      <Slider
        label="Lens"
        value={lensMm}
        min={20}
        max={60}
        step={1}
        onChange={setLensMm}
        format={(v) => `${Math.round(v)} mm`}
      />
    </>
  );

  const qualityNode = (
    <>
      <Pills
        label="Detail"
        options={[
          { value: 'auto', label: 'Auto' },
          { value: '0', label: 'Draft' },
          { value: '1', label: 'Std' },
          { value: '2', label: 'High' },
          { value: '3', label: 'Ultra' },
        ]}
        value={qualitySetting === 'auto' ? 'auto' : String(qualitySetting)}
        onChange={(v) => setQualitySetting(v === 'auto' ? 'auto' : (Number(v) as 0 | 1 | 2 | 3))}
      />
      <Note>
        Active tier: <strong>{QUALITY_LABELS[resolvedQuality]}</strong> (exact geodesic ray-tracing).
      </Note>
    </>
  );

  const wState = w.getState();
  const wh = w.wormhole;
  const diagnosticNode = (
    <DiagnosticView
      anomalyKind={anomalyKind}
      snapshot={diag}
      wormholeCoeffs={wh.coeffs}
      rp3Coeffs={w.rp3.coeffs}
      bagCoeffs={w.bag.coeffs}
      pillarConfig={w.pillar}
      ringConfig={w.ring}
      screwConfig={w.screw}
      scalePortalConfig={w.scalePortal}
      flatMirrorConfig={w.flatMirror}
      twinHoopsConfig={w.twinHoops}
      saddlePillarConfig={w.saddlePillar}
      quarterTurnConfig={w.quarterTurn}
      arboretumConfig={w.arboretum}
      mouthA={wh.config.mouthACenter}
      mouthB={wh.config.mouthBCenter}
      gluing={gluing}
      pavilionWalls={pavilionWalls}
      markers={wState.markers}
      trail={wState.trail}
      rayFan={rayFan}
      showRayFan={showRayFan}
      onToggleRayFan={setShowRayFan}
    />
  );

  const sections: SectionDef[] = [
    { id: 'chamber', title: 'Anomaly', arch: 'subject', node: chamberNode, estHeight: 370 },
    { id: 'view', title: 'Lighting', arch: 'view', node: viewNode, estHeight: 160 },
    { id: 'walk', title: 'Explore', arch: 'drive', node: walkNode, estHeight: 200 },
    { id: 'diagnostic', title: 'Diagnostic', arch: 'readout', node: diagnosticNode, estHeight: 560 },
    { id: 'quality', title: 'Detail', arch: 'quality', node: qualityNode, estHeight: 140 },
  ];

  const stageHint = anomalyKind === 'arboretum'
    ? 'Grand Portal Arboretum (56m) · 7 live surgeries & specimen plaques'
    : anomalyKind === 'twin-hoops'
      ? 'Step through Gold Hoop A (left) to wake up Silver Hoop B (right) into Sheet 3 · AB ≠ BA'
      : anomalyKind === 'saddle-pillar'
        ? 'Circle the marble column through 450° to enter the hidden extra wedge and its 5th Sanctuary Pavilion'
        : anomalyKind === 'quarter-turn'
          ? 'Step straight through the square bronze doorway to roll 90° onto the Cobalt East Wall'
          : anomalyKind === 'ring'
            ? 'Walk straight through the bronze hoop into Sheet 2, or around the outside'
            : anomalyKind === 'screw'
              ? 'Drop a marker (M), then walk a flat circle around the well to climb a story without stairs'
              : anomalyKind === 'scale-portal'
                ? 'Walk through the large doorway to shrink 2×, then walk back around to compare'
                : anomalyKind === 'flat-mirror'
                  ? 'Step through the freestanding bronze frame to mirror left/right with zero lensing'
                  : 'Drag to look · WASD / arrows walk · press M to drop a marker';

  const views: ViewDef[] = [
    {
      id: 'stage',
      title: 'Courtyard',
      defaultRect: { x: 0, y: 0, w: 1200, h: 760 },
      hint: stageHint,
      node: (
        <div
          ref={setMountEl}
          className="ls-stage"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <div className="ls-reticle" aria-hidden="true" />
          <div className={`ls-pad ${phone ? 'is-phone' : ''}`} aria-label="Movement pad">
            <span />
            <button type="button" aria-label="Forward" {...holdKey('fwd')}>▲</button>
            <span />
            <button type="button" aria-label="Strafe left" {...holdKey('left')}>◀</button>
            <span />
            <button type="button" aria-label="Strafe right" {...holdKey('right')}>▶</button>
            <span />
            <button type="button" aria-label="Back" {...holdKey('back')}>▼</button>
            <span />
          </div>
        </div>
      ),
    },
  ];

  const layouts: LayoutDef[] = [
    {
      id: 'explore',
      name: 'Explore',
      sub: 'Subjective first-person experience (Diagnostic hidden)',
      icon: 'move',
      open: { chamber: { x: 12, y: 12 } },
    },
    {
      id: 'diagnostic',
      name: 'Diagnostic',
      sub: 'Courtyard map, live bent light rays, and intrinsic geometry',
      icon: 'chart',
      open: {
        chamber: { x: 12, y: 12 },
        diagnostic: { x: 960, y: 12 },
      },
    },
  ];

  const actions: ActionDef[] = [
    { id: 'drop-marker', icon: 'pin', label: 'Drop marker', primary: true, sectionId: 'walk', onClick: handleDropMarker },
    { id: 'recenter', icon: 'move', label: 'Recenter', sectionId: 'walk', onClick: handleRecenter },
    { id: 'clear', icon: 'reset', label: 'Clear markers', sectionId: 'walk', onClick: handleClearMarkers },
  ];

  return (
    <div className="ls-root" style={rootStyle}>
      <Workspace
        appId="local-surgery"
        title="Local Surgery"
        sections={sections}
        views={views}
        immersive
        phoneActionsInDock
        layouts={layouts}
        defaultLayoutId={bootDiag === '1' ? 'diagnostic' : 'explore'}
        explainer={explainerText}
        actions={actions}
      />
    </div>
  );
}
