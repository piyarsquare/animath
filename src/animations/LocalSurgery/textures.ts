/**
 * Crisp 2D CanvasTexture atlas (1024x1024, 4x4 grid of 256x256 tiles) for all
 * readable chiral signs, clock face, compass rose, F-markers, and Portal
 * Arboretum museum specimen plaques.
 *
 * Tile layout (col in 0..3, row 0 = TOP strip of canvas / v in [0.75, 1.0],
 * row 3 = BOTTOM strip / v in [0.0, 0.25] with Three.js flipY = true):
 *   Row 0: (0,0) HELLO   | (1,0) SOUTH     | (2,0) NORTH     | (3,0) Analog Clock
 *   Row 1: (0,1) WEST    | (1,1) EAST      | (2,1) Compass   | (3,1) Marker F
 *   Row 2: (0,2) I Ring  | (1,2) II Mirror | (2,2) III Scale | (3,2) IV Twin Hoop S3
 *   Row 3: (0,3) V RP3   | (1,3) VI Bag    | (2,3) VII Worm. | (3,3) Arboretum Welcome
 */

import * as THREE from 'three';

function drawBevelFrame(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  bg: string,
  border: string,
  innerBorder: string,
): void {
  ctx.fillStyle = border;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = bg;
  ctx.fillRect(x + 12, y + 12, w - 24, h - 24);
  ctx.strokeStyle = innerBorder;
  ctx.lineWidth = 4;
  ctx.strokeRect(x + 20, y + 20, w - 40, h - 40);
}

