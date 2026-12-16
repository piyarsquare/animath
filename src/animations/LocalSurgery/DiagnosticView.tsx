import React from 'react';
import {
  evalThroatRadius,
  meridionalCurvature,
  type ThroatProfileCoeffs,
} from './math/throatMetric';
import { evalBagRadius, type BagProfileCoeffs } from './math/bagAnomaly';
import type { PillarConfig } from './math/pillarAnomaly';
import type { RingConfig } from './math/ringAnomaly';
import type { ScrewConfig } from './math/screwAnomaly';
import type { FlatMirrorConfig, ScalePortalConfig } from './math/flatPortalAnomaly';
import type { TwinHoopsConfig } from './math/twinHoopsAnomaly';
import type { SaddlePillarConfig } from './math/saddlePillarAnomaly';
import type { QuarterTurnConfig } from './math/quarterTurnAnomaly';
import type { ArboretumConfig } from './math/arboretumAnomaly';
import {
  COURTYARD_HALF,
  PAVILION_BOUNDS,
  type AnomalyKind,
  type DiagnosticSnapshot,
} from './math/worldEngine';
import type { PlacedMarker, TrailPoint, Vec3 } from './math/types';
import type { WormholeGluing } from './math/wormholeAnomaly';
import type { TracedFanRay } from './math/rayFan';

export interface DiagnosticViewProps {
  anomalyKind: AnomalyKind;
  snapshot: DiagnosticSnapshot;
  wormholeCoeffs: ThroatProfileCoeffs;
  rp3Coeffs: ThroatProfileCoeffs;
  bagCoeffs: BagProfileCoeffs;
  pillarConfig: PillarConfig;
  ringConfig: RingConfig;
  screwConfig: ScrewConfig;
  scalePortalConfig: ScalePortalConfig;
  flatMirrorConfig: FlatMirrorConfig;
  twinHoopsConfig: TwinHoopsConfig;
  saddlePillarConfig: SaddlePillarConfig;
  quarterTurnConfig: QuarterTurnConfig;
  arboretumConfig: ArboretumConfig;
  mouthA: Vec3;
  mouthB: Vec3;
  gluing: WormholeGluing;
  pavilionWalls: boolean;
  markers: readonly PlacedMarker[];
  trail: readonly TrailPoint[];
  rayFan: readonly TracedFanRay[];
  showRayFan: boolean;
  onToggleRayFan: (on: boolean) => void;
}

const STORY_COLORS = ['#c4452b', '#2663c2', '#179972', '#c48b22'];
const WALL_LABELS = ['Floor (Terracotta)', 'East Wall (Cobalt)', 'Ceiling (Emerald)', 'West Wall (Gold)'];
const SHEET_COLORS = ['#4ca3e8', '#18a885', '#c83a48'];

function storyHex(story: number): string {
  return STORY_COLORS[((story % 4) + 4) % 4];
}

