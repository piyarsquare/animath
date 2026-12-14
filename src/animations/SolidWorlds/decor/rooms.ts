import * as THREE from 'three';
import { axisIndex, type Axis, type SolidWorldSpec } from '../solidSchema';
import { rugTexture, pictureTexture, signTexture } from '../textures';
import {
  CraftMeshBuilder,
  buildKleinBottleGeometry,
  SURF_METAL,
  SURF_WOOD,
  SURF_GLAZE,
  SURF_STONE,
  SURF_WAX,
  SURF_GLASS,
  SURF_EMISSIVE,
  AUX_FLOOR_CEIL,
  AUX_ASHLAR,
  AUX_WALL_PLASTER,
  AUX_LINEN,
  AUX_EMBERS,
  AUX_LEAF,
  type CraftSpec,
} from '../geometry/meshBuilder';
import type { FlameSpec } from '../shaders/craftShader';
import type { QualityLevel } from '../engineTypes';

/**
 * Solid Worlds — Crafted Rooms & Diagnostic decor builders.
 *
 * Builds the fundamental cube into a small set of merged `BufferGeometry` buckets
 * (1 opaque furniture/trim bucket, 1 walls bucket, 1 floor/ceiling shell bucket,
 * 1 refractive glass bucket, textured plaques/rug/painting, and 1 animated flame
 * quad buffer). Every bucket becomes a single `InstancedMesh` across all `N`
 * deck-translates — cutting draw calls from ~100 down to ~8 while delivering
 * real wood grain, conductor metals, clearcoat glazes, refractive glass, and
 * cell-space candle & hearth shadows.
 *
 * All topological invariants from the original Rooms design are preserved:
 *  - Only the three −axis shell faces are authored; +axis faces are supplied
 *    by neighboring copies via the deck-group instancing.
 *  - Archways, floor trapdoor, and steel ceiling ducts sit off-center so turns,
 *    screws, and mirror flips visibly shift openings across boundaries.
 *  - Every piece of furniture carries deliberate asymmetry (left/right mantel
 *    garniture, leaning books, angled desk chair, chiral painting & rug, Hello
 *    plaque) so copies and mirror images are immediately distinguishable.
 */

export interface RoomPalette {
  wallX: number; wallY: number; wallZ: number;
  wood: number; woodDark: number; stone: number; darkBack: number;
  gold: number; metal: number; candle: number; pot: number; leaf: number; klein: number;
  books: number[];
}

const ROOM_FALLBACK: RoomPalette = {
  wallX: 0x7c5b50, wallY: 0x526b5c, wallZ: 0x506178,
  wood: 0x73492a, woodDark: 0x452916, stone: 0x9b9184, darkBack: 0x2a1c15,
  gold: 0xd4a44a, metal: 0x8f9499, candle: 0xf4ead2, pot: 0xa85538, leaf: 0x3b7640, klein: 0x4bc5be,
  books: [0x9e322b, 0x2c5c8f, 0x3c7548, 0xb88635, 0x674282, 0x7c4e2d],
};

let RPAL: RoomPalette = ROOM_FALLBACK;
export function setRoomPalette(p: RoomPalette): void { RPAL = p; }
export function getRoomPalette(): RoomPalette { return RPAL; }

export interface TexturedPart {
  geo: THREE.BufferGeometry;
  texture: THREE.Texture;
  floor?: boolean;
  signBoost?: number;
  surf?: number;
  gloss?: number;
  aux?: number;
}

export interface RoomDecorResult {
  opaqueGeo: THREE.BufferGeometry | null;
  shadowCasterGeo: THREE.BufferGeometry | null;
  wallsGeo: THREE.BufferGeometry | null;
  floorShellGeo: THREE.BufferGeometry | null;
  glassGeo: THREE.BufferGeometry | null;
  texturedParts: TexturedPart[];
  flames: FlameSpec[];
  lightPositions: [
    [number, number, number],
    [number, number, number],
    [number, number, number],
    [number, number, number],
  ];
  chandelierShadowCam: { pos: [number, number, number]; target: [number, number, number]; fov: number };
  hearthShadowCam: { pos: [number, number, number]; target: [number, number, number]; fov: number };
}

export interface DecorBuildOpts {
  spec: SolidWorldSpec;
  size: number;
  U: number;
  h: number;
  quality: QualityLevel;
}

/** Build a textured quad with full craft attributes (position, normal, uv, aCol, aTan, aMat). */
function makeTexturedQuad(
  w: number,
  h: number,
  matrix: THREE.Matrix4,
  surf = SURF_STONE,
  gloss = 0.15,
  aux = 0,
): THREE.BufferGeometry {
  const b = new CraftMeshBuilder();
  const plane = new THREE.PlaneGeometry(w, h);
  b.addGeometry(plane, { color: 0xffffff, surf, metal: 0, gloss, aux }, matrix, [1, 0, 0], 0);
  plane.dispose();
  return b.build();
}

const localM = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
  new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z);

/** Quality-scaled tessellation helper — keeps triangle budgets phone-friendly across N copies. */
function qSeg(base: number, quality: QualityLevel): number {
  const scale = quality === 0 ? 0.45 : quality === 1 ? 0.62 : quality === 2 ? 0.82 : 1.15;
  return Math.max(5, Math.round(base * scale));
}

