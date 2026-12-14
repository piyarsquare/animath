import * as THREE from 'three';

/**
 * Woven Persian-style **rug** for the furnished Rooms decor — deep madder-crimson
 * field, navy/gold/cream geometric borders, stepped center medallions, warp/weft
 * thread texture, and an **asymmetric crescent-and-compass emblem** toward one end
 * so rotated vs mirror-flipped copies read immediately on the floor.
 */
export function rugTexture(): THREE.CanvasTexture {
  const w = 512, h = 340;
  const cvs = document.createElement('canvas');
  cvs.width = w; cvs.height = h;
  const ctx = cvs.getContext('2d')!;

  // Base crimson field with subtle warm center richness
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 20, w * 0.5, h * 0.5, w * 0.62);
  bg.addColorStop(0, '#8d2d27');
  bg.addColorStop(0.7, '#73231f');
  bg.addColorStop(1, '#581917');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Outer indigo guard band + gold trim + cream main border
  ctx.strokeStyle = '#1d2740'; ctx.lineWidth = 22;
  ctx.strokeRect(18, 18, w - 36, h - 36);
  ctx.strokeStyle = '#d4aa5e'; ctx.lineWidth = 3;
  ctx.strokeRect(29, 29, w - 58, h - 58);
  ctx.strokeStyle = '#e4cfa2'; ctx.lineWidth = 10;
  ctx.strokeRect(39, 39, w - 78, h - 78);
  ctx.strokeStyle = '#9c3424'; ctx.lineWidth = 3;
  ctx.strokeRect(48, 48, w - 96, h - 96);

  // Border geometric dots along top & bottom guard band
  ctx.fillStyle = '#dfc184';
  for (let x = 28; x <= w - 28; x += 24) {
    ctx.beginPath(); ctx.arc(x, 18, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(x, h - 18, 3.2, 0, Math.PI * 2); ctx.fill();
  }
  for (let y = 28; y <= h - 28; y += 24) {
    ctx.beginPath(); ctx.arc(18, y, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(w - 18, y, 3.2, 0, Math.PI * 2); ctx.fill();
  }

  // Three stepped medallions along the spine
  const drawMedallion = (cx: number, cy: number, rx: number, ry: number) => {
    ctx.fillStyle = '#1e2c48';
    ctx.beginPath();
    ctx.moveTo(cx, cy - ry); ctx.lineTo(cx + rx, cy); ctx.lineTo(cx, cy + ry); ctx.lineTo(cx - rx, cy);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#e2c78c'; ctx.lineWidth = 3; ctx.stroke();

    ctx.fillStyle = '#c8843b';
    ctx.beginPath();
    ctx.moveTo(cx, cy - ry * 0.56); ctx.lineTo(cx + rx * 0.56, cy); ctx.lineTo(cx, cy + ry * 0.56); ctx.lineTo(cx - rx * 0.56, cy);
    ctx.closePath(); ctx.fill();

    ctx.fillStyle = '#efe0bc';
    ctx.beginPath();
    ctx.moveTo(cx, cy - ry * 0.24); ctx.lineTo(cx + rx * 0.24, cy); ctx.lineTo(cx, cy + ry * 0.24); ctx.lineTo(cx - rx * 0.24, cy);
    ctx.closePath(); ctx.fill();
  };
  drawMedallion(w * 0.5, h * 0.5, 62, 48);
  drawMedallion(w * 0.24, h * 0.5, 36, 28);
  drawMedallion(w * 0.76, h * 0.5, 36, 28);

  // Asymmetric chiral motif: golden crescent in top-left quadrant & compass pointer in bottom-right
  ctx.save();
  ctx.translate(w * 0.23, h * 0.29);
  ctx.fillStyle = '#e7c87e';
  ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#752420';
  ctx.beginPath(); ctx.arc(6, -3, 12, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  // Asymmetric 8-point rosette in opposite corner (different shape → breaks 180° & mirror symmetry)
  ctx.save();
  ctx.translate(w * 0.79, h * 0.73);
  ctx.fillStyle = '#d9b56c';
  for (let i = 0; i < 8; i++) {
    ctx.save(); ctx.rotate((i * Math.PI) / 4);
    ctx.beginPath(); ctx.moveTo(0, -14); ctx.lineTo(3.5, 0); ctx.lineTo(0, 4); ctx.lineTo(-3.5, 0);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  // Subtle woven warp/weft thread grain
  ctx.fillStyle = 'rgba(255, 240, 215, 0.045)';
  for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
  ctx.fillStyle = 'rgba(20, 8, 6, 0.07)';
  for (let x = 0; x < w; x += 4) ctx.fillRect(x, 0, 1, h);

  const t = new THREE.CanvasTexture(cvs);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/**
 * Framed twilight oil **painting** — strongly chiral landscape: tall dark cypress
 * & stone hilltop tower on the LEFT, glowing low sun & shimmering river bend on
 * the RIGHT, with subtle canvas weave and painterly brushwork. Through a glide-
 * reflection doorway the copy hangs unmistakably mirror-reversed.
 */
export function pictureTexture(): THREE.CanvasTexture {
  const w = 384, h = 480;
  const cvs = document.createElement('canvas');
  cvs.width = w; cvs.height = h;
  const ctx = cvs.getContext('2d')!;

  // Rich twilight sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.72);
  sky.addColorStop(0, '#18244a');
  sky.addColorStop(0.38, '#384676');
  sky.addColorStop(0.72, '#c86e42');
  sky.addColorStop(1, '#f4c062');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Soft sunset glow & clouds biased right
  const sunX = w * 0.72, sunY = h * 0.48;
  const glow = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 130);
  glow.addColorStop(0, 'rgba(255, 245, 200, 0.95)');
  glow.addColorStop(0.25, 'rgba(255, 198, 108, 0.55)');
  glow.addColorStop(1, 'rgba(255, 140, 70, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Painterly horizontal cloud streaks
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 210, 145, 0.20)' : 'rgba(65, 52, 92, 0.24)';
    ctx.beginPath();
    ctx.ellipse(w * (0.28 + i * 0.11), h * (0.22 + (i % 3) * 0.08), 72 - i * 4, 10 + (i % 2) * 5, -0.06, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crisp golden sun disc (RIGHT — chiral landmark)
  ctx.fillStyle = '#fff1c2';
  ctx.beginPath(); ctx.arc(sunX, sunY, 32, 0, Math.PI * 2); ctx.fill();

  // Distant blue-violet ridge
  ctx.fillStyle = '#333b5c';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.62);
  ctx.quadraticCurveTo(w * 0.25, h * 0.50, w * 0.54, h * 0.61);
  ctx.quadraticCurveTo(w * 0.80, h * 0.69, w, h * 0.58);
  ctx.lineTo(w, h); ctx.closePath(); ctx.fill();

  // Midground warm olive hill
  ctx.fillStyle = '#304b3b';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.68);
  ctx.quadraticCurveTo(w * 0.34, h * 0.58, w * 0.62, h * 0.72);
  ctx.quadraticCurveTo(w * 0.85, h * 0.80, w, h * 0.71);
  ctx.lineTo(w, h); ctx.closePath(); ctx.fill();

  // Winding golden-lit river (sweeps from right horizon to lower-left — strongly chiral!)
  const riv = ctx.createLinearGradient(0, h * 0.65, 0, h);
  riv.addColorStop(0, '#f3be68');
  riv.addColorStop(0.55, '#c97c4a');
  riv.addColorStop(1, '#3d4f6e');
  ctx.fillStyle = riv;
  ctx.beginPath();
  ctx.moveTo(w * 0.68, h * 0.67);
  ctx.bezierCurveTo(w * 0.50, h * 0.73, w * 0.72, h * 0.82, w * 0.42, h);
  ctx.lineTo(w * 0.16, h);
  ctx.bezierCurveTo(w * 0.48, h * 0.83, w * 0.36, h * 0.74, w * 0.61, h * 0.67);
  ctx.closePath(); ctx.fill();

  // Foreground dark meadow + tall cypress tree & stone tower on the LEFT (chiral!)
  ctx.fillStyle = '#1e2e24';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, h * 0.75);
  ctx.quadraticCurveTo(w * 0.28, h * 0.72, w * 0.42, h);
  ctx.closePath(); ctx.fill();

  // Hilltop stone watchtower silhouette (LEFT)
  ctx.fillStyle = '#1d1c22';
  ctx.fillRect(w * 0.11, h * 0.49, 28, 128);
  ctx.fillRect(w * 0.095, h * 0.47, 39, 12);
  // Warm lit tower window
  ctx.fillStyle = '#ffcf76';
  ctx.fillRect(w * 0.135, h * 0.53, 8, 14);

  // Tall Mediterranean cypress beside the tower (LEFT)
  ctx.fillStyle = '#132017';
  ctx.beginPath();
  ctx.moveTo(w * 0.25, h * 0.34);
  ctx.bezierCurveTo(w * 0.29, h * 0.48, w * 0.31, h * 0.72, w * 0.27, h * 0.82);
  ctx.lineTo(w * 0.23, h * 0.82);
  ctx.bezierCurveTo(w * 0.19, h * 0.72, w * 0.21, h * 0.48, w * 0.25, h * 0.34);
  ctx.closePath(); ctx.fill();

  // Fine canvas weave + museum varnish vignette
  ctx.fillStyle = 'rgba(255, 245, 225, 0.035)';
  for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
  for (let x = 0; x < w; x += 3) ctx.fillRect(x, 0, 1, h);
  const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.28, w * 0.5, h * 0.5, w * 0.78);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(12,8,6,0.34)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  const t = new THREE.CanvasTexture(cvs);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/**
 * The footprint glyph — the classic orientation-test pair: an arrow with an
 * **F**, cyan on the print's left and magenta on its right. Because the print is
 * built from an explicit frame (forward, left, normal), the *handedness* of that
 * frame is the print's genuine chirality.
 */
export function footprintTexture(): THREE.CanvasTexture {
  const s = 128;
  const cvs = document.createElement('canvas');
  cvs.width = cvs.height = s;
  const ctx = cvs.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);

  const arrow = () => {
    ctx.beginPath();
    ctx.moveTo(s * 0.5, s * 0.05); // tip (forward = canvas top)
    ctx.lineTo(s * 0.86, s * 0.42);
    ctx.lineTo(s * 0.65, s * 0.42);
    ctx.lineTo(s * 0.65, s * 0.96);
    ctx.lineTo(s * 0.35, s * 0.96);
    ctx.lineTo(s * 0.35, s * 0.42);
    ctx.lineTo(s * 0.14, s * 0.42);
    ctx.closePath();
  };

  arrow(); ctx.fillStyle = '#33d6ff'; ctx.fill();
  ctx.save(); ctx.beginPath(); ctx.rect(s * 0.5, 0, s * 0.5, s); ctx.clip();
  arrow(); ctx.fillStyle = '#ff4fa3'; ctx.fill(); ctx.restore();
  arrow(); ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.stroke();

  ctx.font = `bold ${Math.round(s * 0.42)}px Arial, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.7)';
  ctx.strokeText('F', s * 0.5, s * 0.64);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('F', s * 0.5, s * 0.64);

  const t = new THREE.CanvasTexture(cvs);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/**
 * A face label — a big axis letter (X/Y/Z) in the pairing's color, with a glyph
 * for what the gluing does (↔ straight · ↻ turn · ⇋ flip).
 */
export function faceLabelTexture(letter: string, glyph: string, color: string): THREE.CanvasTexture {
  const s = 256;
  const cvs = document.createElement('canvas');
  cvs.width = cvs.height = s;
  const ctx = cvs.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(0,0,0,0.7)';
  ctx.font = `900 ${Math.round(s * 0.5)}px "Segoe UI", system-ui, sans-serif`;
  ctx.strokeText(letter, s / 2, s * 0.44); ctx.fillStyle = color; ctx.fillText(letter, s / 2, s * 0.44);
  ctx.font = `700 ${Math.round(s * 0.26)}px "Segoe UI", system-ui, sans-serif`;
  ctx.lineWidth = 6; ctx.strokeText(glyph, s / 2, s * 0.8); ctx.fillText(glyph, s / 2, s * 0.8);
  const t = new THREE.CanvasTexture(cvs);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/**
 * One opaque enameled sign plaque (used for the mantel "Hello" plaque and the
 * two-sided FRONT / BACK slab). Read head-on it reads forwards; seen by a
 * mirror-reversed walker it reads laterally reversed purely by geometry.
 */
export function signTexture(text: string, style: 'mantel' | 'diagnostic' = 'diagnostic'): THREE.CanvasTexture {
  const w = 512, h = 256;
  const cvs = document.createElement('canvas');
  cvs.width = w; cvs.height = h;
  const ctx = cvs.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  if (style === 'mantel') {
    grad.addColorStop(0, '#f5ead4');
    grad.addColorStop(0.5, '#efe0be');
    grad.addColorStop(1, '#e1cca0');
  } else {
    grad.addColorStop(0, '#f8f2e4');
    grad.addColorStop(1, '#eae0c8');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle parchment grain
  ctx.fillStyle = 'rgba(90, 62, 32, 0.04)';
  for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);

  // Outer brass/walnut double fillet border
  ctx.strokeStyle = style === 'mantel' ? '#4a2e16' : '#3a2c14';
  ctx.lineWidth = 12;
  ctx.strokeRect(6, 6, w - 12, h - 12);
  ctx.strokeStyle = style === 'mantel' ? '#b88936' : '#8a6c34';
  ctx.lineWidth = 3;
  ctx.strokeRect(18, 18, w - 36, h - 36);

  // Corner florets on mantel plaque
  if (style === 'mantel') {
    ctx.fillStyle = '#b88936';
    for (const [cx, cy] of [[30, 30], [w - 30, 30], [30, h - 30], [w - 30, h - 30]]) {
      ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI * 2); ctx.fill();
    }
  }

  const line = (text.trim() || '·').slice(0, 12);
  let size = style === 'mantel' ? h * 0.56 : h * 0.52;
  const font = (px: number) =>
    style === 'mantel'
      ? `700 ${Math.round(px)}px Georgia, "Times New Roman", serif`
      : `900 ${Math.round(px)}px "Segoe UI", system-ui, sans-serif`;
  ctx.font = font(size);
  const maxW = w * 0.80;
  const measured = ctx.measureText(line).width;
  if (measured > maxW) { size *= maxW / measured; ctx.font = font(size); }
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

  // Soft engraved gold shadow + deep crimson ink
  ctx.fillStyle = 'rgba(180, 138, 62, 0.45)';
  ctx.fillText(line, w / 2 + 2, h / 2 + 3);
  ctx.fillStyle = style === 'mantel' ? '#6d1a1a' : '#7a1d1d';
  ctx.fillText(line, w / 2, h / 2);

  const t = new THREE.CanvasTexture(cvs);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
