/**
 * Scene "looks" — selectable atmospheres for Solid Worlds.
 *
 * Each look defines:
 *  - sky / fog / tone-mapping exposure
 *  - holonomy-symmetrized ambient + key/fill lights
 *  - analytical room reflection environment (top, bottom, window highlight)
 *  - interior light balance (hearth fire, chandelier candles, desk lamp)
 *  - scene-derived page chrome tokens (applied smoothly to Solid Worlds' UI)
 */
import { resolveScheme, type ThemeMode } from '../../chrome/skins';

export interface SceneChrome {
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
}

export interface SolidLook {
  id: string;
  label: string;
  /** Background + fog color. */
  sky: number;
  /** Base renderer / shader exposure multiplier. */
  exposure: number;
  ambient: number;
  hemiSky: number;
  hemiGround: number;
  hemi: number;
  keyColor: number;
  key: number;
  fillColor: number;
  fill: number;
  /** Environment reflection palette (linear-ish 0..1 RGB) for metals, glaze, glass. */
  envTop: [number, number, number];
  envBot: [number, number, number];
  envWin: [number, number, number];
  /** Relative strength of interior fire, chandelier candles, and desk lamp. */
  hearthScale: number;
  candleScale: number;
  lampScale: number;
  /** Subtle automatic readability shoulder fill (higher in dark looks). */
  shoulderFill: number;
  /** Scene-matched page chrome tokens. */
  chrome: SceneChrome;
}

