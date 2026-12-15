import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import Workspace from '../../chrome/workspace/Workspace';
import type { ActionDef, LayoutDef, SectionDef, ViewDef } from '../../chrome/workspace/types';
import { usePhone } from '../../chrome/usePhone';
import { Slider, Pills, Checkbox, Select, Note } from '../../components/ControlPanel';
import { usePersistentState } from '../../lib/usePersistentState';
import { poseParams, pNum, pStr } from '../../lib/debugPose';
import { LocalSurgeryWorld, EYE_HEIGHT, type DiagnosticSnapshot } from './math/worldEngine';
import {
  LENS_PRESETS,
  NAKED_R_OUT,
  ROOM_R_OUT,
  wormholeConfigForMode,
  type LensPresetId,
  type WormholeGluing,
} from './math/wormholeAnomaly';
import { traceCameraRayFan, type TracedFanRay } from './math/rayFan';
import { createSignAtlasTexture } from './textures';
import {
  GEODESIC_VS,
  GEODESIC_FS,
  SURGERY_LOOKS,
  createGeodesicUniforms,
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

function lensMmToTanHalfFov(mm: number, aspect: number): number {
  // 35mm full-frame vertical sensor height = 24mm; gently widen on portrait phones so doorways stay natural
  const portraitBoost = aspect < 0.85 ? 1.0 + (0.85 - aspect) * 0.52 : 1.0;
  return (12 / Math.max(16, Math.min(85, mm))) * portraitBoost;
}

export default function LocalSurgery() {
  const pk = (f: string) => `local-surgery:${f}`;
  const phone = usePhone();
  const bootRef = useRef(poseParams());
  const boot = bootRef.current;

  const bootGluing = pStr(boot, 'gluing', '');
  const bootLook = pStr(boot, 'look', '');
  const bootWalls = pStr(boot, 'walls', '');
  const bootMode = pStr(boot, 'mode', '');
  const bootPreset = pStr(boot, 'preset', '');
  const bootDiag = pStr(boot, 'diag', '');
  const bootRing = pStr(boot, 'ring', '');

  const [gluing, setGluing] = useState<WormholeGluing>(() =>
    bootGluing === 'orientable' ? 'orientable' : 'non-orientable');
  // Default to the floating Naked Sphere portal (cleanly above the paving); Stone Room is one click away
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
  const [showCritRing, setShowCritRing] = useState<boolean>(() => bootRing === '1');
  const [showRayFan, setShowRayFan] = useState<boolean>(true);
  const [lookId, setLookId] = useState<SurgeryLookId>(() =>
    bootLook === 'golden' || bootLook === 'twilight' || bootLook === 'afternoon' ? bootLook : 'afternoon');
  const [lensMm, setLensMm] = useState<number>(() => {
    const v = pNum(boot, 'lens', NaN);
    return Number.isFinite(v) ? Math.max(20, Math.min(65, v)) : 28;
  });
  const [grounded, setGrounded] = useState<boolean>(true);
  const [moveSpeed, setMoveSpeed] = usePersistentState(pk('speed'), 4.2);
  const [qualitySetting, setQualitySetting] = useState<QualitySetting>(() => {
    const q = pNum(boot, 'quality', NaN);
    if (q === 0 || q === 1 || q === 2 || q === 3) return q;
    return 'auto';
  });
  const [autoQuality, setAutoQuality] = useState<0 | 1 | 2 | 3>(() => (phone ? 1 : 2));
  const resolvedQuality: 0 | 1 | 2 | 3 = qualitySetting === 'auto' ? autoQuality : qualitySetting;

  // World engine (pure TS geodesic + Levi-Civita transport core)
  const defaultStartZ = pavilionWalls ? 12.2 : 8.6;
  const worldRef = useRef<LocalSurgeryWorld | null>(null);
  if (!worldRef.current) {
    const initCfg = wormholeConfigForMode({ pavilionWalls, waistRatio, lengthFactor, gluing });
    const w = new LocalSurgeryWorld(initCfg);
    const bx = pNum(boot, 'x', NaN);
    const bz = pNum(boot, 'z', NaN);
    const byaw = pNum(boot, 'yaw', 0);
    const bpitch = pNum(boot, 'pitch', 0);
    const bell = pNum(boot, 'ell', NaN);
    if (Number.isFinite(bell)) {
      w.setThroatPose(bell, byaw, bpitch);
    } else if (Number.isFinite(bx) || Number.isFinite(bz)) {
      w.recenter([Number.isFinite(bx) ? bx : 0, EYE_HEIGHT, Number.isFinite(bz) ? bz : defaultStartZ], byaw, bpitch);
    } else {
      w.recenter([0, EYE_HEIGHT, defaultStartZ], byaw, bpitch);
    }
    if (pStr(boot, 'marker', '') === '1') {
      w.dropMarker();
    }
    worldRef.current = w;
  }

  // Diagnostic React snapshot + live geodesic ray-bundle fan (throttled ~10 Hz)
  const [diag, setDiag] = useState<DiagnosticSnapshot>(() => worldRef.current!.diagnostic());
  const [rayFan, setRayFan] = useState<TracedFanRay[]>(() => {
    const w = worldRef.current!;
    const b = w.cameraBasis();
    return b.inThroat ? [] : traceCameraRayFan(w.wormhole, b.pos, b.extFwd, b.extRight, 13, 0.44);
  });
  const [, setDiagVersion] = useState(0);

  // Sync control state to refs read inside the WebGL rAF loop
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

  useEffect(() => { lookRef.current = lookId; }, [lookId]);
  useEffect(() => { lensRef.current = lensMm; }, [lensMm]);
  useEffect(() => { groundedRef.current = grounded; }, [grounded]);
  useEffect(() => { speedRef.current = moveSpeed; }, [moveSpeed]);
  useEffect(() => { showCritRingRef.current = showCritRing; }, [showCritRing]);
  useEffect(() => { qualityRef.current = resolvedQuality; }, [resolvedQuality]);
  useEffect(() => { qualitySettingRef.current = qualitySetting; }, [qualitySetting]);

  useEffect(() => {
    const w = worldRef.current;
    if (!w) return;
    w.updateWormhole(wormholeConfigForMode({ pavilionWalls, waistRatio, lengthFactor, gluing }));
    const b = w.cameraBasis();
    setDiag(w.diagnostic());
    setRayFan(b.inThroat ? [] : traceCameraRayFan(w.wormhole, b.pos, b.extFwd, b.extRight, 13, 0.44));
    setDiagVersion((v) => v + 1);
  }, [gluing, waistRatio, lengthFactor, pavilionWalls]);

  // Actions
  const handleDropMarker = useCallback(() => {
    const w = worldRef.current;
    if (!w) return;
    w.dropMarker();
    setDiag(w.diagnostic());
    setDiagVersion((v) => v + 1);
  }, []);

  const handleClearMarkers = useCallback(() => {
    const w = worldRef.current;
    if (!w) return;
    w.clearMarkers();
    w.clearTrail();
    setDiag(w.diagnostic());
    setDiagVersion((v) => v + 1);
  }, []);

  const handleRecenter = useCallback(() => {
    const w = worldRef.current;
    if (!w) return;
    w.recenter([0, EYE_HEIGHT, pavilionWalls ? 12.2 : 8.6], 0, 0);
    const b = w.cameraBasis();
    setDiag(w.diagnostic());
    setRayFan(b.inThroat ? [] : traceCameraRayFan(w.wormhole, b.pos, b.extFwd, b.extRight, 13, 0.44));
    setDiagVersion((v) => v + 1);
  }, [pavilionWalls]);

  // Keyboard controls (WASD / Arrows + E/Q fly + M drop marker)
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
      if (k) {
        e.preventDefault();
        keysRef.current[k] = true;
      }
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

  // WebGL2 full-screen geodesic ray-tracer mounted inside the immersive stage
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
    const mat = new THREE.ShaderMaterial({
      vertexShader: GEODESIC_VS,
      fragmentShader: GEODESIC_FS,
      uniforms,
      depthTest: false,
      depthWrite: false,
    });
    const quadGeo = new THREE.PlaneGeometry(2, 2);
    const quad = new THREE.Mesh(quadGeo, mat);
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
      }
    };
    syncSize();

    const ro = new ResizeObserver(() => syncSize());
    ro.observe(mountEl);

    let rafId = 0;
    let lastNow = performance.now();
    let diagAcc = 0;
    let slowFrames = 0;
    let fastFrames = 0;
    let elapsed = 0;

    const tick = (now: number) => {
      const rawDt = (now - lastNow) * 0.001;
      lastNow = now;
      const dt = Math.min(0.05, Math.max(0.001, rawDt));
      elapsed += dt;

      // Adaptive quality watchdog in Auto mode (protects phones without thrashing)
      if (qualitySettingRef.current === 'auto' && rawDt > 0.001 && rawDt < 0.5) {
        const ms = rawDt * 1000;
        if (ms > 44) {
          slowFrames++;
          fastFrames = 0;
          if (slowFrames >= 24 && qualityRef.current > 0) {
            const nextQ = (qualityRef.current - 1) as 0 | 1 | 2 | 3;
            qualityRef.current = nextQ;
            setAutoQuality(nextQ);
            slowFrames = 0;
          }
        } else if (ms < 18) {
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

      syncSize();

      const world = worldRef.current!;
      const k = keysRef.current;
      world.step({
        dt,
        fwd: (k.fwd ? 1 : 0) - (k.back ? 1 : 0),
        strafe: (k.right ? 1 : 0) - (k.left ? 1 : 0),
        rise: (k.up ? 1 : 0) - (k.down ? 1 : 0),
        speed: speedRef.current,
        grounded: groundedRef.current,
      });

      // Push exact camera chart + orthonormal basis into the geodesic ray-tracer
      const basis = world.cameraBasis();
      const wh = world.wormhole;
      const co = wh.coeffs;
      const cfg = wh.config;
      const gSign = wh.gluingSign;
      const look = SURGERY_LOOKS[lookRef.current];

      uniforms.uTime.value = elapsed;
      uniforms.uTanHalfFov.value = lensMmToTanHalfFov(lensRef.current, cssW / Math.max(1, cssH));
      uniforms.uQuality.value = qualityRef.current;

      uniforms.uInThroat.value = basis.inThroat ? 1 : 0;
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

      uniforms.uMouthA.value.set(cfg.mouthACenter[0], cfg.mouthACenter[1], cfg.mouthACenter[2]);
      uniforms.uMouthB.value.set(cfg.mouthBCenter[0], cfg.mouthBCenter[1], cfg.mouthBCenter[2]);
      uniforms.uROut.value = co.rOut;
      uniforms.uRMin.value = co.rMin;
      uniforms.uHalfL.value = co.halfLength;
      uniforms.uPolyABC.value.set(co.a, co.b, co.c);
      uniforms.uGluing.value.set(gSign[0], gSign[1], gSign[2]);
      uniforms.uPavilionWalls.value = cfg.pavilionWalls ? 1 : 0;
      uniforms.uAperture.value = cfg.corridorAperture;
      uniforms.uShowCritRing.value = showCritRingRef.current ? 1 : 0;

      uniforms.uSunDir.value.set(look.sunDir[0], look.sunDir[1], look.sunDir[2]).normalize();
      uniforms.uSunCol.value.set(look.sunCol[0], look.sunCol[1], look.sunCol[2]);
      uniforms.uSkyZenith.value.set(look.skyZenith[0], look.skyZenith[1], look.skyZenith[2]);
      uniforms.uSkyHorizon.value.set(look.skyHorizon[0], look.skyHorizon[1], look.skyHorizon[2]);
      uniforms.uAmbientCol.value.set(look.ambientCol[0], look.ambientCol[1], look.ambientCol[2]);
      uniforms.uSconceGain.value = look.sconceGain;
      uniforms.uExposure.value = look.exposure;

      const markers = world.getState().markers;
      uniforms.uMarkerCount.value = markers.length;
      for (let i = 0; i < markers.length && i < 8; i++) {
        const m = markers[i];
        uniforms.uMarkerPos.value[i].set(m.pos[0], m.pos[1], m.pos[2]);
        uniforms.uMarkerFwd.value[i].set(m.fwd[0], m.fwd[1], m.fwd[2]);
        uniforms.uMarkerRight.value[i].set(m.right[0], m.right[1], m.right[2]);
      }

      renderer.render(scene, camera);

      diagAcc += dt;
      if (diagAcc >= 0.1) {
        diagAcc = 0;
        setDiag(world.diagnostic());
        setRayFan(basis.inThroat ? [] : traceCameraRayFan(world.wormhole, basis.pos, basis.extFwd, basis.extRight, 13, 0.44));
      }

      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      quadGeo.dispose();
      mat.dispose();
      atlas.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mountEl) {
        mountEl.removeChild(renderer.domElement);
      }
    };
  }, [mountEl]);

  // Pointer-drag look handlers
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
    // Dragging right pans view right (intrinsic clockwise yaw = negative dYaw)
    worldRef.current?.look(-dx * 0.0045, -dy * 0.0042);
  }, []);

  const onPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current.id === e.pointerId) {
      dragRef.current.active = false;
    }
  }, []);

  // Touch/mouse D-pad helper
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
    onPointerCancel: () => {
      keysRef.current[key] = false;
    },
    onPointerLeave: () => {
      keysRef.current[key] = false;
    },
  });

  // Scene-matched chrome CSS custom properties (matching theme.css + SolidWorlds pattern)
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

  // ── Panels ─────────────────────────────────────────────────────────────
  const activeROut = pavilionWalls ? ROOM_R_OUT : NAKED_R_OUT;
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

  const chamberNode = (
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
      <Checkbox
        label="Photon sphere ring (b = rₘᵢₙ)"
        checked={showCritRing}
        onChange={setShowCritRing}
      />
      <Note>
        {showCritRing
          ? 'Inside the gold ring, light crosses through to the far side; outside it, grazing light loops around the waist back to your own side.'
          : `Window (86%) reads nearly flat; Lens (60%) balances through-view and halo; Pinch (18%) squeezes tight (${activeRMin.toFixed(2)} m waist).`}
      </Note>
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
        <strong>WASD / Arrows</strong> move, drag to look, <strong>M</strong> drops a chiral <strong>F</strong> marker on the courtyard paving. Walk around the outside, then through the chamber, and inspect your marker again.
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
        Active tier: <strong>{QUALITY_LABELS[resolvedQuality]}</strong> (geodesic RK4 ray-tracing).
      </Note>
    </>
  );

  const wState = worldRef.current!.getState();
  const wh = worldRef.current!.wormhole;
  const diagnosticNode = (
    <DiagnosticView
      snapshot={diag}
      coeffs={wh.coeffs}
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
    { id: 'chamber', title: 'Portal', arch: 'subject', node: chamberNode, estHeight: 330 },
    { id: 'view', title: 'Lighting', arch: 'view', node: viewNode, estHeight: 160 },
    { id: 'walk', title: 'Explore', arch: 'drive', node: walkNode, estHeight: 210 },
    { id: 'diagnostic', title: 'Diagnostic', arch: 'readout', node: diagnosticNode, estHeight: 560 },
    { id: 'quality', title: 'Detail', arch: 'quality', node: qualityNode, estHeight: 140 },
  ];

  const views: ViewDef[] = [
    {
      id: 'stage',
      title: 'Courtyard',
      defaultRect: { x: 0, y: 0, w: 1200, h: 760 },
      hint: 'Drag to look · WASD / arrows walk · press M to drop a marker · walk through the portal',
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
      sub: 'Courtyard map, throat profile r(ℓ), and frame determinant',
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