function drawTileHello(ctx: CanvasRenderingContext2D, ox: number, oy: number, S: number): void {
  // Mapped onto a ~2:1 wide board (3.24m x 1.58m), so draw glyphs horizontally pre-condensed by ~0.55x
  drawBevelFrame(ctx, ox, oy, S, S, '#f4ebd8', '#6b4c26', '#b8883c');
  ctx.save();
  ctx.translate(ox + S * 0.5, oy + S * 0.5);
  ctx.scale(0.54, 1.0);
  // Subtle left crescent (chiral accent)
  ctx.fillStyle = '#244d84';
  ctx.beginPath();
  ctx.arc(-155, -62, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f4ebd8';
  ctx.beginPath();
  ctx.arc(-144, -66, 18, 0, Math.PI * 2);
  ctx.fill();
  // Subtle right 6-point star (asymmetric counterpart)
  ctx.fillStyle = '#a83424';
  ctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    const r = i % 2 === 0 ? 22 : 9;
    const px = 155 + Math.cos(a) * r;
    const py = -62 + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  // Main readable serif text
  ctx.fillStyle = '#7e2219';
  ctx.font = 'bold 92px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('HELLO', 0, 12);

  // Asymmetric small directional footer arrow pointing right
  ctx.fillStyle = '#5c4020';
  ctx.fillRect(-150, 74, 265, 8);
  ctx.beginPath();
  ctx.moveTo(110, 60);
  ctx.lineTo(155, 78);
  ctx.lineTo(110, 96);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawTileLintel(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  S: number,
  word: 'SOUTH' | 'NORTH',
  accent: string,
): void {
  // Mapped onto a ~2.8:1 wide lintel plaque (2.30m x 0.82m), so condense horizontally by ~0.38x
  drawBevelFrame(ctx, ox, oy, S, S, '#dfd3bc', '#4a3d2f', accent);
  ctx.fillStyle = accent;
  ctx.fillRect(ox + 16, oy + 18, 12, S - 36);

  ctx.save();
  ctx.translate(ox + S * 0.53, oy + S * 0.52);
  ctx.scale(0.38, 1.0);
  ctx.fillStyle = '#261d14';
  ctx.font = 'bold 126px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(word, 0, 0);
  ctx.restore();
}

function drawTileClock(ctx: CanvasRenderingContext2D, ox: number, oy: number, S: number): void {
  ctx.fillStyle = '#3b2c20';
  ctx.fillRect(ox, oy, S, S);
  const cx = ox + S * 0.5;
  const cy = oy + S * 0.5;
  const R = S * 0.44;

  // Bronze bezel + cream enamel dial
  ctx.fillStyle = '#b4873e';
  ctx.beginPath();
  ctx.arc(cx, cy, R + 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f6efe0';
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#3a2c1f';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, R - 5, 0, Math.PI * 2);
  ctx.stroke();

  // Hour ticks & bold Arabic numerals 1..12 (3 on right, 9 on left -> unmistakable under reflection!)
  ctx.fillStyle = '#231a12';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let h = 1; h <= 12; h++) {
    const ang = ((h - 3) / 12) * Math.PI * 2;
    const tx0 = cx + Math.cos(ang) * (R - 14);
    const ty0 = cy + Math.sin(ang) * (R - 14);
    const tx1 = cx + Math.cos(ang) * (R - 5);
    const ty1 = cy + Math.sin(ang) * (R - 5);
    ctx.strokeStyle = '#231a12';
    ctx.lineWidth = h % 3 === 0 ? 4 : 2;
    ctx.beginPath();
    ctx.moveTo(tx0, ty0);
    ctx.lineTo(tx1, ty1);
    ctx.stroke();

    const nx = cx + Math.cos(ang) * (R - 30);
    const ny = cy + Math.sin(ang) * (R - 30);
    ctx.font = h % 3 === 0 ? 'bold 28px Georgia, serif' : 'bold 19px Georgia, serif';
    ctx.fillStyle = h === 3 ? '#9a271c' : h === 9 ? '#1f4f8a' : '#231a12';
    ctx.fillText(String(h), nx, ny);
  }

  // Asymmetric hands: hour hand at 10, minute hand at 2, red second hand at 4
  const drawHand = (hoursPos: number, len: number, width: number, color: string) => {
    const a = ((hoursPos - 3) / 12) * Math.PI * 2;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(a) * 14, cy - Math.sin(a) * 14);
    ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    ctx.stroke();
  };
  drawHand(10.17, R * 0.48, 8, '#1e1710');
  drawHand(2.0, R * 0.72, 5, '#1e1710');
  drawHand(4.3, R * 0.76, 2.5, '#b82c1e');

  ctx.fillStyle = '#b4873e';
  ctx.beginPath();
  ctx.arc(cx, cy, 8, 0, Math.PI * 2);
  ctx.fill();
}

function drawTileBanner(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  S: number,
  word: 'WEST' | 'EAST',
  bg: string,
  fg: string,
  accent: string,
): void {
  drawBevelFrame(ctx, ox, oy, S, S, bg, '#3c2e22', accent);
  ctx.fillStyle = fg;
  ctx.font = 'bold 66px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(word, ox + S * 0.5, oy + S * 0.46);

  // Asymmetric lower bar + dot on right
  ctx.fillStyle = accent;
  ctx.fillRect(ox + 44, oy + S * 0.71, S - 108, 8);
  ctx.beginPath();
  ctx.arc(ox + S - 52, oy + S * 0.71 + 4, 11, 0, Math.PI * 2);
  ctx.fill();
}

function drawTileCompass(ctx: CanvasRenderingContext2D, ox: number, oy: number, S: number): void {
  // Warm courtyard stone medallion
  ctx.fillStyle = '#c8bca6';
  ctx.fillRect(ox, oy, S, S);
  const cx = ox + S * 0.5;
  const cy = oy + S * 0.5;
  const R = S * 0.45;

  ctx.fillStyle = '#dfd5c3';
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#6c583f';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, R - 4, 0, Math.PI * 2);
  ctx.stroke();

  // 8-point compass rose star (North crimson, East gold, West slate-blue)
  const drawPoint = (ang: number, len: number, halfW: number, colL: string, colR: string) => {
    const tipX = cx + Math.cos(ang) * len;
    const tipY = cy + Math.sin(ang) * len;
    const lX = cx + Math.cos(ang - Math.PI / 2) * halfW;
    const lY = cy + Math.sin(ang - Math.PI / 2) * halfW;
    const rX = cx + Math.cos(ang + Math.PI / 2) * halfW;
    const rY = cy + Math.sin(ang + Math.PI / 2) * halfW;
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

  // Diagonal minor points
  for (let i = 0; i < 4; i++) {
    drawPoint((i * Math.PI) / 2 + Math.PI / 4, R * 0.48, 12, '#8b7a62', '#645440');
  }
  // Cardinal points: N (top = -pi/2), E (right = 0), S (bottom = +pi/2), W (left = pi)
  drawPoint(-Math.PI / 2, R * 0.68, 18, '#b53124', '#7a1c14');
  drawPoint(0, R * 0.60, 15, '#c69334', '#855c18');
  drawPoint(Math.PI / 2, R * 0.60, 15, '#5b5247', '#352e27');
  drawPoint(Math.PI, R * 0.60, 15, '#2b5f9e', '#1a3c66');

  // Bold cardinal letters (E right, W left — immediately swaps when mirrored!)
  ctx.font = 'bold 34px Georgia, serif';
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
}

function drawTileMarkerF(ctx: CanvasRenderingContext2D, ox: number, oy: number, S: number): void {
  // Chiral F-marker: cyan left edge, magenta right edge, bold asymmetric F
  ctx.fillStyle = '#1d1b1a';
  ctx.fillRect(ox, oy, S, S);
  // Cyan left bar
  ctx.fillStyle = '#38c8df';
  ctx.fillRect(ox, oy, 32, S);
  // Magenta right bar
  ctx.fillStyle = '#e6528f';
  ctx.fillRect(ox + S - 32, oy, 32, S);
  // Subtle ivory border
  ctx.strokeStyle = '#d8bc78';
  ctx.lineWidth = 6;
  ctx.strokeRect(ox + 36, oy + 12, S - 72, S - 24);

  // Bold F (chiral letter!)
  ctx.fillStyle = '#f6efe0';
  ctx.font = 'bold 148px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('F', ox + S * 0.5, oy + S * 0.56);

  // Small top-right arrow pointing right
  ctx.fillStyle = '#e6528f';
  ctx.beginPath();
  ctx.moveTo(ox + S * 0.58, oy + 36);
  ctx.lineTo(ox + S * 0.78, oy + 52);
  ctx.lineTo(ox + S * 0.58, oy + 68);
  ctx.closePath();
  ctx.fill();
}

function drawTileSpecimenPlaque(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  S: number,
  numeral: string,
  title: string,
  line1: string,
  line2: string,
  accent: string,
): void {
  // Mapped onto a ~1.6:1 museum plaque (1.44m x 0.90m), so pre-condense text horizontally ~0.68x
  drawBevelFrame(ctx, ox, oy, S, S, '#f7f1e3', '#3b2e22', '#b98b3e');

  // Top color-coded specimen header ribbon
  ctx.fillStyle = accent;
  ctx.fillRect(ox + 22, oy + 22, S - 44, 46);

  ctx.save();
  ctx.translate(ox + S * 0.5, oy + 45);
  ctx.scale(0.72, 1.0);
  ctx.fillStyle = '#fbf7ee';
  ctx.font = 'bold 28px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(numeral, 0, 0);
  ctx.restore();

  // Main specimen title (generous breathing margins inside the gold frame)
  ctx.save();
  ctx.translate(ox + S * 0.5, oy + 108);
  ctx.scale(0.56, 1.0);
  ctx.fillStyle = '#241b13';
  ctx.font = 'bold 38px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 0, 0);
  ctx.restore();

  // Thin gilt divider
  ctx.fillStyle = '#b98b3e';
  ctx.fillRect(ox + 34, oy + 136, S - 68, 3);

  // Two crisp botanical-museum descriptor lines
  ctx.save();
  ctx.translate(ox + S * 0.5, oy + 166);
  ctx.scale(0.68, 1.0);
  ctx.fillStyle = '#523b24';
  ctx.font = 'bold 26px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(line1, 0, 0);
  ctx.restore();

  ctx.save();
  ctx.translate(ox + S * 0.5, oy + 200);
  ctx.scale(0.68, 1.0);
  ctx.fillStyle = accent;
  ctx.font = 'bold 23px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(line2, 0, 0);
  ctx.restore();

  // Small chiral corner arrow (bottom-right) so mirror reflection is immediately obvious!
  ctx.fillStyle = '#8b6832';
  ctx.fillRect(ox + 36, oy + 224, S - 92, 4);
  ctx.beginPath();
  ctx.moveTo(ox + S - 58, oy + 217);
  ctx.lineTo(ox + S - 36, oy + 226);
  ctx.lineTo(ox + S - 58, oy + 235);
  ctx.closePath();
  ctx.fill();
}

export function createSignAtlasTexture(): THREE.CanvasTexture {
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = S * 4;
  canvas.height = S * 4;
  const ctx = canvas.getContext('2d')!;

  // Row 0 (y = 0..256 in canvas -> v = 0.75..1.00 in WebGL with flipY = true)
  drawTileHello(ctx, 0 * S, 0 * S, S);
  drawTileLintel(ctx, 1 * S, 0 * S, S, 'SOUTH', '#a4432a');
  drawTileLintel(ctx, 2 * S, 0 * S, S, 'NORTH', '#29578c');
  drawTileClock(ctx, 3 * S, 0 * S, S);

  // Row 1 (y = 256..512 -> v = 0.50..0.75)
  drawTileBanner(ctx, 0 * S, 1 * S, S, 'WEST', '#8f3024', '#f7edd9', '#e2b25c');
  drawTileBanner(ctx, 1 * S, 1 * S, S, 'EAST', '#1e5b4c', '#f5ebd6', '#d8a646');
  drawTileCompass(ctx, 2 * S, 1 * S, S);
  drawTileMarkerF(ctx, 3 * S, 1 * S, S);

  // Row 2 (y = 512..768 -> v = 0.25..0.50): Arboretum Specimen Plaques I - IV
  drawTileSpecimenPlaque(ctx, 0 * S, 2 * S, S, 'SPECIMEN I', 'BRANCHED RING', 'Sheet 1 <-> Sheet 2', 'Zero Lensing · Step In', '#1f7a5c');
  drawTileSpecimenPlaque(ctx, 1 * S, 2 * S, S, 'SPECIMEN II', 'MIRROR DOOR', 'Handedness det -1', 'Zero Lensing · Twin Frame', '#a8471e');
  drawTileSpecimenPlaque(ctx, 2 * S, 2 * S, S, 'SPECIMEN III', 'SCALE PORTAL', 'Sim(3) · 2x <-> 0.5x', 'Shrink West · Grow Back', '#b26d14');
  drawTileSpecimenPlaque(ctx, 3 * S, 2 * S, S, 'SPECIMEN IV', 'TWIN HOOP S3', 'Sheet 2 <-> Sheet 3', 'Pass I First · AB != BA', '#9b2434');

  // Row 3 (y = 768..1024 -> v = 0.00..0.25): Arboretum Specimen Plaques V - VII + Welcome
  drawTileSpecimenPlaque(ctx, 0 * S, 3 * S, S, 'SPECIMEN V', 'RP3 SPHERE', 'Antipodal · 180° Roll', 'Upside Down · det +1', '#6e36a8');
  drawTileSpecimenPlaque(ctx, 1 * S, 3 * S, S, 'SPECIMEN VI', 'BAG OF GOLD', '71x Bigger Inside', 'Walk Into the Rotunda', '#1c7864');
  drawTileSpecimenPlaque(ctx, 2 * S, 3 * S, S, 'SPECIMEN VII', 'WORMHOLE', 'Curved Throat · det -1', 'Twin Spheres · Lensed', '#24589c');
  drawTileSpecimenPlaque(ctx, 3 * S, 3 * S, S, 'ARBORETUM', '7 PORTALS', 'Walk & Stack Effects', 'I-II S · III-IV W/E · V-VII N', '#52381d');

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