export function buildRoomsDecor(opts: DecorBuildOpts): RoomDecorResult {
  const { U: u, h, quality } = opts;
  const H = h, F = -h;

  const opaque = new CraftMeshBuilder();
  const shadow = new CraftMeshBuilder();
  const walls = new CraftMeshBuilder();
  const floorShell = new CraftMeshBuilder();
  const glass = new CraftMeshBuilder();
  const texturedParts: TexturedPart[] = [];
  const flames: FlameSpec[] = [];

  // Authentic physical materials (brass, copper, brushed steel, walnut, oak, glaze, stone, wax, glass)
  const MAT_WOOD: CraftSpec = { color: RPAL.wood, surf: SURF_WOOD, metal: 0, gloss: 0.32 };
  const MAT_WOOD_DARK: CraftSpec = { color: RPAL.woodDark, surf: SURF_WOOD, metal: 0, gloss: 0.36 };
  const MAT_WOOD_POLISH: CraftSpec = { color: 0x5c361c, surf: SURF_WOOD, metal: 0, gloss: 0.52 };
  const MAT_CHARRED: CraftSpec = { color: 0x241710, surf: SURF_WOOD, metal: 0, gloss: 0.08 };
  const MAT_BRASS: CraftSpec = { color: 0xd9a74a, surf: SURF_METAL, metal: 1.0, gloss: 0.82 };
  const MAT_BRASS_SATIN: CraftSpec = { color: 0xc99842, surf: SURF_METAL, metal: 1.0, gloss: 0.62 };
  const MAT_COPPER: CraftSpec = { color: 0xd07446, surf: SURF_METAL, metal: 1.0, gloss: 0.78 };
  const MAT_STEEL: CraftSpec = { color: 0x869099, surf: SURF_METAL, metal: 0.92, gloss: 0.55 };
  const MAT_IRON: CraftSpec = { color: 0x26282c, surf: SURF_METAL, metal: 0.85, gloss: 0.35 };
  const MAT_STONE: CraftSpec = { color: RPAL.stone, surf: SURF_STONE, metal: 0, gloss: 0.14, aux: AUX_ASHLAR };
  const MAT_FIREBRICK: CraftSpec = { color: 0x3b261d, surf: SURF_STONE, metal: 0, gloss: 0.08, aux: AUX_ASHLAR };
  const MAT_EMBERS: CraftSpec = { color: 0xff6a1a, surf: SURF_EMISSIVE, metal: 0, gloss: 0.1, aux: AUX_EMBERS };
  const MAT_LAMP_SHADE: CraftSpec = { color: 0x62b87c, surf: SURF_EMISSIVE, metal: 0, gloss: 0.85 };
  const MAT_WAX: CraftSpec = { color: RPAL.candle, surf: SURF_WAX, metal: 0, gloss: 0.28 };
  const MAT_COBALT_GLAZE: CraftSpec = { color: 0x24569e, surf: SURF_GLAZE, metal: 0, gloss: 0.92 };
  const MAT_PORCELAIN: CraftSpec = { color: 0xede6d8, surf: SURF_GLAZE, metal: 0, gloss: 0.90 };
  const MAT_POT: CraftSpec = { color: RPAL.pot, surf: SURF_STONE, metal: 0, gloss: 0.16 };
  const MAT_SOIL: CraftSpec = { color: 0x2b1d14, surf: SURF_STONE, metal: 0, gloss: 0.05 };
  const MAT_LEAF: CraftSpec = { color: RPAL.leaf, surf: SURF_STONE, metal: 0, gloss: 0.24, aux: AUX_LEAF };
  const MAT_GLASS_KLEIN: CraftSpec = { color: 0x35d6c2, surf: SURF_GLASS, metal: 0.0, gloss: 0.98 };
  const MAT_GLASS_AMBER: CraftSpec = { color: 0xe8942c, surf: SURF_GLASS, metal: 0.0, gloss: 0.98 };

  /** Add to both visible opaque bucket and the cell-space shadow caster bucket. */
  const addSolidBox = (
    w: number, hh: number, d: number, spec: CraftSpec,
    x: number, y: number, z: number, rx = 0, ry = 0, rz = 0,
    castShadow = true, grain?: [number, number, number],
  ) => {
    opaque.addBox(w, hh, d, spec, x, y, z, rx, ry, rz, grain);
    if (castShadow) shadow.addBox(w, hh, d, spec, x, y, z, rx, ry, rz, grain);
  };
  const addSolidLathe = (
    prof: [number, number][], cx: number, cy: number, cz: number,
    spec: CraftSpec, seg: number, castShadow = true, rx = 0, ry = 0, rz = 0,
  ) => {
    opaque.addLathe(prof, cx, cy, cz, spec, seg, rx, ry, rz);
    if (castShadow) shadow.addLathe(prof, cx, cy, cz, spec, Math.max(8, Math.round(seg * 0.65)), rx, ry, rz);
  };
  const addSolidTube = (
    pts: [number, number, number][], rad: number | ((t: number) => number),
    spec: CraftSpec, seg: number, closed = false, castShadow = true,
  ) => {
    opaque.addTube(pts, rad, spec, seg, closed);
    if (castShadow) shadow.addTube(pts, rad, spec, Math.max(6, Math.round(seg * 0.65)), closed);
  };

  const unit = (i: number, s = 1) => new THREE.Vector3(i === 0 ? s : 0, i === 1 ? s : 0, i === 2 ? s : 0);

  // ── 1. Room shell: −x, −z plaster walls (with arch + ceiling duct) and −y floor/ceiling ──
  const ARCH_U = H * 0.42;
  const ARCH_HW = H * 0.24;
  const ARCH_VTOP = -H * 0.05;
  const DUCT = { u: -H * 0.42, halfW: H * 0.13, vBot: H * 0.42 };

  const ductHole = () => {
    const p = new THREE.Path();
    p.moveTo(DUCT.u - DUCT.halfW, H);
    p.lineTo(DUCT.u - DUCT.halfW, DUCT.vBot);
    p.lineTo(DUCT.u + DUCT.halfW, DUCT.vBot);
    p.lineTo(DUCT.u + DUCT.halfW, H);
    p.closePath();
    return p;
  };
  const wallArchGeo = () => {
    const s = new THREE.Shape();
    s.moveTo(-H, -H); s.lineTo(H, -H); s.lineTo(H, H); s.lineTo(-H, H); s.closePath();
    const a = new THREE.Path();
    a.moveTo(ARCH_U - ARCH_HW, -H);
    a.lineTo(ARCH_U - ARCH_HW, ARCH_VTOP);
    a.absarc(ARCH_U, ARCH_VTOP, ARCH_HW, Math.PI, 0, true);
    a.lineTo(ARCH_U + ARCH_HW, -H);
    a.closePath();
    s.holes.push(a);
    s.holes.push(ductHole());
    return new THREE.ShapeGeometry(s, qSeg(20, quality));
  };
  const floorHoleGeo = () => {
    const s = new THREE.Shape();
    s.moveTo(-H, -H); s.lineTo(H, -H); s.lineTo(H, H); s.lineTo(-H, H); s.closePath();
    const o = new THREE.Path();
    o.absellipse(-H * 0.42, H * 0.42, H * 0.26, H * 0.26, 0, Math.PI * 2, true);
    s.holes.push(o);
    return new THREE.ShapeGeometry(s, qSeg(24, quality));
  };

  const buildShellFace = (a: Axis) => {
    const ti = axisIndex(a);
    const uIdx = a === 'x' ? 2 : 0;
    const vIdx = a === 'y' ? 2 : 1;
    const M = new THREE.Matrix4().makeBasis(unit(uIdx), unit(vIdx), unit(ti)).setPosition(unit(ti, -h * 0.999));
    if (a === 'y') {
      const geo = floorHoleGeo();
      floorShell.addGeometry(
        geo,
        { color: RPAL.wallY, surf: SURF_WOOD, metal: 0, gloss: 0.35, aux: AUX_FLOOR_CEIL },
        M,
        [0, 1, 0],
        0,
      );
      geo.dispose();
    } else {
      const geo = wallArchGeo();
      const tint = a === 'x' ? RPAL.wallX : RPAL.wallZ;
      walls.addGeometry(
        geo,
        { color: tint, surf: SURF_STONE, metal: 0, gloss: 0.10, aux: AUX_WALL_PLASTER },
        M,
        [1, 0, 0],
        0,
      );
      geo.dispose();
    }
  };
  buildShellFace('x');
  buildShellFace('z');
  buildShellFace('y');

  // ── 2. Archway timber casings (curved wood grain following the arch!) + keystone + baseboards ──
  const buildArchArchitecture = (a: Axis) => {
    const ti = axisIndex(a);
    const uIdx = a === 'x' ? 2 : 0;
    const vIdx = 1;
    const M = new THREE.Matrix4().makeBasis(unit(uIdx), unit(vIdx), unit(ti)).setPosition(unit(ti, -h * 0.999));

    const m = H * 0.048;
    const depth = u * 0.075;
    const s = new THREE.Shape();
    s.moveTo(ARCH_U - ARCH_HW - m, -H);
    s.lineTo(ARCH_U - ARCH_HW - m, ARCH_VTOP);
    s.absarc(ARCH_U, ARCH_VTOP, ARCH_HW + m, Math.PI, 0, true);
    s.lineTo(ARCH_U + ARCH_HW + m, -H);
    s.lineTo(ARCH_U + ARCH_HW, -H);
    s.lineTo(ARCH_U + ARCH_HW, ARCH_VTOP);
    s.absarc(ARCH_U, ARCH_VTOP, ARCH_HW, 0, Math.PI, false);
    s.lineTo(ARCH_U - ARCH_HW, -H);
    s.closePath();

    const casingGeo = new THREE.ExtrudeGeometry(s, {
      depth,
      bevelEnabled: quality >= 1,
      bevelThickness: u * 0.008,
      bevelSize: u * 0.008,
      bevelSegments: 1,
      curveSegments: qSeg(14, quality),
    });
    // Curve the wood grain: vertical along the jambs, tangential around the semicircular arch!
    const archTan = (p: THREE.Vector3): [number, number, number] => {
      if (p.y <= ARCH_VTOP) return [0, 1, 0];
      const du = p.x - ARCH_U, dv = p.y - ARCH_VTOP;
      const len = Math.hypot(du, dv) || 1;
      return [-dv / len, du / len, 0];
    };
    opaque.addGeometry(casingGeo, MAT_WOOD, M, [0, 1, 0], 0, archTan);
    shadow.addGeometry(casingGeo, MAT_WOOD, M, [0, 1, 0], 0);
    casingGeo.dispose();

    // Carved wooden keystone at arch crown + two impost blocks at spring line
    const placeLocalBox = (w: number, hh: number, d: number, spec: CraftSpec, lu: number, lv: number, lz: number) => {
      const bm = M.clone().multiply(localM(lu, lv, lz));
      const bg = new THREE.BoxGeometry(w, hh, d);
      opaque.addGeometry(bg, spec, bm, [1, 0, 0], 0);
      shadow.addGeometry(bg, spec, bm, [1, 0, 0], 0);
      bg.dispose();
    };
    placeLocalBox(H * 0.068, H * 0.088, depth * 1.28, MAT_WOOD_DARK, ARCH_U, ARCH_VTOP + ARCH_HW + m * 0.45, depth * 0.52);
    for (const side of [-1, 1]) {
      placeLocalBox(m * 1.38, H * 0.036, depth * 1.22, MAT_WOOD_DARK, ARCH_U + side * (ARCH_HW + m * 0.5), ARCH_VTOP, depth * 0.5);
    }

    // Timber baseboard skirting along the floor edge (split cleanly around archway)
    const baseH = u * 0.042, baseD = u * 0.025;
    const leftSpan = (ARCH_U - ARCH_HW - m) - (-H);
    if (leftSpan > 0.1) {
      placeLocalBox(leftSpan, baseH, baseD, MAT_WOOD_DARK, -H + leftSpan * 0.5, -H + baseH * 0.5, baseD * 0.5);
    }
    const rightStart = ARCH_U + ARCH_HW + m;
    const rightSpan = H - rightStart;
    if (rightSpan > 0.1) {
      placeLocalBox(rightSpan, baseH, baseD, MAT_WOOD_DARK, rightStart + rightSpan * 0.5, -H + baseH * 0.5, baseD * 0.5);
    }

    // Timber crown molding along the ceiling edge (split cleanly around ceiling duct)
    const crownH = u * 0.045, crownD = u * 0.032;
    const ductLeft = DUCT.u - DUCT.halfW - H * 0.03;
    const ductRight = DUCT.u + DUCT.halfW + H * 0.03;
    if (ductLeft - (-H) > 0.1) {
      const len = ductLeft - (-H);
      placeLocalBox(len, crownH, crownD, MAT_WOOD_DARK, -H + len * 0.5, H - crownH * 0.5, crownD * 0.5);
    }
    if (H - ductRight > 0.1) {
      const len = H - ductRight;
      placeLocalBox(len, crownH, crownD, MAT_WOOD_DARK, ductRight + len * 0.5, H - crownH * 0.5, crownD * 0.5);
    }

    // Steel ceiling duct frame + louvers (industrial contrast for top↔bottom flip transit)
    const dm = H * 0.032, dDepth = u * 0.075;
    const ds = new THREE.Shape();
    ds.moveTo(DUCT.u - DUCT.halfW - dm, H);
    ds.lineTo(DUCT.u - DUCT.halfW - dm, DUCT.vBot - dm);
    ds.lineTo(DUCT.u + DUCT.halfW + dm, DUCT.vBot - dm);
    ds.lineTo(DUCT.u + DUCT.halfW + dm, H);
    ds.lineTo(DUCT.u + DUCT.halfW, H);
    ds.lineTo(DUCT.u + DUCT.halfW, DUCT.vBot);
    ds.lineTo(DUCT.u - DUCT.halfW, DUCT.vBot);
    ds.lineTo(DUCT.u - DUCT.halfW, H);
    ds.closePath();
    const ductGeo = new THREE.ExtrudeGeometry(ds, { depth: dDepth, bevelEnabled: false });
    opaque.addGeometry(ductGeo, MAT_STEEL, M, [0, 1, 0], 0);
    ductGeo.dispose();
    // Tiny steel corner brackets / rivets on the duct sill
    for (const sgn of [-1, 1]) {
      placeLocalBox(dm * 1.1, dm * 1.1, dDepth * 1.18, MAT_IRON, DUCT.u + sgn * (DUCT.halfW + dm * 0.5), DUCT.vBot - dm * 0.5, dDepth * 0.5);
    }
  };
  buildArchArchitecture('x');
  buildArchArchitecture('z');

  // Floor trapdoor rim: turned oak ring + asymmetric brass hinge & pull ring on one side
  {
    const tx = -h * 0.42, tz = h * 0.42, tr = H * 0.27;
    const rimGeo = new THREE.TorusGeometry(tr, u * 0.022, qSeg(10, quality), qSeg(32, quality));
    opaque.addGeometry(rimGeo, MAT_WOOD_DARK, localM(tx, F + u * 0.015, tz, -Math.PI / 2), [1, 0, 0], 1);
    rimGeo.dispose();
    // Asymmetric brass pull-ring on +x side of hatch rim
    const pullGeo = new THREE.TorusGeometry(u * 0.026, u * 0.005, 8, 18);
    opaque.addGeometry(pullGeo, MAT_BRASS, localM(tx + tr + u * 0.02, F + u * 0.025, tz, Math.PI / 2), [0, 1, 0], 1);
    pullGeo.dispose();
    // Brass hinge plate on −z side
    addSolidBox(u * 0.08, u * 0.014, u * 0.028, MAT_BRASS_SATIN, tx, F + u * 0.012, tz - tr - u * 0.015, 0, 0, 0, false);
  }

  // ── 3. Woven chiral rug (offset clear of the floor trapdoor) ──
  {
    const rx = u * 0.10, rz = -u * 0.10, rw = u * 0.56, rd = u * 0.38;
    const rugGeo = makeTexturedQuad(rw, rd, localM(rx, F + 0.028, rz, -Math.PI / 2), SURF_STONE, 0.08, AUX_LINEN);
    texturedParts.push({ geo: rugGeo, texture: rugTexture(), floor: true });
    // Subtle woven ivory rug fringes along the two short ends (±x)
    const fringeMat: CraftSpec = { color: 0xdfd1b2, surf: SURF_STONE, metal: 0, gloss: 0.05, aux: AUX_LINEN };
    for (const sgn of [-1, 1]) {
      addSolidBox(u * 0.022, 0.008, rd * 0.96, fringeMat, rx + sgn * (rw * 0.5 + u * 0.011), F + 0.022, rz, 0, 0, 0, false);
    }
  }

  // ── 4. Fireplace centerpiece (−z wall, left of +x arch) ──
  const fpX = -u * 0.22;
  const fpZ = -h + u * 0.07;
  const hearthLightPos: [number, number, number] = [fpX, F + u * 0.17, fpZ + u * 0.08];
  const mantelCandlePos: [number, number, number] = [fpX + u * 0.242, F + u * 0.54 + u * 0.132, fpZ + u * 0.032];
  {
    // Stepped hearthstone slab + carved ashlar jambs + lintel + two-tier mantel shelf
    addSolidBox(u * 0.58, u * 0.045, u * 0.22, MAT_STONE, fpX, F + u * 0.0225, fpZ + u * 0.04);
    for (const sx of [-1, 1]) {
      addSolidBox(u * 0.09, u * 0.44, u * 0.15, MAT_STONE, fpX + sx * u * 0.21, F + u * 0.24, fpZ);
      // Chamfered stone corbel supporting the mantel
      addSolidBox(u * 0.08, u * 0.07, u * 0.19, MAT_STONE, fpX + sx * u * 0.21, F + u * 0.44, fpZ + u * 0.025);
    }
    addSolidBox(u * 0.52, u * 0.09, u * 0.15, MAT_STONE, fpX, F + u * 0.455, fpZ); // lintel
    addSolidBox(u * 0.10, u * 0.105, u * 0.168, MAT_STONE, fpX, F + u * 0.458, fpZ + u * 0.008); // hearth keystone
    addSolidBox(u * 0.60, u * 0.042, u * 0.21, MAT_STONE, fpX, F + u * 0.52, fpZ + u * 0.03); // mantel shelf

    // Sooty firebrick firebox back + cheeks
    addSolidBox(u * 0.34, u * 0.40, u * 0.03, MAT_FIREBRICK, fpX, F + u * 0.23, fpZ - u * 0.055, 0, 0, 0, false);
    for (const sx of [-1, 1]) {
      addSolidBox(u * 0.02, u * 0.40, u * 0.12, MAT_FIREBRICK, fpX + sx * u * 0.165, F + u * 0.23, fpZ - u * 0.005, 0, 0, 0, false);
    }

    // Sculpted glowing ember mound (low faceted bed of cracked coals — never a flat box!)
    const emberGeo = new THREE.SphereGeometry(1, qSeg(14, quality), qSeg(8, quality));
    emberGeo.scale(u * 0.145, u * 0.045, u * 0.068);
    opaque.addGeometry(emberGeo, MAT_EMBERS, localM(fpX, F + u * 0.06, fpZ - u * 0.005), [1, 0, 0], 0);
    emberGeo.dispose();

    // Wrought-iron grate bars + two turned copper/brass andirons catching bright firelight!
    for (let k = -2; k <= 2; k++) {
      addSolidBox(u * 0.012, u * 0.012, u * 0.10, MAT_IRON, fpX + k * u * 0.055, F + u * 0.075, fpZ + u * 0.005, 0, 0, 0, false);
    }
    const andironSeg = qSeg(16, quality);
    for (const sx of [-1, 1]) {
      const ax = fpX + sx * u * 0.125, az = fpZ + u * 0.05;
      addSolidLathe([
        [u * 0.022, 0], [u * 0.016, u * 0.018], [u * 0.010, u * 0.04],
        [u * 0.014, u * 0.085], [u * 0.008, u * 0.11], [u * 0.024, u * 0.132],
        [u * 0.022, u * 0.150], [u * 0.006, u * 0.168], [0.001, u * 0.175],
      ], ax, F + u * 0.045, az, MAT_COPPER, andironSeg, false);
    }

    // Three charred split oak logs crossed over the glowing coals
    const logSeg = qSeg(12, quality);
    opaque.addCylinder(u * 0.024, u * 0.028, u * 0.25, MAT_CHARRED, fpX - u * 0.01, F + u * 0.095, fpZ - u * 0.01, logSeg, 0.12, 0.18, Math.PI / 2 + 0.15, 0);
    opaque.addCylinder(u * 0.022, u * 0.025, u * 0.23, MAT_CHARRED, fpX + u * 0.02, F + u * 0.115, fpZ + u * 0.005, logSeg, -0.1, -0.22, Math.PI / 2 - 0.22, 0);
    opaque.addCylinder(u * 0.019, u * 0.022, u * 0.19, MAT_CHARRED, fpX - u * 0.03, F + u * 0.12, fpZ + u * 0.01, logSeg, 0.08, 0.4, Math.PI / 2 - 0.12, 0);

    // 5 animated hearth flames rising from the logs
    const hearthFlames: [number, number, number, number, number, number][] = [
      [fpX, F + u * 0.105, fpZ + u * 0.005, u * 0.055, u * 0.135, 0.4],
      [fpX - u * 0.055, F + u * 0.095, fpZ + u * 0.012, u * 0.042, u * 0.105, 1.9],
      [fpX + u * 0.052, F + u * 0.10, fpZ + u * 0.008, u * 0.044, u * 0.112, 3.2],
      [fpX - u * 0.022, F + u * 0.115, fpZ + u * 0.018, u * 0.035, u * 0.095, 4.7],
      [fpX + u * 0.024, F + u * 0.11, fpZ - u * 0.005, u * 0.036, u * 0.092, 6.1],
    ];
    for (const [fx, fy, fz, fw, fh, ph] of hearthFlames) {
      flames.push({ pos: [fx, fy, fz], width: fw, height: fh, glowRadius: fw * 4.4, phase: ph });
    }

    // Asymmetric Mantel Garniture:
    // LEFT: Turned cobalt-blue glazed ceramic amphora vase (clearcoat + Fresnel reflections!)
    const mantelTop = F + u * 0.541;
    const vaseSeg = qSeg(24, quality);
    addSolidLathe([
      [0.001, 0], [u * 0.030, 0], [u * 0.026, u * 0.015],
      [u * 0.050, u * 0.056], [u * 0.052, u * 0.092], [u * 0.032, u * 0.128],
      [u * 0.019, u * 0.152], [u * 0.028, u * 0.172], [u * 0.023, u * 0.174],
      [u * 0.015, u * 0.148],
    ], fpX - u * 0.238, mantelTop, fpZ + u * 0.032, MAT_COBALT_GLAZE, vaseSeg, true);

    // RIGHT: Turned polished-brass chamberstick + lit beeswax taper candle (clear of Hello frame!)
    const csX = mantelCandlePos[0], csZ = mantelCandlePos[2];
    const csSeg = qSeg(20, quality);
    addSolidLathe([
      [0.001, 0], [u * 0.042, 0], [u * 0.044, u * 0.012], [u * 0.020, u * 0.016],
      [u * 0.013, u * 0.046], [u * 0.020, u * 0.058], [u * 0.011, u * 0.072],
      [u * 0.026, u * 0.082], [u * 0.015, u * 0.086],
    ], csX, mantelTop, csZ, MAT_BRASS, csSeg, true);
    addSolidLathe([
      [u * 0.011, 0], [u * 0.011, u * 0.052], [u * 0.007, u * 0.056], [0.001, u * 0.056],
    ], csX, mantelTop + u * 0.080, csZ, MAT_WAX, qSeg(12, quality), false);
    flames.push({
      pos: [csX, mantelTop + u * 0.138, csZ],
      width: u * 0.016,
      height: u * 0.038,
      glowRadius: u * 0.095,
      phase: 8.4,
    });

    // "Hello" mantel plaque in mitered walnut + brass-fillet frame
    const plY = F + u * 0.705;
    addSolidBox(u * 0.44, u * 0.155, u * 0.028, MAT_WOOD_DARK, fpX, plY, fpZ - u * 0.01);
    addSolidBox(u * 0.408, u * 0.128, u * 0.032, MAT_BRASS_SATIN, fpX, plY, fpZ - u * 0.006, 0, 0, 0, false);
    const helloGeo = makeTexturedQuad(u * 0.39, u * 0.114, localM(fpX, plY, fpZ + u * 0.012), SURF_GLAZE, 0.45);
    texturedParts.push({ geo: helloGeo, texture: signTexture('Hello', 'mantel'), signBoost: 0.25 });
  }

  // ── 5. Brass chandelier hanging from ceiling (+y) with 6 S-scroll arms & lit candles ──
  const chanY = h - u * 0.23;
  const chanLightPos: [number, number, number] = [0, chanY + u * 0.11, 0];
  {
    const seg = qSeg(20, quality);
    // Turned brass ceiling rose + fluted suspension rod + central hub & finial
    addSolidLathe([
      [u * 0.07, 0], [u * 0.065, -u * 0.018], [u * 0.035, -u * 0.032],
      [u * 0.014, -u * 0.045], [u * 0.011, -u * 0.16], [u * 0.032, -u * 0.195],
      [u * 0.042, -u * 0.225], [u * 0.028, -u * 0.255], [u * 0.012, -u * 0.285],
      [0.001, -u * 0.305],
    ], 0, h, 0, MAT_BRASS, seg, true);

    // Wrought-brass main hoop (swept closed tube for true tangential metal reflections)
    const ringR = u * 0.185;
    const ringPts: [number, number, number][] = [];
    const ringN = qSeg(28, quality);
    for (let i = 0; i < ringN; i++) {
      const a = (i / ringN) * Math.PI * 2;
      ringPts.push([Math.cos(a) * ringR, chanY, Math.sin(a) * ringR]);
    }
    addSolidTube(ringPts, u * 0.013, MAT_BRASS, qSeg(10, quality), true, true);

    // 6 curved S-scroll arms + bobèche drip saucers + beeswax candles + animated flames
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + 0.22;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      const armPts: [number, number, number][] = [];
      const steps = qSeg(8, quality);
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const r = ringR * (0.16 + 0.84 * t);
        const drop = -u * 0.048 * Math.sin(t * Math.PI) + u * 0.018 * (t - 0.5);
        armPts.push([ca * r, chanY + drop, sa * r]);
      }
      addSolidTube(armPts, (t) => u * (0.010 - 0.003 * t), MAT_BRASS, qSeg(6, quality), false, true);

      const cx = ca * ringR, cz = sa * ringR;
      // Turned brass bobèche saucer
      addSolidLathe([
        [u * 0.010, 0], [u * 0.032, u * 0.008], [u * 0.034, u * 0.016], [u * 0.018, u * 0.018],
      ], cx, chanY + u * 0.006, cz, MAT_BRASS, qSeg(14, quality), false);
      // Ivory beeswax taper candle
      addSolidLathe([
        [u * 0.013, 0], [u * 0.013, u * 0.072], [u * 0.009, u * 0.076], [0.001, u * 0.076],
      ], cx, chanY + u * 0.018, cz, MAT_WAX, qSeg(10, quality), false);
      // Animated candle flame
      flames.push({
        pos: [cx, chanY + u * 0.098, cz],
        width: u * 0.020,
        height: u * 0.048,
        glowRadius: u * 0.135,
        phase: 11.2 + i * 2.35,
      });
    }
  }

  // ── 6. Writing desk, angled wooden chair, brass banker's lamp, blown amber decanter & framed painting (−x wall) ──
  const deskX = -h + u * 0.21;
  const deskZ = -u * 0.16;
  const deskTopY = F + u * 0.245;
  const lampLightPos: [number, number, number] = [deskX + u * 0.02, deskTopY + u * 0.175, deskZ - u * 0.145];
  {
    const topT = u * 0.034;
    const deskW = u * 0.28, deskL = u * 0.48;
    // Beveled polished walnut desktop (grain runs along length Z)
    addSolidBox(deskW, topT, deskL, MAT_WOOD_POLISH, deskX, deskTopY, deskZ, 0, 0, 0, true, [0, 0, 1]);
    // Apron & two side drawers with tiny brass pulls
    addSolidBox(deskW * 0.86, u * 0.065, deskL * 0.88, MAT_WOOD_DARK, deskX, deskTopY - topT * 0.5 - u * 0.032, deskZ, 0, 0, 0, true, [0, 0, 1]);
    for (const sz of [-1, 1]) {
      addSolidBox(u * 0.012, u * 0.046, deskL * 0.36, MAT_WOOD, deskX + deskW * 0.44, deskTopY - u * 0.048, deskZ + sz * deskL * 0.22, 0, 0, 0, false, [0, 0, 1]);
      opaque.addSphere(u * 0.010, MAT_BRASS, deskX + deskW * 0.46, deskTopY - u * 0.048, deskZ + sz * deskL * 0.22, 10, 8);
    }
    // Four turned tapered walnut legs (grain vertical!)
    const legH = deskTopY - topT * 0.5 - F;
    const legSeg = qSeg(14, quality);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      addSolidLathe([
        [u * 0.011, 0], [u * 0.014, legH * 0.12], [u * 0.013, legH * 0.65],
        [u * 0.022, legH * 0.78], [u * 0.019, legH * 0.90], [u * 0.021, legH],
      ], deskX + sx * deskW * 0.38, F, deskZ + sz * deskL * 0.41, MAT_WOOD_DARK, legSeg, true);
    }

    // Banker's brass desk lamp on LEFT (−z) end of desk
    const lz = deskZ - u * 0.15, lampBase = deskTopY + topT * 0.5;
    addSolidLathe([
      [0.001, 0], [u * 0.056, 0], [u * 0.058, u * 0.014], [u * 0.040, u * 0.024], [u * 0.016, u * 0.036],
    ], deskX, lampBase, lz, MAT_BRASS, qSeg(18, quality), true);
    // Curved brass swan-neck stem
    const stemPts: [number, number, number][] = [];
    for (let k = 0; k <= 10; k++) {
      const t = k / 10;
      stemPts.push([
        deskX + u * 0.032 * Math.sin(t * Math.PI * 0.85),
        lampBase + u * 0.03 + u * 0.165 * t,
        lz,
      ]);
    }
    addSolidTube(stemPts, u * 0.009, MAT_BRASS, qSeg(8, quality), false, true);
    // Luminous emerald-green glazed glass shade + brass rim + finial
    addSolidLathe([
      [u * 0.088, 0], [u * 0.080, u * 0.04], [u * 0.052, u * 0.082], [u * 0.022, u * 0.095], [0.001, u * 0.096],
    ], deskX + u * 0.028, lampBase + u * 0.148, lz, MAT_LAMP_SHADE, qSeg(20, quality), false);
    const shadeRim = new THREE.TorusGeometry(u * 0.088, u * 0.004, 8, qSeg(20, quality));
    opaque.addGeometry(shadeRim, MAT_BRASS, localM(deskX + u * 0.028, lampBase + u * 0.148, lz, Math.PI / 2), [1, 0, 0], 1);
    shadeRim.dispose();
    opaque.addSphere(u * 0.014, MAT_BRASS, deskX + u * 0.028, lampBase + u * 0.248, lz, 10, 8);

    // Open leather-bound sketchbook + brass inkwell in desk center (angled slightly — chiral!)
    addSolidBox(u * 0.10, u * 0.008, u * 0.14, { color: 0x69201c, surf: SURF_STONE, metal: 0, gloss: 0.25, aux: AUX_LINEN }, deskX + u * 0.01, lampBase + u * 0.004, deskZ + u * 0.015, 0, 0.22, 0, false);
    addSolidBox(u * 0.088, u * 0.011, u * 0.125, MAT_PORCELAIN, deskX + u * 0.01, lampBase + u * 0.009, deskZ + u * 0.015, 0, 0.22, 0, false);

    // Blown AMBER GLASS DECANTER on RIGHT (+z) end of desk (real screen-space refraction!)
    const decZ = deskZ + u * 0.165, decX = deskX + u * 0.02;
    glass.addLathe([
      [0.001, 0], [u * 0.044, 0], [u * 0.056, u * 0.035], [u * 0.054, u * 0.080],
      [u * 0.022, u * 0.118], [u * 0.016, u * 0.155], [u * 0.025, u * 0.165],
      [u * 0.014, u * 0.170], [u * 0.023, u * 0.190], [0.001, u * 0.205],
    ], decX, lampBase, decZ, MAT_GLASS_AMBER, qSeg(24, quality));
    shadow.addLathe([
      [0.001, 0], [u * 0.048, 0], [u * 0.052, u * 0.08], [u * 0.018, u * 0.16], [0.001, u * 0.20],
    ], decX, lampBase, decZ, MAT_GLASS_AMBER, 10);

    // Tucked angled wooden study chair (rotated ~20° askew — strong asymmetry & crisp hearth shadow!)
    const chX = deskX + u * 0.20, chZ = deskZ + u * 0.04, chRot = -0.34;
    const seatY = F + u * 0.155;
    const chairM = localM(chX, 0, chZ, 0, chRot, 0);
    const addChairBox = (w: number, hh: number, d: number, spec: CraftSpec, lx: number, ly: number, lz0: number) => {
      const m = chairM.clone().multiply(localM(lx, ly, lz0));
      const g = new THREE.BoxGeometry(w, hh, d);
      opaque.addGeometry(g, spec, m, w >= hh ? [1, 0, 0] : [0, 1, 0], 0);
      shadow.addGeometry(g, spec, m, [0, 1, 0], 0);
      g.dispose();
    };
    addChairBox(u * 0.16, u * 0.022, u * 0.16, MAT_WOOD, 0, seatY, 0); // seat
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      addChairBox(u * 0.018, seatY - F, u * 0.018, MAT_WOOD_DARK, sx * u * 0.065, F + (seatY - F) * 0.5, sz * u * 0.065);
    }
    // Chair backrest on +x side (facing desk)
    for (const sz of [-1, 1]) {
      addChairBox(u * 0.018, u * 0.17, u * 0.018, MAT_WOOD_DARK, u * 0.068, seatY + u * 0.09, sz * u * 0.065);
    }
    addChairBox(u * 0.016, u * 0.045, u * 0.15, MAT_WOOD, u * 0.068, seatY + u * 0.155, 0);
    addChairBox(u * 0.014, u * 0.026, u * 0.14, MAT_WOOD, u * 0.068, seatY + u * 0.09, 0);

    // Framed chiral sunset oil painting high on −x wall above desk
    const px = -h + u * 0.022, py = F + u * 0.62, pz = deskZ;
    addSolidBox(u * 0.028, u * 0.36, u * 0.28, MAT_BRASS, px, py, pz, 0, 0, 0, true, [0, 1, 0]);
    addSolidBox(u * 0.034, u * 0.315, u * 0.235, MAT_WOOD_DARK, px + u * 0.004, py, pz, 0, 0, 0, false);
    const picGeo = makeTexturedQuad(u * 0.215, u * 0.295, localM(px + u * 0.024, py, pz, 0, Math.PI / 2, 0), SURF_STONE, 0.22);
    texturedParts.push({ geo: picGeo, texture: pictureTexture(), signBoost: 0.06 });
  }

  // ── 7. Bookshelf, terracotta plant & REFRACTIVE GLASS KLEIN BOTTLE (+x wall) ──
  {
    const x0 = h - u * 0.105, bz = -u * 0.16;
    const w = u * 0.50, dep = u * 0.19, ht = u * 0.80, baseY = F + u * 0.40, t = u * 0.022;
    const xBack = x0 + dep * 0.5 - t * 0.5;
    const xFront = x0 - dep * 0.5;
    addSolidBox(t, ht, w, MAT_WOOD_DARK, xBack, baseY, bz, 0, 0, 0, true, [0, 1, 0]);
    addSolidBox(dep, ht, t, MAT_WOOD_DARK, x0, baseY, bz - w * 0.5 + t * 0.5, 0, 0, 0, true, [0, 1, 0]);
    addSolidBox(dep, ht, t, MAT_WOOD_DARK, x0, baseY, bz + w * 0.5 - t * 0.5, 0, 0, 0, true, [0, 1, 0]);
    addSolidBox(dep * 1.12, t * 1.4, w * 1.04, MAT_WOOD_DARK, x0 - dep * 0.04, baseY + ht * 0.5, bz, 0, 0, 0, true, [0, 0, 1]); // crown
    addSolidBox(dep * 1.05, t * 1.5, w * 1.02, MAT_WOOD_DARK, x0, F + t * 0.75, bz, 0, 0, 0, true, [0, 0, 1]); // plinth
    const shelfY = (k: number) => F + t * 1.3 + k * u * 0.19;
    for (let k = 1; k < 4; k++) {
      addSolidBox(dep - t, t, w - 2 * t, MAT_WOOD, x0, shelfY(k), bz, 0, 0, 0, true, [0, 0, 1]);
    }

    // Cloth-bound books with gold spine bands & leaning volumes (asymmetric!)
    const bookSpecs: CraftSpec[] = RPAL.books.map((c) => ({
      color: c, surf: SURF_STONE, metal: 0, gloss: 0.18, aux: AUX_LINEN,
    }));
    const bws = [0.030, 0.022, 0.034, 0.026, 0.030, 0.024, 0.032];
    const bhs = [0.150, 0.128, 0.158, 0.138, 0.152, 0.132, 0.146];
    const bd = dep * 0.62, bookX = xFront + bd * 0.5 + u * 0.014;
    const zLeft = bz - w * 0.5 + t + u * 0.014;

    for (let k = 0; k < 4; k++) {
      const sy = shelfY(k);
      const zEnd = (k === 1 || k === 2) ? bz + w * 0.03 : bz + w * 0.5 - t - u * 0.055;
      let z = zLeft, j = k;
      while (z < zEnd) {
        const bw = u * bws[j % bws.length], bh = u * bhs[j % bhs.length];
        const bSpec = bookSpecs[j % bookSpecs.length];
        const bx = bookX + ((j % 3) - 1) * u * 0.006;
        addSolidBox(bd, bh, bw, bSpec, bx, sy + t * 0.5 + bh * 0.5, z + bw * 0.5, 0, 0, 0, false);
        // Subtle gilt spine band on every 3rd book
        if (j % 3 === 0) {
          opaque.addBox(0.006, u * 0.009, bw * 0.88, MAT_BRASS_SATIN, bx - bd * 0.5 - 0.001, sy + t * 0.5 + bh * 0.72, z + bw * 0.5);
        }
        z += bw + u * 0.004;
        j++;
      }
      // Leaning book propped diagonally at the right end of shelves 0 & 3 (chiral touch!)
      if (k === 0 || k === 3) {
        const lbw = u * 0.026, lbh = u * 0.145;
        addSolidBox(bd * 0.94, lbh, lbw, bookSpecs[(k + 2) % bookSpecs.length], bookX, sy + t * 0.5 + lbh * 0.46, z + u * 0.032, 0.28, 0, 0, false);
      }
    }

    // Shelf 2 (+z end): Hand-thrown speckled terracotta pot + sculpted arching botanical leaves
    {
      const pz = bz + w * 0.30, py = shelfY(2) + t * 0.5, px = xFront + dep * 0.34;
      addSolidLathe([
        [0.001, 0], [u * 0.032, 0], [u * 0.044, u * 0.055],
        [u * 0.049, u * 0.062], [u * 0.049, u * 0.072], [u * 0.041, u * 0.072],
        [u * 0.036, u * 0.052],
      ], px, py, pz, MAT_POT, qSeg(18, quality), false);
      opaque.addCylinder(u * 0.038, u * 0.038, u * 0.008, MAT_SOIL, px, py + u * 0.056, pz, 12);
      // 9 sculpted arching leaves
      const leafN = 9;
      for (let i = 0; i < leafN; i++) {
        const a = (i / leafN) * Math.PI * 2 + (i % 2) * 0.25;
        const reach = u * (0.045 + (i % 3) * 0.015);
        const rise = u * (0.085 + (i % 2) * 0.038);
        const lPts: [number, number, number][] = [];
        for (let s = 0; s <= 4; s++) {
          const tt = s / 4;
          const r = reach * tt;
          const yy = py + u * 0.058 + rise * Math.sin(tt * Math.PI * 0.72);
          lPts.push([px + Math.cos(a) * r, yy, pz + Math.sin(a) * r]);
        }
        opaque.addTube(lPts, (tt) => u * 0.015 * Math.sin(tt * Math.PI) + u * 0.003, MAT_LEAF, 4, false);
      }
    }

    // Shelf 1 (+z end): Upright blown aqua-emerald GLASS KLEIN BOTTLE on a turned walnut plinth
    {
      const pz = bz + w * 0.30, ky = shelfY(1) + t * 0.5, kx = xFront + dep * 0.38;
      // Small turned walnut display base
      addSolidLathe([
        [0.001, 0], [u * 0.056, 0], [u * 0.054, u * 0.009], [u * 0.044, u * 0.016], [0.001, u * 0.016],
      ], kx, ky, pz, MAT_WOOD_POLISH, qSeg(16, quality), false);
      // Warm brass-trimmed porcelain back-tile with cobalt stripes behind the bottle so glass refraction reads crisply
      addSolidBox(0.006, u * 0.130, u * 0.135, MAT_BRASS_SATIN, xBack - t * 0.5 - 0.004, ky + u * 0.084, pz, 0, 0, 0, false);
      addSolidBox(0.006, u * 0.112, u * 0.118, MAT_PORCELAIN, xBack - t * 0.5 - 0.008, ky + u * 0.084, pz, 0, 0, 0, false);
      for (const sgn of [-1, 1]) {
        addSolidBox(0.004, u * 0.112, u * 0.014, MAT_COBALT_GLAZE, xBack - t * 0.5 - 0.011, ky + u * 0.084, pz + sgn * u * 0.026, 0, 0, 0, false);
      }
      const kScale = u * 0.144;
      const kSeg = quality === 0 ? 18 : quality === 1 ? 24 : quality === 2 ? 30 : 38;
      const kg = buildKleinBottleGeometry(kSeg);
      // Stands upright on its circular base (y in [0,1]); angled three-quarter toward the room (−x)
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI * 0.5 - 0.38, 0));
      const km = new THREE.Matrix4().compose(
        new THREE.Vector3(kx, ky + u * 0.015, pz),
        q,
        new THREE.Vector3(kScale, kScale, kScale),
      );
      glass.addGeometry(kg, MAT_GLASS_KLEIN, km, [0, 1, 0], 1);
      shadow.addGeometry(kg, MAT_GLASS_KLEIN, km, [0, 1, 0], 1);
      kg.dispose();
    }
  }

  // ── 8. Oak wardrobe (+z wall, shifted left so default camera never clips into it) ──
  {
    const z0 = h - u * 0.095, cx2 = -u * 0.22, dw = u * 0.42, depz = u * 0.16, bodyY = F + u * 0.37;
    addSolidBox(dw, u * 0.72, depz, MAT_WOOD, cx2, bodyY, z0, 0, 0, 0, true, [0, 1, 0]);
    addSolidBox(dw * 1.04, u * 0.036, depz * 1.08, MAT_WOOD_DARK, cx2, F + u * 0.018, z0, 0, 0, 0, true, [1, 0, 0]); // plinth
    addSolidBox(dw * 1.08, u * 0.045, depz * 1.18, MAT_WOOD_DARK, cx2, F + u * 0.748, z0, 0, 0, 0, true, [1, 0, 0]); // cornice
    for (const sx of [-1, 1]) {
      const dx = cx2 + sx * dw * 0.24;
      addSolidBox(dw * 0.44, u * 0.62, u * 0.014, MAT_WOOD_DARK, dx, bodyY, z0 - depz * 0.5 - u * 0.007, 0, 0, 0, false, [0, 1, 0]);
      // Inner bevel panel trim
      addSolidBox(dw * 0.32, u * 0.50, u * 0.008, MAT_WOOD, dx, bodyY, z0 - depz * 0.5 - u * 0.015, 0, 0, 0, false, [0, 1, 0]);
      // Turned brass door knob
      opaque.addSphere(u * 0.016, MAT_BRASS, cx2 + sx * u * 0.034, bodyY, z0 - depz * 0.5 - u * 0.024, 12, 10);
    }
    // Asymmetric brass keyhole escutcheon on RIGHT door only
    opaque.addBox(u * 0.014, u * 0.034, u * 0.006, MAT_BRASS, cx2 + u * 0.034, bodyY - u * 0.048, z0 - depz * 0.5 - u * 0.017);
  }

  return {
    opaqueGeo: opaque.empty ? null : opaque.build(),
    shadowCasterGeo: shadow.empty ? null : shadow.build(),
    wallsGeo: walls.empty ? null : walls.build(),
    floorShellGeo: floorShell.empty ? null : floorShell.build(),
    glassGeo: glass.empty ? null : glass.build(),
    texturedParts,
    flames,
    lightPositions: [hearthLightPos, chanLightPos, lampLightPos, mantelCandlePos],
    chandelierShadowCam: {
      pos: [0, chanY + u * 0.12, 0],
      target: [0, F, 0.01],
      fov: 148,
    },
    hearthShadowCam: {
      pos: [fpX, F + u * 0.19, fpZ + u * 0.08],
      target: [fpX + u * 0.24, F + u * 0.20, h * 0.45],
      fov: 132,
    },
  };
}

