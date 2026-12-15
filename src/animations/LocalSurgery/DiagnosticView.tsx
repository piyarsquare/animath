import React from 'react';
import {
  evalThroatRadius,
  meridionalCurvature,
  type ThroatProfileCoeffs,
} from './math/throatMetric';
import { evalBagRadius, type BagProfileCoeffs } from './math/bagAnomaly';
import type { PillarConfig } from './math/pillarAnomaly';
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

/**
 * Separate mathematical diagnostic view (hidden in the default subjective
 * Explore layout). Reveals the exact surgery geometry for every anomaly:
 *   - Mirror Wormhole: 2 mouths, hourglass r(ell), det ±1 handedness
 *   - RP^3 Antipodal Sphere: 1 mouth, antipodal throat r(ell), upright vs inverted 180°
 *   - Bigger-Inside Bubble: 1 mouth, Wheeler Bag-of-Gold bulb profile & volume ratio
 *   - Pillar (2-Sheet Branch / Cosmic String): central column, branch cut / excised wedge, sheet / holonomy
 */
export default function DiagnosticView({
  anomalyKind,
  snapshot,
  wormholeCoeffs,
  rp3Coeffs,
  bagCoeffs,
  pillarConfig,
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
  // Map exterior courtyard [-18, +18] x [-18, +18] -> SVG [10, 210] x [10, 210]
  const mapX = (x: number) => 110 + (x / (COURTYARD_HALF + 1)) * 96;
  const mapZ = (z: number) => 110 + (z / (COURTYARD_HALF + 1)) * 96;
  const mapR = (r: number) => (r / (COURTYARD_HALF + 1)) * 96;

  // Color-code trail segments per anomaly state
  const trailColor = (pt: TrailPoint): string => {
    if (anomalyKind === 'wormhole') return pt.handedness > 0 ? '#4ca3e8' : '#e85a8f';
    if (anomalyKind === 'rp3') return pt.inverted ? '#b56ae8' : '#4ca3e8';
    if (anomalyKind === 'bag') return pt.chartKind === 'throat' ? '#d8983e' : '#4ca3e8';
    if (anomalyKind === 'pillar' && pillarConfig.mode === 'branch') {
      return pt.sheet === 1 ? '#18a885' : '#4ca3e8';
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

  // Header title & semantic status badge
  let diagTitle: string;
  let badgeText: string;
  let badgeClass: string;
  if (anomalyKind === 'wormhole') {
    diagTitle = gluing === 'non-orientable' ? 'ℝ³ # (S² ×̃ S¹)' : 'ℝ³ # (S² × S¹)';
    const isMirrored = snapshot.handedness < 0;
    badgeText = isMirrored ? 'MIRRORED (det −1)' : 'ORIGINAL (det +1)';
    badgeClass = isMirrored ? 'is-mirrored' : 'is-original';
  } else if (anomalyKind === 'rp3') {
    diagTitle = 'ℝ³ # ℝP³ (Antipodal)';
    badgeText = snapshot.inverted ? 'INVERTED 180° (det +1)' : 'UPRIGHT (det +1)';
    badgeClass = snapshot.inverted ? 'is-inverted' : 'is-original';
  } else if (anomalyKind === 'bag') {
    const vr = snapshot.volumeRatio ? Math.round(snapshot.volumeRatio) : 65;
    diagTitle = 'Wheeler Bag of Gold';
    badgeText = snapshot.chartKind === 'throat' ? `INSIDE DOME (${vr}× vol)` : `EXTERIOR (${vr}× inside)`;
    badgeClass = snapshot.chartKind === 'throat' ? 'is-bag' : 'is-original';
  } else if (pillarConfig.mode === 'branch') {
    diagTitle = '2-Sheet Branched Cover';
    badgeText = snapshot.sheet === 1 ? 'SHEET 2 (Jade)' : 'SHEET 1 (Sunlit)';
    badgeClass = snapshot.sheet === 1 ? 'is-sheet2' : 'is-original';
  } else {
    diagTitle = `Cosmic String (Δθ = ${pillarConfig.deficitDeg}°)`;
    const hDeg = Math.round(snapshot.holonomyDeg);
    badgeText = hDeg === 0 ? `CONE ${360 - pillarConfig.deficitDeg}°` : `HOLONOMY ${hDeg > 0 ? '+' : ''}${hDeg}°`;
    badgeClass = hDeg !== 0 ? 'is-bag' : 'is-original';
  }

  const isCosmic = anomalyKind === 'pillar' && pillarConfig.mode === 'cosmic-string';
  const isBranch = anomalyKind === 'pillar' && pillarConfig.mode === 'branch';

  // Cosmic-string excised wedge SVG polygon (theta = atan2(x, z), |theta| > pi - deficit/2)
  const defRad = (pillarConfig.deficitDeg * Math.PI) / 180;
  const thetaLim = Math.PI - 0.5 * defRad;
  const wedgeR = COURTYARD_HALF;
  const wxPos = Math.sin(thetaLim) * wedgeR;
  const wzPos = Math.cos(thetaLim) * wedgeR;
  const wxNeg = Math.sin(-thetaLim) * wedgeR;
  const wzNeg = Math.cos(-thetaLim) * wedgeR;
  const wedgePath = isCosmic
    ? `M ${mapX(0).toFixed(1)} ${mapZ(0).toFixed(1)} L ${mapX(wxPos).toFixed(1)} ${mapZ(wzPos).toFixed(1)} A ${mapR(wedgeR).toFixed(1)} ${mapR(wedgeR).toFixed(1)} 0 0 0 ${mapX(wxNeg).toFixed(1)} ${mapZ(wzNeg).toFixed(1)} Z`
    : '';

  // Active throat profile for Wormhole or RP^3
  const throatCoeffs = anomalyKind === 'rp3' ? rp3Coeffs : wormholeCoeffs;
  const L = throatCoeffs.halfLength;
  const rOut = throatCoeffs.rOut;
  const rMin = throatCoeffs.rMin;

  // Profile SVG geometry for Wormhole / RP^3
  const profW = 184;
  const profX0 = 18;
  const profMidY = 60;
  const profScaleY = 40 / Math.max(0.1, rOut);
  const profX = (ell: number) => profX0 + ((ell + L) / (2 * L)) * profW;

  const upperPts: string[] = [];
  const lowerPts: string[] = [];
  if (anomalyKind === 'wormhole' || anomalyKind === 'rp3') {
    const N = 48;
    for (let i = 0; i <= N; i++) {
      const ell = -L + (2 * L * i) / N;
      const { r } = evalThroatRadius(throatCoeffs, ell);
      const x = profX(ell);
      upperPts.push(`${x.toFixed(1)},${(profMidY - r * profScaleY).toFixed(1)}`);
      lowerPts.push(`${x.toFixed(1)},${(profMidY + r * profScaleY).toFixed(1)}`);
    }
  }
  const throatFill = `${upperPts.join(' ')} ${[...lowerPts].reverse().join(' ')}`;

  // Bag-of-Gold bulb profile SVG geometry over ell in [0, lTotal]
  const bagScaleY = 42 / Math.max(1, bagCoeffs.bellyR);
  const bagX = (ell: number) => profX0 + (ell / bagCoeffs.lTotal) * profW;
  const bagUpper: string[] = [];
  const bagLower: string[] = [];
  if (anomalyKind === 'bag') {
    const N = 56;
    for (let i = 0; i <= N; i++) {
      const ell = (bagCoeffs.lTotal * i) / N;
      const { r } = evalBagRadius(bagCoeffs, ell);
      const x = bagX(ell);
      bagUpper.push(`${x.toFixed(1)},${(profMidY - r * bagScaleY).toFixed(1)}`);
      bagLower.push(`${x.toFixed(1)},${(profMidY + r * bagScaleY).toFixed(1)}`);
    }
  }
  const bagFill = `${bagUpper.join(' ')} ${[...bagLower].reverse().join(' ')}`;

  // Walker dot color
  const walkerColor = anomalyKind === 'wormhole'
    ? (snapshot.handedness < 0 ? '#e85a8f' : '#4ca3e8')
    : anomalyKind === 'rp3'
      ? (snapshot.inverted ? '#b56ae8' : '#4ca3e8')
      : anomalyKind === 'bag'
        ? (snapshot.chartKind === 'throat' ? '#d8983e' : '#4ca3e8')
        : (snapshot.sheet === 1 ? '#18a885' : '#4ca3e8');

  const kWaist = meridionalCurvature(throatCoeffs, 0);

  return (
    <div className="ls-diag">
      <div className="ls-diag-header">
        <div>
          <div className="ls-diag-kicker">MATHEMATICAL STATE</div>
          <div className="ls-diag-title">{diagTitle}</div>
        </div>
        <div className={`ls-diag-badge ${badgeClass}`}>{badgeText}</div>
      </div>

      {/* 1. Top-down courtyard map + live bent geodesic ray fan */}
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
            <circle
              cx={mapX(0)}
              cy={mapZ(0)}
              r={mapR(COURTYARD_HALF)}
              fill="rgba(128,128,128,0.08)"
              stroke="currentColor"
              strokeOpacity="0.28"
            />
          ) : (
            <rect x="10" y="10" width="200" height="200" rx="6" fill="rgba(128,128,128,0.08)" stroke="currentColor" strokeOpacity="0.22" />
          )}

          {/* Cardinal labels */}
          <text x="110" y="21" textAnchor="middle" className="ls-svg-dim">
            {isBranch && snapshot.sheet === 1 ? 'N (Sheet 2)' : isCosmic ? 'N (Wedge)' : 'N (HELLO)'}
          </text>
          <text x="110" y="205" textAnchor="middle" className="ls-svg-dim">S (Start)</text>
          <text x="16" y="113" textAnchor="start" className="ls-svg-dim">W</text>
          <text x="204" y="113" textAnchor="end" className="ls-svg-dim">E</text>

          {/* Cosmic-string shaded excised wedge */}
          {isCosmic && (
            <g>
              <path d={wedgePath} fill="rgba(224, 96, 56, 0.22)" stroke="#e06038" strokeWidth="1.2" strokeDasharray="3 2" />
              <text x="110" y="48" textAnchor="middle" className="ls-svg-dim" style={{ fill: '#e06038', opacity: 0.95 }}>
                −{pillarConfig.deficitDeg}° excised
              </text>
            </g>
          )}

          {/* Landmarks (Sheet 1 vs Sheet 2 for Branched Pillar) */}
          {!(isBranch && snapshot.sheet === 1) ? (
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

          {/* Pavilion footprint (Wormhole + Stone Room only) */}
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

          {/* Anomaly surgery region geometry */}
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
              {/* Dashed phantom outline showing how wide the interior belly would be if unrolled flat! */}
              <circle cx={mapX(0)} cy={mapZ(0)} r={mapR(bagCoeffs.bellyR)} fill="rgba(216, 152, 62, 0.07)" stroke="#d8983e" strokeOpacity="0.4" strokeWidth="0.9" strokeDasharray="3 2" />
              <circle cx={mapX(0)} cy={mapZ(0)} r={mapR(bagCoeffs.rOut)} fill="rgba(216, 152, 62, 0.18)" stroke="#d8983e" strokeWidth="1.6" />
              <circle cx={mapX(0)} cy={mapZ(0)} r={mapR(bagCoeffs.rNeck)} fill="none" stroke="#d8a234" strokeOpacity="0.7" strokeWidth="0.9" strokeDasharray="2 2" />
              <text x={mapX(0)} y={mapZ(0) + 3.5} textAnchor="middle" className="ls-svg-mouth">Bag</text>
            </>
          )}

          {anomalyKind === 'pillar' && (
            <>
              {isBranch && (
                <line
                  x1={mapX(0)}
                  y1={mapZ(-pillarConfig.coreRadius)}
                  x2={mapX(0)}
                  y2={mapZ(-COURTYARD_HALF)}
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

          {/* Live geodesic light-ray bundle from camera eye */}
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

          {/* Placed chiral markers */}
          {markers.map((m) => (
            <g
              key={m.id}
              transform={`translate(${mapX(m.pos[0]).toFixed(1)},${mapZ(m.pos[2]).toFixed(1)})`}
              opacity={isBranch && m.sheet !== snapshot.sheet ? 0.32 : 1}
            >
              <circle
                r="3.4"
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
            {anomalyKind === 'pillar' ? (
              isBranch ? (
                <>
                  <span><i style={{ background: '#189e8c' }} />Crosses onto Sheet 2</span>
                  <span><i style={{ background: '#888888' }} />Stays on current sheet</span>
                </>
              ) : (
                <>
                  <span><i style={{ background: '#e0861c' }} />Jumps wedge (±{pillarConfig.deficitDeg}°)</span>
                  <span><i style={{ background: '#888888' }} />Direct flat ray</span>
                </>
              )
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

      {/* 2. Second mathematical diagram: Throat profile / Bag bulb / Pillar angular sector */}
      <div className="ls-diag-block">
        {(anomalyKind === 'wormhole' || anomalyKind === 'rp3') && (
          <>
            <div className="ls-diag-label">
              {anomalyKind === 'rp3'
                ? 'Antipodal throat r(ℓ) · G = −Id (det +1)'
                : 'Throat profile r(ℓ) · ds² = dℓ² + r(ℓ)² dΩ²'}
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
                  <line
                    x1={profX(snapshot.ell)}
                    y1={profMidY - (snapshot.localRadius ?? rMin) * profScaleY}
                    x2={profX(snapshot.ell)}
                    y2={profMidY + (snapshot.localRadius ?? rMin) * profScaleY}
                    stroke="#e85a8f"
                    strokeWidth="2"
                  />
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
              {/* Reference flat-ball exterior radius bands ±rOut */}
              <line x1={profX0} y1={profMidY - bagCoeffs.rOut * bagScaleY} x2={profX0 + profW} y2={profMidY - bagCoeffs.rOut * bagScaleY} stroke="currentColor" strokeOpacity="0.24" strokeDasharray="2 3" />
              <line x1={profX0} y1={profMidY + bagCoeffs.rOut * bagScaleY} x2={profX0 + profW} y2={profMidY + bagCoeffs.rOut * bagScaleY} stroke="currentColor" strokeOpacity="0.24" strokeDasharray="2 3" />
              {/* Belly (12 pillars) & neck vertical markers */}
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
                  <line
                    x1={bagX(snapshot.ell)}
                    y1={profMidY - (snapshot.localRadius ?? bagCoeffs.rNeck) * bagScaleY}
                    x2={bagX(snapshot.ell)}
                    y2={profMidY + (snapshot.localRadius ?? bagCoeffs.rNeck) * bagScaleY}
                    stroke="#e85a8f"
                    strokeWidth="2"
                  />
                  <circle cx={bagX(snapshot.ell)} cy={profMidY} r="4.5" fill="#e85a8f" stroke="#ffffff" strokeWidth="1.5" />
                </g>
              )}
            </svg>
          </>
        )}

        {anomalyKind === 'pillar' && (
          <>
            <div className="ls-diag-label">
              {isBranch
                ? 'Angular cover θ ∈ [0, 720°) · 2 sheets glued along North cut'
                : `Flat cone angle: ${360 - pillarConfig.deficitDeg}° (Δθ = ${pillarConfig.deficitDeg}° excised)`}
            </div>
            <svg viewBox="0 0 220 90" className="ls-diag-svg is-profile" aria-label="Pillar angular topology">
              {isBranch ? (
                <g>
                  <ellipse cx="70" cy="45" rx="36" ry="26" fill={snapshot.sheet === 0 ? 'rgba(76,163,232,0.22)' : 'rgba(128,128,128,0.08)'} stroke="#4ca3e8" strokeWidth={snapshot.sheet === 0 ? 2.2 : 1.2} />
                  <ellipse cx="150" cy="45" rx="36" ry="26" fill={snapshot.sheet === 1 ? 'rgba(24,168,133,0.24)' : 'rgba(128,128,128,0.08)'} stroke="#18a885" strokeWidth={snapshot.sheet === 1 ? 2.2 : 1.2} />
                  <line x1="104" y1="36" x2="116" y2="54" stroke="currentColor" strokeOpacity="0.65" strokeWidth="1.5" strokeDasharray="2 2" />
                  <line x1="104" y1="54" x2="116" y2="36" stroke="currentColor" strokeOpacity="0.65" strokeWidth="1.5" strokeDasharray="2 2" />
                  <text x="70" y="42" textAnchor="middle" className="ls-svg-mouth">Sheet 1</text>
                  <text x="70" y="55" textAnchor="middle" className="ls-svg-dim">0° .. 360°</text>
                  <text x="150" y="42" textAnchor="middle" className="ls-svg-mouth">Sheet 2</text>
                  <text x="150" y="55" textAnchor="middle" className="ls-svg-dim">360° .. 720°</text>
                </g>
              ) : (
                <g>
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
                </g>
              )}
            </svg>
          </>
        )}
      </div>

      {/* 3. Quantitative metric & holonomy readouts */}
      <div className="ls-diag-stats">
        {anomalyKind === 'bag' ? (
          <>
            <div className="ls-stat">
              <span className="ls-stat-k">Chart</span>
              <span className="ls-stat-v">
                {snapshot.chartKind === 'throat' ? `Inside (ℓ = ${snapshot.ell!.toFixed(2)} m)` : 'Exterior ℝ³ (K = 0)'}
              </span>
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
        ) : anomalyKind === 'pillar' ? (
          <>
            <div className="ls-stat">
              <span className="ls-stat-k">Local curvature</span>
              <span className="ls-stat-v">K = 0 (strictly flat)</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">{isBranch ? 'Active sheet' : 'Cone angle'}</span>
              <span className="ls-stat-v">
                {isBranch ? `Sheet ${snapshot.sheet + 1} of 2` : `${360 - pillarConfig.deficitDeg}° (Δθ = ${pillarConfig.deficitDeg}°)`}
              </span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">{isBranch ? 'Cut crossings' : 'Rotational holonomy'}</span>
              <span className="ls-stat-v">
                {isBranch ? `${snapshot.crossings}` : `${Math.round(snapshot.holonomyDeg)}°`}
              </span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Column radius</span>
              <span className="ls-stat-v">{pillarConfig.coreRadius.toFixed(2)} m</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Position (x, z)</span>
              <span className="ls-stat-v">{snapshot.pos[0].toFixed(1)}, {snapshot.pos[2].toFixed(1)} m</span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Markers (this sheet)</span>
              <span className="ls-stat-v">
                {markers.filter((m) => m.sheet === snapshot.sheet).length} / {snapshot.markerCount}
              </span>
            </div>
          </>
        ) : (
          <>
            <div className="ls-stat">
              <span className="ls-stat-k">Chart</span>
              <span className="ls-stat-v">
                {snapshot.chartKind === 'throat'
                  ? `Throat (ℓ = ${snapshot.ell!.toFixed(2)} m)`
                  : 'Exterior ℝ³ (K = 0)'}
              </span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Local radius</span>
              <span className="ls-stat-v">
                {snapshot.localRadius !== null
                  ? `${snapshot.localRadius.toFixed(2)} m`
                  : `flat (mouth ${rOut.toFixed(2)} m)`}
              </span>
            </div>
            <div className="ls-stat">
              <span className="ls-stat-k">Waist / Mouth</span>
              <span className="ls-stat-v">
                {((rMin / rOut) * 100).toFixed(0)}% ({snapshot.minCircumference.toFixed(1)}m / {snapshot.mouthCircumference.toFixed(1)}m)
              </span>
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