export default function DiagnosticView({
  anomalyKind,
  snapshot,
  wormholeCoeffs,
  rp3Coeffs,
  bagCoeffs,
  pillarConfig,
  ringConfig,
  screwConfig,
  scalePortalConfig,
  flatMirrorConfig,
  twinHoopsConfig,
  saddlePillarConfig,
  quarterTurnConfig,
  arboretumConfig,
  mouthA,
  mouthB,
  gluing,
  pavilionWalls,
  markers,
  trail,
  rayFan,
  showRayFan,
  onToggleRayFan,
}: DiagnosticViewProps) {
  const mapBound = anomalyKind === 'arboretum' ? arboretumConfig.parkHalf + 1.4 : COURTYARD_HALF + 1;
  const mapX = (x: number) => 110 + (x / mapBound) * 96;
  const mapZ = (z: number) => 110 + (z / mapBound) * 96;
  const mapR = (r: number) => (r / mapBound) * 96;

  const isCosmic = anomalyKind === 'pillar' && pillarConfig.mode === 'cosmic-string';
  const isBranch = anomalyKind === 'pillar' && pillarConfig.mode === 'branch';
  const isSaddle = anomalyKind === 'saddle-pillar';
  const isRadialCone = isCosmic || isSaddle;
  const hasSheets = isBranch || anomalyKind === 'ring' || anomalyKind === 'twin-hoops' || anomalyKind === 'arboretum';

  const trailColor = (pt: TrailPoint): string => {
    if (anomalyKind === 'wormhole' || anomalyKind === 'flat-mirror') {
      return pt.handedness > 0 ? '#4ca3e8' : '#e85a8f';
    }
    if (anomalyKind === 'rp3') return pt.inverted ? '#b56ae8' : '#4ca3e8';
    if (anomalyKind === 'bag') return pt.chartKind === 'throat' ? '#d8983e' : '#4ca3e8';
    if (anomalyKind === 'twin-hoops') return SHEET_COLORS[pt.sheet] ?? '#4ca3e8';
    if (anomalyKind === 'arboretum') {
      if (pt.handedness < 0) return '#e85a8f';
      if (pt.inverted) return '#b56ae8';
      if (pt.scale < 0.85 || pt.scale > 1.15) return '#e0861c';
      return SHEET_COLORS[pt.sheet] ?? '#4ca3e8';
    }
    if (hasSheets || isSaddle) return pt.sheet === 1 ? '#18a885' : '#4ca3e8';
    if (anomalyKind === 'screw') return storyHex(pt.story);
    if (anomalyKind === 'quarter-turn') return STORY_COLORS[pt.wallSide];
    if (anomalyKind === 'scale-portal') {
      return pt.scale < 0.85 ? '#e0861c' : pt.scale > 1.15 ? '#b56ae8' : '#4ca3e8';
    }
    return '#4ca3e8';
  };

  const trailSegments: { pts: string; color: string }[] = [];
  if (trail.length > 1) {
    let curCol = trailColor(trail[0]);
    let curPts = `${mapX(trail[0].pos[0]).toFixed(1)},${mapZ(trail[0].pos[2]).toFixed(1)}`;
    for (let i = 1; i < trail.length; i++) {
      const prev = trail[i - 1];
      const pt = trail[i];
      const col = trailColor(pt);
      const jump = Math.hypot(pt.pos[0] - prev.pos[0], pt.pos[2] - prev.pos[2]) > 2.8;
      const coord = `${mapX(pt.pos[0]).toFixed(1)},${mapZ(pt.pos[2]).toFixed(1)}`;
      if (jump) {
        trailSegments.push({ pts: curPts, color: curCol });
        curCol = col;
        curPts = coord;
      } else if (col !== curCol) {
        curPts += ` ${coord}`;
        trailSegments.push({ pts: curPts, color: curCol });
        curCol = col;
        curPts = coord;
      } else {
        curPts += ` ${coord}`;
      }
    }
    trailSegments.push({ pts: curPts, color: curCol });
  }

  let diagTitle: string;
  let badgeText: string;
  let badgeClass: string;
  if (anomalyKind === 'arboretum') {
    diagTitle = 'Grand Portal Arboretum (7 Specimens)';
    const tags: string[] = [];
    if (snapshot.sheet === 1) tags.push('S2');
    if (snapshot.sheet === 2) tags.push('S3');
    if (snapshot.handedness < 0) tags.push('MIR');
    if (snapshot.inverted) tags.push('INV');
    if (Math.abs(snapshot.walkerScale - 1.0) > 0.05) tags.push(`${snapshot.walkerScale.toFixed(2)}×`);
    if (snapshot.activeThroatKind !== 'none') tags.push(snapshot.activeThroatKind.toUpperCase());
    badgeText = tags.length > 0 ? tags.join(' + ') : 'FLAT S1 (det +1)';
    badgeClass = snapshot.handedness < 0 ? 'is-mirrored'
      : snapshot.inverted ? 'is-inverted'
      : snapshot.sheet === 2 ? 'is-sheet3'
      : snapshot.sheet === 1 ? 'is-sheet2'
      : Math.abs(snapshot.walkerScale - 1.0) > 0.05 ? 'is-bag'
      : 'is-original';
  } else if (anomalyKind === 'wormhole') {
    diagTitle = gluing === 'non-orientable' ? 'ℝ³ # (S² ×̃ S¹)' : 'ℝ³ # (S² × S¹)';
    const isMirrored = snapshot.handedness < 0;
    badgeText = isMirrored ? 'MIRRORED (det −1)' : 'ORIGINAL (det +1)';
    badgeClass = isMirrored ? 'is-mirrored' : 'is-original';
  } else if (anomalyKind === 'flat-mirror') {
    diagTitle = flatMirrorConfig.gluing === 'non-orientable' ? 'Thin-Shell Mirror Door' : 'Thin-Shell Flat Door';
    const isMirrored = snapshot.handedness < 0;
    badgeText = isMirrored ? 'MIRRORED (flat)' : 'ORIGINAL (flat)';
    badgeClass = isMirrored ? 'is-mirrored' : 'is-original';
  } else if (anomalyKind === 'rp3') {
    diagTitle = 'ℝ³ # ℝP³ (Antipodal)';
    badgeText = snapshot.inverted ? 'INVERTED 180° (det +1)' : 'UPRIGHT (det +1)';
    badgeClass = snapshot.inverted ? 'is-inverted' : 'is-original';
  } else if (anomalyKind === 'bag') {
    const vr = snapshot.volumeRatio ? Math.round(snapshot.volumeRatio) : 71;
    diagTitle = 'Wheeler Bag of Gold';
    badgeText = snapshot.chartKind === 'throat' ? `INSIDE DOME (${vr}× vol)` : `EXTERIOR (${vr}× inside)`;
    badgeClass = snapshot.chartKind === 'throat' ? 'is-bag' : 'is-original';
  } else if (anomalyKind === 'scale-portal') {
    diagTitle = `Similarity Surgery (${scalePortalConfig.scaleFactor.toFixed(1)}×)`;
    const sc = snapshot.walkerScale;
    badgeText = `SCALE ${sc >= 1 ? sc.toFixed(sc % 1 === 0 ? 0 : 2) : sc.toFixed(2)}×`;
    badgeClass = sc < 0.9 ? 'is-bag' : sc > 1.1 ? 'is-inverted' : 'is-original';
  } else if (anomalyKind === 'ring') {
    diagTitle = '2-Sheet Branched Ring';
    badgeText = snapshot.sheet === 1 ? 'SHEET 2 (Jade)' : 'SHEET 1 (Sunlit)';
    badgeClass = snapshot.sheet === 1 ? 'is-sheet2' : 'is-original';
  } else if (anomalyKind === 'twin-hoops') {
    diagTitle = 'Non-Abelian Twin Hoops (S₃)';
    badgeText = snapshot.sheet === 2 ? 'SHEET 3 (Crimson)' : snapshot.sheet === 1 ? 'SHEET 2 (Jade)' : 'SHEET 1 (Sunlit)';
    badgeClass = snapshot.sheet === 2 ? 'is-sheet3' : snapshot.sheet === 1 ? 'is-sheet2' : 'is-original';
  } else if (anomalyKind === 'screw') {
    diagTitle = `Screw Dislocation (H = ${screwConfig.burgersH.toFixed(1)}m)`;
    const st = snapshot.story;
    badgeText = st === 0 ? 'FLOOR 0 (Ground)' : `FLOOR ${st > 0 ? '+' : ''}${st} (${(st * screwConfig.burgersH).toFixed(1)}m)`;
    badgeClass = st > 0 ? 'is-sheet2' : st < 0 ? 'is-bag' : 'is-original';
  } else if (anomalyKind === 'quarter-turn') {
    diagTitle = 'Escher Relativity Courtyard (90° Roll)';
    const ws = snapshot.wallSide;
    badgeText = `DECK ${ws} · ${ws * 90}°`;
    badgeClass = ws === 0 ? 'is-original' : ws === 1 ? 'is-bag' : ws === 2 ? 'is-sheet2' : 'is-inverted';
  } else if (isSaddle) {
    diagTitle = `Hyperbolic Saddle (${360 + saddlePillarConfig.excessDeg}°)`;
    badgeText = snapshot.sheet === 1 ? 'HIDDEN WEDGE (+E)' : `MAIN 360° (+${saddlePillarConfig.excessDeg}°)`;
    badgeClass = snapshot.sheet === 1 ? 'is-sheet2' : 'is-original';
  } else if (isBranch) {
    diagTitle = '2-Sheet Branched Cover';
    badgeText = snapshot.sheet === 1 ? 'SHEET 2 (Jade)' : 'SHEET 1 (Sunlit)';
    badgeClass = snapshot.sheet === 1 ? 'is-sheet2' : 'is-original';
  } else {
    diagTitle = `Cosmic String (Δθ = ${pillarConfig.deficitDeg}°)`;
    const hDeg = Math.round(snapshot.holonomyDeg);
    badgeText = hDeg === 0 ? `CONE ${360 - pillarConfig.deficitDeg}°` : `HOLONOMY ${hDeg > 0 ? '+' : ''}${hDeg}°`;
    badgeClass = hDeg !== 0 ? 'is-bag' : 'is-original';
  }

  const defRad = (pillarConfig.deficitDeg * Math.PI) / 180;
  const thetaLim = Math.PI - 0.5 * defRad;
  const wedgeR = COURTYARD_HALF;
  const wedgePath = isCosmic
    ? `M ${mapX(0).toFixed(1)} ${mapZ(0).toFixed(1)} L ${mapX(Math.sin(thetaLim) * wedgeR).toFixed(1)} ${mapZ(Math.cos(thetaLim) * wedgeR).toFixed(1)} A ${mapR(wedgeR).toFixed(1)} ${mapR(wedgeR).toFixed(1)} 0 0 0 ${mapX(Math.sin(-thetaLim) * wedgeR).toFixed(1)} ${mapZ(Math.cos(-thetaLim) * wedgeR).toFixed(1)} Z`
    : '';

  const halfE = (saddlePillarConfig.excessDeg * Math.PI) / 360;
  const saddleWedgePath = isSaddle && snapshot.sheet === 1
    ? `M ${mapX(0).toFixed(1)} ${mapZ(0).toFixed(1)} L ${mapX(Math.sin(-halfE) * wedgeR).toFixed(1)} ${mapZ(Math.cos(-halfE) * wedgeR).toFixed(1)} A ${mapR(wedgeR).toFixed(1)} ${mapR(wedgeR).toFixed(1)} 0 0 0 ${mapX(Math.sin(halfE) * wedgeR).toFixed(1)} ${mapZ(Math.cos(halfE) * wedgeR).toFixed(1)} Z`
    : '';

  const throatCoeffs = anomalyKind === 'rp3' ? rp3Coeffs : wormholeCoeffs;
  const L = throatCoeffs.halfLength;
  const rOut = throatCoeffs.rOut;
  const rMin = throatCoeffs.rMin;

  const profW = 184;
  const profX0 = 18;
  const profMidY = 60;
  const profScaleY = 40 / Math.max(0.1, rOut);
  const profX = (ell: number) => profX0 + ((ell + L) / (2 * L)) * profW;

  const upperPts: string[] = [];
  const lowerPts: string[] = [];
  if (anomalyKind === 'wormhole' || anomalyKind === 'rp3') {
    for (let i = 0; i <= 48; i++) {
      const ell = -L + (2 * L * i) / 48;
      const { r } = evalThroatRadius(throatCoeffs, ell);
      const x = profX(ell);
      upperPts.push(`${x.toFixed(1)},${(profMidY - r * profScaleY).toFixed(1)}`);
      lowerPts.push(`${x.toFixed(1)},${(profMidY + r * profScaleY).toFixed(1)}`);
    }
  }
  const throatFill = `${upperPts.join(' ')} ${[...lowerPts].reverse().join(' ')}`;

  const bagScaleY = 42 / Math.max(1, bagCoeffs.bellyR);
  const bagX = (ell: number) => profX0 + (ell / bagCoeffs.lTotal) * profW;
  const bagUpper: string[] = [];
  const bagLower: string[] = [];
  if (anomalyKind === 'bag') {
    for (let i = 0; i <= 56; i++) {
      const ell = (bagCoeffs.lTotal * i) / 56;
      const { r } = evalBagRadius(bagCoeffs, ell);
      const x = bagX(ell);
      bagUpper.push(`${x.toFixed(1)},${(profMidY - r * bagScaleY).toFixed(1)}`);
      bagLower.push(`${x.toFixed(1)},${(profMidY + r * bagScaleY).toFixed(1)}`);
    }
  }
  const bagFill = `${bagUpper.join(' ')} ${[...bagLower].reverse().join(' ')}`;

  const walkerColor = anomalyKind === 'twin-hoops'
    ? (SHEET_COLORS[snapshot.sheet] ?? '#4ca3e8')
    : anomalyKind === 'quarter-turn'
      ? STORY_COLORS[snapshot.wallSide]
      : anomalyKind === 'screw'
        ? storyHex(snapshot.story)
        : anomalyKind === 'wormhole' || anomalyKind === 'flat-mirror'
          ? (snapshot.handedness < 0 ? '#e85a8f' : '#4ca3e8')
          : anomalyKind === 'rp3'
            ? (snapshot.inverted ? '#b56ae8' : '#4ca3e8')
            : anomalyKind === 'bag'
              ? (snapshot.chartKind === 'throat' ? '#d8983e' : '#4ca3e8')
              : (snapshot.sheet === 1 ? '#18a885' : '#4ca3e8');

  const kWaist = meridionalCurvature(throatCoeffs, 0);
  const scaleLam = scalePortalConfig.scaleFactor;

  return (
    <div className="ls-diag">
      <div className="ls-diag-header">
        <div>
          <div className="ls-diag-kicker">MATHEMATICAL STATE</div>
          <div className="ls-diag-title">{diagTitle}</div>
        </div>
        <div className={`ls-diag-badge ${badgeClass}`}>{badgeText}</div>
      </div>

      {/* 1. Top-down chart map + live ray fan */}
      <div className="ls-diag-block">
        <div className="ls-diag-row">
          <div className="ls-diag-label">
            {anomalyKind === 'quarter-turn' ? 'Atrium gallery (X–Z · North ↑)' : 'Exterior chart ℝ³ (top-down · North ↑)'}
          </div>
          <label className="ls-diag-toggle">
            <input type="checkbox" checked={showRayFan} onChange={(e) => onToggleRayFan(e.target.checked)} />
            <span>Light rays</span>
          </label>
        </div>
        <svg viewBox="0 0 220 220" className="ls-diag-svg" aria-label="Courtyard map">
          {isRadialCone ? (
            <circle cx={mapX(0)} cy={mapZ(0)} r={mapR(COURTYARD_HALF)} fill="rgba(128,128,128,0.08)" stroke="currentColor" strokeOpacity="0.28" />
          ) : anomalyKind === 'screw' ? (
            <g>
              <circle cx={mapX(0)} cy={mapZ(0)} r={mapR(screwConfig.outerRadius)} fill="rgba(128,128,128,0.10)" stroke="currentColor" strokeOpacity="0.34" />
              <circle cx={mapX(0)} cy={mapZ(0)} r={mapR(screwConfig.wellRadius)} fill="rgba(20,25,35,0.18)" stroke="#b68732" strokeWidth="1.2" />
            </g>
          ) : anomalyKind === 'quarter-turn' ? (
            <rect
              x={mapX(-quarterTurnConfig.atriumHalf)}
              y={mapZ(-quarterTurnConfig.atriumHalfZ)}
              width={mapR(quarterTurnConfig.atriumHalf * 2)}
              height={mapR(quarterTurnConfig.atriumHalfZ * 2)}
              rx="4"
              fill="rgba(128,128,128,0.10)"
              stroke="currentColor"
              strokeOpacity="0.34"
            />
          ) : anomalyKind === 'arboretum' ? (
            <g>
              <rect x="10" y="10" width="200" height="200" rx="6" fill={snapshot.sheet === 2 ? 'rgba(170,90,78,0.12)' : snapshot.sheet === 1 ? 'rgba(24,148,118,0.12)' : 'rgba(72,130,58,0.12)'} stroke="currentColor" strokeOpacity="0.26" />
              {/* Stone grand avenues & reflection pool */}
              <rect x={mapX(-2.3)} y={mapZ(-24.5)} width={mapR(4.6)} height={mapR(49.0)} fill="rgba(180,165,140,0.22)" />
              <rect x={mapX(-22.0)} y={mapZ(-2.5)} width={mapR(44.0)} height={mapR(3.8)} fill="rgba(180,165,140,0.22)" />
              <rect x={mapX(-2.15)} y={mapZ(-11.65)} width={mapR(4.3)} height={mapR(2.9)} fill="#2e67b2" fillOpacity="0.48" rx="1.5" />
            </g>
          ) : (
            <rect x="10" y="10" width="200" height="200" rx="6" fill="rgba(128,128,128,0.08)" stroke="currentColor" strokeOpacity="0.22" />
          )}

          {/* Cardinal labels */}
          <text x="110" y="21" textAnchor="middle" className="ls-svg-dim">
            {isSaddle
              ? (snapshot.sheet === 1 ? 'Chart 1 (Hidden +E)' : `N (Cut -> +${saddlePillarConfig.excessDeg}°)`)
              : hasSheets && snapshot.sheet === 2 ? 'N (Sheet 3)'
                : hasSheets && snapshot.sheet === 1 ? 'N (Sheet 2)'
                  : isCosmic ? 'N (Wedge)' : anomalyKind === 'screw' ? 'N (Shift ±H)' : 'N (HELLO)'}
          </text>
          <text x="110" y="205" textAnchor="middle" className="ls-svg-dim">S (Start)</text>
          <text x="16" y="113" textAnchor="start" className="ls-svg-dim">W</text>
          <text x="204" y="113" textAnchor="end" className="ls-svg-dim">E</text>

          {/* Cosmic-string excised wedge OR Saddle Chart 1 active hidden wedge */}
          {isCosmic && (
            <g>
              <path d={wedgePath} fill="rgba(224, 96, 56, 0.22)" stroke="#e06038" strokeWidth="1.2" strokeDasharray="3 2" />
              <text x="110" y="48" textAnchor="middle" className="ls-svg-dim" style={{ fill: '#e06038', opacity: 0.95 }}>−{pillarConfig.deficitDeg}° excised</text>
            </g>
          )}
          {isSaddle && snapshot.sheet === 1 && (
            <g>
              <path d={saddleWedgePath} fill="rgba(24, 168, 133, 0.18)" stroke="#18a885" strokeWidth="1.2" />
              <rect x={mapX(-1.8)} y={mapZ(7.9)} width={mapR(3.6)} height={mapR(3.2)} fill="#18a885" fillOpacity="0.72" rx="2" />
            </g>
          )}

          {/* Landmarks */}
          {anomalyKind === 'arboretum' ? (
            <>
              <rect x={mapX(-24.8)} y={mapZ(-3.8)} width={mapR(3.6)} height={mapR(3.6)} fill={snapshot.sheet === 2 ? '#2663c2' : snapshot.sheet === 1 ? '#18a885' : '#b8543c'} fillOpacity="0.65" rx="1.5" />
              <rect x={mapX(21.7)} y={mapZ(0.6)} width={mapR(2.6)} height={mapR(2.6)} fill={snapshot.sheet === 2 ? '#a82a36' : snapshot.sheet === 1 ? '#2e3545' : '#c49a3a'} fillOpacity="0.72" rx="1.5" />
              <rect x={mapX(-2.25)} y={mapZ(-24.65)} width={mapR(4.5)} height={mapR(0.8)} fill={snapshot.sheet === 2 ? '#a82a36' : snapshot.sheet === 1 ? '#18a885' : '#9e3c28'} fillOpacity="0.82" />
            </>
          ) : anomalyKind === 'screw' ? (
            <>
              <rect x={mapX(-17.0)} y={mapZ(-2.0)} width={mapR(3.2)} height={mapR(4.0)} fill="#b8543c" fillOpacity="0.65" rx="2" />
              <circle cx={mapX(14.8)} cy={mapZ(1.5)} r={mapR(0.8)} fill="#c49a3a" fillOpacity="0.8" />
            </>
          ) : anomalyKind === 'quarter-turn' ? (
            <>
              {/* Inner S/N + Outer N2/S2 Z-plane portals and Lateral E/W corner-turn portals */}
              <line x1={mapX(-1.56)} y1={mapZ(quarterTurnConfig.zSouth)} x2={mapX(1.56)} y2={mapZ(quarterTurnConfig.zSouth)} stroke="#d88534" strokeWidth="3" strokeLinecap="round" />
              <line x1={mapX(-1.56)} y1={mapZ(quarterTurnConfig.zNorth)} x2={mapX(1.56)} y2={mapZ(quarterTurnConfig.zNorth)} stroke="#4492da" strokeWidth="3" strokeLinecap="round" />
              <line x1={mapX(-1.56)} y1={mapZ(quarterTurnConfig.zOuterNorth)} x2={mapX(1.56)} y2={mapZ(quarterTurnConfig.zOuterNorth)} stroke="#d88534" strokeWidth="3" strokeLinecap="round" />
              <line x1={mapX(-1.56)} y1={mapZ(quarterTurnConfig.zOuterSouth)} x2={mapX(1.56)} y2={mapZ(quarterTurnConfig.zOuterSouth)} stroke="#4492da" strokeWidth="3" strokeLinecap="round" />
              <line x1={mapX(quarterTurnConfig.lateralU)} y1={mapZ(-1.56)} x2={mapX(quarterTurnConfig.lateralU)} y2={mapZ(1.56)} stroke="#d88534" strokeWidth="3" strokeLinecap="round" />
              <line x1={mapX(-quarterTurnConfig.lateralU)} y1={mapZ(-1.56)} x2={mapX(-quarterTurnConfig.lateralU)} y2={mapZ(1.56)} stroke="#4492da" strokeWidth="3" strokeLinecap="round" />
            </>
          ) : isSaddle && snapshot.sheet === 1 ? null : hasSheets && snapshot.sheet === 2 ? (
            <>
              <circle cx={mapX(-9.5)} cy={mapZ(-2.0)} r={mapR(1.6)} fill="#2663c2" fillOpacity="0.72" />
              <rect x={mapX(8.3)} y={mapZ(0.8)} width={mapR(2.4)} height={mapR(1.4)} fill="#a82a36" fillOpacity="0.78" rx="1.5" />
              <circle cx={mapX(-4.2)} cy={mapZ(-11.5)} r={mapR(1.2)} fill="#c49a3a" fillOpacity="0.85" />
              <rect x={mapX(0.4)} y={mapZ(-12.0)} width={mapR(3.6)} height={mapR(1.0)} fill="#a82a36" fillOpacity="0.85" rx="1" />
            </>
          ) : hasSheets && snapshot.sheet === 1 ? (
            <>
              <rect x={mapX(-11.1)} y={mapZ(-3.6)} width={mapR(3.2)} height={mapR(3.2)} fill="#18a885" fillOpacity="0.65" rx="2" />
              <rect x={mapX(8.35)} y={mapZ(0.85)} width={mapR(2.3)} height={mapR(1.3)} fill="#2e3545" fillOpacity="0.78" rx="1.5" />
              <rect x={mapX(-5.5)} y={mapZ(-12.8)} width={mapR(2.6)} height={mapR(2.6)} fill="#c85c3a" fillOpacity="0.62" rx="1.5" />
              <rect x={mapX(1.2)} y={mapZ(-12.0)} width={mapR(4.0)} height={mapR(1.0)} fill="#18a885" fillOpacity="0.75" rx="1" />
            </>
          ) : (
            <>
              <rect x={mapX(-11.1)} y={mapZ(-3.6)} width={mapR(3.2)} height={mapR(3.2)} fill="#b8543c" fillOpacity="0.55" rx="2" />
              <rect x={mapX(8.3)} y={mapZ(0.3)} width={mapR(2.4)} height={mapR(2.4)} fill="#c49a3a" fillOpacity="0.65" rx="2" />
              {!isCosmic && (
                <>
                  <rect x={mapX(-4.55)} y={mapZ(-12.25)} width={mapR(1.5)} height={mapR(1.5)} fill="#3b72c8" fillOpacity="0.7" rx="1" />
                  <rect x={mapX(0.1)} y={mapZ(-11.8)} width={mapR(3.6)} height={mapR(0.5)} fill="#9e3c28" fillOpacity="0.8" />
                </>
              )}
            </>
          )}

          {/* Pavilion footprint */}
          {anomalyKind === 'wormhole' && pavilionWalls && (
            <rect
              x={mapX(-PAVILION_BOUNDS.outerHalfX)}
              y={mapZ(-PAVILION_BOUNDS.outerHalfZ)}
              width={mapR(PAVILION_BOUNDS.outerHalfX * 2)}
              height={mapR(PAVILION_BOUNDS.outerHalfZ * 2)}
              fill="currentColor"
              fillOpacity="0.09"
              stroke="currentColor"
              strokeOpacity="0.35"
              strokeDasharray="3 2"
            />
          )}

          {/* Surgery geometry overlays */}
          {anomalyKind === 'arboretum' && (
            <g>
              {/* I. SW Branched Ring */}
              <line x1={mapX(arboretumConfig.ringCenter[0] - arboretumConfig.ringRadius)} y1={mapZ(arboretumConfig.ringCenter[2])} x2={mapX(arboretumConfig.ringCenter[0] + arboretumConfig.ringRadius)} y2={mapZ(arboretumConfig.ringCenter[2])} stroke="#18a885" strokeWidth="2.8" strokeLinecap="round" />
              <text x={mapX(arboretumConfig.ringCenter[0])} y={mapZ(arboretumConfig.ringCenter[2]) + 10} textAnchor="middle" className="ls-svg-dim">I</text>
              {/* II. SE Mirror Doorways A & B */}
              <line x1={mapX(arboretumConfig.doorCenterX - arboretumConfig.doorHalfW)} y1={mapZ(arboretumConfig.doorZA)} x2={mapX(arboretumConfig.doorCenterX + arboretumConfig.doorHalfW)} y2={mapZ(arboretumConfig.doorZA)} stroke="#e85a8f" strokeWidth="2.5" strokeLinecap="round" />
              <line x1={mapX(arboretumConfig.doorCenterX - arboretumConfig.doorHalfW)} y1={mapZ(arboretumConfig.doorZB)} x2={mapX(arboretumConfig.doorCenterX + arboretumConfig.doorHalfW)} y2={mapZ(arboretumConfig.doorZB)} stroke="#e85a8f" strokeWidth="2.5" strokeLinecap="round" />
              <text x={mapX(arboretumConfig.doorCenterX)} y={mapZ(arboretumConfig.doorZA) + 10} textAnchor="middle" className="ls-svg-dim">II</text>
              {/* III. West Scale-Shift Portal */}
              <line x1={mapX(arboretumConfig.scaleCenterX - arboretumConfig.scaleHalfWA)} y1={mapZ(arboretumConfig.scaleZA)} x2={mapX(arboretumConfig.scaleCenterX + arboretumConfig.scaleHalfWA)} y2={mapZ(arboretumConfig.scaleZA)} stroke="#d88534" strokeWidth="2.8" strokeLinecap="round" />
              <line x1={mapX(arboretumConfig.scaleCenterX - arboretumConfig.scaleHalfWA / arboretumConfig.scaleFactor)} y1={mapZ(arboretumConfig.scaleZB)} x2={mapX(arboretumConfig.scaleCenterX + arboretumConfig.scaleHalfWA / arboretumConfig.scaleFactor)} y2={mapZ(arboretumConfig.scaleZB)} stroke="#4492da" strokeWidth="2.2" strokeLinecap="round" />
              <text x={mapX(arboretumConfig.scaleCenterX)} y={mapZ(arboretumConfig.scaleZA) + 10} textAnchor="middle" className="ls-svg-dim">III</text>
              {/* IV. East Silver S_3 Twin Hoop */}
              <line x1={mapX(arboretumConfig.twinCenter[0] - arboretumConfig.twinRadius)} y1={mapZ(arboretumConfig.twinCenter[2])} x2={mapX(arboretumConfig.twinCenter[0] + arboretumConfig.twinRadius)} y2={mapZ(arboretumConfig.twinCenter[2])} stroke="#c83a48" strokeWidth="2.8" strokeLinecap="round" />
              <text x={mapX(arboretumConfig.twinCenter[0])} y={mapZ(arboretumConfig.twinCenter[2]) + 10} textAnchor="middle" className="ls-svg-dim">IV</text>
              {/* V. NW RP^3 Sphere */}
              <circle cx={mapX(arboretumConfig.rp3Center[0])} cy={mapZ(arboretumConfig.rp3Center[2])} r={mapR(arboretumConfig.sphereRadius)} fill="rgba(181,106,232,0.20)" stroke="#b56ae8" strokeWidth="1.4" />
              <text x={mapX(arboretumConfig.rp3Center[0])} y={mapZ(arboretumConfig.rp3Center[2]) + 3} textAnchor="middle" className="ls-svg-dim">V</text>
              {/* VI. NE Bag of Gold Sphere */}
              <circle cx={mapX(arboretumConfig.bagCenter[0])} cy={mapZ(arboretumConfig.bagCenter[2])} r={mapR(arboretumConfig.sphereRadius)} fill="rgba(216,152,62,0.22)" stroke="#d8983e" strokeWidth="1.4" />
              <text x={mapX(arboretumConfig.bagCenter[0])} y={mapZ(arboretumConfig.bagCenter[2]) + 3} textAnchor="middle" className="ls-svg-dim">VI</text>
              {/* VII. North Twin-Mouth Mirror Wormhole */}
              <line x1={mapX(arboretumConfig.wormholeA[0])} y1={mapZ(arboretumConfig.wormholeA[2])} x2={mapX(arboretumConfig.wormholeB[0])} y2={mapZ(arboretumConfig.wormholeB[2])} stroke="#2c6eb8" strokeOpacity="0.45" strokeWidth="1.1" strokeDasharray="2.5 2" />
              <circle cx={mapX(arboretumConfig.wormholeA[0])} cy={mapZ(arboretumConfig.wormholeA[2])} r={mapR(arboretumConfig.sphereRadius)} fill="rgba(44,110,184,0.20)" stroke="#2c6eb8" strokeWidth="1.4" />
              <circle cx={mapX(arboretumConfig.wormholeB[0])} cy={mapZ(arboretumConfig.wormholeB[2])} r={mapR(arboretumConfig.sphereRadius)} fill="rgba(44,110,184,0.20)" stroke="#2c6eb8" strokeWidth="1.4" />
              <text x={mapX(0)} y={mapZ(arboretumConfig.wormholeA[2]) - 7} textAnchor="middle" className="ls-svg-dim">VII</text>
            </g>
          )}

          {anomalyKind === 'wormhole' && (
            <>
              <circle cx={mapX(mouthA[0])} cy={mapZ(mouthA[2])} r={mapR(rOut)} fill="rgba(218, 134, 52, 0.14)" stroke="#d88534" strokeWidth="1.5" />
              <circle cx={mapX(mouthB[0])} cy={mapZ(mouthB[2])} r={mapR(rOut)} fill="rgba(68, 146, 218, 0.14)" stroke="#4492da" strokeWidth="1.5" />
              <circle cx={mapX(mouthA[0])} cy={mapZ(mouthA[2])} r={mapR(rMin)} fill="none" stroke="#d8a234" strokeOpacity="0.6" strokeWidth="0.9" strokeDasharray="2 2" />
              <circle cx={mapX(mouthB[0])} cy={mapZ(mouthB[2])} r={mapR(rMin)} fill="none" stroke="#d8a234" strokeOpacity="0.6" strokeWidth="0.9" strokeDasharray="2 2" />
              <text x={mapX(mouthA[0])} y={mapZ(mouthA[2]) + 3} textAnchor="middle" className="ls-svg-mouth">A</text>
              <text x={mapX(mouthB[0])} y={mapZ(mouthB[2]) + 3} textAnchor="middle" className="ls-svg-mouth">B</text>
            </>
          )}

          {anomalyKind === 'smooth-twist' && (
            <g>
              <rect
                x={mapX(-3.55)}
                y={mapZ(-3.4)}
                width={mapX(3.55) - mapX(-3.55)}
                height={mapZ(3.4) - mapZ(-3.4)}
                rx="6"
                fill="rgba(216, 152, 62, 0.14)"
                stroke="#d8983e"
                strokeWidth="1.4"
                strokeDasharray="3 2"
              />
              <rect
                x={mapX(-1.68)}
                y={mapZ(-3.4)}
                width={mapX(1.68) - mapX(-1.68)}
                height={mapZ(3.4) - mapZ(-3.4)}
                rx="4"
                fill="rgba(181, 106, 232, 0.16)"
                stroke="#b56ae8"
                strokeWidth="1.3"
              />
              <text x={mapX(0)} y={mapZ(0) + 3.5} textAnchor="middle" className="ls-svg-mouth">ω</text>
            </g>
          )}

          {anomalyKind === 'rp3' && (
            <>
              <circle cx={mapX(0)} cy={mapZ(0)} r={mapR(rp3Coeffs.rOut)} fill="rgba(181, 106, 232, 0.16)" stroke="#b56ae8" strokeWidth="1.6" />
              <circle cx={mapX(0)} cy={mapZ(0)} r={mapR(rp3Coeffs.rMin)} fill="none" stroke="#d8a234" strokeOpacity="0.7" strokeWidth="0.9" strokeDasharray="2 2" />
              <text x={mapX(0)} y={mapZ(0) + 3.5} textAnchor="middle" className="ls-svg-mouth">−Id</text>
            </>
          )}

          {anomalyKind === 'bag' && (
            <>
              <circle cx={mapX(0)} cy={mapZ(0)} r={mapR(bagCoeffs.bellyR)} fill="rgba(216, 152, 62, 0.07)" stroke="#d8983e" strokeOpacity="0.4" strokeWidth="0.9" strokeDasharray="3 2" />
              <circle cx={mapX(0)} cy={mapZ(0)} r={mapR(bagCoeffs.rOut)} fill="rgba(216, 152, 62, 0.18)" stroke="#d8983e" strokeWidth="1.6" />
              <circle cx={mapX(0)} cy={mapZ(0)} r={mapR(bagCoeffs.rNeck)} fill="none" stroke="#d8a234" strokeOpacity="0.7" strokeWidth="0.9" strokeDasharray="2 2" />
              <text x={mapX(0)} y={mapZ(0) + 3.5} textAnchor="middle" className="ls-svg-mouth">Bag</text>
            </>
          )}

          {anomalyKind === 'ring' && (
            <g>
              <line x1={mapX(-ringConfig.radius)} y1={mapZ(0)} x2={mapX(ringConfig.radius)} y2={mapZ(0)} stroke="#18a885" strokeWidth="3" strokeLinecap="round" />
              <circle cx={mapX(-ringConfig.radius)} cy={mapZ(0)} r="3.2" fill="#c69334" stroke="#3a2c1c" strokeWidth="1" />
              <circle cx={mapX(ringConfig.radius)} cy={mapZ(0)} r="3.2" fill="#c69334" stroke="#3a2c1c" strokeWidth="1" />
            </g>
          )}

          {anomalyKind === 'twin-hoops' && (
            <g>
              <line x1={mapX(twinHoopsConfig.centerA[0] - twinHoopsConfig.radius)} y1={mapZ(0)} x2={mapX(twinHoopsConfig.centerA[0] + twinHoopsConfig.radius)} y2={mapZ(0)} stroke="#d8983e" strokeWidth="3.2" strokeLinecap="round" />
              <line x1={mapX(twinHoopsConfig.centerB[0] - twinHoopsConfig.radius)} y1={mapZ(0)} x2={mapX(twinHoopsConfig.centerB[0] + twinHoopsConfig.radius)} y2={mapZ(0)} stroke="#8898aa" strokeWidth="3.2" strokeLinecap="round" />
              <text x={mapX(twinHoopsConfig.centerA[0])} y={mapZ(0) + 11} textAnchor="middle" className="ls-svg-dim">A(1↔2)</text>
              <text x={mapX(twinHoopsConfig.centerB[0])} y={mapZ(0) + 11} textAnchor="middle" className="ls-svg-dim">B(2↔3)</text>
            </g>
          )}

          {(anomalyKind === 'scale-portal' || anomalyKind === 'flat-mirror') && (() => {
            const zA = anomalyKind === 'scale-portal' ? scalePortalConfig.zA : flatMirrorConfig.zA;
            const zB = anomalyKind === 'scale-portal' ? scalePortalConfig.zB : flatMirrorConfig.zB;
            const wA = anomalyKind === 'scale-portal' ? scalePortalConfig.halfWA : flatMirrorConfig.halfW;
            const wB = anomalyKind === 'scale-portal' ? scalePortalConfig.halfWA / scaleLam : flatMirrorConfig.halfW;
            return (
              <g>
                <line x1={mapX(-wA)} y1={mapZ(zA)} x2={mapX(wA)} y2={mapZ(zA)} stroke="#d88534" strokeWidth="3.2" strokeLinecap="round" />
                <line x1={mapX(-wB)} y1={mapZ(zB)} x2={mapX(wB)} y2={mapZ(zB)} stroke="#4492da" strokeWidth="3.2" strokeLinecap="round" />
                <text x={mapX(wA) + 6} y={mapZ(zA) + 3} className="ls-svg-dim">A</text>
                <text x={mapX(wB) + 6} y={mapZ(zB) + 3} className="ls-svg-dim">B</text>
              </g>
            );
          })()}

          {(anomalyKind === 'pillar' || anomalyKind === 'screw' || isSaddle) && (
            <>
              {(isBranch || anomalyKind === 'screw' || (isSaddle && snapshot.sheet === 0)) && (
                <line
                  x1={mapX(0)}
                  y1={mapZ(-(anomalyKind === 'screw' ? screwConfig.coreRadius : pillarConfig.coreRadius))}
                  x2={mapX(0)}
                  y2={mapZ(-(anomalyKind === 'screw' ? screwConfig.outerRadius : COURTYARD_HALF))}
                  stroke="#18a885"
                  strokeWidth="1.5"
                  strokeDasharray="4 2.5"
                />
              )}
              <circle cx={mapX(0)} cy={mapZ(0)} r={Math.max(4, mapR(pillarConfig.coreRadius))} fill="#dfd4c0" stroke="#8c6930" strokeWidth="1.6" />
            </>
          )}

          {/* Live geodesic light-ray bundle */}
          {showRayFan && rayFan.map((ray, idx) => {
            const stroke = ray.outcome === 'transmitted' ? '#189e8c' : ray.outcome === 'deflected' ? '#e0861c' : 'currentColor';
            const op = ray.outcome === 'miss' ? 0.18 : 0.80;
            const sw = ray.outcome === 'miss' ? 0.8 : 1.35;
            return (
              <g key={idx}>
                {ray.exteriorSegments.map((seg, si) => (
                  <polyline
                    key={`e${si}`}
                    points={seg.map(([x, z]) => `${mapX(x).toFixed(1)},${mapZ(z).toFixed(1)}`).join(' ')}
                    fill="none"
                    stroke={stroke}
                    strokeOpacity={op}
                    strokeWidth={sw}
                    strokeDasharray={ray.outcome === 'miss' ? '2 2' : undefined}
                  />
                ))}
                {ray.interiorCurve.length > 1 && (
                  <polyline
                    points={ray.interiorCurve.map(([x, z]) => `${mapX(x).toFixed(1)},${mapZ(z).toFixed(1)}`).join(' ')}
                    fill="none"
                    stroke={stroke}
                    strokeOpacity={0.55}
                    strokeWidth={1.1}
                    strokeDasharray="2.5 2"
                  />
                )}
              </g>
            );
          })}

          {/* Trail */}
          {trailSegments.map((seg, i) => (
            <polyline key={i} points={seg.pts} fill="none" stroke={seg.color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          ))}

          {/* Placed markers */}
          {markers.map((m) => (
            <g
              key={m.id}
              transform={`translate(${mapX(m.pos[0]).toFixed(1)},${mapZ(m.pos[2]).toFixed(1)})`}
              opacity={hasSheets && m.sheet !== snapshot.sheet ? 0.32 : 1}
            >
              <circle
                r={Math.max(2.2, Math.min(5.2, 3.4 * Math.sqrt(m.scale)))}
                fill={m.sheet === 2 ? '#c83a48' : m.sheet === 1 ? '#18a885' : (m.handedness > 0 ? '#38c8df' : '#e6528f')}
                stroke="#1d1b1a"
                strokeWidth="1"
              />
            </g>
          ))}

          {/* Walker live position */}
          <circle cx={mapX(snapshot.pos[0])} cy={mapZ(snapshot.pos[2])} r="4.5" fill={walkerColor} stroke="#ffffff" strokeWidth="1.5" />
        </svg>
      </div>

      {/* 2. Second mathematical diagram */}
      <div className="ls-diag-block">
        {(anomalyKind === 'wormhole' || anomalyKind === 'rp3') && (
          <>
            <div className="ls-diag-label">
              {anomalyKind === 'rp3' ? 'Antipodal throat r(ℓ) · G = −Id (det +1)' : 'Throat profile r(ℓ) · ds² = dℓ² + r(ℓ)² dΩ²'}
            </div>
            <svg viewBox="0 0 220 120" className="ls-diag-svg is-profile" aria-label="Throat radial profile">
              <line x1={profX0} y1={profMidY} x2={profX0 + profW} y2={profMidY} stroke="currentColor" strokeOpacity="0.18" strokeDasharray="3 3" />
              <line x1={profX(0)} y1={14} x2={profX(0)} y2={106} stroke="#d8a234" strokeOpacity="0.65" strokeDasharray="2 2" />
              <polygon points={throatFill} fill={anomalyKind === 'rp3' ? 'rgba(181, 106, 232, 0.18)' : 'rgba(216, 152, 62, 0.18)'} />
              <polyline points={upperPts.join(' ')} fill="none" stroke={anomalyKind === 'rp3' ? '#b56ae8' : '#d8983e'} strokeWidth="2" />
              <polyline points={lowerPts.join(' ')} fill="none" stroke={anomalyKind === 'rp3' ? '#b56ae8' : '#d8983e'} strokeWidth="2" />
              <text x={profX(-L)} y={115} textAnchor="middle" className="ls-svg-dim">{anomalyKind === 'rp3' ? 'Entry (−L)' : 'A (−L)'}</text>
              <text x={profX(0)} y={115} textAnchor="middle" className="ls-svg-dim">waist 0</text>
              <text x={profX(L)} y={115} textAnchor="middle" className="ls-svg-dim">{anomalyKind === 'rp3' ? '−u (+L)' : 'B (+L)'}</text>
              {snapshot.ell !== null && (
                <g>
                  <line x1={profX(snapshot.ell)} y1={profMidY - (snapshot.localRadius ?? rMin) * profScaleY} x2={profX(snapshot.ell)} y2={profMidY + (snapshot.localRadius ?? rMin) * profScaleY} stroke="#e85a8f" strokeWidth="2" />
                  <circle cx={profX(snapshot.ell)} cy={profMidY} r="4.5" fill="#e85a8f" stroke="#ffffff" strokeWidth="1.5" />
                </g>
              )}
            </svg>
          </>
        )}

        {anomalyKind === 'bag' && (
          <>
            <div className="ls-diag-label">Bag of Gold r(ℓ) · ℓ ∈ [0, {bagCoeffs.lTotal.toFixed(1)} m] (belly {bagCoeffs.bellyR.toFixed(1)} m)</div>
            <svg viewBox="0 0 220 120" className="ls-diag-svg is-profile" aria-label="Bag of Gold profile">
              <line x1={profX0} y1={profMidY} x2={profX0 + profW} y2={profMidY} stroke="currentColor" strokeOpacity="0.18" strokeDasharray="3 3" />
              <line x1={bagX(bagCoeffs.ell1)} y1={14} x2={bagX(bagCoeffs.ell1)} y2={106} stroke="#d8983e" strokeOpacity="0.55" strokeDasharray="2 2" />
              <line x1={bagX(bagCoeffs.ell2)} y1={14} x2={bagX(bagCoeffs.ell2)} y2={106} stroke="#189e8c" strokeOpacity="0.6" strokeDasharray="2 2" />
              <polygon points={bagFill} fill="rgba(216, 152, 62, 0.22)" />
              <polyline points={bagUpper.join(' ')} fill="none" stroke="#d8983e" strokeWidth="2" />
              <polyline points={bagLower.join(' ')} fill="none" stroke="#d8983e" strokeWidth="2" />
              <text x={bagX(0) + 4} y={115} textAnchor="start" className="ls-svg-dim">Origin 0</text>
              <text x={bagX(bagCoeffs.ell1)} y={115} textAnchor="middle" className="ls-svg-dim">Belly</text>
              <text x={bagX(bagCoeffs.ell2)} y={115} textAnchor="middle" className="ls-svg-dim">Neck</text>
              <text x={bagX(bagCoeffs.lTotal) - 2} y={115} textAnchor="end" className="ls-svg-dim">R_out</text>
              {snapshot.ell !== null && (
                <g>
                  <line x1={bagX(snapshot.ell)} y1={profMidY - (snapshot.localRadius ?? bagCoeffs.rNeck) * bagScaleY} x2={bagX(snapshot.ell)} y2={profMidY + (snapshot.localRadius ?? bagCoeffs.rNeck) * bagScaleY} stroke="#e85a8f" strokeWidth="2" />
                  <circle cx={bagX(snapshot.ell)} cy={profMidY} r="4.5" fill="#e85a8f" stroke="#ffffff" strokeWidth="1.5" />
                </g>
              )}
            </svg>
          </>
        )}

        {anomalyKind === 'twin-hoops' && (
          <>
            <div className="ls-diag-label">S₃ Monodromy Graph · A = (1 2), B = (2 3) · AB ≠ BA</div>
            <svg viewBox="0 0 220 88" className="ls-diag-svg is-profile" aria-label="S3 monodromy">
              <line x1="56" y1="44" x2="100" y2="44" stroke="#d8983e" strokeWidth="2.4" />
              <line x1="120" y1="44" x2="164" y2="44" stroke="#8898aa" strokeWidth="2.4" />
              <text x="78" y="37" textAnchor="middle" className="ls-svg-dim">Gold A</text>
              <text x="142" y="37" textAnchor="middle" className="ls-svg-dim">Silver B</text>
              {[
                { idx: 0, cx: 38, lbl: 'S1', col: '#4ca3e8' },
                { idx: 1, cx: 110, lbl: 'S2', col: '#18a885' },
                { idx: 2, cx: 182, lbl: 'S3', col: '#c83a48' },
              ].map((s) => (
                <g key={s.idx}>
                  <circle cx={s.cx} cy="44" r="18" fill={snapshot.sheet === s.idx ? s.col : 'rgba(128,128,128,0.10)'} fillOpacity={snapshot.sheet === s.idx ? 0.28 : 1} stroke={s.col} strokeWidth={snapshot.sheet === s.idx ? 2.4 : 1.2} />
                  <text x={s.cx} y="48" textAnchor="middle" className="ls-svg-mouth">{s.lbl}</text>
                </g>
              ))}
              <text x="110" y="80" textAnchor="middle" className="ls-svg-dim">A·B(S1) = S3  ≠  B·A(S1) = S2</text>
            </svg>
          </>
        )}

        {isSaddle && (
          <>
            <div className="ls-diag-label">Hyperbolic excess angle: 360° + {saddlePillarConfig.excessDeg}° = {360 + saddlePillarConfig.excessDeg}°</div>
            <svg viewBox="0 0 220 90" className="ls-diag-svg is-profile" aria-label="Saddle excess angle">
              <circle cx="80" cy="44" r="28" fill={snapshot.sheet === 0 ? 'rgba(76,163,232,0.22)' : 'rgba(128,128,128,0.08)'} stroke="#4ca3e8" strokeWidth={snapshot.sheet === 0 ? 2.2 : 1.2} />
              <path d="M 152 44 L 130 22 A 30 30 0 0 1 174 22 Z" fill={snapshot.sheet === 1 ? 'rgba(24,168,133,0.34)' : 'rgba(24,168,133,0.12)'} stroke="#18a885" strokeWidth={snapshot.sheet === 1 ? 2.2 : 1.2} />
              <text x="80" y="47" textAnchor="middle" className="ls-svg-dim">360° Main</text>
              <text x="152" y="64" textAnchor="middle" className="ls-svg-dim">+{saddlePillarConfig.excessDeg}° Extra</text>
            </svg>
          </>
        )}

        {anomalyKind === 'quarter-turn' && (
          <>
            <div className="ls-diag-label">Atrium Cross-Section (X–Y) · ℤ/4 Roll Cycle</div>
            <svg viewBox="0 0 220 94" className="ls-diag-svg is-profile" aria-label="Quarter turn cross section">
              <rect x="76" y="12" width="68" height="68" fill="rgba(128,128,128,0.08)" stroke="currentColor" strokeOpacity="0.25" />
              <line x1="76" y1="80" x2="144" y2="80" stroke={STORY_COLORS[0]} strokeWidth={snapshot.wallSide === 0 ? 4.5 : 2} />
              <line x1="144" y1="12" x2="144" y2="80" stroke={STORY_COLORS[1]} strokeWidth={snapshot.wallSide === 1 ? 4.5 : 2} />
              <line x1="76" y1="12" x2="144" y2="12" stroke={STORY_COLORS[2]} strokeWidth={snapshot.wallSide === 2 ? 4.5 : 2} />
              <line x1="76" y1="12" x2="76" y2="80" stroke={STORY_COLORS[3]} strokeWidth={snapshot.wallSide === 3 ? 4.5 : 2} />
              <text x="110" y="50" textAnchor="middle" className="ls-svg-dim">R_z(+90°)</text>
              <text x="110" y="92" textAnchor="middle" className="ls-svg-dim">{WALL_LABELS[snapshot.wallSide]}</text>
            </svg>
          </>
        )}

        {(isBranch || anomalyKind === 'ring') && (
          <>
            <div className="ls-diag-label">
              {anomalyKind === 'ring' ? '2-Sheet cover branched over S¹ hoop (K = 0 off wire)' : 'Angular cover θ ∈ [0, 720°) · 2 sheets glued along North cut'}
            </div>
            <svg viewBox="0 0 220 90" className="ls-diag-svg is-profile" aria-label="2-sheet topology">
              <ellipse cx="70" cy="45" rx="36" ry="26" fill={snapshot.sheet === 0 ? 'rgba(76,163,232,0.22)' : 'rgba(128,128,128,0.08)'} stroke="#4ca3e8" strokeWidth={snapshot.sheet === 0 ? 2.2 : 1.2} />
              <ellipse cx="150" cy="45" rx="36" ry="26" fill={snapshot.sheet === 1 ? 'rgba(24,168,133,0.24)' : 'rgba(128,128,128,0.08)'} stroke="#18a885" strokeWidth={snapshot.sheet === 1 ? 2.2 : 1.2} />
              <text x="70" y="42" textAnchor="middle" className="ls-svg-mouth">Sheet 1</text>
              <text x="70" y="55" textAnchor="middle" className="ls-svg-dim">Sunlit</text>
              <text x="150" y="42" textAnchor="middle" className="ls-svg-mouth">Sheet 2</text>
              <text x="150" y="55" textAnchor="middle" className="ls-svg-dim">Jade</text>
            </svg>
          </>
        )}

        {isCosmic && (
          <>
            <div className="ls-diag-label">Flat cone angle: {360 - pillarConfig.deficitDeg}° (Δθ = {pillarConfig.deficitDeg}° excised)</div>
            <svg viewBox="0 0 220 90" className="ls-diag-svg is-profile" aria-label="Cosmic string cone">
              <circle cx="110" cy="46" r="32" fill="rgba(76,163,232,0.16)" stroke="#4ca3e8" strokeWidth="1.6" />
              <path
                d={`M 110 46 L ${(110 + Math.sin(thetaLim) * 32).toFixed(1)} ${(46 + Math.cos(thetaLim) * 32).toFixed(1)} A 32 32 0 0 0 ${(110 + Math.sin(-thetaLim) * 32).toFixed(1)} ${(46 + Math.cos(-thetaLim) * 32).toFixed(1)} Z`}
                fill="rgba(224, 96, 56, 0.34)"
                stroke="#e06038"
                strokeWidth="1.4"
              />
              <circle cx="110" cy="46" r="4" fill="#dfd4c0" stroke="#8c6930" strokeWidth="1.2" />
            </svg>
          </>
        )}

        {anomalyKind === 'screw' && (
          <>
            <div className="ls-diag-label">Helical floor stack · Burgers vector b = (0, +{screwConfig.burgersH.toFixed(1)} m, 0)</div>
            <svg viewBox="0 0 220 92" className="ls-diag-svg is-profile" aria-label="Screw dislocation levels">
              {[-1, 0, 1, 2].map((lvl, idx) => {
                const y = 74 - idx * 20;
                const active = snapshot.story === lvl;
                return (
                  <g key={lvl}>
                    <line x1="28" y1={y} x2="178" y2={y - 7} stroke={storyHex(lvl)} strokeWidth={active ? 3.2 : 1.5} strokeOpacity={active ? 1 : 0.45} />
                    <text x="192" y={y - 3} textAnchor="middle" className="ls-svg-dim" style={{ opacity: active ? 1 : 0.55 }}>{lvl > 0 ? `+${lvl}` : `${lvl}`}</text>
                    {active && <circle cx="104" cy={y - 3.5} r="4.5" fill={storyHex(lvl)} stroke="#ffffff" strokeWidth="1.4" />}
                  </g>
                );
              })}
              <line x1="104" y1="8" x2="104" y2="84" stroke="#b68732" strokeWidth="2.5" strokeOpacity="0.65" />
            </svg>
          </>
        )}

        {(anomalyKind === 'scale-portal' || anomalyKind === 'flat-mirror') && (
          <>
            <div className="ls-diag-label">
              {anomalyKind === 'scale-portal' ? `Similarity gluing Sim(3) · Portal A = ${scaleLam.toFixed(1)}× Portal B` : 'Visser thin-shell doorway · zero curvature inside frame'}
            </div>
            <svg viewBox="0 0 220 92" className="ls-diag-svg is-profile" aria-label="Flat doorway schematic">
              <rect x="34" y="16" width="46" height="58" fill="rgba(216,133,52,0.16)" stroke="#d88534" strokeWidth="2.2" rx="2" />
              <text x="57" y="48" textAnchor="middle" className="ls-svg-mouth">A</text>
              {(() => {
                const s = anomalyKind === 'scale-portal' ? 1 / scaleLam : 1;
                const w = 46 * s;
                const h = 58 * s;
                return (
                  <g>
                    <rect x={164 - w / 2} y={74 - h} width={w} height={h} fill="rgba(68,146,218,0.16)" stroke="#4492da" strokeWidth="2.2" rx="2" />
                    <text x="164" y={74 - h / 2 + 3} textAnchor="middle" className="ls-svg-mouth">B</text>
                  </g>
                );
              })()}
              <line x1="88" y1="45" x2="132" y2="45" stroke="currentColor" strokeOpacity="0.55" strokeWidth="1.4" strokeDasharray="3 2" />
              <text x="110" y="38" textAnchor="middle" className="ls-svg-dim">
                {anomalyKind === 'scale-portal' ? `÷${scaleLam.toFixed(1)} / ×${scaleLam.toFixed(1)}` : (flatMirrorConfig.gluing === 'non-orientable' ? 'x → −x' : 'x → +x')}
              </text>
            </svg>
          </>
        )}
      </div>

      {/* 3. Quantitative readouts */}
      <div className="ls-diag-stats">
        {anomalyKind === 'arboretum' ? (
          <>
            <div className="ls-stat">
              <span className="ls-stat-k">Sheet · Handedness</span>
              <span className="ls-stat-v">S{snapshot.sheet + 1}/3 · det {snapshot.handedness > 0 ? '+1' : '−1'}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Orientation · Scale</span>
              <span className="ls-stat-v">{snapshot.inverted ? '180° Inv' : 'Upright'} · {snapshot.walkerScale.toFixed(2)}×</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Active chart</span>
              <span className="ls-stat-v">{snapshot.activeThroatKind === 'none' ? '56m ℝ³ Park' : `Inside ${snapshot.activeThroatKind.toUpperCase()}`}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Specimens live</span>
              <span className="ls-stat-v">7 (I–VII + Plaques)</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Crossings</span>
              <span className="ls-stat-v">{snapshot.crossings}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Markers</span>
              <span className="ls-stat-v">{snapshot.markerCount}</span>
            </div>
          </>
        ) : anomalyKind === 'twin-hoops' ? (
          <>
            <div className="ls-stat">
              <span className="ls-stat-k">Active sheet</span>
              <span className="ls-stat-v">Sheet {snapshot.sheet + 1} of 3</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Gold A · Silver B</span>
              <span className="ls-stat-v">
                {snapshot.sheet === 0 ? 'A→S2 · B transparent' : snapshot.sheet === 1 ? 'A→S1 · B→S3' : 'A transparent · B→S2'}
              </span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Group</span>
              <span className="ls-stat-v">S₃ (non-abelian)</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Crossings · Markers</span>
              <span className="ls-stat-v">{snapshot.crossings} · {snapshot.markerCount}</span>
            </div>
          </>
        ) : anomalyKind === 'quarter-turn' ? (
          <>
            <div className="ls-stat">
              <span className="ls-stat-k">Active wall</span>
              <span className="ls-stat-v">{WALL_LABELS[snapshot.wallSide]}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Roll angle</span>
              <span className="ls-stat-v">{snapshot.wallSide * 90}° (det +1, order 4)</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Crossings</span>
              <span className="ls-stat-v">{snapshot.crossings}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Wall markers</span>
              <span className="ls-stat-v">{snapshot.markerCount}</span>
            </div>
          </>
        ) : isSaddle ? (
          <>
            <div className="ls-stat">
              <span className="ls-stat-k">Total angle</span>
              <span className="ls-stat-v">{360 + saddlePillarConfig.excessDeg}° (K &lt; 0 cone)</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Active chart</span>
              <span className="ls-stat-v">{snapshot.sheet === 1 ? 'Chart 1 (Hidden Wedge)' : 'Chart 0 (Main 360°)'}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Crossings</span>
              <span className="ls-stat-v">{snapshot.crossings}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Markers</span>
              <span className="ls-stat-v">{snapshot.markerCount}</span>
            </div>
          </>
        ) : anomalyKind === 'bag' ? (
          <>
            <div className="ls-stat">
              <span className="ls-stat-k">Chart</span>
              <span className="ls-stat-v">{snapshot.chartKind === 'throat' ? `Inside (ℓ = ${snapshot.ell!.toFixed(2)} m)` : 'Exterior ℝ³ (K = 0)'}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Volume inside / out</span>
              <span className="ls-stat-v">{snapshot.volumeRatio ? `${snapshot.volumeRatio.toFixed(1)}×` : '—'}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Belly circumference</span>
              <span className="ls-stat-v">{snapshot.maxCircumference.toFixed(1)} m</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Interior diameter</span>
              <span className="ls-stat-v">{snapshot.properLength.toFixed(1)} m</span>
            </div>
          </>
        ) : anomalyKind === 'screw' ? (
          <>
            <div className="ls-stat">
              <span className="ls-stat-k">Current floor</span>
              <span className="ls-stat-v">Story {snapshot.story > 0 ? `+${snapshot.story}` : snapshot.story}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Elevation y</span>
              <span className="ls-stat-v">{snapshot.pos[1].toFixed(2)} m</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Cut crossings</span>
              <span className="ls-stat-v">{snapshot.crossings}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Dropped markers</span>
              <span className="ls-stat-v">{snapshot.markerCount}</span>
            </div>
          </>
        ) : anomalyKind === 'scale-portal' ? (
          <>
            <div className="ls-stat">
              <span className="ls-stat-k">Walker scale</span>
              <span className="ls-stat-v">{snapshot.walkerScale.toFixed(3)}×</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Eye height</span>
              <span className="ls-stat-v">{(1.56 * snapshot.walkerScale).toFixed(2)} m</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Crossings</span>
              <span className="ls-stat-v">{snapshot.crossings}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Scaled markers</span>
              <span className="ls-stat-v">{snapshot.markerCount}</span>
            </div>
          </>
        ) : anomalyKind === 'flat-mirror' ? (
          <>
            <div className="ls-stat">
              <span className="ls-stat-k">Handedness det</span>
              <span className="ls-stat-v">{snapshot.handedness > 0 ? '+1 (original)' : '−1 (mirrored)'}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Gluing map</span>
              <span className="ls-stat-v">{flatMirrorConfig.gluing === 'non-orientable' ? 'x → −x (mirror)' : 'x → +x (orient.)'}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Crossings</span>
              <span className="ls-stat-v">{snapshot.crossings}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Markers</span>
              <span className="ls-stat-v">{snapshot.markerCount}</span>
            </div>
          </>
        ) : anomalyKind === 'pillar' || anomalyKind === 'ring' ? (
          <>
            <div className="ls-stat">
              <span className="ls-stat-k">{hasSheets ? 'Active sheet' : 'Cone angle'}</span>
              <span className="ls-stat-v">{hasSheets ? `Sheet ${snapshot.sheet + 1} of 2` : `${360 - pillarConfig.deficitDeg}°`}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">{hasSheets ? 'Crossings' : 'Holonomy'}</span>
              <span className="ls-stat-v">{hasSheets ? `${snapshot.crossings}` : `${Math.round(snapshot.holonomyDeg)}°`}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Position (x, z)</span>
              <span className="ls-stat-v">{snapshot.pos[0].toFixed(1)}, {snapshot.pos[2].toFixed(1)} m</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Markers (sheet)</span>
              <span className="ls-stat-v">{markers.filter((m) => m.sheet === snapshot.sheet).length} / {snapshot.markerCount}</span>
            </div>
          </>
        ) : (
          <>
            <div className="ls-stat">
              <span className="ls-stat-k">Chart</span>
              <span className="ls-stat-v">{snapshot.chartKind === 'throat' ? `Throat (ℓ = ${snapshot.ell!.toFixed(2)} m)` : 'Exterior ℝ³ (K = 0)'}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Waist / Mouth</span>
              <span className="ls-stat-v">{((rMin / rOut) * 100).toFixed(0)}%</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Waist K_merid</span>
              <span className="ls-stat-v">{kWaist.toFixed(2)} m⁻²</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Crossings · Markers</span>
              <span className="ls-stat-v">{snapshot.crossings} · {snapshot.markerCount}</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