export const LOOKS: SolidLook[] = [
  {
    id: 'fireside',
    label: 'Fireside',
    sky: 0x120b08,
    exposure: 1.12,
    ambient: 0.22,
    hemiSky: 0x463022,
    hemiGround: 0x160c08,
    hemi: 0.36,
    keyColor: 0xffb878,
    key: 0.42,
    fillColor: 0x5c688a,
    fill: 0.24,
    envTop: [0.18, 0.12, 0.08],
    envBot: [0.24, 0.14, 0.08],
    envWin: [0.95, 0.65, 0.35],
    hearthScale: 1.25,
    candleScale: 1.15,
    lampScale: 1.1,
    shoulderFill: 0.26,
    chrome: {
      scheme: 'dark',
      bg: '#140c08',
      vizBg: '#120b08',
      panel: 'rgba(30, 19, 13, 0.84)',
      panelSolid: '#1f130d',
      panel2: 'rgba(240, 190, 135, 0.06)',
      fg: '#f6eadb',
      dim: '#bfa68e',
      dim2: '#7d6652',
      accent: '#e6a245',
      accentFg: '#1c1106',
      accentSoft: 'rgba(230, 162, 69, 0.17)',
      border: 'rgba(240, 190, 135, 0.18)',
      borderStrong: 'rgba(240, 190, 135, 0.32)',
      hover: 'rgba(240, 190, 135, 0.08)',
      active: 'rgba(240, 190, 135, 0.14)',
      track: 'rgba(240, 190, 135, 0.2)',
    },
  },
  {
    id: 'moonlit',
    label: 'Moonlit',
    sky: 0x091022,
    exposure: 1.14,
    ambient: 0.2,
    hemiSky: 0x2c4070,
    hemiGround: 0x0b0f1b,
    hemi: 0.46,
    keyColor: 0xbfd0ff,
    key: 0.56,
    fillColor: 0x5878c4,
    fill: 0.38,
    envTop: [0.09, 0.14, 0.28],
    envBot: [0.12, 0.10, 0.14],
    envWin: [0.46, 0.64, 1.0],
    hearthScale: 1.15,
    candleScale: 1.05,
    lampScale: 1.0,
    shoulderFill: 0.25,
    chrome: {
      scheme: 'dark',
      bg: '#091022',
      vizBg: '#091022',
      panel: 'rgba(13, 21, 42, 0.84)',
      panelSolid: '#0e172e',
      panel2: 'rgba(145, 180, 240, 0.06)',
      fg: '#e8effc',
      dim: '#96a8ca',
      dim2: '#5f7194',
      accent: '#6fa0f7',
      accentFg: '#081124',
      accentSoft: 'rgba(111, 160, 247, 0.18)',
      border: 'rgba(145, 180, 240, 0.17)',
      borderStrong: 'rgba(145, 180, 240, 0.3)',
      hover: 'rgba(145, 180, 240, 0.08)',
      active: 'rgba(145, 180, 240, 0.14)',
      track: 'rgba(145, 180, 240, 0.2)',
    },
  },
  {
    id: 'dusk',
    label: 'Ember dusk',
    sky: 0x241118,
    exposure: 1.08,
    ambient: 0.26,
    hemiSky: 0xff8c5a,
    hemiGround: 0x1b0b12,
    hemi: 0.48,
    keyColor: 0xff8644,
    key: 0.82,
    fillColor: 0x765285,
    fill: 0.36,
    envTop: [0.28, 0.24, 0.44],
    envBot: [0.42, 0.22, 0.16],
    envWin: [1.0, 0.58, 0.34],
    hearthScale: 1.1,
    candleScale: 1.0,
    lampScale: 0.95,
    shoulderFill: 0.2,
    chrome: {
      scheme: 'dark',
      bg: '#1c1018',
      vizBg: '#241118',
      panel: 'rgba(38, 22, 33, 0.84)',
      panelSolid: '#271722',
      panel2: 'rgba(245, 175, 155, 0.06)',
      fg: '#f8ebe8',
      dim: '#c8a6b0',
      dim2: '#876874',
      accent: '#ef8a5b',
      accentFg: '#1f0e14',
      accentSoft: 'rgba(239, 138, 91, 0.18)',
      border: 'rgba(245, 175, 155, 0.19)',
      borderStrong: 'rgba(245, 175, 155, 0.33)',
      hover: 'rgba(245, 175, 155, 0.08)',
      active: 'rgba(245, 175, 155, 0.14)',
      track: 'rgba(245, 175, 155, 0.2)',
    },
  },
  {
    id: 'daytime',
    label: 'Daytime',
    sky: 0xbcd4ea,
    exposure: 1.06,
    ambient: 0.48,
    hemiSky: 0xfff5e4,
    hemiGround: 0x8697b5,
    hemi: 0.58,
    keyColor: 0xffe6c4,
    key: 0.88,
    fillColor: 0xb6d4fa,
    fill: 0.45,
    envTop: [0.68, 0.76, 0.88],
    envBot: [0.44, 0.40, 0.36],
    envWin: [1.0, 0.96, 0.88],
    hearthScale: 0.62,
    candleScale: 0.55,
    lampScale: 0.5,
    shoulderFill: 0.1,
    chrome: {
      scheme: 'light',
      bg: '#eae6dc',
      vizBg: '#bcd4ea',
      panel: 'rgba(249, 246, 239, 0.90)',
      panelSolid: '#f9f6ef',
      panel2: 'rgba(32, 42, 62, 0.045)',
      fg: '#1a202c',
      dim: '#5a6373',
      dim2: '#929aa8',
      accent: '#b67418',
      accentFg: '#fffdf8',
      accentSoft: 'rgba(182, 116, 24, 0.14)',
      border: 'rgba(32, 42, 62, 0.14)',
      borderStrong: 'rgba(32, 42, 62, 0.25)',
      hover: 'rgba(32, 42, 62, 0.055)',
      active: 'rgba(32, 42, 62, 0.10)',
      track: 'rgba(32, 42, 62, 0.16)',
    },
  },
  {
    id: 'overcast',
    label: 'Overcast',
    sky: 0xa9b4c2,
    exposure: 1.0,
    ambient: 0.56,
    hemiSky: 0xe3eaf2,
    hemiGround: 0x6f7985,
    hemi: 0.66,
    keyColor: 0xf0f3f7,
    key: 0.52,
    fillColor: 0xcbd6e4,
    fill: 0.44,
    envTop: [0.62, 0.66, 0.72],
    envBot: [0.38, 0.40, 0.44],
    envWin: [0.92, 0.95, 1.0],
    hearthScale: 0.72,
    candleScale: 0.65,
    lampScale: 0.6,
    shoulderFill: 0.12,
    chrome: {
      scheme: 'light',
      bg: '#e2e6ec',
      vizBg: '#a9b4c2',
      panel: 'rgba(241, 244, 248, 0.90)',
      panelSolid: '#f1f4f8',
      panel2: 'rgba(28, 40, 56, 0.045)',
      fg: '#1c232d',
      dim: '#586475',
      dim2: '#8d98a8',
      accent: '#356f8f',
      accentFg: '#ffffff',
      accentSoft: 'rgba(53, 111, 143, 0.14)',
      border: 'rgba(28, 40, 56, 0.14)',
      borderStrong: 'rgba(28, 40, 56, 0.24)',
      hover: 'rgba(28, 40, 56, 0.055)',
      active: 'rgba(28, 40, 56, 0.10)',
      track: 'rgba(28, 40, 56, 0.16)',
    },
  },
];

export const DEFAULT_LOOK = LOOKS[0];

export function findLook(id: string): SolidLook {
  return LOOKS.find((l) => l.id === id) ?? DEFAULT_LOOK;
}

/** Pick the most harmonious default look for the active global skin × mode. */
export function autoLookForTheme(themeId: string, themeMode: ThemeMode): string {
  if (resolveScheme(themeId, themeMode) === 'light') return 'daytime';
  if (themeId === 'mirage') return 'dusk';
  if (themeId === 'blueprint' || themeId === 'neon' || themeId === 'phosphor' || themeId === 'daylight') return 'moonlit';
  return 'fireside';
}
