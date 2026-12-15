/**
 * Scene lighting presets, per-sheet architectural palettes, and scene-matched
 * UI chrome colors for Local Surgery (Three.js mesh + portal-camera renderer).
 */

export type SurgeryLookId = 'afternoon' | 'golden' | 'twilight';

export interface SurgeryLookPreset {
  id: SurgeryLookId;
  label: string;
  sunDir: [number, number, number];
  sunCol: [number, number, number];
  sunIntensity: number;
  skyZenith: [number, number, number];
  skyHorizon: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  fogColor: number;
  sconceGain: number;
  exposure: number;
  /** Scene-matched page chrome palette (set on .ls-root CSS vars matching theme.css). */
  chrome: {
    scheme: 'light' | 'dark';
    bg: string;
    vizBg: string;
    panel: string;
    panelSolid: string;
    panel2: string;
    fg: string;
    dim: string;
    dim2: string;
    accent: string;
    accentFg: string;
    accentSoft: string;
    border: string;
    borderStrong: string;
    hover: string;
    active: string;
    track: string;
  };
}

export const SURGERY_LOOKS: Record<SurgeryLookId, SurgeryLookPreset> = {
  afternoon: {
    id: 'afternoon',
    label: 'Afternoon',
    sunDir: [0.48, 0.72, 0.50],
    sunCol: [1.0, 0.96, 0.88],
    sunIntensity: 2.05,
    skyZenith: [0.16, 0.39, 0.78],
    skyHorizon: [0.72, 0.82, 0.91],
    hemiSky: 0xbfd8f5,
    hemiGround: 0x8e7c63,
    hemiIntensity: 0.92,
    fogColor: 0xcbd9e8,
    sconceGain: 1.0,
    exposure: 1.02,
    chrome: {
      scheme: 'light',
      bg: '#ece5d7',
      vizBg: '#d8cfc0',
      panel: 'rgba(246, 241, 231, 0.93)',
      panelSolid: '#f4efe4',
      panel2: 'rgba(235, 227, 212, 0.95)',
      fg: '#211a12',
      dim: '#584b3b',
      dim2: '#82735e',
      accent: '#9a5818',
      accentFg: '#fffaf2',
      accentSoft: 'rgba(154, 88, 24, 0.14)',
      border: 'rgba(92, 74, 48, 0.24)',
      borderStrong: 'rgba(92, 74, 48, 0.38)',
      hover: 'rgba(92, 74, 48, 0.09)',
      active: 'rgba(154, 88, 24, 0.18)',
      track: 'rgba(92, 74, 48, 0.18)',
    },
  },
  golden: {
    id: 'golden',
    label: 'Golden Hour',
    sunDir: [0.76, 0.34, 0.55],
    sunCol: [1.0, 0.70, 0.42],
    sunIntensity: 2.3,
    skyZenith: [0.14, 0.23, 0.48],
    skyHorizon: [0.89, 0.56, 0.34],
    hemiSky: 0xe8b27c,
    hemiGround: 0x5c4333,
    hemiIntensity: 0.78,
    fogColor: 0xd79a6a,
    sconceGain: 1.45,
    exposure: 1.06,
    chrome: {
      scheme: 'dark',
      bg: '#1c140f',
      vizBg: '#160f0b',
      panel: 'rgba(38, 27, 21, 0.92)',
      panelSolid: '#261b15',
      panel2: 'rgba(48, 35, 27, 0.94)',
      fg: '#f6ead8',
      dim: '#ccb496',
      dim2: '#92795e',
      accent: '#e89b4c',
      accentFg: '#221509',
      accentSoft: 'rgba(232, 155, 76, 0.18)',
      border: 'rgba(232, 166, 98, 0.22)',
      borderStrong: 'rgba(232, 166, 98, 0.38)',
      hover: 'rgba(255, 220, 180, 0.08)',
      active: 'rgba(232, 155, 76, 0.22)',
      track: 'rgba(255, 220, 180, 0.16)',
    },
  },
  twilight: {
    id: 'twilight',
    label: 'Twilight',
    sunDir: [-0.52, 0.28, -0.81],
    sunCol: [0.56, 0.72, 1.0],
    sunIntensity: 1.1,
    skyZenith: [0.03, 0.06, 0.16],
    skyHorizon: [0.16, 0.22, 0.38],
    hemiSky: 0x4b6399,
    hemiGround: 0x262938,
    hemiIntensity: 0.75,
    fogColor: 0x1d263e,
    sconceGain: 1.95,
    exposure: 1.12,
    chrome: {
      scheme: 'dark',
      bg: '#0e121e',
      vizBg: '#0b0f19',
      panel: 'rgba(19, 24, 38, 0.92)',
      panelSolid: '#131826',
      panel2: 'rgba(26, 33, 52, 0.94)',
      fg: '#e6ecf8',
      dim: '#a5b5d4',
      dim2: '#6a7c9e',
      accent: '#7ea8ee',
      accentFg: '#0e1628',
      accentSoft: 'rgba(126, 168, 238, 0.18)',
      border: 'rgba(130, 164, 224, 0.22)',
      borderStrong: 'rgba(130, 164, 224, 0.38)',
      hover: 'rgba(165, 195, 255, 0.08)',
      active: 'rgba(126, 168, 238, 0.22)',
      track: 'rgba(165, 195, 255, 0.16)',
    },
  },
};

export interface SheetSkyTheme {
  zenithMul: [number, number, number];
  horizonTint: [number, number, number];
  horizonMix: number;
  sunMul: [number, number, number];
  starGain: number;
}

/** Distinct atmospheric sky identities for Sheet 0 (Sunlit), Sheet 1 (Emerald-Jade), Sheet 2 (Celestial Crimson-Sapphire). */
export const SHEET_SKY_THEMES: Record<0 | 1 | 2, SheetSkyTheme> = {
  0: {
    zenithMul: [1.0, 1.0, 1.0],
    horizonTint: [1.0, 1.0, 1.0],
    horizonMix: 0.0,
    sunMul: [1.0, 1.0, 1.0],
    starGain: 0.0,
  },
  1: {
    zenithMul: [0.22, 0.62, 0.56],
    horizonTint: [0.16, 0.52, 0.48],
    horizonMix: 0.68,
    sunMul: [0.68, 0.95, 0.86],
    starGain: 0.45,
  },
  2: {
    zenithMul: [0.24, 0.16, 0.52],
    horizonTint: [0.48, 0.18, 0.34],
    horizonMix: 0.72,
    sunMul: [0.95, 0.62, 0.72],
    starGain: 0.85,
  },
};
