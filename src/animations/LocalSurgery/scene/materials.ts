/**
 * Procedural PBR materials, stone/lawn/marble textures, chiral signs,
 * and high-resolution museum specimen plaques for Local Surgery's
 * Three.js 3D mesh engine.
 */

import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function finalizeTex(canvas: HTMLCanvasElement, repeat = false, rx = 1, ry = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(rx, ry);
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

/** Deterministic PRNG for procedural stone & foliage speckles. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeFlagstoneTexture(
  baseHex: string,
  altHex: string,
  mortarHex: string,
  veinHex: string,
  seed: number,
  tiles = 4,
): THREE.CanvasTexture {
  const S = 512;
  const [c, ctx] = makeCanvas(S, S);
  const rand = mulberry32(seed);
  ctx.fillStyle = mortarHex;
  ctx.fillRect(0, 0, S, S);

  const cell = S / tiles;
  const gap = 5;
  for (let row = 0; row < tiles; row++) {
    const stagger = (row % 2) * (cell * 0.5);
    for (let col = -1; col <= tiles; col++) {
      const x = col * cell + stagger;
      const y = row * cell;
      ctx.fillStyle = rand() > 0.5 ? baseHex : altHex;
      ctx.fillRect(x + gap * 0.5, y + gap * 0.5, cell - gap, cell - gap);
      // Subtle organic tone variation per slab
      const shade = (rand() - 0.5) * 18;
      ctx.fillStyle = shade >= 0 ? `rgba(255,250,240,${(shade / 255).toFixed(3)})` : `rgba(20,18,16,${(-shade / 255).toFixed(3)})`;
      ctx.fillRect(x + gap * 0.5, y + gap * 0.5, cell - gap, cell - gap);
      // Subtle mineral vein
      ctx.strokeStyle = veinHex;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + gap + rand() * (cell * 0.4), y + gap + rand() * (cell - 2 * gap));
      ctx.lineTo(x + cell * 0.5 + rand() * (cell * 0.4), y + gap + rand() * (cell - 2 * gap));
      ctx.stroke();
    }
  }
  // Fine stone grain
  for (let i = 0; i < 1600; i++) {
    const gx = rand() * S;
    const gy = rand() * S;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(gx, gy, 2, 2);
  }
  return finalizeTex(c, true, 1, 1);
}

function makeLawnTexture(c1: string, c2: string, seed: number): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = makeCanvas(S, S);
  const rand = mulberry32(seed);
  const stripes = 4;
  const sw = S / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? c1 : c2;
    ctx.fillRect(i * sw, 0, sw, S);
  }
  for (let i = 0; i < 2400; i++) {
    const gx = rand() * S;
    const gy = rand() * S;
    ctx.fillStyle = rand() > 0.45 ? 'rgba(255,255,220,0.065)' : 'rgba(8,28,12,0.08)';
    ctx.fillRect(gx, gy, 2, 5);
  }
  return finalizeTex(c, true, 1, 1);
}

function makeAshlarTexture(baseHex: string, mortarHex: string, seed: number): THREE.CanvasTexture {
  const S = 512;
  const [c, ctx] = makeCanvas(S, S);
  const rand = mulberry32(seed);
  ctx.fillStyle = mortarHex;
  ctx.fillRect(0, 0, S, S);
  const rows = 8;
  const cols = 4;
  const rh = S / rows;
  const cw = S / cols;
  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (cw * 0.5);
    for (let k = -1; k <= cols; k++) {
      const x = k * cw + off;
      const y = r * rh;
      ctx.fillStyle = baseHex;
      ctx.fillRect(x + 2, y + 2, cw - 4, rh - 4);
      const delta = (rand() - 0.5) * 20;
      ctx.fillStyle = delta >= 0 ? `rgba(255,250,238,${(delta / 255).toFixed(3)})` : `rgba(25,20,16,${(-delta / 255).toFixed(3)})`;
      ctx.fillRect(x + 2, y + 2, cw - 4, rh - 4);
    }
  }
  return finalizeTex(c, true, 1, 1);
}

function makeHelloTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(640, 320);
  ctx.fillStyle = '#5e4220';
  ctx.fillRect(0, 0, 640, 320);
  ctx.fillStyle = '#f5ecd8';
  ctx.fillRect(16, 16, 608, 288);
  ctx.strokeStyle = '#b9893c';
  ctx.lineWidth = 6;
  ctx.strokeRect(28, 28, 584, 264);

  // Left blue crescent (chiral landmark!)
  ctx.fillStyle = '#204d86';
  ctx.beginPath();
  ctx.arc(92, 92, 32, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f5ecd8';
  ctx.beginPath();
  ctx.arc(106, 86, 26, 0, Math.PI * 2);
  ctx.fill();

  // Right crimson 6-point star (asymmetric counterpart)
  ctx.fillStyle = '#a82d20';
  ctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    const r = i % 2 === 0 ? 32 : 13;
    const px = 548 + Math.cos(a) * r;
    const py = 92 + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  // Bold serif HELLO
  ctx.fillStyle = '#7e2017';
  ctx.font = 'bold 124px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('HELLO', 320, 168);

  // Directional footer arrow pointing RIGHT
  ctx.fillStyle = '#5c4020';
  ctx.fillRect(96, 248, 396, 12);
  ctx.beginPath();
  ctx.moveTo(486, 232);
  ctx.lineTo(548, 254);
  ctx.lineTo(486, 276);
  ctx.closePath();
  ctx.fill();

  return finalizeTex(c, false);
}

function makeLintelTexture(word: 'SOUTH' | 'NORTH', accent: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 192);
  ctx.fillStyle = '#473a2c';
  ctx.fillRect(0, 0, 512, 192);
  ctx.fillStyle = '#e4d8c2';
  ctx.fillRect(10, 10, 492, 172);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 5;
  ctx.strokeRect(20, 20, 472, 152);
  ctx.fillStyle = accent;
  ctx.fillRect(20, 20, 18, 152);

  ctx.fillStyle = '#241b13';
  ctx.font = 'bold 96px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(word, 266, 100);
  return finalizeTex(c, false);
}

function makeClockTexture(): THREE.CanvasTexture {
  const S = 512;
  const [c, ctx] = makeCanvas(S, S);
  const cx = S * 0.5;
  const cy = S * 0.5;
  const R = S * 0.44;

  ctx.fillStyle = '#3b2c20';
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = '#bc8d40';
  ctx.beginPath();
  ctx.arc(cx, cy, R + 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f8f2e4';
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#382a1e';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, R - 10, 0, Math.PI * 2);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let h = 1; h <= 12; h++) {
    const ang = ((h - 3) / 12) * Math.PI * 2;
    ctx.strokeStyle = '#231a12';
    ctx.lineWidth = h % 3 === 0 ? 7 : 3;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * (R - 26), cy + Math.sin(ang) * (R - 26));
    ctx.lineTo(cx + Math.cos(ang) * (R - 10), cy + Math.sin(ang) * (R - 10));
    ctx.stroke();

    ctx.font = h % 3 === 0 ? 'bold 54px Georgia, serif' : 'bold 36px Georgia, serif';
    ctx.fillStyle = h === 3 ? '#9a271c' : h === 9 ? '#1f4f8a' : '#231a12';
    ctx.fillText(String(h), cx + Math.cos(ang) * (R - 58), cy + Math.sin(ang) * (R - 58));
  }

  const drawHand = (pos: number, len: number, width: number, col: string) => {
    const a = ((pos - 3) / 12) * Math.PI * 2;
    ctx.strokeStyle = col;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(a) * 26, cy - Math.sin(a) * 26);
    ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    ctx.stroke();
  };
  drawHand(10.17, R * 0.48, 15, '#1e1710');
  drawHand(2.0, R * 0.72, 10, '#1e1710');
  drawHand(4.3, R * 0.78, 5, '#b82c1e');

  ctx.fillStyle = '#bc8d40';
  ctx.beginPath();
  ctx.arc(cx, cy, 15, 0, Math.PI * 2);
  ctx.fill();
  return finalizeTex(c, false);
}

function makeCompassTexture(): THREE.CanvasTexture {
  const S = 512;
  const [c, ctx] = makeCanvas(S, S);
  const cx = S * 0.5;
  const cy = S * 0.5;
  const R = S * 0.46;

  ctx.fillStyle = '#cabda6';
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = '#e5dccb';
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#6c583f';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, R - 6, 0, Math.PI * 2);
  ctx.stroke();

  const drawPoint = (ang: number, len: number, hw: number, colL: string, colR: string) => {
    const tipX = cx + Math.cos(ang) * len;
    const tipY = cy + Math.sin(ang) * len;
    const lX = cx + Math.cos(ang - Math.PI / 2) * hw;
    const lY = cy + Math.sin(ang - Math.PI / 2) * hw;
    const rX = cx + Math.cos(ang + Math.PI / 2) * hw;
    const rY = cy + Math.sin(ang + Math.PI / 2) * hw;
    ctx.fillStyle = colL;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(lX, lY);
    ctx.lineTo(tipX, tipY);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = colR;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(rX, rY);
    ctx.lineTo(tipX, tipY);
    ctx.closePath();
    ctx.fill();
  };

  for (let i = 0; i < 4; i++) {
    drawPoint((i * Math.PI) / 2 + Math.PI / 4, R * 0.48, 22, '#8b7a62', '#645440');
  }
  drawPoint(-Math.PI / 2, R * 0.68, 34, '#b53124', '#7a1c14');
  drawPoint(0, R * 0.60, 28, '#c69334', '#855c18');
  drawPoint(Math.PI / 2, R * 0.60, 28, '#5b5247', '#352e27');
  drawPoint(Math.PI, R * 0.60, 28, '#2b5f9e', '#1a3c66');

  ctx.font = 'bold 64px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#992418';
  ctx.fillText('N', cx, cy - R * 0.80);
  ctx.fillStyle = '#8a5d10';
  ctx.fillText('E', cx + R * 0.79, cy);
  ctx.fillStyle = '#3a322a';
  ctx.fillText('S', cx, cy + R * 0.80);
  ctx.fillStyle = '#1f518d';
  ctx.fillText('W', cx - R * 0.79, cy);
  return finalizeTex(c, false);
}

function makeBannerTexture(word: string, bg: string, fg: string, accent: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(384, 384);
  ctx.fillStyle = '#3c2e22';
  ctx.fillRect(0, 0, 384, 384);
  ctx.fillStyle = bg;
  ctx.fillRect(14, 14, 356, 356);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 6;
  ctx.strokeRect(26, 26, 332, 332);

  ctx.fillStyle = fg;
  ctx.font = 'bold 92px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(word, 192, 174);

  ctx.fillStyle = accent;
  ctx.fillRect(62, 270, 200, 12);
  ctx.beginPath();
  ctx.arc(296, 276, 16, 0, Math.PI * 2);
  ctx.fill();
  return finalizeTex(c, false);
}

function makeMarkerFTexture(): THREE.CanvasTexture {
  const S = 384;
  const [c, ctx] = makeCanvas(S, S);
  ctx.fillStyle = '#1d1b1a';
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = '#38c8df';
  ctx.fillRect(0, 0, 48, S);
  ctx.fillStyle = '#e6528f';
  ctx.fillRect(S - 48, 0, 48, S);
  ctx.strokeStyle = '#d8bc78';
  ctx.lineWidth = 8;
  ctx.strokeRect(54, 18, S - 108, S - 36);

  ctx.fillStyle = '#f8f2e4';
  ctx.font = 'bold 224px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('F', S * 0.5, S * 0.56);

  ctx.fillStyle = '#e6528f';
  ctx.beginPath();
  ctx.moveTo(S * 0.58, 52);
  ctx.lineTo(S * 0.78, 76);
  ctx.lineTo(S * 0.58, 100);
  ctx.closePath();
  ctx.fill();
  return finalizeTex(c, false);
}

export interface SpecimenPlaqueSpec {
  id: string;
  numeral: string;
  title: string;
  line1: string;
  line2: string;
  accent: string;
}

export const ARBORETUM_PLAQUE_SPECS: ReadonlyArray<SpecimenPlaqueSpec> = [
  {
    id: 'welcome',
    numeral: 'PORTAL ARBORETUM',
    title: 'SEVEN SURGERIES',
    line1: 'I–IV Flat · V–VII Curved',
    line2: 'Walk or Jump · Stack All 4',
    accent: '#2c5a3e',
  },
  {
    id: 'ring',
    numeral: 'SPECIMEN I',
    title: 'BRANCHED RING',
    line1: 'Sheet 1 ↔ Sheet 2',
    line2: 'Zero Lensing · Step Inside',
    accent: '#1f7a5c',
  },
  {
    id: 'mirror',
    numeral: 'SPECIMEN II',
    title: 'MIRROR DOORWAY',
    line1: 'Handedness det = −1',
    line2: 'Zero Lensing · Twin Frame',
    accent: '#a8471e',
  },
  {
    id: 'scale',
    numeral: 'SPECIMEN III',
    title: 'SCALE PORTAL',
    line1: 'Sim(3) · 2× ↔ 0.5×',
    line2: 'Shrink North · Grow Back',
    accent: '#b26d14',
  },
  {
    id: 'twin',
    numeral: 'SPECIMEN IV',
    title: 'TWIN HOOP S₃',
    line1: 'Sheet 2 ↔ Sheet 3',
    line2: 'Pass I First · AB ≠ BA',
    accent: '#9b2434',
  },
  {
    id: 'rp3',
    numeral: 'SPECIMEN V',
    title: 'ℝP³ SPHERE',
    line1: 'Antipodal · 180° Roll',
    line2: 'Upside Down · det +1',
    accent: '#6e36a8',
  },
  {
    id: 'bag',
    numeral: 'SPECIMEN VI',
    title: 'BAG OF GOLD',
    line1: '~71× Bigger Inside',
    line2: 'Walk Into the Rotunda',
    accent: '#1c7864',
  },
  {
    id: 'wormhole',
    numeral: 'SPECIMEN VII',
    title: 'MIRROR WORMHOLE',
    line1: 'Curved Throat · det −1',
    line2: 'Twin Spheres · Lensed',
    accent: '#24589c',
  },
];

function makeSpecimenPlaqueTexture(spec: SpecimenPlaqueSpec): THREE.CanvasTexture {
  const W = 512;
  const H = 320;
  const [c, ctx] = makeCanvas(W, H);

  // Dark bronze bezel + parchment marble tablet + gilt inner frame
  ctx.fillStyle = '#3a2c20';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#f8f2e4';
  ctx.fillRect(14, 14, W - 28, H - 28);
  ctx.strokeStyle = '#be9042';
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 24, W - 48, H - 48);

  // Header ribbon
  ctx.fillStyle = spec.accent;
  ctx.fillRect(30, 30, W - 60, 56);
  ctx.fillStyle = '#fcf8ef';
  ctx.font = 'bold 28px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(spec.numeral, W * 0.5, 59);

  // Title
  ctx.fillStyle = '#241b13';
  ctx.font = 'bold 42px Georgia, "Times New Roman", serif';
  ctx.fillText(spec.title, W * 0.5, 134);

  // Gold divider
  ctx.fillStyle = '#be9042';
  ctx.fillRect(58, 166, W - 116, 3);

  // Two clear lines
  ctx.fillStyle = '#4e3822';
  ctx.font = 'bold 28px Georgia, "Times New Roman", serif';
  ctx.fillText(spec.line1, W * 0.5, 206);

  ctx.fillStyle = spec.accent;
  ctx.font = 'bold 25px Georgia, "Times New Roman", serif';
  ctx.fillText(spec.line2, W * 0.5, 246);

  // Chiral bottom-right arrow (flips unmistakably in Mirror world!)
  ctx.fillStyle = '#8b6832';
  ctx.fillRect(54, 276, W - 134, 5);
  ctx.beginPath();
  ctx.moveTo(W - 84, 267);
  ctx.lineTo(W - 52, 278.5);
  ctx.lineTo(W - 84, 290);
  ctx.closePath();
  ctx.fill();

  return finalizeTex(c, false);
}

export function makeLevelBadgeTexture(story: number, accent: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 128);
  ctx.fillStyle = '#382a1e';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#f5eedf';
  ctx.fillRect(8, 8, 240, 112);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 5;
  ctx.strokeRect(14, 14, 228, 100);
  ctx.fillStyle = accent;
  ctx.font = 'bold 44px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const sign = story > 0 ? `+${story}` : `${story}`;
  ctx.fillText(`LEVEL ${sign}`, 128, 66);
  return finalizeTex(c, false);
}

export interface SurgeryMaterials {
  // Paving & ground per sheet
  pavingSheet0: THREE.MeshStandardMaterial;
  pavingSheet1: THREE.MeshStandardMaterial;
  pavingSheet2: THREE.MeshStandardMaterial;
  lawnSheet0: THREE.MeshStandardMaterial;
  lawnSheet1: THREE.MeshStandardMaterial;
  lawnSheet2: THREE.MeshStandardMaterial;
  // Architectural stone & masonry
  limestone: THREE.MeshStandardMaterial;
  warmStone: THREE.MeshStandardMaterial;
  darkSlate: THREE.MeshStandardMaterial;
  jadeStone: THREE.MeshStandardMaterial;
  indigoMarble: THREE.MeshStandardMaterial;
  terracotta: THREE.MeshStandardMaterial;
  cobaltCeramic: THREE.MeshStandardMaterial;
  crimsonLacquer: THREE.MeshStandardMaterial;
  creamMarble: THREE.MeshStandardMaterial;
  // Metals & natural accents
  bronze: THREE.MeshStandardMaterial;
  gildedGold: THREE.MeshStandardMaterial;
  brushedSilver: THREE.MeshStandardMaterial;
  amethystTrim: THREE.MeshStandardMaterial;
  cedarBark: THREE.MeshStandardMaterial;
  cedarFoliage: THREE.MeshStandardMaterial;
  jadeFoliage: THREE.MeshStandardMaterial;
  water: THREE.MeshStandardMaterial;
  sconceGlow: THREE.MeshStandardMaterial;
  // Signage & markers
  helloSign: THREE.MeshStandardMaterial;
  southLintel: THREE.MeshStandardMaterial;
  northLintel: THREE.MeshStandardMaterial;
  clockDial: THREE.MeshStandardMaterial;
  compassRose: THREE.MeshStandardMaterial;
  westBanner: THREE.MeshStandardMaterial;
  eastBanner: THREE.MeshStandardMaterial;
  markerF: THREE.MeshStandardMaterial;
  // Arboretum specimen plaques by id
  plaques: Record<string, THREE.MeshStandardMaterial>;
  // Track textures & materials for clean disposal
  dispose: () => void;
}

export function createSurgeryMaterials(): SurgeryMaterials {
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];

  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const pav0Tex = trackTex(makeFlagstoneTexture('#ddd1bc', '#d0c2a9', '#8a7b64', 'rgba(120,104,84,0.16)', 101, 4));
  pav0Tex.repeat.set(16, 16);
  const pav1Tex = trackTex(makeFlagstoneTexture('#395054', '#2e4347', '#1c2b2e', 'rgba(130,215,190,0.14)', 202, 4));
  pav1Tex.repeat.set(16, 16);
  const pav2Tex = trackTex(makeFlagstoneTexture('#363252', '#2b2844', '#181529', 'rgba(210,120,150,0.14)', 303, 4));
  pav2Tex.repeat.set(16, 16);

  const lawn0Tex = trackTex(makeLawnTexture('#4f7e49', '#457140', 404));
  lawn0Tex.repeat.set(12, 12);
  const lawn1Tex = trackTex(makeLawnTexture('#215d52', '#1a4f45', 505));
  lawn1Tex.repeat.set(12, 12);
  const lawn2Tex = trackTex(makeLawnTexture('#5a2234', '#4a1b2b', 606));
  lawn2Tex.repeat.set(12, 12);

  const ashlarTex = trackTex(makeAshlarTexture('#d8cbb5', '#877862', 707));
  ashlarTex.repeat.set(4, 2);

  const helloTex = trackTex(makeHelloTexture());
  const southTex = trackTex(makeLintelTexture('SOUTH', '#a4432a'));
  const northTex = trackTex(makeLintelTexture('NORTH', '#29578c'));
  const clockTex = trackTex(makeClockTexture());
  const compassTex = trackTex(makeCompassTexture());
  const westTex = trackTex(makeBannerTexture('WEST', '#8f3024', '#f7edd9', '#e2b25c'));
  const eastTex = trackTex(makeBannerTexture('EAST', '#1e5b4c', '#f5ebd6', '#d8a646'));
  const markerTex = trackTex(makeMarkerFTexture());

  const plaques: Record<string, THREE.MeshStandardMaterial> = {};
  for (const spec of ARBORETUM_PLAQUE_SPECS) {
    const t = trackTex(makeSpecimenPlaqueTexture(spec));
    plaques[spec.id] = trackMat(new THREE.MeshStandardMaterial({
      map: t,
      roughness: 0.48,
      metalness: 0.08,
    }));
  }

  return {
    pavingSheet0: trackMat(new THREE.MeshStandardMaterial({ map: pav0Tex, roughness: 0.86, metalness: 0.03 })),
    pavingSheet1: trackMat(new THREE.MeshStandardMaterial({ map: pav1Tex, roughness: 0.72, metalness: 0.08 })),
    pavingSheet2: trackMat(new THREE.MeshStandardMaterial({ map: pav2Tex, roughness: 0.68, metalness: 0.12 })),
    lawnSheet0: trackMat(new THREE.MeshStandardMaterial({ map: lawn0Tex, roughness: 0.94, metalness: 0.0 })),
    lawnSheet1: trackMat(new THREE.MeshStandardMaterial({ map: lawn1Tex, roughness: 0.88, metalness: 0.02 })),
    lawnSheet2: trackMat(new THREE.MeshStandardMaterial({ map: lawn2Tex, roughness: 0.85, metalness: 0.04 })),

    limestone: trackMat(new THREE.MeshStandardMaterial({ map: ashlarTex, color: 0xe8decb, roughness: 0.82, metalness: 0.04 })),
    warmStone: trackMat(new THREE.MeshStandardMaterial({ color: 0xd6c7ae, roughness: 0.80, metalness: 0.04 })),
    darkSlate: trackMat(new THREE.MeshStandardMaterial({ color: 0x353c46, roughness: 0.62, metalness: 0.16 })),
    jadeStone: trackMat(new THREE.MeshStandardMaterial({ color: 0x2a7a68, roughness: 0.44, metalness: 0.14 })),
    indigoMarble: trackMat(new THREE.MeshStandardMaterial({ color: 0x2e3566, roughness: 0.40, metalness: 0.18 })),
    terracotta: trackMat(new THREE.MeshStandardMaterial({ color: 0xb45234, roughness: 0.78, metalness: 0.05 })),
    cobaltCeramic: trackMat(new THREE.MeshStandardMaterial({ color: 0x24518c, roughness: 0.34, metalness: 0.15 })),
    crimsonLacquer: trackMat(new THREE.MeshStandardMaterial({ color: 0x9c2632, roughness: 0.36, metalness: 0.14 })),
    creamMarble: trackMat(new THREE.MeshStandardMaterial({ color: 0xf0e7d6, roughness: 0.42, metalness: 0.06 })),

    bronze: trackMat(new THREE.MeshStandardMaterial({ color: 0x9c6e32, roughness: 0.34, metalness: 0.82 })),
    gildedGold: trackMat(new THREE.MeshStandardMaterial({ color: 0xd9a844, roughness: 0.26, metalness: 0.88, emissive: 0x332106, emissiveIntensity: 0.28 })),
    brushedSilver: trackMat(new THREE.MeshStandardMaterial({ color: 0xcfd6e2, roughness: 0.24, metalness: 0.90, emissive: 0x162030, emissiveIntensity: 0.22 })),
    amethystTrim: trackMat(new THREE.MeshStandardMaterial({ color: 0x7b47b8, roughness: 0.30, metalness: 0.65, emissive: 0x240f40, emissiveIntensity: 0.35 })),
    cedarBark: trackMat(new THREE.MeshStandardMaterial({ color: 0x5c3e28, roughness: 0.92, metalness: 0.0 })),
    cedarFoliage: trackMat(new THREE.MeshStandardMaterial({ color: 0x2c5c34, roughness: 0.86, metalness: 0.0 })),
    jadeFoliage: trackMat(new THREE.MeshStandardMaterial({ color: 0x1e6b58, roughness: 0.78, metalness: 0.04 })),
    water: trackMat(new THREE.MeshStandardMaterial({ color: 0x2a7d8a, roughness: 0.14, metalness: 0.42, emissive: 0x0a2b34, emissiveIntensity: 0.32 })),
    sconceGlow: trackMat(new THREE.MeshStandardMaterial({ color: 0xffe4aa, emissive: 0xffb347, emissiveIntensity: 1.6, roughness: 0.25 })),

    helloSign: trackMat(new THREE.MeshStandardMaterial({ map: helloTex, roughness: 0.48, metalness: 0.05 })),
    southLintel: trackMat(new THREE.MeshStandardMaterial({ map: southTex, roughness: 0.54, metalness: 0.05 })),
    northLintel: trackMat(new THREE.MeshStandardMaterial({ map: northTex, roughness: 0.54, metalness: 0.05 })),
    clockDial: trackMat(new THREE.MeshStandardMaterial({ map: clockTex, roughness: 0.38, metalness: 0.1 })),
    compassRose: trackMat(new THREE.MeshStandardMaterial({ map: compassTex, roughness: 0.76, metalness: 0.05 })),
    westBanner: trackMat(new THREE.MeshStandardMaterial({ map: westTex, roughness: 0.62, metalness: 0.05 })),
    eastBanner: trackMat(new THREE.MeshStandardMaterial({ map: eastTex, roughness: 0.62, metalness: 0.05 })),
    markerF: trackMat(new THREE.MeshStandardMaterial({ map: markerTex, roughness: 0.42, metalness: 0.08, side: THREE.DoubleSide })),
    plaques,

    dispose: () => {
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
