import React from 'react';
import {
  evalThroatRadius,
  meridionalCurvature,
  type ThroatProfileCoeffs,
} from './math/throatMetric';
import {
  COURTYARD_HALF,
  PAVILION_BOUNDS,
  type DiagnosticSnapshot,
} from './math/worldEngine';
import type { PlacedMarker, TrailPoint, Vec3 } from './math/types';
import type { WormholeGluing } from './math/wormholeAnomaly';
import type { TracedFanRay } from './math/rayFan';

export interface DiagnosticViewProps {
  snapshot: DiagnosticSnapshot;
  coeffs: ThroatProfileCoeffs;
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
 * Explore layout). Reveals the exact surgery geometry:
 *   1. Top-down courtyard map: flat exterior R^3, disjoint Mouth A / B spheres,
 *      landmarks, dropped F-markers, and color-coded geodesic trail (blue = +1, rose = -1).
 *   2. Exact throat profile r(ell) over [-L, +L] showing C^2 flat matching at the
 *      mouths, constriction down to rMin at ell = 0, and live walker position.
 *   3. Intrinsic metric & holonomy readouts.
 */
export default function DiagnosticView({
  snapshot,
  coeffs,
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
  const L = coeffs.halfLength;
  const rOut = coeffs.rOut;
  const rMin = coeffs.rMin;

  // Map exterior courtyard [-18, +18] x [-18, +18] -> SVG [10, 210] x [10, 210]
  const mapX = (x: number) => 110 + (x / (COURTYARD_HALF + 1)) * 96;
  const mapZ = (z: number) => 110 + (z / (COURTYARD_HALF + 1)) * 96;
  const mapR = (r: number) => (r / (COURTYARD_HALF + 1)) * 96;

  // Build SVG polylines for trail segments split by handedness parity (+1 vs -1)
  const trailSegments: { pts: string; handedness: 1 | -1 }[] = [];
  if (trail.length > 1) {
    let curHand = trail[0].handedness;
    let curPts = `${mapX(trail[0].pos[0]).toFixed(1)},${mapZ(trail[0].pos[2]).toFixed(1)}`;
    for (let i = 1; i < trail.length; i++) {
      const pt = trail[i];
      const coord = `${mapX(pt.pos[0]).toFixed(1)},${mapZ(pt.pos[2]).toFixed(1)}`;
      if (pt.handedness !== curHand) {
        curPts += ` ${coord}`;
        trailSegments.push({ pts: curPts, handedness: curHand });
        curHand = pt.handedness;
        curPts = coord;
      } else {
        curPts += ` ${coord}`;
      }
    }
    trailSegments.push({ pts: curPts, handedness: curHand });
  }

  // Build throat profile r(ell) upper & lower curves in SVG [18..202] x [14..106]
  const profW = 184;
  const profX0 = 18;
  const profMidY = 60;
  const profScaleY = 40 / rOut;
  const profX = (ell: number) => profX0 + ((ell + L) / (2 * L)) * profW;

  const upperPts: string[] = [];
  const lowerPts: string[] = [];
  const N = 48;
  for (let i = 0; i <= N; i++) {
    const ell = -L + (2 * L * i) / N;
    const { r } = evalThroatRadius(coeffs, ell);
    const x = profX(ell);
    upperPts.push(`${x.toFixed(1)},${(profMidY - r * profScaleY).toFixed(1)}`);
    lowerPts.push(`${x.toFixed(1)},${(profMidY + r * profScaleY).toFixed(1)}`);
  }
  const throatFill = `${upperPts.join(' ')} ${[...lowerPts].reverse().join(' ')}`;

  const kWaist = meridionalCurvature(coeffs, 0);
  const ratio = rMin / rOut;
  const isMirrored = snapshot.handedness < 0;

  return (
    <div className="ls-diag">
      <div className="ls-diag-header">
        <div>
          <div className="ls-diag-kicker">MATHEMATICAL STATE</div>
          <div className="ls-diag-title">
            {gluing === 'non-orientable' ? 'ℝ³ # (S² ×̃ S¹)' : 'ℝ³ # (S² × S¹)'}
          </div>
        </div>
        <div className={`ls-diag-badge ${isMirrored ? 'is-mirrored' : 'is-original'}`}>
          {isMirrored ? 'MIRRORED (det −1)' : 'ORIGINAL (det +1)'}
        </div>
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
          <rect x="10" y="10" width="200" height="200" rx="6" fill="rgba(128,128,128,0.08)" stroke="currentColor" strokeOpacity="0.22" />

          {/* Cardinal labels */}
          <text x="110" y="21" textAnchor="middle" className="ls-svg-dim">N (HELLO)</text>
          <text x="110" y="205" textAnchor="middle" className="ls-svg-dim">S (Start)</text>
          <text x="16" y="113" textAnchor="start" className="ls-svg-dim">W</text>
          <text x="204" y="113" textAnchor="end" className="ls-svg-dim">E</text>

          {/* Landmarks */}
          <rect x={mapX(-11.1)} y={mapZ(-3.6)} width={mapR(3.2)} height={mapR(3.2)} fill="#b8543c" fillOpacity="0.55" rx="2" />
          <rect x={mapX(8.3)} y={mapZ(0.3)} width={mapR(2.4)} height={mapR(2.4)} fill="#c49a3a" fillOpacity="0.65" rx="2" />
          <rect x={mapX(-4.55)} y={mapZ(-12.25)} width={mapR(1.5)} height={mapR(1.5)} fill="#3b72c8" fillOpacity="0.7" rx="1" />
          <rect x={mapX(0.1)} y={mapZ(-11.8)} width={mapR(3.6)} height={mapR(0.5)} fill="#9e3c28" fillOpacity="0.8" />

          {/* Pavilion footprint */}
          {pavilionWalls && (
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

          {/* Disjoint Mouth A (South) and Mouth B (North) bounding spheres */}
          <circle
            cx={mapX(mouthA[0])}
            cy={mapZ(mouthA[2])}
            r={mapR(rOut)}
            fill="rgba(218, 134, 52, 0.14)"
            stroke="#d88534"
            strokeWidth="1.5"
          />
          <circle
            cx={mapX(mouthB[0])}
            cy={mapZ(mouthB[2])}
            r={mapR(rOut)}
            fill="rgba(68, 146, 218, 0.14)"
            stroke="#4492da"
            strokeWidth="1.5"
          />
          {/* Inner critical-radius circles r_min showing the exact transmission core! */}
          <circle
            cx={mapX(mouthA[0])}
            cy={mapZ(mouthA[2])}
            r={mapR(rMin)}
            fill="none"
            stroke="#d8a234"
            strokeOpacity="0.6"
            strokeWidth="0.9"
            strokeDasharray="2 2"
          />
          <circle
            cx={mapX(mouthB[0])}
            cy={mapZ(mouthB[2])}
            r={mapR(rMin)}
            fill="none"
            stroke="#d8a234"
            strokeOpacity="0.6"
            strokeWidth="0.9"
            strokeDasharray="2 2"
          />
          <text x={mapX(mouthA[0])} y={mapZ(mouthA[2]) + 3} textAnchor="middle" className="ls-svg-mouth">A</text>
          <text x={mapX(mouthB[0])} y={mapZ(mouthB[2]) + 3} textAnchor="middle" className="ls-svg-mouth">B</text>

          {/* Live geodesic light-ray bundle from camera eye */}
          {showRayFan && rayFan.map((ray, idx) => {
            const stroke = ray.outcome === 'transmitted'
              ? '#189e8c'
              : ray.outcome === 'deflected'
                ? '#e0861c'
                : 'currentColor';
            const op = ray.outcome === 'miss' ? 0.18 : 0.78;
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
                    strokeWidth={1.15}
                    strokeDasharray={ray.outcome === 'transmitted' ? '2.5 2' : undefined}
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
              stroke={seg.handedness > 0 ? '#4ca3e8' : '#e85a8f'}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}

          {/* Placed chiral markers */}
          {markers.map((m) => (
            <g key={m.id} transform={`translate(${mapX(m.pos[0]).toFixed(1)},${mapZ(m.pos[2]).toFixed(1)})`}>
              <circle r="3.4" fill={m.handedness > 0 ? '#38c8df' : '#e6528f'} stroke="#1d1b1a" strokeWidth="1" />
            </g>
          ))}

          {/* Walker live position */}
          <circle
            cx={mapX(snapshot.pos[0])}
            cy={mapZ(snapshot.pos[2])}
            r="4.5"
            fill={isMirrored ? '#e85a8f' : '#4ca3e8'}
            stroke="#ffffff"
            strokeWidth="1.5"
          />
        </svg>
        {showRayFan && (
          <div className="ls-diag-legend">
            <span><i style={{ background: '#189e8c' }} />Through (b &lt; rₘᵢₙ)</span>
            <span><i style={{ background: '#e0861c' }} />Boomerang (b &gt; rₘᵢₙ)</span>
          </div>
        )}
      </div>

      {/* 2. Exact C^2 throat radial profile r(ell) */}
      <div className="ls-diag-block">
        <div className="ls-diag-label">
          Throat profile r(ℓ) · ds² = dℓ² + r(ℓ)² dΩ²
        </div>
        <svg viewBox="0 0 220 120" className="ls-diag-svg is-profile" aria-label="Throat radial profile">
          <line x1={profX0} y1={profMidY} x2={profX0 + profW} y2={profMidY} stroke="currentColor" strokeOpacity="0.18" strokeDasharray="3 3" />
          {/* Throat waist vertical line ell = 0 */}
          <line x1={profX(0)} y1={14} x2={profX(0)} y2={106} stroke="#d8a234" strokeOpacity="0.65" strokeDasharray="2 2" />

          {/* Filled profile */}
          <polygon points={throatFill} fill="rgba(216, 152, 62, 0.18)" />
          <polyline points={upperPts.join(' ')} fill="none" stroke="#d8983e" strokeWidth="2" />
          <polyline points={lowerPts.join(' ')} fill="none" stroke="#d8983e" strokeWidth="2" />

          {/* Mouth boundary markers */}
          <text x={profX(-L)} y={115} textAnchor="middle" className="ls-svg-dim">A (−L)</text>
          <text x={profX(0)} y={115} textAnchor="middle" className="ls-svg-dim">waist 0</text>
          <text x={profX(L)} y={115} textAnchor="middle" className="ls-svg-dim">B (+L)</text>

          {/* Live dot when walker is inside the throat */}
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
      </div>

      {/* 3. Quantitative metric & holonomy readouts */}
      <div className="ls-diag-stats">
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
            {(ratio * 100).toFixed(0)}% ({snapshot.minCircumference.toFixed(1)}m / {snapshot.mouthCircumference.toFixed(1)}m)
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
      </div>
    </div>
  );
}