/**
 * Crafted **Diagnostic** decor — the proof-of-the-math landmark props & solid
 * two-sided FRONT/BACK sign, upgraded with authentic brass, glazed ceramic,
 * refractive glass orb, and walnut craft materials + overhead studio shadows!
 */
export interface DiagPalette {
  prop1: number; prop2: number; prop3: number;
  post: number; slab: number; floor: number; grid: number; frame: number;
}

export function buildDiagnosticDecor(
  opts: DecorBuildOpts,
  dp: DiagPalette,
): RoomDecorResult {
  const { U: u, h, quality } = opts;
  const F = -h;
  const opaque = new CraftMeshBuilder();
  const shadow = new CraftMeshBuilder();
  const glass = new CraftMeshBuilder();
  const texturedParts: TexturedPart[] = [];

  // 1. Turned satin-brass landmark column (catches room reflections & anisotropic lathe brushing!)
  const colSpec: CraftSpec = { color: dp.prop1, surf: SURF_METAL, metal: 0.95, gloss: 0.78 };
  const colProf: [number, number][] = [
    [0.001, 0], [u * 0.068, 0], [u * 0.065, u * 0.025], [u * 0.050, u * 0.042],
    [u * 0.044, u * 0.36], [u * 0.056, u * 0.385], [u * 0.040, u * 0.42], [0.001, u * 0.42],
  ];
  opaque.addLathe(colProf, h * 0.55, F, h * 0.42, colSpec, qSeg(24, quality));
  shadow.addLathe(colProf, h * 0.55, F, h * 0.42, colSpec, 12);

  // 2. Glazed ceramic L-bracket (clear glossy coat over vibrant color!)
  const lSpec: CraftSpec = { color: dp.prop2, surf: SURF_GLAZE, metal: 0, gloss: 0.92 };
  opaque.addBox(u * 0.065, u * 0.28, u * 0.065, lSpec, -h * 0.5, F + u * 0.14, -h * 0.4);
  opaque.addBox(u * 0.34, u * 0.065, u * 0.065, lSpec, -h * 0.5 + u * 0.14, F + u * 0.0325, -h * 0.4);
  shadow.addBox(u * 0.065, u * 0.28, u * 0.065, lSpec, -h * 0.5, F + u * 0.14, -h * 0.4);
  shadow.addBox(u * 0.34, u * 0.065, u * 0.065, lSpec, -h * 0.5 + u * 0.14, F + u * 0.0325, -h * 0.4);

  // 3. Blown refractive glass sphere on a small brass ring plinth (bends & tints the grid behind it!)
  const orbX = h * 0.22, orbZ = -h * 0.62, orbR = u * 0.095;
  const ringSpec: CraftSpec = { color: 0xc99a44, surf: SURF_METAL, metal: 1.0, gloss: 0.80 };
  opaque.addLathe([
    [0.001, 0], [orbR * 0.62, 0], [orbR * 0.56, u * 0.018], [orbR * 0.44, u * 0.022],
  ], orbX, F, orbZ, ringSpec, qSeg(18, quality));
  const orbSpec: CraftSpec = { color: dp.prop3, surf: SURF_GLASS, metal: 0.1, gloss: 1.0 };
  glass.addSphere(orbR, orbSpec, orbX, F + orbR + u * 0.012, orbZ, qSeg(24, quality), qSeg(18, quality));
  shadow.addSphere(orbR, orbSpec, orbX, F + orbR + u * 0.012, orbZ, 12, 10);

  // 4. Solid two-sided FRONT / BACK sign on turned walnut & brass post (opaque core blocks bleed-through)
  const signZ = -h * 0.5, signY = F + u * 0.38, signT = u * 0.028, eps = u * 0.0025;
  const signW = u * 0.34, signH = u * 0.17;
  const postSpec: CraftSpec = { color: 0x5c3a22, surf: SURF_WOOD, metal: 0, gloss: 0.40 };
  opaque.addLathe([
    [0.001, 0], [u * 0.048, 0], [u * 0.040, u * 0.022], [u * 0.016, u * 0.038], [u * 0.013, u * 0.31],
  ], 0, F, signZ, postSpec, qSeg(16, quality));
  shadow.addLathe([
    [0.001, 0], [u * 0.048, 0], [u * 0.014, u * 0.31],
  ], 0, F, signZ, postSpec, 10);
  // Brass frame & opaque walnut slab core
  opaque.addBox(signW + u * 0.022, signH + u * 0.022, signT, { color: 0x452b18, surf: SURF_WOOD, metal: 0, gloss: 0.38 }, 0, signY, signZ);
  shadow.addBox(signW + u * 0.022, signH + u * 0.022, signT, postSpec, 0, signY, signZ);

  const frontGeo = makeTexturedQuad(signW, signH, localM(0, signY, signZ + signT * 0.5 + eps), SURF_GLAZE, 0.35);
  const backGeo = makeTexturedQuad(signW, signH, localM(0, signY, signZ - signT * 0.5 - eps, 0, Math.PI, 0), SURF_GLAZE, 0.35);
  texturedParts.push({ geo: frontGeo, texture: signTexture('FRONT', 'diagnostic'), signBoost: 0.45 });
  texturedParts.push({ geo: backGeo, texture: signTexture('BACK', 'diagnostic'), signBoost: 0.45 });

  return {
    opaqueGeo: opaque.build(),
    shadowCasterGeo: shadow.build(),
    wallsGeo: null,
    floorShellGeo: null,
    glassGeo: glass.build(),
    texturedParts,
    flames: [],
    lightPositions: [
      [-h * 0.4, F + u * 0.4, -h * 0.4],
      [0, h * 0.85, 0],
      [h * 0.5, F + u * 0.5, h * 0.5],
      [0, F + u * 0.5, -h * 0.3],
    ],
    chandelierShadowCam: {
      pos: [0, h * 0.88, 0],
      target: [0, F, 0.01],
      fov: 138,
    },
    hearthShadowCam: {
      pos: [-h * 0.5, F + u * 0.45, -h * 0.5],
      target: [h * 0.2, F + u * 0.1, h * 0.3],
      fov: 120,
    },
  };
}
