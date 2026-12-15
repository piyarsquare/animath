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

function storyHex(story: number): string {
  const idx = ((story % 4) + 4) % 4;
  return STORY_COLORS[idx];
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
  const mapX = (x: number) => 110 + (x / (COURTYARD_HALF + 1)) * 96;
  const mapZ = (z: number) => 110 + (z / (COURTYARD_HALF + 1)) * 96;
  const mapR = (r: number) => (r / (COURTYARD_HALF + 1)) * 96;

  const isCosmic = anomalyKind === 'pillar' && pillarConfig.mode === 'cosmic-string';
  const isBranch = anomalyKind === 'pillar' && pillarConfig.mode === 'branch';
  const hasSheets = isBranch || anomalyKind === 'ring';

  const trailColor = (pt: TrailPoint): string => {
    if (anomalyKind === 'wormhole' || anomalyKind === 'flat-mirror') {
      return pt.handedness > 0 ? '#4ca3e8' : '#e85a8f';
    }
    if (anomalyKind === 'rp3') return pt.inverted ? '#b56ae8' : '#4ca3e8';
    if (anomalyKind === 'bag') return pt.chartKind === 'throat' ? '#d8983e' : '#4ca3e8';
    if (hasSheets) return pt.sheet === 1 ? '#18a885' : '#4ca3e8';
    if (anomalyKind === 'screw') return storyHex(pt.story);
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
  if (anomalyKind === 'wormhole') {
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
  } else if (anomalyKind === 'screw') {
    diagTitle = `Screw Dislocation (H = ${screwConfig.burgersH.toFixed(1)}m)`;
    const st = snapshot.story;
    badgeText = st === 0 ? 'FLOOR 0 (Ground)' : `FLOOR ${st > 0 ? '+' : ''}${st} (${(st * screwConfig.burgersH).toFixed(1)}m)`;
    badgeClass = st > 0 ? 'is-sheet2' : st < 0 ? 'is-bag' : 'is-original';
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

  // Cosmic-string excised wedge polygon
  const defRad = (pillarConfig.deficitDeg * Math.PI) / 180;
  const thetaLim = Math.PI - 0.5 * defRad;
  const wedgeR = COURTYARD_HALF;
  const wedgePath = isCosmic
    ? `M ${mapX(0).toFixed(1)} ${mapZ(0).toFixed(1)} L ${mapX(Math.sin(thetaLim) * wedgeR).toFixed(1)} ${mapZ(Math.cos(thetaLim) * wedgeR).toFixed(1)} A ${mapR(wedgeR).toFixed(1)} ${mapR(wedgeR).toFixed(1)} 0 0 0 ${mapX(Math.sin(-thetaLim) * wedgeR).toFixed(1)} ${mapZ(Math.cos(-thetaLim) * wedgeR).toFixed(1)} Z`
    : '';

  // Throat profile for Wormhole / RP^3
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

  // Bag bulb profile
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

  const walkerColor = anomalyKind === 'wormhole' || anomalyKind === 'flat-mirror'
    ? (snapshot.handedness < 0 ? '#e85a8f' : '#4ca3e8')
    : anomalyKind === 'rp3'
      ? (snapshot.inverted ? '#b56ae8' : '#4ca3e8')
      : anomalyKind === 'bag'
        ? (snapshot.chartKind === 'throat' ? '#d8983e' : '#4ca3e8')
        : hasSheets
          ? (snapshot.sheet === 1 ? '#18a885' : '#4ca3e8')
          : anomalyKind === 'screw'
            ? storyHex(snapshot.story)
            : anomalyKind === 'scale-portal'
              ? (snapshot.walkerScale < 0.9 ? '#e0861c' : snapshot.walkerScale > 1.1 ? '#b56ae8' : '#4ca3e8')
              : '#4ca3e8';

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

      {/* 1. Top-down exterior chart map + live bent light-ray bundle */}
      <div className="ls-diag-block">
        <div className="ls-diag-row">
          <div className="ls-diag-label">Exterior chart ℝ³ (top-down · North ↑)</div>
          <label className="ls-diag-toggle">
            <input
              type="checkbox"
              checked={showRayFan}
              onChange={(e) => onToggleRayFan(e.target.checked)}
            />
            <span>Light rays</span>
          </label>
        </div>
        <svg viewBox="0 0 220 220" className="ls-diag-svg" aria-label="Courtyard map">
          {isCosmic ? (
            <circle cx={mapX(0)} cy={mapZ(0)} r={mapR(COURTYARD_HALF)} fill="rgba(128,128,128,0.08)" stroke="currentColor" strokeOpacity="0.28" />
          ) : anomalyKind === 'screw' ? (
            <g>
              <circle cx={mapX(0)} cy={mapZ(0)} r={mapR(screwConfig.outerRadius)} fill="rgba(128,128,128,0.10)" stroke="currentColor" strokeOpacity="0.34" />
              <circle cx={mapX(0)} cy={mapZ(0)} r={mapR(screwConfig.wellRadius)} fill="rgba(20,25,35,0.18)" stroke="#b68732" strokeWidth="1.2" />
            </g>
          ) : (
            <rect x="10" y="10" width="200" height="200" rx="6" fill="rgba(128,128,128,0.08)" stroke="currentColor" strokeOpacity="0.22" />
          )}

          {/* Cardinal labels */}
          <text x="110" y="21" textAnchor="middle" className="ls-svg-dim">
            {hasSheets && snapshot.sheet === 1 ? 'N (Sheet 2)' : isCosmic ? 'N (Wedge)' : anomalyKind === 'screw' ? 'N (Shift ±H)' : 'N (HELLO)'}
          </text>
          <text x="110" y="205" textAnchor="middle" className="ls-svg-dim">S (Start)</text>
          <text x="16" y="113" textAnchor="start" className="ls-svg-dim">W</text>
          <text x="204" y="113" textAnchor="end" className="ls-svg-dim">E</text>

          {/* Cosmic-string excised wedge */}
          {isCosmic && (
            <g>
              <path d={wedgePath} fill="rgba(224, 96, 56, 0.22)" stroke="#e06038" strokeWidth="1.2" strokeDasharray="3 2" />
              <text x="110" y="48" textAnchor="middle" className="ls-svg-dim" style={{ fill: '#e06038', opacity: 0.95 }}>
                −{pillarConfig.deficitDeg}° excised
              </text>
            </g>
          )}

          {/* Landmarks */}
          {anomalyKind === 'screw' ? (
            <>
              <rect x={mapX(-17.0)} y={mapZ(-2.0)} width={mapR(3.2)} height={mapR(4.0)} fill="#b8543c" fillOpacity="0.65" rx="2" />
              <circle cx={mapX(14.8)} cy={mapZ(1.5)} r={mapR(0.8)} fill="#c49a3a" fillOpacity="0.8" />
            </>
          ) : !(hasSheets && snapshot.sheet === 1) ? (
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
          ) : (
            <>
              <rect x={mapX(-11.1)} y={mapZ(-3.6)} width={mapR(3.2)} height={mapR(3.2)} fill="#18a885" fillOpacity="0.65" rx="2" />
              <rect x={mapX(8.35)} y={mapZ(0.85)} width={mapR(2.3)} height={mapR(1.3)} fill="#2e3545" fillOpacity="0.78" rx="1.5" />
              <rect x={mapX(-5.5)} y={mapZ(-12.8)} width={mapR(2.6)} height={mapR(2.6)} fill="#c85c3a" fillOpacity="0.62" rx="1.5" />
              <rect x={mapX(1.2)} y={mapZ(-12.0)} width={mapR(4.0)} height={mapR(1.0)} fill="#18a885" fillOpacity="0.75" rx="1" />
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
              <line
                x1={mapX(-ringConfig.radius)}
                y1={mapZ(0)}
                x2={mapX(ringConfig.radius)}
                y2={mapZ(0)}
                stroke="#18a885"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <circle cx={mapX(-ringConfig.radius)} cy={mapZ(0)} r="3.2" fill="#c69334" stroke="#3a2c1c" strokeWidth="1" />
              <circle cx={mapX(ringConfig.radius)} cy={mapZ(0)} r="3.2" fill="#c69334" stroke="#3a2c1c" strokeWidth="1" />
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

          {(anomalyKind === 'pillar' || anomalyKind === 'screw') && (
            <>
              {(isBranch || anomalyKind === 'screw') && (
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
              <circle
                cx={mapX(0)}
                cy={mapZ(0)}
                r={Math.max(4, mapR(pillarConfig.coreRadius))}
                fill="#dfd4c0"
                stroke="#8c6930"
                strokeWidth="1.6"
              />
            </>
          )}

          {/* Live geodesic light-ray bundle */}
          {showRayFan && rayFan.map((ray, idx) => {
            const stroke = ray.outcome === 'transmitted'
              ? '#189e8c'
              : ray.outcome === 'deflected'
                ? '#e0861c'
                : 'currentColor';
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
            <polyline
              key={i}
              points={seg.pts}
              fill="none"
              stroke={seg.color}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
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
                fill={m.sheet === 1 ? '#18a885' : (m.handedness > 0 ? '#38c8df' : '#e6528f')}
                stroke="#1d1b1a"
                strokeWidth="1"
              />
            </g>
          ))}

          {/* Walker live position */}
          <circle
            cx={mapX(snapshot.pos[0])}
            cy={mapZ(snapshot.pos[2])}
            r="4.5"
            fill={walkerColor}
            stroke="#ffffff"
            strokeWidth="1.5"
          />
        </svg>
        {showRayFan && (
          <div className="ls-diag-legend">
            {anomalyKind === 'ring' || isBranch ? (
              <>
                <span><i style={{ background: '#189e8c' }} />Crosses onto Sheet 2</span>
                <span><i style={{ background: '#888888' }} />Stays on current sheet</span>
              </>
            ) : anomalyKind === 'screw' ? (
              <>
                <span><i style={{ background: '#189e8c' }} />Shifts story (±H)</span>
                <span><i style={{ background: '#888888' }} />Same story</span>
              </>
            ) : anomalyKind === 'scale-portal' || anomalyKind === 'flat-mirror' ? (
              <>
                <span><i style={{ background: '#189e8c' }} />Through flat doorway</span>
                <span><i style={{ background: '#888888' }} />Direct exterior ray</span>
              </>
            ) : isCosmic ? (
              <>
                <span><i style={{ background: '#e0861c' }} />Jumps wedge (±{pillarConfig.deficitDeg}°)</span>
                <span><i style={{ background: '#888888' }} />Direct flat ray</span>
              </>
            ) : anomalyKind === 'bag' ? (
              <>
                <span><i style={{ background: '#189e8c' }} />Enters dome (b &lt; rₙₑcₖ)</span>
                <span><i style={{ background: '#e0861c' }} />Collar lens (b &gt; rₙₑcₖ)</span>
              </>
            ) : (
              <>
                <span><i style={{ background: '#189e8c' }} />Through (b &lt; rₘᵢₙ)</span>
                <span><i style={{ background: '#e0861c' }} />Boomerang (b &gt; rₘᵢₙ)</span>
              </>
            )}
          </div>
        )}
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
            <div className="ls-diag-label">
              Bag of Gold r(ℓ) · ℓ ∈ [0, {bagCoeffs.lTotal.toFixed(1)} m] (belly {bagCoeffs.bellyR.toFixed(1)} m)
            </div>
            <svg viewBox="0 0 220 120" className="ls-diag-svg is-profile" aria-label="Bag of Gold profile">
              <line x1={profX0} y1={profMidY} x2={profX0 + profW} y2={profMidY} stroke="currentColor" strokeOpacity="0.18" strokeDasharray="3 3" />
              <line x1={profX0} y1={profMidY - bagCoeffs.rOut * bagScaleY} x2={profX0 + profW} y2={profMidY - bagCoeffs.rOut * bagScaleY} stroke="currentColor" strokeOpacity="0.24" strokeDasharray="2 3" />
              <line x1={profX0} y1={profMidY + bagCoeffs.rOut * bagScaleY} x2={profX0 + profW} y2={profMidY + bagCoeffs.rOut * bagScaleY} stroke="currentColor" strokeOpacity="0.24" strokeDasharray="2 3" />
              <line x1={bagX(bagCoeffs.ell1)} y1={14} x2={bagX(bagCoeffs.ell1)} y2={106} stroke="#d8983e" strokeOpacity="0.55" strokeDasharray="2 2" />
              <line x1={bagX(bagCoeffs.ell2)} y1={14} x2={bagX(bagCoeffs.ell2)} y2={106} stroke="#189e8c" strokeOpacity="0.6" strokeDasharray="2 2" />
              <polygon points={bagFill} fill="rgba(216, 152, 62, 0.22)" />
              <polyline points={bagUpper.join(' ')} fill="none" stroke="#d8983e" strokeWidth="2" />
              <polyline points={bagLower.join(' ')} fill="none" stroke="#d8983e" strokeWidth="2" />
              <text x={bagX(0) + 4} y={115} textAnchor="start" className="ls-svg-dim">Origin 0</text>
              <text x={bagX(bagCoeffs.ell1)} y={115} textAnchor="middle" className="ls-svg-dim">Belly ℓ₁</text>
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

        {(isBranch || anomalyKind === 'ring') && (
          <>
            <div className="ls-diag-label">
              {anomalyKind === 'ring' ? '2-Sheet cover branched over S¹ hoop (K = 0 off wire)' : 'Angular cover θ ∈ [0, 720°) · 2 sheets glued along North cut'}
            </div>
            <svg viewBox="0 0 220 90" className="ls-diag-svg is-profile" aria-label="2-sheet topology">
              <ellipse cx="70" cy="45" rx="36" ry="26" fill={snapshot.sheet === 0 ? 'rgba(76,163,232,0.22)' : 'rgba(128,128,128,0.08)'} stroke="#4ca3e8" strokeWidth={snapshot.sheet === 0 ? 2.2 : 1.2} />
              <ellipse cx="150" cy="45" rx="36" ry="26" fill={snapshot.sheet === 1 ? 'rgba(24,168,133,0.24)' : 'rgba(128,128,128,0.08)'} stroke="#18a885" strokeWidth={snapshot.sheet === 1 ? 2.2 : 1.2} />
              <line x1="104" y1="36" x2="116" y2="54" stroke="currentColor" strokeOpacity="0.65" strokeWidth="1.5" strokeDasharray="2 2" />
              <line x1="104" y1="54" x2="116" y2="36" stroke="currentColor" strokeOpacity="0.65" strokeWidth="1.5" strokeDasharray="2 2" />
              <text x="70" y="42" textAnchor="middle" className="ls-svg-mouth">Sheet 1</text>
              <text x="70" y="55" textAnchor="middle" className="ls-svg-dim">Sunlit</text>
              <text x="150" y="42" textAnchor="middle" className="ls-svg-mouth">Sheet 2</text>
              <text x="150" y="55" textAnchor="middle" className="ls-svg-dim">Jade</text>
            </svg>
          </>
        )}

        {isCosmic && (
          <>
            <div className="ls-diag-label">
              Flat cone angle: {360 - pillarConfig.deficitDeg}° (Δθ = {pillarConfig.deficitDeg}° excised)
            </div>
            <svg viewBox="0 0 220 90" className="ls-diag-svg is-profile" aria-label="Cosmic string cone">
              <circle cx="110" cy="46" r="32" fill="rgba(76,163,232,0.16)" stroke="#4ca3e8" strokeWidth="1.6" />
              <path
                d={`M 110 46 L ${(110 + Math.sin(thetaLim) * 32).toFixed(1)} ${(46 + Math.cos(thetaLim) * 32).toFixed(1)} A 32 32 0 0 0 ${(110 + Math.sin(-thetaLim) * 32).toFixed(1)} ${(46 + Math.cos(-thetaLim) * 32).toFixed(1)} Z`}
                fill="rgba(224, 96, 56, 0.34)"
                stroke="#e06038"
                strokeWidth="1.4"
              />
              <circle cx="110" cy="46" r="4" fill="#dfd4c0" stroke="#8c6930" strokeWidth="1.2" />
              <text x="110" y="86" textAnchor="middle" className="ls-svg-dim">
                Full loop = {360 - pillarConfig.deficitDeg}° · R_y(±{pillarConfig.deficitDeg}°) gluing
              </text>
            </svg>
          </>
        )}

        {anomalyKind === 'screw' && (
          <>
            <div className="ls-diag-label">
              Helical floor stack · Burgers vector b = (0, +{screwConfig.burgersH.toFixed(1)} m, 0)
            </div>
            <svg viewBox="0 0 220 92" className="ls-diag-svg is-profile" aria-label="Screw dislocation levels">
              {[-1, 0, 1, 2].map((lvl, idx) => {
                const y = 74 - idx * 20;
                const active = snapshot.story === lvl;
                return (
                  <g key={lvl}>
                    <line x1="28" y1={y} x2="178" y2={y - 7} stroke={storyHex(lvl)} strokeWidth={active ? 3.2 : 1.5} strokeOpacity={active ? 1 : 0.45} />
                    <text x="192" y={y - 3} textAnchor="middle" className="ls-svg-dim" style={{ opacity: active ? 1 : 0.55 }}>
                      {lvl > 0 ? `+${lvl}` : `${lvl}`}
                    </text>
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
              {anomalyKind === 'scale-portal'
                ? `Similarity gluing Sim(3) · Portal A = ${scaleLam.toFixed(1)}× Portal B`
                : 'Visser thin-shell doorway · zero curvature inside frame (K = 0)'}
            </div>
            <svg viewBox="0 0 220 92" className="ls-diag-svg is-profile" aria-label="Flat doorway schematic">
              {/* Portal A rectangle */}
              <rect x="34" y="16" width="46" height="58" fill="rgba(216,133,52,0.16)" stroke="#d88534" strokeWidth="2.2" rx="2" />
              <text x="57" y="48" textAnchor="middle" className="ls-svg-mouth">A</text>
              {/* Portal B rectangle (scaled by 1/lambda in Scale-Shift mode!) */}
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
              <text x="110" y="87" textAnchor="middle" className="ls-svg-dim">
                {anomalyKind === 'scale-portal'
                  ? `Walker height: ${(1.56 * snapshot.walkerScale).toFixed(2)} m (${snapshot.walkerScale.toFixed(2)}×)`
                  : 'Flat Euclidean window · zero optical lensing'}
              </text>
            </svg>
          </>
        )}
      </div>

      {/* 3. Quantitative readouts */}
      <div className="ls-diag-stats">
        {anomalyKind === 'bag' ? (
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
              <span className="ls-stat-v">{snapshot.maxCircumference.toFixed(1)} m (r = {bagCoeffs.bellyR.toFixed(2)} m)</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Exterior sphere</span>
              <span className="ls-stat-v">{snapshot.mouthCircumference.toFixed(1)} m (R = {bagCoeffs.rOut.toFixed(2)} m)</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Interior diameter</span>
              <span className="ls-stat-v">{snapshot.properLength.toFixed(1)} m (vs {(2 * bagCoeffs.rOut).toFixed(1)} m)</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Passes · Markers</span>
              <span className="ls-stat-v">{snapshot.crossings} · {snapshot.markerCount}</span>
            </div>
          </>
        ) : anomalyKind === 'screw' ? (
          <>
            <div className="ls-stat">
              <span className="ls-stat-k">Local curvature</span>
              <span className="ls-stat-v">K = 0 (strictly flat)</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Current floor</span>
              <span className="ls-stat-v">Story {snapshot.story > 0 ? `+${snapshot.story}` : snapshot.story}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Elevation y</span>
              <span className="ls-stat-v">{snapshot.pos[1].toFixed(2)} m (H = {screwConfig.burgersH.toFixed(1)} m)</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Cut crossings</span>
              <span className="ls-stat-v">{snapshot.crossings}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Gallery radius</span>
              <span className="ls-stat-v">{Math.hypot(snapshot.pos[0], snapshot.pos[2]).toFixed(1)} m</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Dropped markers</span>
              <span className="ls-stat-v">{snapshot.markerCount}</span>
            </div>
          </>
        ) : anomalyKind === 'scale-portal' ? (
          <>
            <div className="ls-stat">
              <span className="ls-stat-k">Local curvature</span>
              <span className="ls-stat-v">K = 0 (Sim(3) flat)</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Walker scale</span>
              <span className="ls-stat-v">{snapshot.walkerScale.toFixed(3)}×</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Eye height</span>
              <span className="ls-stat-v">{(1.56 * snapshot.walkerScale).toFixed(2)} m</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Portal ratio λ</span>
              <span className="ls-stat-v">{scaleLam.toFixed(2)}× (A → B shrinks)</span>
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
              <span className="ls-stat-k">Local curvature</span>
              <span className="ls-stat-v">K = 0 (zero lensing)</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Handedness det</span>
              <span className="ls-stat-v">{snapshot.handedness > 0 ? '+1 (original)' : '−1 (mirrored)'}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Doorway aperture</span>
              <span className="ls-stat-v">{(2 * flatMirrorConfig.halfW).toFixed(1)} × {flatMirrorConfig.height.toFixed(1)} m</span>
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
              <span className="ls-stat-k">Local curvature</span>
              <span className="ls-stat-v">K = 0 (strictly flat)</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">{hasSheets ? 'Active sheet' : 'Cone angle'}</span>
              <span className="ls-stat-v">
                {hasSheets ? `Sheet ${snapshot.sheet + 1} of 2` : `${360 - pillarConfig.deficitDeg}° (Δθ = ${pillarConfig.deficitDeg}°)`}
              </span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">{hasSheets ? 'Crossings' : 'Rotational holonomy'}</span>
              <span className="ls-stat-v">{hasSheets ? `${snapshot.crossings}` : `${Math.round(snapshot.holonomyDeg)}°`}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">{anomalyKind === 'ring' ? 'Hoop radius' : 'Column radius'}</span>
              <span className="ls-stat-v">{anomalyKind === 'ring' ? `${ringConfig.radius.toFixed(2)} m` : `${pillarConfig.coreRadius.toFixed(2)} m`}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Position (x, z)</span>
              <span className="ls-stat-v">{snapshot.pos[0].toFixed(1)}, {snapshot.pos[2].toFixed(1)} m</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Markers (this sheet)</span>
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
              <span className="ls-stat-k">Local radius</span>
              <span className="ls-stat-v">{snapshot.localRadius !== null ? `${snapshot.localRadius.toFixed(2)} m` : `flat (mouth ${rOut.toFixed(2)} m)`}</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Waist / Mouth</span>
              <span className="ls-stat-v">{((rMin / rOut) * 100).toFixed(0)}% ({snapshot.minCircumference.toFixed(1)}m / {snapshot.mouthCircumference.toFixed(1)}m)</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Proper length</span>
              <span className="ls-stat-v">{snapshot.properLength.toFixed(2)} m</span>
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
