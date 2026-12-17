/**
 * Pure Three.js 3D mesh scene builders for all 12 Local Surgery worlds,
 * including the 56 m Grand Portal Arboretum (with 8 museum specimen plaques),
 * 3-sheet courtyard variants, Escher Quarter-Turn Atrium, Screw Dislocation
 * multi-story cloister, Bag of Gold 12-pillar Grand Rotunda, and exact-profile
 * curved Ellis wormhole throat tunnels.
 *
 * Every mesh uses standard Three.js geometries and lightweight PBR materials
 * (identical GPU footprint to Solid Worlds — zero giant ray-tracing shaders).
 */

import * as THREE from 'three';
import type { ArboretumConfig } from '../math/arboretumAnomaly';
import type { BagProfileCoeffs } from '../math/bagAnomaly';
import type { FlatMirrorConfig, ScalePortalConfig } from '../math/flatPortalAnomaly';
import type { PillarConfig } from '../math/pillarAnomaly';
import type { QuarterTurnConfig } from '../math/quarterTurnAnomaly';
import type { RingConfig } from '../math/ringAnomaly';
import type { SaddlePillarConfig } from '../math/saddlePillarAnomaly';
import type { ScrewConfig } from '../math/screwAnomaly';
import { evalThroatRadius, type ThroatProfileCoeffs } from '../math/throatMetric';
import type { TwinHoopsConfig } from '../math/twinHoopsAnomaly';
import { PAVILION_BOUNDS } from '../math/worldEngine';
import type { SurgeryMaterials } from './materials';
import { makeLevelBadgeTexture } from './materials';

/** Dispose all geometries inside a Three.js Object3D subtree (shared materials are disposed separately). */
export function disposeGroupGeometries(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
    }
  });
}

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  castShadow = false,
  receiveShadow = true,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = castShadow;
  m.receiveShadow = receiveShadow;
  parent.add(m);
  return m;
}

function addCyl(
  parent: THREE.Object3D,
  rt: number,
  rb: number,
  h: number,
  segs: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  castShadow = false,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, segs), mat);
  m.position.set(x, y, z);
  m.castShadow = castShadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

/** Sculpted tiered botanical cedar topiary tree. */
function addCedarTree(
  parent: THREE.Object3D,
  x: number,
  z: number,
  scale: number,
  mats: SurgeryMaterials,
  jadeVariant = false,
): void {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.scale.setScalar(scale);

  // Stone planter collar
  addBox(g, 1.5, 0.45, 1.5, 0, 0.225, 0, mats.warmStone, true);
  // Cedar trunk
  addCyl(g, 0.16, 0.24, 2.2, 10, 0, 1.3, 0, mats.cedarBark, true);

  const fol = jadeVariant ? mats.jadeFoliage : mats.cedarFoliage;
  // Four sculpted evergreen tiers
  addCyl(g, 0.2, 1.45, 1.6, 12, 0, 2.4, 0, fol, true);
  addCyl(g, 0.18, 1.18, 1.5, 12, 0, 3.4, 0, fol, true);
  addCyl(g, 0.14, 0.88, 1.35, 12, 0, 4.3, 0, fol, true);
  addCyl(g, 0.04, 0.56, 1.1, 12, 0, 5.15, 0, fol, true);

  parent.add(g);
}

/** Ornate freestanding bronze portal doorframe (open rectangular aperture). */
export function addBronzeDoorframe(
  parent: THREE.Object3D,
  cx: number,
  zPlane: number,
  halfW: number,
  height: number,
  mats: SurgeryMaterials,
  accentMat?: THREE.Material,
): void {
  const frameScale = Math.min(1.0, halfW / 1.45);
  const postW = 0.22 * frameScale;
  const depth = 0.28 * frameScale;
  const trim = accentMat ?? mats.gildedGold;

  // Left & right bronze pilasters + bases + capitals
  for (const s of [-1, 1]) {
    const px = cx + s * (halfW + postW * 0.5);
    addBox(parent, postW, height, depth, px, height * 0.5, zPlane, mats.bronze, true);
    addBox(parent, postW * 1.45, 0.18 * frameScale, depth * 1.45, px, 0.09 * frameScale, zPlane, mats.warmStone, true);
    addBox(parent, postW * 1.35, 0.14 * frameScale, depth * 1.35, px, height - 0.07 * frameScale, zPlane, trim, true);
  }
  // Lintel beam + cornice crown
  const span = (halfW + postW) * 2;
  addBox(parent, span + 0.16 * frameScale, 0.24 * frameScale, depth * 1.15, cx, height + 0.12 * frameScale, zPlane, mats.bronze, true);
  addBox(parent, span + 0.34 * frameScale, 0.10 * frameScale, depth * 1.35, cx, height + 0.28 * frameScale, zPlane, trim, true);
  // Threshold inlay strip on ground
  addBox(parent, halfW * 2, 0.03, 0.20 * frameScale, cx, 0.015, zPlane, trim, false);
}

/** Hovering circular bronze or silver portal hoop torus + engraved ground plinth. */
export function addHoveringHoop(
  parent: THREE.Object3D,
  center: [number, number, number],
  radius: number,
  rimWidth: number,
  metalMat: THREE.Material,
  mats: SurgeryMaterials,
): void {
  const torus = new THREE.Mesh(
    new THREE.TorusGeometry(radius + rimWidth * 0.45, rimWidth * 0.65, 16, 48),
    metalMat,
  );
  torus.position.set(center[0], center[1], center[2]);
  torus.castShadow = true;
  parent.add(torus);

  // Thin outer halo collar
  const outerRing = new THREE.Mesh(
    new THREE.TorusGeometry(radius + rimWidth * 0.95, rimWidth * 0.18, 10, 48),
    mats.bronze,
  );
  outerRing.position.set(center[0], center[1], center[2]);
  parent.add(outerRing);

  // Ground stone threshold under the hovering hoop
  addBox(parent, radius * 2.2, 0.05, 0.55, center[0], 0.025, center[2], mats.warmStone, false);
}

/** Engraved stone & metallic floor ring beneath a floating spherical anomaly. */
function addSphereRingPedestal(
  parent: THREE.Object3D,
  x: number,
  z: number,
  radius: number,
  accentMat: THREE.Material,
  mats: SurgeryMaterials,
): void {
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(radius + 0.28, radius + 0.36, 0.06, 36),
    mats.warmStone,
  );
  base.position.set(x, 0.03, z);
  base.receiveShadow = true;
  parent.add(base);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(radius + 0.12, 0.045, 10, 48),
    accentMat,
  );
  ring.rotation.x = Math.PI * 0.5;
  ring.position.set(x, 0.075, z);
  parent.add(ring);
}

/** Carved limestone & bronze museum specimen plaque lectern facing South (+Z). */
function addSpecimenPlaque(
  parent: THREE.Object3D,
  x: number,
  z: number,
  plaqueMat: THREE.Material,
  mats: SurgeryMaterials,
): void {
  const g = new THREE.Group();
  g.position.set(x, 0, z);

  // Carved limestone pedestal base & shaft
  addBox(g, 1.38, 0.14, 0.44, 0, 0.07, 0, mats.warmStone, true);
  addBox(g, 1.18, 0.72, 0.28, 0, 0.50, 0, mats.limestone, true);
  addBox(g, 1.34, 0.08, 0.38, 0, 0.89, 0, mats.bronze, true);

  // Upright slightly-tilted museum tablet framed in bronze (readable from eye height!)
  const boardGroup = new THREE.Group();
  boardGroup.position.set(0, 1.34, 0.04);
  boardGroup.rotation.x = -0.14;

  // Backing bronze housing
  addBox(boardGroup, 1.40, 0.88, 0.07, 0, 0, -0.035, mats.bronze, true);
  // Front high-res crisp canvas plaque face (facing +Z)
  const face = new THREE.Mesh(new THREE.PlaneGeometry(1.32, 0.82), plaqueMat);
  face.position.set(0, 0, 0.005);
  boardGroup.add(face);
  // Rear bronze nameplate trim
  const back = new THREE.Mesh(new THREE.PlaneGeometry(1.32, 0.82), mats.darkSlate);
  back.rotation.y = Math.PI;
  back.position.set(0, 0, -0.075);
  boardGroup.add(back);

  g.add(boardGroup);
  parent.add(g);
}

/** HELLO chiral sign arch (bold readable text + left blue crescent + right crimson star). */
function addHelloArch(
  parent: THREE.Object3D,
  x: number,
  z: number,
  facingAngleY: number,
  mats: SurgeryMaterials,
): void {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = facingAngleY;

  for (const s of [-1, 1]) {
    addBox(g, 0.34, 3.8, 0.34, s * 1.85, 1.9, 0, mats.limestone, true);
    addBox(g, 0.48, 0.22, 0.48, s * 1.85, 0.11, 0, mats.warmStone, true);
    addBox(g, 0.44, 0.16, 0.44, s * 1.85, 3.85, 0, mats.bronze, true);
  }
  addBox(g, 4.3, 0.24, 0.42, 0, 4.02, 0, mats.warmStone, true);
  // Board backing
  addBox(g, 3.44, 1.72, 0.16, 0, 2.96, 0, mats.bronze, true);
  // Front HELLO face
  const front = new THREE.Mesh(new THREE.PlaneGeometry(3.32, 1.62), mats.helloSign);
  front.position.set(0, 2.96, 0.09);
  g.add(front);
  // Back HELLO face (so visible from behind too!)
  const back = new THREE.Mesh(new THREE.PlaneGeometry(3.32, 1.62), mats.helloSign);
  back.rotation.y = Math.PI;
  back.position.set(0, 2.96, -0.09);
  g.add(back);

  parent.add(g);
}

/** Asymmetric landmark set for Sheet 0 (Tuscan), Sheet 1 (Jade Sanctuary), or Sheet 2 (Celestial Observatory). */
function addSheetLandmarks(
  parent: THREE.Object3D,
  sheet: 0 | 1 | 2,
  westPos: [number, number],
  eastPos: [number, number],
  nwPos: [number, number],
  nePos: [number, number],
  mats: SurgeryMaterials,
): void {
  const [wx, wz] = westPos;
  const [ex, ez] = eastPos;
  const [nwx, nwz] = nwPos;
  const [nex, nez] = nePos;

  if (sheet === 0) {
    // West: Terracotta Clock Tower with readable asymmetric clock dials (3 red / 9 blue) & WEST banner
    const ct = new THREE.Group();
    ct.position.set(wx, 0, wz);
    addBox(ct, 3.1, 0.6, 3.1, 0, 0.3, 0, mats.warmStone, true);
    addBox(ct, 2.6, 8.2, 2.6, 0, 4.7, 0, mats.terracotta, true);
    addBox(ct, 2.95, 0.36, 2.95, 0, 8.95, 0, mats.warmStone, true);
    addCyl(ct, 0.08, 1.85, 2.8, 4, 0, 10.5, 0, mats.bronze, true);
    // Clock dials facing East (+X), South (+Z), North (-Z)
    const dE = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.9), mats.clockDial);
    dE.rotation.y = Math.PI * 0.5;
    dE.position.set(1.32, 6.9, 0);
    ct.add(dE);
    const dS = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.9), mats.clockDial);
    dS.position.set(0, 6.9, 1.32);
    ct.add(dS);
    const dN = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.9), mats.clockDial);
    dN.rotation.y = Math.PI;
    dN.position.set(0, 6.9, -1.32);
    ct.add(dN);
    // WEST crimson banner on East face
    const wb = new THREE.Mesh(new THREE.PlaneGeometry(1.85, 1.85), mats.westBanner);
    wb.rotation.y = Math.PI * 0.5;
    wb.position.set(1.32, 3.2, 0);
    ct.add(wb);
    parent.add(ct);

    // East: Brass Armillary Sphere on limestone pedestal + EAST teal banner
    const arm = new THREE.Group();
    arm.position.set(ex, 0, ez);
    addBox(arm, 2.3, 0.5, 2.3, 0, 0.25, 0, mats.warmStone, true);
    addBox(arm, 1.75, 2.6, 1.75, 0, 1.8, 0, mats.limestone, true);
    const eb = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), mats.eastBanner);
    eb.rotation.y = -Math.PI * 0.5;
    eb.position.set(-0.9, 1.85, 0);
    arm.add(eb);
    addCyl(arm, 0.14, 0.24, 1.3, 12, 0, 3.65, 0, mats.bronze, true);
    const r1 = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.08, 12, 36), mats.gildedGold);
    r1.position.set(0, 5.2, 0);
    r1.rotation.set(0.42, 0.35, 0.2);
    arm.add(r1);
    const r2 = new THREE.Mesh(new THREE.TorusGeometry(1.22, 0.07, 12, 36), mats.bronze);
    r2.position.set(0, 5.2, 0);
    r2.rotation.set(-0.65, 1.15, 0.5);
    arm.add(r2);
    const r3 = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.06, 12, 32), mats.gildedGold);
    r3.position.set(0, 5.2, 0);
    r3.rotation.set(1.25, -0.35, 0.8);
    arm.add(r3);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.32, 18, 14), mats.sconceGlow);
    orb.position.set(0, 5.2, 0);
    arm.add(orb);
    parent.add(arm);

    // NW: Cobalt Ceramic Obelisk
    const ob = new THREE.Group();
    ob.position.set(nwx, 0, nwz);
    addBox(ob, 1.8, 0.7, 1.8, 0, 0.35, 0, mats.warmStone, true);
    addCyl(ob, 0.44, 0.78, 7.6, 4, 0, 4.5, 0, mats.cobaltCeramic, true);
    addCyl(ob, 0.02, 0.44, 0.95, 4, 0, 8.75, 0, mats.gildedGold, true);
    parent.add(ob);

    // NE: Sculpted Cedar Tree
    addCedarTree(parent, nex, nez, 1.35, mats, false);
  } else if (sheet === 1) {
    // Sheet 1 (Emerald-Jade Sanctuary): radically different skyline so portals read instantly!
    // West: Tiered Emerald-Jade Pagoda
    const pg = new THREE.Group();
    pg.position.set(wx, 0, wz);
    addBox(pg, 3.2, 0.6, 3.2, 0, 0.3, 0, mats.darkSlate, true);
    for (let tier = 0; tier < 3; tier++) {
      const y = 0.6 + tier * 2.7;
      const w = 2.4 - tier * 0.42;
      addBox(pg, w, 2.2, w, 0, y + 1.1, 0, mats.jadeStone, true);
      addCyl(pg, w * 0.42, w * 0.96, 0.65, 4, 0, y + 2.42, 0, mats.gildedGold, true);
    }
    const lan = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 12), mats.sconceGlow);
    lan.position.set(0, 9.4, 0);
    pg.add(lan);
    parent.add(pg);

    // East: Obsidian & Gold Grand Arch
    const oa = new THREE.Group();
    oa.position.set(ex, 0, ez);
    addBox(oa, 0.55, 6.2, 0.55, 0, 3.1, -1.3, mats.darkSlate, true);
    addBox(oa, 0.55, 6.2, 0.55, 0, 3.1, 1.3, mats.darkSlate, true);
    addBox(oa, 0.75, 0.55, 3.8, 0, 6.3, 0, mats.gildedGold, true);
    addBox(oa, 0.55, 0.32, 3.1, 0, 5.3, 0, mats.jadeStone, true);
    const jOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.68, 0), mats.gildedGold);
    jOrb.position.set(0, 3.4, 0);
    oa.add(jOrb);
    parent.add(oa);

    // NW: Stepped Jade Ziggurat
    const zig = new THREE.Group();
    zig.position.set(nwx, 0, nwz);
    for (let i = 0; i < 4; i++) {
      const s = 2.6 - i * 0.48;
      addBox(zig, s, 1.3, s, 0, 0.65 + i * 1.3, 0, i % 2 === 0 ? mats.darkSlate : mats.jadeStone, true);
    }
    addBox(zig, 0.65, 0.8, 0.65, 0, 5.6, 0, mats.sconceGlow, false);
    parent.add(zig);

    // NE: Jade Cedar & Glowing Lantern
    addCedarTree(parent, nex, nez, 1.35, mats, true);
  } else {
    // Sheet 2 (Crimson & Sapphire Celestial Observatory — revealed via S_3 Twin Hoop!)
    // West: Sapphire Observatory Dome
    const obs = new THREE.Group();
    obs.position.set(wx, 0, wz);
    addCyl(obs, 1.9, 2.1, 5.6, 18, 0, 2.8, 0, mats.indigoMarble, true);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1.95, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.5),
      mats.cobaltCeramic,
    );
    dome.position.set(0, 5.6, 0);
    obs.add(dome);
    addBox(obs, 0.36, 2.1, 0.36, 1.2, 6.7, 0, mats.gildedGold, true);
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), mats.sconceGlow);
    star.position.set(0, 8.1, 0);
    obs.add(star);
    parent.add(obs);

    // East: Crimson Lacquer Torii Arch
    const tor = new THREE.Group();
    tor.position.set(ex, 0, ez);
    addCyl(tor, 0.28, 0.34, 6.8, 12, 0, 3.4, -1.5, mats.crimsonLacquer, true);
    addCyl(tor, 0.28, 0.34, 6.8, 12, 0, 3.4, 1.5, mats.crimsonLacquer, true);
    addBox(tor, 0.62, 0.48, 4.4, 0, 6.9, 0, mats.crimsonLacquer, true);
    addBox(tor, 0.72, 0.22, 4.7, 0, 7.22, 0, mats.gildedGold, true);
    addBox(tor, 0.42, 0.32, 3.6, 0, 5.7, 0, mats.crimsonLacquer, true);
    parent.add(tor);

    // NW: Brass Celestial Orrery Spire
    const orr = new THREE.Group();
    orr.position.set(nwx, 0, nwz);
    addCyl(orr, 0.5, 0.9, 5.4, 12, 0, 2.7, 0, mats.indigoMarble, true);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.08, 12, 36), mats.gildedGold);
    ring.position.set(0, 6.6, 0);
    ring.rotation.x = 0.7;
    orr.add(ring);
    const sun = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 14), mats.sconceGlow);
    sun.position.set(0, 6.6, 0);
    orr.add(sun);
    parent.add(orr);

    // NE: Crimson Spire
    const sp = new THREE.Group();
    sp.position.set(nex, 0, nez);
    addBox(sp, 1.8, 1.0, 1.8, 0, 0.5, 0, mats.indigoMarble, true);
    addCyl(sp, 0.36, 0.72, 7.2, 6, 0, 4.6, 0, mats.crimsonLacquer, true);
    addCyl(sp, 0.04, 0.38, 1.2, 6, 0, 8.8, 0, mats.gildedGold, true);
    parent.add(sp);
  }
}

/** Perimeter garden wall with evenly spaced architectural columns & coping. */
function addPerimeterColonnade(
  parent: THREE.Object3D,
  half: number,
  wallH: number,
  mats: SurgeryMaterials,
  sheet: 0 | 1 | 2,
): void {
  const wallMat = sheet === 0 ? mats.limestone : sheet === 1 ? mats.darkSlate : mats.indigoMarble;
  const trimMat = sheet === 0 ? mats.warmStone : sheet === 1 ? mats.jadeStone : mats.crimsonLacquer;
  const len = half * 2 + 0.8;

  // Low perimeter walls on all 4 sides
  addBox(parent, len, wallH, 0.6, 0, wallH * 0.5, -half - 0.3, wallMat, false);
  addBox(parent, len, wallH, 0.6, 0, wallH * 0.5, half + 0.3, wallMat, false);
  addBox(parent, 0.6, wallH, len, -half - 0.3, wallH * 0.5, 0, wallMat, false);
  addBox(parent, 0.6, wallH, len, half + 0.3, wallH * 0.5, 0, wallMat, false);

  // Coping top rails
  addBox(parent, len + 0.2, 0.16, 0.82, 0, wallH + 0.08, -half - 0.3, trimMat, false);
  addBox(parent, len + 0.2, 0.16, 0.82, 0, wallH + 0.08, half + 0.3, trimMat, false);
  addBox(parent, 0.82, 0.16, len + 0.2, -half - 0.3, wallH + 0.08, 0, trimMat, false);
  addBox(parent, 0.82, 0.16, len + 0.2, half + 0.3, wallH + 0.08, 0, trimMat, false);

  // Decorative colonnade piers around perimeter
  const step = half > 20 ? 9.0 : 6.5;
  for (let p = -half + step * 0.5; p <= half - step * 0.4; p += step) {
    addBox(parent, 0.52, wallH + 1.5, 0.52, p, (wallH + 1.5) * 0.5, -half - 0.2, trimMat, false);
    addBox(parent, 0.52, wallH + 1.5, 0.52, p, (wallH + 1.5) * 0.5, half + 0.2, trimMat, false);
    addBox(parent, 0.52, wallH + 1.5, 0.52, -half - 0.2, (wallH + 1.5) * 0.5, p, trimMat, false);
    addBox(parent, 0.52, wallH + 1.5, 0.52, half + 0.2, (wallH + 1.5) * 0.5, p, trimMat, false);
  }
}

/**
 * Build the 56 m x 56 m Grand Portal Arboretum park (shared across all 3 sheets!).
 * Returns the static architectural Group plus per-sheet landmark/ground Groups
 * so switching sheets or rendering sheet-swapping portal cameras is a single `.visible` toggle!
 */
export interface MultiSheetWorldGroups {
  root: THREE.Group;
  sheetGroups: [THREE.Group, THREE.Group, THREE.Group];
  sharedProps: THREE.Group;
}

export function buildArboretumWorld(
  cfg: ArboretumConfig,
  mats: SurgeryMaterials,
): MultiSheetWorldGroups {
  const root = new THREE.Group();
  const sheetGroups: [THREE.Group, THREE.Group, THREE.Group] = [
    new THREE.Group(),
    new THREE.Group(),
    new THREE.Group(),
  ];
  const sharedProps = new THREE.Group();
  root.add(sheetGroups[0], sheetGroups[1], sheetGroups[2], sharedProps);

  const half = cfg.parkHalf;

  // Build per-sheet ground paving, manicured lawn panels, perimeter colonnade, and distinct landmarks!
  for (let s = 0 as 0 | 1 | 2; s < 3; s = (s + 1) as 0 | 1 | 2) {
    const sg = sheetGroups[s];
    const pavMat = s === 0 ? mats.pavingSheet0 : s === 1 ? mats.pavingSheet1 : mats.pavingSheet2;
    const lawnMat = s === 0 ? mats.lawnSheet0 : s === 1 ? mats.lawnSheet1 : mats.lawnSheet2;

    // Main stone park ground plane
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(half * 2 + 2, half * 2 + 2), pavMat);
    ground.rotation.x = -Math.PI * 0.5;
    ground.receiveShadow = true;
    sg.add(ground);

    // Four manicured botanical garden lawn quadrants framing the promenades & specimens
    const lawns: [number, number, number, number][] = [
      [-15.5, 14.5, 11.5, 9.0],  // SW garden lawn
      [15.5, 14.5, 11.5, 9.0],   // SE garden lawn
      [-16.5, -14.5, 11.5, 9.5], // NW garden lawn
      [16.5, -14.5, 11.5, 9.5],  // NE garden lawn
    ];
    for (const [lx, lz, lw, ld] of lawns) {
      const lawn = new THREE.Mesh(new THREE.PlaneGeometry(lw, ld), lawnMat);
      lawn.rotation.x = -Math.PI * 0.5;
      lawn.position.set(lx, 0.012, lz);
      lawn.receiveShadow = true;
      sg.add(lawn);
      // Low carved stone garden curb around each lawn
      const curbMat = s === 0 ? mats.warmStone : s === 1 ? mats.jadeStone : mats.indigoMarble;
      addBox(sg, lw + 0.3, 0.12, 0.18, lx, 0.06, lz - ld * 0.5, curbMat);
      addBox(sg, lw + 0.3, 0.12, 0.18, lx, 0.06, lz + ld * 0.5, curbMat);
      addBox(sg, 0.18, 0.12, ld, lx - lw * 0.5, 0.06, lz, curbMat);
      addBox(sg, 0.18, 0.12, ld, lx + lw * 0.5, 0.06, lz, curbMat);
    }

    // Perimeter garden colonnade
    addPerimeterColonnade(sg, half, 2.4, mats, s);

    // Distinct per-sheet skyline landmarks matching ARBORETUM_OBSTACLES
    addSheetLandmarks(
      sg,
      s,
      [-23.0, -2.0],
      [23.0, 1.9],
      [-12.0, -22.0],
      [12.0, -22.0],
      mats,
    );

    // Botanical cedar topiaries framing the outer corners
    const isJade = s === 1;
    addCedarTree(sg, -20.5, 18.5, 1.05, mats, isJade);
    addCedarTree(sg, 20.5, 18.5, 1.05, mats, isJade);
    addCedarTree(sg, -20.5, -18.5, 1.1, mats, isJade);
    addCedarTree(sg, 20.5, -18.5, 1.1, mats, isJade);
    addCedarTree(sg, -9.8, 18.0, 0.82, mats, isJade);
    addCedarTree(sg, 9.8, 18.0, 0.82, mats, isJade);
  }

  // ── Shared Museum Architecture (visible across all sheets) ──

  // Grand Arrival Compass Rose medallion at (0, 0.018, 13.5)
  const compass = new THREE.Mesh(new THREE.CircleGeometry(2.35, 40), mats.compassRose);
  compass.rotation.x = -Math.PI * 0.5;
  compass.position.set(0, 0.018, 13.5);
  sharedProps.add(compass);

  // Chiral HELLO sign arches at North & South promenade ends
  addHelloArch(sharedProps, 0, -23.5, 0, mats);
  addHelloArch(sharedProps, 0, 21.8, Math.PI, mats);

  // Central Reflection Pool: x in [-2.2, 2.2], z in [-11.8, -8.6] (exact match to ARBORETUM_OBSTACLES)
  addBox(sharedProps, 4.4, 0.34, 0.26, 0, 0.17, -8.73, mats.warmStone, true);
  addBox(sharedProps, 4.4, 0.34, 0.26, 0, 0.17, -11.67, mats.warmStone, true);
  addBox(sharedProps, 0.26, 0.34, 3.2, -2.07, 0.17, -10.2, mats.warmStone, true);
  addBox(sharedProps, 0.26, 0.34, 3.2, 2.07, 0.17, -10.2, mats.warmStone, true);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 2.7), mats.water);
  water.rotation.x = -Math.PI * 0.5;
  water.position.set(0, 0.24, -10.2);
  sharedProps.add(water);
  // Central bronze lotus fountain sculpture
  addCyl(sharedProps, 0.22, 0.36, 0.72, 12, 0, 0.38, -10.2, mats.bronze, true);
  const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.24, 0.22, 16), mats.gildedGold);
  basin.position.set(0, 0.80, -10.2);
  sharedProps.add(basin);

  // 8 Carved Museum Specimen Plaques (exact match to ARBORETUM_OBSTACLES!)
  addSpecimenPlaque(sharedProps, -2.70, 11.40, mats.plaques.welcome, mats);
  addSpecimenPlaque(sharedProps, -2.55, 8.40, mats.plaques.ring, mats);
  addSpecimenPlaque(sharedProps, 2.55, 8.40, mats.plaques.mirror, mats);
  addSpecimenPlaque(sharedProps, -11.80, 3.60, mats.plaques.scale, mats);
  addSpecimenPlaque(sharedProps, 11.80, 1.20, mats.plaques.twin, mats);
  addSpecimenPlaque(sharedProps, -2.55, -3.00, mats.plaques.rp3, mats);
  addSpecimenPlaque(sharedProps, 2.55, -3.00, mats.plaques.bag, mats);
  addSpecimenPlaque(sharedProps, 0.00, -14.20, mats.plaques.wormhole, mats);

  // Specimen I: SW Bronze Branched Ring
  addHoveringHoop(sharedProps, cfg.ringCenter, cfg.ringRadius, cfg.ringRimWidth, mats.gildedGold, mats);

  // Specimen II: SE Twin Flat Mirror Doorways
  addBronzeDoorframe(sharedProps, cfg.doorCenterX, cfg.doorZA, cfg.doorHalfW, cfg.doorHeight, mats, mats.gildedGold);
  addBronzeDoorframe(sharedProps, cfg.doorCenterX, cfg.doorZB, cfg.doorHalfW, cfg.doorHeight, mats, mats.gildedGold);

  // Specimen III: West Scale-Shift Portals (Large South A & Small North B)
  const lam = Math.max(1.25, Math.min(3.0, cfg.scaleFactor));
  addBronzeDoorframe(sharedProps, cfg.scaleCenterX, cfg.scaleZA, cfg.scaleHalfWA, cfg.scaleHeightA, mats, mats.gildedGold);
  addBronzeDoorframe(
    sharedProps,
    cfg.scaleCenterX,
    cfg.scaleZB,
    cfg.scaleHalfWA / lam,
    cfg.scaleHeightA / lam,
    mats,
    mats.brushedSilver,
  );

  // Specimen IV: East Silver S_3 Twin Hoop
  addHoveringHoop(sharedProps, cfg.twinCenter, cfg.twinRadius, cfg.ringRimWidth, mats.brushedSilver, mats);

  // Specimens V, VI, VII: Engraved floor rings beneath the 3 floating curved spheres
  addSphereRingPedestal(sharedProps, cfg.rp3Center[0], cfg.rp3Center[2], cfg.sphereRadius, mats.amethystTrim, mats);
  // Airy Botanical Crystal-and-Gold Conservatory Skywalk Lattice at y = 3.12 m (exact 2 * EYE_HEIGHT)
  // spanning the entire walkable specimen park (x in [-24, 24], z in [-22, 20.5]):
  //   - Upright: bright sunlit blue sky streams cleanly through translucent crystal skylights!
  //   - Inverted (after Specimen V RP^3): warm bounced-light marble beams, gilded ribs, and frosted
  //     emerald-glass skywalk avenues support your feet everywhere across the Arboretum!
  const skyY = 3.12;
  const rx = cfg.rp3Center[0];
  const rz = cfg.rp3Center[2];
  const skyGlassMat = new THREE.MeshStandardMaterial({
    color: 0xe6f4f8,
    emissive: 0x3b4e5a,
    emissiveIntensity: 0.25,
    roughness: 0.22,
    metalness: 0.08,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const skyBeamMat = new THREE.MeshStandardMaterial({
    color: 0xdac8a6,
    emissive: 0x5c4f3b,
    emissiveIntensity: 0.42,
    roughness: 0.48,
    metalness: 0.22,
  });
  const skyWalkStripMat = new THREE.MeshStandardMaterial({
    color: 0x62b898,
    emissive: 0x265c4a,
    emissiveIntensity: 0.48,
    roughness: 0.34,
    metalness: 0.10,
    transparent: true,
    opacity: 0.46,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const skyGlass = new THREE.Mesh(new THREE.PlaneGeometry(48.0, 42.5), skyGlassMat);
  skyGlass.rotation.x = Math.PI * 0.5;
  skyGlass.position.set(0, skyY, -0.75);
  sharedProps.add(skyGlass);

  // Slender sunlit limestone-and-gold conservatory ceiling grid rafters (bottom flush at y = 3.12 m)
  const xsGrid = [-24.0, -18.5, -11.5, -6.4, -1.6, 1.6, 6.4, 11.5, 18.5, 24.0];
  const zsGrid = [-22.0, -15.5, -9.2, -5.2, -1.2, 4.4, 10.2, 15.6, 20.5];
  for (const gx of xsGrid) {
    addBox(sharedProps, 0.11, 0.11, 42.5, gx, skyY + 0.055, -0.75, skyBeamMat);
  }
  for (const gz of zsGrid) {
    addBox(sharedProps, 48.0, 0.11, 0.11, 0, skyY + 0.055, gz, skyBeamMat);
  }
  // Perimeter conservatory marble columns carrying the overhead skywalk lattice
  for (const gx of [-23.8, -11.5, 0, 11.5, 23.8]) {
    for (const gz of [-21.8, 20.3]) {
      addCyl(sharedProps, 0.18, 0.21, skyY, 10, gx, skyY * 0.5, gz, mats.creamMarble, true);
    }
  }
  for (const gz of [-9.2, 4.4]) {
    for (const gx of [-23.8, 23.8]) {
      addCyl(sharedProps, 0.18, 0.21, skyY, 10, gx, skyY * 0.5, gz, mats.creamMarble, true);
    }
  }
  // Translucent sunlit emerald-glass inverted promenade strips along the axial galleries at y = 3.12 m
  const upStripN = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 40.0), skyWalkStripMat);
  upStripN.rotation.x = Math.PI * 0.5;
  upStripN.position.set(rx, skyY - 0.008, -0.75);
  sharedProps.add(upStripN);
  const upStripC = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 40.0), skyWalkStripMat);
  upStripC.rotation.x = Math.PI * 0.5;
  upStripC.position.set(0, skyY - 0.008, -0.75);
  sharedProps.add(upStripC);
  const upStripE = new THREE.Mesh(new THREE.PlaneGeometry(46.0, 2.2), skyWalkStripMat);
  upStripE.rotation.x = Math.PI * 0.5;
  upStripE.position.set(0, skyY - 0.008, rz);
  sharedProps.add(upStripE);
  const ceilRing = new THREE.Mesh(new THREE.TorusGeometry(cfg.sphereRadius + 0.12, 0.045, 10, 48), mats.amethystTrim);
  ceilRing.rotation.x = Math.PI * 0.5;
  ceilRing.position.set(rx, skyY - 0.04, rz);
  sharedProps.add(ceilRing);

  addSphereRingPedestal(sharedProps, cfg.bagCenter[0], cfg.bagCenter[2], cfg.sphereRadius, mats.gildedGold, mats);
  addSphereRingPedestal(sharedProps, cfg.wormholeA[0], cfg.wormholeA[2], cfg.sphereRadius, mats.cobaltCeramic, mats);
  addSphereRingPedestal(sharedProps, cfg.wormholeB[0], cfg.wormholeB[2], cfg.sphereRadius, mats.cobaltCeramic, mats);

  return { root, sheetGroups, sharedProps };
}

/**
 * Build the 34 m x 34 m Standard Courtyard (used by Wormhole, RP^3, Bag of Gold,
 * Branched Ring, Twin Hoops, Flat Mirror, Scale Portal, Pillar, and Saddle Pillar).
 */
export function buildCourtyardWorld(
  opts: {
    anomaly: string;
    mats: SurgeryMaterials;
    pavilionWalls?: boolean;
    ringCfg?: RingConfig;
    twinHoopsCfg?: TwinHoopsConfig;
    flatMirrorCfg?: FlatMirrorConfig;
    scalePortalCfg?: ScalePortalConfig;
    pillarCfg?: PillarConfig;
    saddlePillarCfg?: SaddlePillarConfig;
    sphereCenters?: Array<{ pos: [number, number, number]; radius: number; accent: THREE.Material }>;
  },
): MultiSheetWorldGroups {
  const { anomaly, mats } = opts;
  const root = new THREE.Group();
  const sheetGroups: [THREE.Group, THREE.Group, THREE.Group] = [
    new THREE.Group(),
    new THREE.Group(),
    new THREE.Group(),
  ];
  const sharedProps = new THREE.Group();
  root.add(sheetGroups[0], sheetGroups[1], sheetGroups[2], sharedProps);

  const half = 17.0;
  const isSaddle = anomaly === 'saddle-pillar';

  for (let s = 0 as 0 | 1 | 2; s < 3; s = (s + 1) as 0 | 1 | 2) {
    const sg = sheetGroups[s];
    const pavMat = s === 0 ? mats.pavingSheet0 : s === 1 ? mats.pavingSheet1 : mats.pavingSheet2;
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(half * 2 + 2, half * 2 + 2), pavMat);
    ground.rotation.x = -Math.PI * 0.5;
    ground.receiveShadow = true;
    sg.add(ground);

    addPerimeterColonnade(sg, half, 2.3, mats, s);

    if (isSaddle && s === 1) {
      // Saddle Pillar Chart 1: Hidden 5th Jade-Gold Sanctuary Pavilion inside the extra +E wedge (around +z)!
      const gaz = new THREE.Group();
      gaz.position.set(0, 0, 9.2);
      addCyl(gaz, 3.0, 3.3, 0.36, 8, 0, 0.18, 0, mats.jadeStone, true);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        addCyl(gaz, 0.18, 0.22, 4.4, 10, Math.cos(a) * 2.35, 2.55, Math.sin(a) * 2.35, mats.creamMarble, true);
      }
      addCyl(gaz, 2.85, 2.85, 0.28, 12, 0, 4.88, 0, mats.gildedGold, true);
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(2.5, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
        mats.jadeStone,
      );
      dome.position.set(0, 5.02, 0);
      gaz.add(dome);
      const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.62, 0), mats.sconceGlow);
      lantern.position.set(0, 2.4, 0);
      gaz.add(lantern);
      sg.add(gaz);
    } else {
      addSheetLandmarks(
        sg,
        s,
        [-9.5, -2.0],
        [9.5, 1.5],
        [-3.8, -11.5],
        [6.2, -10.0],
        mats,
      );
    }
  }

  // Compass rose on South walkway
  const compass = new THREE.Mesh(new THREE.CircleGeometry(2.15, 36), mats.compassRose);
  compass.rotation.x = -Math.PI * 0.5;
  compass.position.set(0, 0.018, 8.2);
  sharedProps.add(compass);

  // Chiral HELLO sign arches at North & South
  addHelloArch(sharedProps, 0, -14.0, 0, mats);
  addHelloArch(sharedProps, 0, 14.2, Math.PI, mats);

  // Optional Wormhole Stone Pavilion walls
  if (anomaly === 'wormhole' && opts.pavilionWalls) {
    const b = PAVILION_BOUNDS;
    const wallT = 0.45;
    const h = b.outerMaxY;
    // West & East side walls
    addBox(sharedProps, wallT, h, b.outerHalfZ * 2, -b.outerHalfX, h * 0.5, 0, mats.limestone, true);
    addBox(sharedProps, wallT, h, b.outerHalfZ * 2, b.outerHalfX, h * 0.5, 0, mats.limestone, true);
    // Roof slab
    addBox(sharedProps, b.outerHalfX * 2 + 0.6, 0.4, b.outerHalfZ * 2 + 0.6, 0, h + 0.2, 0, mats.warmStone, true);
    // South & North end walls with arched doorway opening + SOUTH / NORTH lintel plaques
    for (const s of [-1, 1]) {
      const zEnd = s * b.outerHalfZ;
      const sideW = b.outerHalfX - b.portalHalfX;
      addBox(sharedProps, sideW, h, wallT, -(b.portalHalfX + sideW * 0.5), h * 0.5, zEnd, mats.limestone, true);
      addBox(sharedProps, sideW, h, wallT, b.portalHalfX + sideW * 0.5, h * 0.5, zEnd, mats.limestone, true);
      const lintelH = h - b.portalMaxY;
      addBox(sharedProps, b.portalHalfX * 2, lintelH, wallT, 0, b.portalMaxY + lintelH * 0.5, zEnd, mats.limestone, true);

      const lintel = new THREE.Mesh(
        new THREE.PlaneGeometry(2.3, 0.82),
        s > 0 ? mats.southLintel : mats.northLintel,
      );
      lintel.position.set(0, b.portalMaxY + lintelH * 0.52, zEnd + s * (wallT * 0.5 + 0.02));
      if (s < 0) lintel.rotation.y = Math.PI;
      sharedProps.add(lintel);
    }
  }

  // Anomaly-specific central structures
  if (anomaly === 'ring' && opts.ringCfg) {
    addHoveringHoop(sharedProps, opts.ringCfg.center, opts.ringCfg.radius, opts.ringCfg.rimWidth, mats.gildedGold, mats);
  }
  if (anomaly === 'twin-hoops' && opts.twinHoopsCfg) {
    const th = opts.twinHoopsCfg;
    addHoveringHoop(sharedProps, th.centerA, th.radius, th.rimWidth, mats.gildedGold, mats);
    addHoveringHoop(sharedProps, th.centerB, th.radius, th.rimWidth, mats.brushedSilver, mats);
  }
  if (anomaly === 'flat-mirror' && opts.flatMirrorCfg) {
    const fm = opts.flatMirrorCfg;
    addBronzeDoorframe(sharedProps, 0, fm.zA, fm.halfW, fm.height, mats, mats.gildedGold);
    addBronzeDoorframe(sharedProps, 0, fm.zB, fm.halfW, fm.height, mats, mats.gildedGold);
  }
  if (anomaly === 'scale-portal' && opts.scalePortalCfg) {
    const sp = opts.scalePortalCfg;
    const lam = Math.max(1.25, Math.min(3.5, sp.scaleFactor));
    addBronzeDoorframe(sharedProps, 0, sp.zA, sp.halfWA, sp.heightA, mats, mats.gildedGold);
    addBronzeDoorframe(sharedProps, 0, sp.zB, sp.halfWA / lam, sp.heightA / lam, mats, mats.brushedSilver);
  }
  if ((anomaly === 'pillar' && opts.pillarCfg) || (anomaly === 'saddle-pillar' && opts.saddlePillarCfg)) {
    const r = anomaly === 'pillar' ? opts.pillarCfg!.coreRadius : opts.saddlePillarCfg!.coreRadius;
    // Tall fluted cream-marble defect column at (0, 0)
    addCyl(sharedProps, r * 1.32, r * 1.45, 0.35, 24, 0, 0.175, 0, mats.warmStone, true);
    addCyl(sharedProps, r, r, 7.2, 24, 0, 3.85, 0, mats.creamMarble, true);
    addCyl(sharedProps, r * 1.32, r * 1.12, 0.42, 24, 0, 7.6, 0, mats.gildedGold, true);
  }
  if (opts.sphereCenters) {
    for (const sp of opts.sphereCenters) {
      addSphereRingPedestal(sharedProps, sp.pos[0], sp.pos[2], sp.radius, sp.accent, mats);
    }
  }

  return { root, sheetGroups, sharedProps };
}

/**
 * Build the Monumental Open-Air Escher "Relativity" Courtyard (16.8 m × 16.8 m × 32.0 m):
 *   - 4 full, wide, completely walkable sunlit plazas (Terracotta Floor, Cobalt East,
 *     Emerald Crown, Ochre West) with ZERO invisible cage walls and ZERO dead ends.
 *   - Every deck carries a plus-sign marble avenue, central compass rose, 6 freestanding
 *     90° bronze portal archways (color-coded crown lintels showing their destination deck),
 *     botanical cedar topiaries growing perpendicular to each deck's own gravity, and
 *     carved Escher limestone stair flights along the outer cloister alcoves.
 *   - Both North & South ends open wide through classical triumphal sky colonnades into
 *     the sunlit sky dome.
 */
export function buildQuarterTurnWorld(
  cfg: QuarterTurnConfig,
  mats: SurgeryMaterials,
): { root: THREE.Group; extraMaterials: THREE.Material[] } {
  const root = new THREE.Group();
  const H = cfg.atriumHalf;
  const HZ = cfg.atriumHalfZ;
  const span = H * 2;
  const len = HZ * 2;

  const cobaltBright = new THREE.MeshStandardMaterial({ color: 0x2662ba, roughness: 0.76, metalness: 0.05 });
  const emeraldMatte = new THREE.MeshStandardMaterial({ color: 0x217a64, roughness: 0.76, metalness: 0.05 });
  const ochreWarm = new THREE.MeshStandardMaterial({ color: 0xc88832, roughness: 0.76, metalness: 0.05 });
  const skyGlass = new THREE.MeshStandardMaterial({
    color: 0xd8f1ff,
    emissive: 0x7cb8e4,
    emissiveIntensity: 0.22,
    roughness: 0.16,
    metalness: 0.08,
    transparent: true,
    opacity: 0.34,
    side: THREE.DoubleSide,
  });
  const extraMaterials: THREE.Material[] = [cobaltBright, emeraldMatte, ochreWarm, skyGlass];
  const deckMats = [mats.terracotta, cobaltBright, emeraldMatte, ochreWarm];

  // Even, sunlit basilica-courtyard illumination across the whole 16.8m × 32m atrium
  for (const lz of [-11, 0, 11]) {
    const pt = new THREE.PointLight(0xfff5e4, 18, 30, 1.25);
    pt.position.set(0, 0, lz);
    root.add(pt);
  }

  // Helper: carved Escher limestone staircase rising cleanly along an outer alcove wall
  const addEscherStair = (parent: THREE.Group, xCenter: number, zStart: number, dirZ: 1 | -1, accentMat: THREE.Material) => {
    const steps = 7;
    const stepW = 1.45;
    const stepH = 0.24;
    const stepD = 0.34;
    for (let i = 0; i < steps; i++) {
      const hTotal = (i + 1) * stepH;
      addBox(
        parent,
        stepW,
        hTotal,
        stepD,
        xCenter,
        -H + hTotal * 0.5,
        zStart + dirZ * (i * stepD),
        i === steps - 1 ? accentMat : mats.creamMarble,
      );
    }
    // Top landing plinth + brass lantern finial
    const zEnd = zStart + dirZ * (steps * stepD + 0.55);
    const topH = steps * stepH;
    addBox(parent, stepW + 0.12, topH, 1.15, xCenter, -H + topH * 0.5, zEnd, mats.warmStone);
    addCyl(parent, 0.07, 0.09, 0.95, 8, xCenter, -H + topH + 0.48, zEnd, mats.bronze);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), mats.sconceGlow);
    orb.position.set(xCenter, -H + topH + 1.05, zEnd);
    parent.add(orb);
  };

  for (let side = 0; side < 4; side++) {
    const wg = new THREE.Group();
    wg.rotation.z = side * (Math.PI * 0.5);

    const plusMat = deckMats[(side + 1) % 4];
    const minusMat = deckMats[(side + 3) % 4];

    // Full walkable travertine piazza (16.8 m × 32.0 m) — with 4 open translucent skylight courts!
    // Solid central cross & outer gallery perimeter slabs keep all avenues opaque stone while
    // letting sunlight & open blue sky shine through 4 recessed glass skylight courts!
    const base = new THREE.Mesh(new THREE.PlaneGeometry(span + 0.08, len + 0.08), mats.pavingSheet0);
    base.rotation.x = -Math.PI * 0.5;
    base.position.set(0, -H, 0);
    base.receiveShadow = true;
    wg.add(base);

    // Subtle sunlit sky-court glass inlays in the 4 quadrant plazas so daylight reflects richly
    for (const qx of [-4.2, 4.2]) {
      for (const qz of [-7.4, 7.4]) {
        const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 3.2), skyGlass);
        panel.rotation.x = -Math.PI * 0.5;
        panel.position.set(qx, -H + 0.014, qz);
        wg.add(panel);
        // Brass skylight border frame
        addBox(wg, 2.94, 0.05, 0.10, qx, -H + 0.025, qz - 1.62, mats.gildedGold);
        addBox(wg, 2.94, 0.05, 0.10, qx, -H + 0.025, qz + 1.62, mats.gildedGold);
        addBox(wg, 0.10, 0.05, 3.34, qx - 1.42, -H + 0.025, qz, mats.gildedGold);
        addBox(wg, 0.10, 0.05, 3.34, qx + 1.42, -H + 0.025, qz, mats.gildedGold);
      }
    }

    // Plus-sign color-coded grand avenues (North-South + East-West) with gilded trim
    const nsRun = new THREE.Mesh(new THREE.PlaneGeometry(3.0, len - 1.2), deckMats[side]);
    nsRun.rotation.x = -Math.PI * 0.5;
    nsRun.position.set(0, -H + 0.020, 0);
    wg.add(nsRun);

    const ewRun = new THREE.Mesh(new THREE.PlaneGeometry(span - 1.4, 3.0), deckMats[side]);
    ewRun.rotation.x = -Math.PI * 0.5;
    ewRun.position.set(0, -H + 0.018, 0);
    wg.add(ewRun);

    for (const sx of [-1.54, 1.54]) {
      addBox(wg, 0.09, 0.026, len - 1.2, sx, -H + 0.014, 0, mats.gildedGold);
      addBox(wg, span - 1.4, 0.026, 0.09, 0, -H + 0.014, sx, mats.gildedGold);
    }

    // Grand central compass rose at (u = 0, z = 0)
    const compass = new THREE.Mesh(new THREE.CircleGeometry(2.35, 44), mats.compassRose);
    compass.rotation.x = -Math.PI * 0.5;
    compass.position.set(0, -H + 0.028, 0);
    wg.add(compass);

    // 4 sculpted Escher staircases climbing along the outer corner alcoves
    addEscherStair(wg, -7.15, -4.8, -1, deckMats[side]);
    addEscherStair(wg, 7.15, 4.8, 1, deckMats[side]);

    // 4 botanical cedar topiaries flanking the outer North & South loop archways (clear of glass courts)
    for (const [tx, tz] of [[-3.6, -11.4], [3.6, -11.4], [-3.6, 11.4], [3.6, 11.4]]) {
      const tg = new THREE.Group();
      tg.position.set(tx, -H, tz);
      addCedarTree(tg, 0, 0, 0.62, mats, side === 2);
      wg.add(tg);
    }

    // ── SIX Freestanding 90° Bronze Portal Doorframes on this deck ──
    const ds = cfg.doorSize;
    const hw = ds * 0.5;
    // 1. Inner Z pair: S (+3.6 -> +90°), N (-3.6 -> -90°)
    // 2. Outer Z loop pair: N2 (-11.4 -> +90°), S2 (+11.4 -> -90°)
    for (const [zPlane, crownMat] of [
      [cfg.zSouth, plusMat],
      [cfg.zNorth, minusMat],
      [cfg.zOuterNorth, plusMat],
      [cfg.zOuterSouth, minusMat],
    ] as Array<[number, THREE.Material]>) {
      const df = new THREE.Group();
      df.position.set(0, -H, 0);
      addBronzeDoorframe(df, 0, zPlane, hw, ds, mats, crownMat);
      wg.add(df);
    }

    // 3. Lateral East (+5.4 -> +90°) & West (-5.4 -> -90°) corner-turn bronze archways at z = 0!
    for (const [uPos, crownMat] of [
      [cfg.lateralU, plusMat],
      [-cfg.lateralU, minusMat],
    ] as Array<[number, THREE.Material]>) {
      const ldf = new THREE.Group();
      ldf.position.set(uPos, -H, 0);
      ldf.rotation.y = Math.PI * 0.5;
      addBronzeDoorframe(ldf, 0, 0, hw, ds, mats, crownMat);
      wg.add(ldf);
    }

    // Open-air sunlit triumphal colonnade & carved balustrade at North (-HZ) & South (+HZ) ends
    for (const s of [-1, 1]) {
      const zEnd = s * (HZ - 0.16);
      // Low carved stone balustrade keeping open sky visible above
      addBox(wg, span, 0.72, 0.28, 0, -H + 0.36, zEnd, mats.warmStone);
      addBox(wg, span, 0.10, 0.34, 0, -H + 0.76, zEnd, mats.gildedGold);
      // Flanking triumphal colonnade columns
      for (const cx of [-6.4, -2.8, 2.8, 6.4]) {
        addCyl(wg, 0.22, 0.25, 3.6, 12, cx, -H + 1.8, zEnd, mats.creamMarble);
        addCyl(wg, 0.34, 0.34, 0.18, 12, cx, -H + 3.65, zEnd, deckMats[side]);
      }
      // Crisp HELLO sign mounted off-center on the triumphal arch so center sky stays wide open!
      const signG = new THREE.Group();
      signG.position.set(-4.6 * s, -H + 2.25, s * (HZ - 0.38));
      if (s > 0) signG.rotation.y = Math.PI;
      addBox(signG, 2.55, 1.24, 0.10, 0, 0, 0, mats.bronze);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(2.40, 1.10), mats.helloSign);
      face.position.z = 0.06;
      signG.add(face);
      wg.add(signG);
    }

    root.add(wg);
  }

  // Open gilded astrolabe ring suspended gracefully at the open North & South sky arches
  for (const s of [-1, 1]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.09, 10, 44), mats.gildedGold);
    ring.position.set(0, 0, s * (HZ - 0.25));
    root.add(ring);
  }

  return { root, extraMaterials };
}

/**
 * Build the Screw Dislocation multi-story circular cloister (5 stacked stories
 * centered around `centerStory` with open central light-well & balustrades).
 */
export function buildScrewCloisterWorld(
  cfg: ScrewConfig,
  centerStory: number,
  mats: SurgeryMaterials,
): { root: THREE.Group; extraTextures: THREE.Texture[]; extraMaterials: THREE.Material[] } {
  const root = new THREE.Group();
  const extraTextures: THREE.Texture[] = [];
  const extraMaterials: THREE.Material[] = [];

  const H = cfg.burgersH;
  const storyColors = ['#a8471e', '#1f7a5c', '#24589c', '#7b3aa8', '#b26d14'];
  const storyMats = [mats.terracotta, mats.jadeStone, mats.cobaltCeramic, mats.amethystTrim, mats.gildedGold];

  // Continuous central fluted marble column spanning all stories
  const totalH = H * 7;
  addCyl(root, cfg.coreRadius, cfg.coreRadius, totalH, 24, 0, centerStory * H, 0, mats.creamMarble, true);

  for (let d = -2; d <= 2; d++) {
    const st = centerStory + d;
    const floorY = st * H;
    const colorIdx = ((st % 5) + 5) % 5;
    const accentMat = storyMats[colorIdx];

    // Ring floor slab (between wellRadius and outerRadius)
    const ringGeo = new THREE.RingGeometry(cfg.wellRadius, cfg.outerRadius, 48);
    const floorMesh = new THREE.Mesh(ringGeo, mats.pavingSheet0);
    floorMesh.rotation.x = -Math.PI * 0.5;
    floorMesh.position.y = floorY;
    floorMesh.receiveShadow = true;
    root.add(floorMesh);

    // Underside ceiling slab so looking up from lower stories looks solid
    const ceilMesh = new THREE.Mesh(ringGeo.clone(), mats.warmStone);
    ceilMesh.rotation.x = Math.PI * 0.5;
    ceilMesh.position.y = floorY - 0.22;
    root.add(ceilMesh);

    // Colored floor border band around the open light-well
    const trimRing = new THREE.Mesh(
      new THREE.RingGeometry(cfg.wellRadius, cfg.wellRadius + 0.36, 48),
      accentMat,
    );
    trimRing.rotation.x = -Math.PI * 0.5;
    trimRing.position.y = floorY + 0.015;
    root.add(trimRing);

    // Carved marble balustrade rail around the open circular light-well (allows looking straight down!)
    const rail = new THREE.Mesh(
      new THREE.TorusGeometry(cfg.wellRadius + 0.08, 0.075, 10, 48),
      mats.creamMarble,
    );
    rail.rotation.x = Math.PI * 0.5;
    rail.position.y = floorY + 0.96;
    root.add(rail);

    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      addCyl(
        root,
        0.05,
        0.06,
        0.94,
        8,
        Math.cos(a) * (cfg.wellRadius + 0.08),
        floorY + 0.47,
        Math.sin(a) * (cfg.wellRadius + 0.08),
        mats.warmStone,
      );
    }

    // Outer colonnade pillars + glowing sconces
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const px = Math.cos(a) * (cfg.outerRadius - 0.2);
      const pz = Math.sin(a) * (cfg.outerRadius - 0.2);
      addCyl(root, 0.26, 0.30, H, 12, px, floorY + H * 0.5, pz, mats.limestone, true);
      if (i % 2 === 0) {
        const sc = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), mats.sconceGlow);
        sc.position.set(Math.cos(a) * (cfg.outerRadius - 0.55), floorY + 2.2, Math.sin(a) * (cfg.outerRadius - 0.55));
        root.add(sc);
      }
    }

    // Readable LEVEL badge facing inward on East, South, and West arches
    const badgeTex = makeLevelBadgeTexture(st, storyColors[colorIdx]);
    const badgeMat = new THREE.MeshStandardMaterial({ map: badgeTex, roughness: 0.45, metalness: 0.05 });
    extraTextures.push(badgeTex);
    extraMaterials.push(badgeMat);
    for (const ang of [0, Math.PI * 0.5, -Math.PI * 0.5]) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.85), badgeMat);
      const rSign = cfg.outerRadius - 0.65;
      sign.position.set(Math.sin(ang) * rSign, floorY + 2.35, Math.cos(ang) * rSign);
      sign.rotation.y = ang + Math.PI;
      root.add(sign);
    }
  }

  return { root, extraTextures, extraMaterials };
}

/**
 * Build the real 3D 12-Pillar Open-Horizon Golden Rotunda for the Wheeler Bag of Gold!
 * Uses exact 1:1 proper radial coordinates (`r = ell in [0, co.lTotal]`):
 *   - Center (`r = 0`): Compass Rose medallion & hovering gilded celestial astrolabe
 *   - Belly (`r = co.ell1 ~ 5.5 m`): 12 fluted cream-marble & gold columns carrying
 *     a gilded entablature, warm sconces, and soaring vaulted dome + sunlit sky oculus
 *   - Ambulatory (`co.ell1 .. co.lTotal`): 100% open sunlit colonnade with radiating
 *     golden floor paths leading out to a gilded Exit Threshold Ring at `r = co.lTotal`
 *   - Exterior Horizon (`r = co.lTotal + 0.35 m`): 360° open BackSide sky-portal shell
 *     (`name = 'bag-exit-sky'`) showing the real sunlit exterior park in every direction
 *     so visitors always see their way out and step smoothly back into flat R^3!
 */
export function buildBagInteriorScene(
  co: BagProfileCoeffs,
  mats: SurgeryMaterials,
): THREE.Scene {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xc8dcf0);

  const hemi = new THREE.HemisphereLight(0xf6f0e4, 0x8e7960, 1.35);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1d6, 1.45);
  sun.position.set(14, 24, 16);
  scene.add(sun);
  const oculusLight = new THREE.PointLight(0xffe9be, 26, 28, 1.2);
  oculusLight.position.set(0, 6.4, 0);
  scene.add(oculusLight);

  const floorY = -1.56;
  const colR = Math.max(4.2, co.ell1);
  const exitR = Math.max(colR + 2.8, co.lTotal);
  const colH = Math.max(5.2, colR * 1.02);

  // Grand sunlit circular marble floor extending smoothly all the way to the Exit Threshold Ring!
  const floor = new THREE.Mesh(new THREE.CircleGeometry(exitR + 0.12, 64), mats.pavingSheet0);
  floor.rotation.x = -Math.PI * 0.5;
  floor.position.y = floorY;
  scene.add(floor);

  const compass = new THREE.Mesh(new THREE.CircleGeometry(2.15, 40), mats.compassRose);
  compass.rotation.x = -Math.PI * 0.5;
  compass.position.y = floorY + 0.015;
  scene.add(compass);

  // Concentric golden marble rings: inner plaza, colonnade ring, and glowing Exit Threshold Ring!
  for (const [rRing, halfW, ringMat] of [
    [colR * 0.56, 0.12, mats.gildedGold],
    [colR, 0.16, mats.gildedGold],
    [exitR - 0.16, 0.18, mats.sconceGlow],
  ] as const) {
    const inlay = new THREE.Mesh(new THREE.RingGeometry(rRing - halfW, rRing + halfW, 64), ringMat);
    inlay.rotation.x = -Math.PI * 0.5;
    inlay.position.y = floorY + 0.018;
    scene.add(inlay);
  }

  // 8 radiating golden walkway carpets guiding visitors straight between center & the open exit arches!
  const spokeLen = exitR - 2.4;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const spoke = new THREE.Mesh(new THREE.PlaneGeometry(0.46, spokeLen), mats.terracotta);
    spoke.rotation.x = -Math.PI * 0.5;
    spoke.rotation.z = -a;
    spoke.position.set(Math.sin(a) * (2.25 + spokeLen * 0.5), floorY + 0.012, Math.cos(a) * (2.25 + spokeLen * 0.5));
    scene.add(spoke);
  }

  // 12 tall fluted cream-marble & gold columns offset by HALF A BAY (15 deg)
  // so straight North/South/East/West sightlines open cleanly through grand colonnade bays!
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) / 12) * Math.PI * 2;
    const cx = Math.cos(a) * colR;
    const cz = Math.sin(a) * colR;
    addCyl(scene, 0.44, 0.50, 0.42, 16, cx, floorY + 0.21, cz, mats.warmStone);
    addCyl(scene, 0.28, 0.32, colH, 16, cx, floorY + 0.42 + colH * 0.5, cz, mats.creamMarble);
    addCyl(scene, 0.44, 0.32, 0.34, 16, cx, floorY + 0.42 + colH + 0.17, cz, mats.gildedGold);

    // Warm glowing amber sconce torch on each column
    const sconce = new THREE.Mesh(new THREE.SphereGeometry(0.20, 12, 10), mats.sconceGlow);
    sconce.position.set(Math.cos(a) * (colR - 0.52), 0.72, Math.sin(a) * (colR - 0.52));
    scene.add(sconce);

    // Slender outer bronze exit-archway pillars at r = exitR - 0.14 framing the 360° sunlit park view!
    const ex = Math.cos(a) * (exitR - 0.14);
    const ez = Math.sin(a) * (exitR - 0.14);
    addCyl(scene, 0.11, 0.14, 3.3, 10, ex, floorY + 1.65, ez, mats.bronze);
    addCyl(scene, 0.18, 0.14, 0.14, 10, ex, floorY + 3.35, ez, mats.gildedGold);
  }

  // Slender gilded outer threshold crown ring connecting the 12 exit archway posts
  const exitCrown = new THREE.Mesh(new THREE.TorusGeometry(exitR - 0.14, 0.08, 10, 64), mats.gildedGold);
  exitCrown.rotation.x = Math.PI * 0.5;
  exitCrown.position.y = floorY + 3.42;
  scene.add(exitCrown);

  // Circular entablature ring + vaulted rotunda dome with bright sunlit oculus directly above the colonnade!
  const corniceY = floorY + 0.42 + colH + 0.34;
  const entab = new THREE.Mesh(new THREE.TorusGeometry(colR, 0.36, 12, 56), mats.gildedGold);
  entab.rotation.x = Math.PI * 0.5;
  entab.position.y = corniceY;
  scene.add(entab);

  // Vaulted dome hemisphere (DoubleSide so visible cleanly both from inside the hall AND when approaching from outside!)
  const domeMat = new THREE.MeshStandardMaterial({
    color: 0xe6d6b8,
    roughness: 0.62,
    metalness: 0.10,
    side: THREE.DoubleSide,
  });
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(colR + 0.2, 36, 16, 0, Math.PI * 2, 0.36, Math.PI * 0.5 - 0.36),
    domeMat,
  );
  dome.position.y = corniceY;
  scene.add(dome);

  // Bright azure sunlit oculus ring at the apex of the dome
  const oculusRim = new THREE.Mesh(
    new THREE.TorusGeometry((colR + 0.2) * Math.sin(0.36), 0.16, 10, 40),
    mats.gildedGold,
  );
  oculusRim.rotation.x = Math.PI * 0.5;
  oculusRim.position.y = corniceY + (colR + 0.2) * Math.cos(0.36);
  scene.add(oculusRim);

  // Center suspended gilded celestial astrolabe floating majestically above ell = 0
  const astro = new THREE.Group();
  astro.position.set(0, 2.35, 0);
  const ar1 = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.06, 12, 36), mats.gildedGold);
  ar1.rotation.set(0.5, 0.2, 0.3);
  astro.add(ar1);
  const ar2 = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.05, 12, 32), mats.bronze);
  ar2.rotation.set(-0.7, 0.9, 0.4);
  astro.add(ar2);
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 14), mats.sconceGlow);
  astro.add(core);
  scene.add(astro);

  // 360° Open Exterior Park Horizon Sphere (`BackSide` -> invisible from outside looking in,
  // crystal-clear live exterior park from anywhere inside looking out!)
  const exitSkyMat = new THREE.MeshBasicMaterial({ color: 0xbad4ee, side: THREE.BackSide });
  const exitSky = new THREE.Mesh(new THREE.SphereGeometry(exitR + 0.35, 48, 32), exitSkyMat);
  exitSky.name = 'bag-exit-sky';
  scene.add(exitSky);

  return scene;
}

/** Generous visual half-length of the 3D "Space Between" curved throat gallery (7.2 m total walk-through!). */
export const THROAT_VISUAL_HALF_LEN = 3.6;

export function throatVisualHalfLen(co: ThroatProfileCoeffs): number {
  return Math.max(THROAT_VISUAL_HALF_LEN, co.halfLength * 1.4);
}

/** Build a smooth curved ribbon strip hugging the inner throat profile with quintic-eased helical twist. */
function makeHelicalRibbonGeo(
  co: ThroatProfileCoeffs,
  Lvis: number,
  baseAngle: number,
  twistRad: number,
  halfWidthRad: number,
  segsZ = 48,
  segsW = 6,
): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let iz = 0; iz <= segsZ; iz++) {
    const u = iz / segsZ; // 0 at entry (+Lvis) -> 1 at exit (-Lvis)
    const z = Lvis * (1 - 2 * u);
    const ell = -co.halfLength * (1 - 2 * u);
    const r = Math.max(0.50, evalThroatRadius(co, ell).r) - 0.025;
    // Quintic smootherstep: zero twist velocity & zero acceleration at both mouths!
    const w = u * u * u * (u * (u * 6 - 15) + 10);
    const centerAng = baseAngle + twistRad * w;
    for (let iw = 0; iw <= segsW; iw++) {
      const v = iw / segsW;
      const ang = centerAng + (v * 2 - 1) * halfWidthRad;
      pos.push(Math.cos(ang) * r, Math.sin(ang) * r, z);
      uv.push(v, u * 4.0);
    }
  }
  const stride = segsW + 1;
  for (let iz = 0; iz < segsZ; iz++) {
    for (let iw = 0; iw < segsW; iw++) {
      const a = iz * stride + iw;
      const b = (iz + 1) * stride + iw;
      const c = (iz + 1) * stride + iw + 1;
      const d = iz * stride + iw + 1;
      idx.push(a, b, c, a, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Build an open-front hollow circular sleeve geometry for anti-clip live exit/entry throat portals. */
function makeThroatDiskSleeveGeo(r: number, segs = 48): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    pos.push(0, 0, -1, r * c0, r * s0, -1, r * c1, r * s1, -1);
    uv.push(0.5, 0.5, 0.5 + 0.5 * c0, 0.5 + 0.5 * s0, 0.5 + 0.5 * c1, 0.5 + 0.5 * s1);
    pos.push(
      r * c0, r * s0, 0,
      r * c0, r * s0, -1,
      r * c1, r * s1, -1,
      r * c0, r * s0, 0,
      r * c1, r * s1, -1,
      r * c1, r * s1, 0,
    );
    uv.push(0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Build the spacious, luminous 3D "Space Between" curved peristyle gallery for walking through
 * an RP^3 Antipodal Sphere or Mirror Wormhole (`z in [-Lvis, +Lvis]`, 7.2 m proper walk-through!).
 */
export function buildThroatInteriorScene(
  co: ThroatProfileCoeffs,
  isRP3: boolean,
  pavilionWalls: boolean,
  mats: SurgeryMaterials,
): {
  scene: THREE.Scene;
  farPortalMat: THREE.MeshBasicMaterial;
  nearPortalMat: THREE.MeshBasicMaterial;
  nakedSkyMat: THREE.MeshBasicMaterial | null;
  rp3Ribbons: THREE.Group | null;
  extraMaterials: THREE.Material[];
  visualHalfLen: number;
} {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(isRP3 ? 0x2a243c : 0x223040);
  const extraMaterials: THREE.Material[] = [];

  const hemi = new THREE.HemisphereLight(0xf6efe4, 0x5c5045, 0.90);
  scene.add(hemi);
  const Lvis = throatVisualHalfLen(co);
  for (const lz of [-Lvis * 0.62, 0, Lvis * 0.62]) {
    const pt = new THREE.PointLight(isRP3 ? 0xf2e8ff : 0xfff2dc, 3.2, 12, 1.35);
    pt.position.set(0, 0.25, lz);
    scene.add(pt);
  }

  const capR = Math.max(0.52, co.rOut * 1.01);
  const farPortalMat = new THREE.MeshBasicMaterial({
    color: isRP3 ? 0xd8c6ff : 0xdbeeff,
    side: THREE.DoubleSide,
  });
  const nearPortalMat = new THREE.MeshBasicMaterial({
    color: 0xf4ead8,
    side: THREE.DoubleSide,
  });

  // In Stone-Room mode (pavilionWalls = true), enclose the throat in solid limestone masonry.
  // In default open-air mode, leave the perimeter WIDE OPEN to a live panoramic ambient sky sphere
  // showing the real exterior courtyard / Cloister Hall 360° all around you!
  let nakedSkyMat: THREE.MeshBasicMaterial | null = null;
  if (pavilionWalls) {
    const samples = 52;
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= samples; i++) {
      const u = i / samples; // 0 at exit (-Lvis) -> 1 at entry (+Lvis)
      const ell = -co.halfLength + 2 * co.halfLength * u;
      const r = Math.max(0.52, evalThroatRadius(co, ell).r);
      const z = -Lvis + 2 * Lvis * u;
      pts.push(new THREE.Vector2(r, z));
    }
    const tunnelGeo = new THREE.LatheGeometry(pts, 44);
    const wallMat = new THREE.MeshStandardMaterial({
      map: mats.limestone.map,
      color: isRP3 ? 0xb5a4c8 : 0xd8c8ae,
      roughness: 0.72,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    extraMaterials.push(wallMat);
    const tunnel = new THREE.Mesh(tunnelGeo, wallMat);
    tunnel.rotation.x = Math.PI * 0.5;
    scene.add(tunnel);
  } else {
    nakedSkyMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.BackSide });
    const skyShell = new THREE.Mesh(new THREE.SphereGeometry(28, 32, 20), nakedSkyMat);
    skyShell.name = 'throat-ambient-sky';
    scene.add(skyShell);
  }

  // Slender open-work curved meridian ribs showing exact throat constriction & flare (golden ring at waist z = 0!)
  const ribCount = pavilionWalls ? 13 : 7;
  for (let i = 0; i < ribCount; i++) {
    const frac = -0.92 + (1.84 * i) / (ribCount - 1);
    const ell = frac * co.halfLength;
    const z = -frac * Lvis;
    const r = Math.max(0.50, evalThroatRadius(co, ell).r) - 0.015;
    const isWaist = Math.abs(frac) < 0.04;
    const rib = new THREE.Mesh(
      new THREE.TorusGeometry(r, isWaist ? 0.044 : 0.020, 10, 44),
      isWaist ? mats.gildedGold : (isRP3 ? mats.amethystTrim : mats.bronze),
    );
    rib.position.z = z;
    scene.add(rib);

    if (i % 2 === 1) {
      for (const s of [-1, 1]) {
        const sc = new THREE.Mesh(new THREE.SphereGeometry(0.056, 8, 8), mats.sconceGlow);
        sc.position.set(s * (r - 0.045), 0.0, z);
        scene.add(sc);
      }
    }
  }

  let rp3Ribbons: THREE.Group | null = null;
  if (isRP3) {
    // Open-work 180° helical floor-to-ceiling & ceiling-to-floor walkway ribbons (narrow enough to leave 80%+ ambient view open!)
    rp3Ribbons = new THREE.Group();
    rp3Ribbons.name = 'rp3-helical-ribbons';

    const terraGeo = makeHelicalRibbonGeo(co, Lvis, -Math.PI * 0.5, Math.PI, 0.28);
    const terraMat = new THREE.MeshStandardMaterial({
      color: 0xbf4c28,
      emissive: 0x3b1206,
      emissiveIntensity: 0.22,
      roughness: 0.55,
      metalness: 0.06,
      side: THREE.DoubleSide,
    });
    const jadeGeo = makeHelicalRibbonGeo(co, Lvis, Math.PI * 0.5, Math.PI, 0.28);
    const jadeMat = new THREE.MeshStandardMaterial({
      color: 0x147a52,
      emissive: 0x05281a,
      emissiveIntensity: 0.22,
      roughness: 0.52,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    extraMaterials.push(terraMat, jadeMat);
    rp3Ribbons.add(new THREE.Mesh(terraGeo, terraMat), new THREE.Mesh(jadeGeo, jadeMat));

    // 4 gleaming gilded helical edge rails emphasizing the gentle 180° spiral twist
    for (const [baseAng, offset] of [
      [-Math.PI * 0.5, -0.27],
      [-Math.PI * 0.5, 0.27],
      [Math.PI * 0.5, -0.27],
      [Math.PI * 0.5, 0.27],
    ]) {
      const railPts: THREE.Vector3[] = [];
      for (let i = 0; i <= 36; i++) {
        const u = i / 36;
        const z = Lvis * (1 - 2 * u);
        const ell = -co.halfLength * (1 - 2 * u);
        const r = Math.max(0.49, evalThroatRadius(co, ell).r) - 0.032;
        const w = u * u * u * (u * (u * 6 - 15) + 10);
        const ang = baseAng + Math.PI * w + offset;
        railPts.push(new THREE.Vector3(Math.cos(ang) * r, Math.sin(ang) * r, z));
      }
      const railGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts), 36, 0.020, 6, false);
      rp3Ribbons.add(new THREE.Mesh(railGeo, mats.gildedGold));
    }
    scene.add(rp3Ribbons);
  } else {
    // Mirror Wormhole: slender travertine walkway ribbon along bottom + cyan LEFT & magenta RIGHT chiral rails!
    const floorGeo = makeHelicalRibbonGeo(co, Lvis, -Math.PI * 0.5, 0, 0.34);
    const floorMat = new THREE.MeshStandardMaterial({
      map: mats.pavingSheet0.map,
      color: 0xe6dac4,
      roughness: 0.65,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });
    const leftRailMat = new THREE.MeshStandardMaterial({
      color: 0x2fd4f4,
      emissive: 0x0b4c5e,
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.15,
    });
    const rightRailMat = new THREE.MeshStandardMaterial({
      color: 0xec4894,
      emissive: 0x5c1038,
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.15,
    });
    extraMaterials.push(floorMat, leftRailMat, rightRailMat);
    scene.add(new THREE.Mesh(floorGeo, floorMat));

    for (const [ang, rMat] of [
      [-Math.PI * 0.5 - 0.52, leftRailMat],
      [-Math.PI * 0.5 + 0.52, rightRailMat],
    ] as const) {
      const ptsRail: THREE.Vector3[] = [];
      for (let i = 0; i <= 32; i++) {
        const u = i / 32;
        const z = Lvis * (1 - 2 * u);
        const ell = -co.halfLength * (1 - 2 * u);
        const r = Math.max(0.49, evalThroatRadius(co, ell).r) - 0.035;
        ptsRail.push(new THREE.Vector3(Math.cos(ang) * r, Math.sin(ang) * r, z));
      }
      scene.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ptsRail), 32, 0.028, 8, false), rMat));
    }
  }

  // Anti-clip open-front live exit portal disk at z = -Lvis & live entry portal disk at z = +Lvis
  const farCap = new THREE.Mesh(makeThroatDiskSleeveGeo(capR, 48), farPortalMat);
  farCap.position.z = -Lvis;
  farCap.scale.set(1, 1, 0.04); // projects away toward -z so mainCam approaching -Lvis never clips!
  farCap.name = 'throat-far-cap';
  scene.add(farCap);

  const nearCap = new THREE.Mesh(makeThroatDiskSleeveGeo(capR, 48), nearPortalMat);
  nearCap.position.z = Lvis;
  nearCap.scale.set(1, 1, -0.04); // projects away toward +z behind the walker!
  nearCap.name = 'throat-near-cap';
  scene.add(nearCap);

  return { scene, farPortalMat, nearPortalMat, nakedSkyMat, rp3Ribbons, extraMaterials, visualHalfLen: Lvis };
}

/**
 * Build the enclosed Twin-Deck Classical Cloister Hall for standalone RP^3 Antipodal Sphere!
 * Floor sits at y = 0.0 and a matching walkable emerald-marble ceiling deck sits at y = 3.12 m
 * (exact midplane at EYE_HEIGHT = 1.56 m), with open sunlit clerestory side colonnades.
 * Walking through the floating antipodal sphere flips you 180° onto the solid upper marble deck —
 * completely eliminating "infinite sky beneath your feet" vertigo!
 */
export function buildRP3TwinDeckWorld(
  center: [number, number, number],
  radius: number,
  mats: SurgeryMaterials,
): THREE.Group {
  const root = new THREE.Group();
  const H = 16.5;
  const ceilY = 3.12; // exact 2 * EYE_HEIGHT!

  // Even interior cloister illumination so both lower and upper decks read brightly and warmly
  for (const [lx, lz] of [[0, 7.5], [0, -7.5], [7.5, 0], [-7.5, 0]]) {
    const pt = new THREE.PointLight(0xfff2dc, 18, 22, 1.3);
    pt.position.set(lx, 1.56, lz);
    root.add(pt);
  }

  // ── Lower Deck (y = 0, Warm Tuscan Travertine + Crimson Runner) ──
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(H * 2, H * 2), mats.pavingSheet0);
  floor.rotation.x = -Math.PI * 0.5;
  floor.receiveShadow = true;
  root.add(floor);

  const lowRun = new THREE.Mesh(new THREE.PlaneGeometry(3.0, H * 2 - 2.4), mats.terracotta);
  lowRun.rotation.x = -Math.PI * 0.5;
  lowRun.position.set(0, 0.012, 0);
  root.add(lowRun);

  const lowCompass = new THREE.Mesh(new THREE.CircleGeometry(2.0, 36), mats.compassRose);
  lowCompass.rotation.x = -Math.PI * 0.5;
  lowCompass.position.set(0, 0.018, 7.4);
  root.add(lowCompass);

  // ── Upper Deck (y = 3.12 m, Emerald-Jade & Gold Marble Walkway facing downward!) ──
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(H * 2, H * 2), mats.pavingSheet1);
  ceil.rotation.x = Math.PI * 0.5;
  ceil.position.y = ceilY;
  root.add(ceil);

  // Solid outer roof cap above ceiling so daylight comes strictly through side clerestory colonnades
  const roof = new THREE.Mesh(new THREE.PlaneGeometry(H * 2 + 1, H * 2 + 1), mats.warmStone);
  roof.rotation.x = -Math.PI * 0.5;
  roof.position.y = ceilY + 0.16;
  root.add(roof);

  const upRun = new THREE.Mesh(new THREE.PlaneGeometry(3.0, H * 2 - 2.4), mats.jadeStone);
  upRun.rotation.x = Math.PI * 0.5;
  upRun.position.set(0, ceilY - 0.012, 0);
  root.add(upRun);

  const upCompass = new THREE.Mesh(new THREE.CircleGeometry(2.0, 36), mats.compassRose);
  upCompass.rotation.x = Math.PI * 0.5;
  upCompass.position.set(0, ceilY - 0.018, -7.4);
  root.add(upCompass);

  // Symmetric amethyst-inlaid rings directly beneath (y = 0) and above (y = 3.12) the RP^3 sphere!
  addSphereRingPedestal(root, center[0], center[2], radius, mats.amethystTrim, mats);
  const topRing = new THREE.Mesh(new THREE.TorusGeometry(radius + 0.12, 0.048, 10, 48), mats.amethystTrim);
  topRing.rotation.x = Math.PI * 0.5;
  topRing.position.set(center[0], ceilY - 0.05, center[2]);
  root.add(topRing);

  // Open Perimeter Clerestory Colonnade (waist-high stone balustrades on BOTH decks + tall marble columns,
  // leaving bright open daylight strips along all four sides so the hall feels airy and grounded!)
  for (const s of [-1, 1]) {
    // Low perimeter curb on floor & matching inverted curb on ceiling
    addBox(root, H * 2, 0.42, 0.36, 0, 0.21, s * (H - 0.18), mats.warmStone);
    addBox(root, H * 2, 0.42, 0.36, 0, ceilY - 0.21, s * (H - 0.18), mats.darkSlate);
    addBox(root, 0.36, 0.42, H * 2, s * (H - 0.18), 0.21, 0, mats.warmStone);
    addBox(root, 0.36, 0.42, H * 2, s * (H - 0.18), ceilY - 0.21, 0, mats.darkSlate);
  }
  for (let p = -14; p <= 14; p += 5.6) {
    for (const s of [-1, 1]) {
      addCyl(root, 0.24, 0.24, ceilY, 12, p, ceilY * 0.5, s * (H - 0.3), mats.creamMarble, true);
      addCyl(root, 0.24, 0.24, ceilY, 12, s * (H - 0.3), ceilY * 0.5, p, mats.creamMarble, true);
    }
  }

  // Interior symmetrical colonnade bays (4 pairs of fluted columns flanking the central hall)
  for (const x of [-6.4, 6.4]) {
    for (const z of [-10.0, -3.6, 3.6, 10.0]) {
      addCyl(root, 0.32, 0.32, ceilY, 16, x, ceilY * 0.5, z, mats.creamMarble, true);
      addCyl(root, 0.44, 0.44, 0.22, 16, x, 0.11, z, mats.warmStone);
      addCyl(root, 0.44, 0.44, 0.22, 16, x, ceilY - 0.11, z, mats.jadeStone);
      const sc = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), mats.sconceGlow);
      sc.position.set(x > 0 ? x - 0.42 : x + 0.42, ceilY * 0.5, z);
      root.add(sc);
    }
  }

  // Upright HELLO sign at North (readable upright!) AND Inverted HELLO sign beside it (readable upside down!)
  const addDeckSign = (x: number, z: number, rotY: number, inverted: boolean, mat: THREE.Material) => {
    const g = new THREE.Group();
    g.position.set(x, inverted ? ceilY - 1.12 : 1.12, z);
    g.rotation.y = rotY;
    if (inverted) g.rotation.z = Math.PI;
    addBox(g, 2.75, 1.38, 0.12, 0, 0, 0, mats.bronze);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(2.62, 1.28), mat);
    f.position.z = 0.07;
    g.add(f);
    const b = new THREE.Mesh(new THREE.PlaneGeometry(2.62, 1.28), mat);
    b.rotation.y = Math.PI;
    b.position.z = -0.07;
    g.add(b);
    root.add(g);
  };
  addDeckSign(-2.4, -13.6, 0, false, mats.helloSign);
  addDeckSign(2.4, -13.6, 0, true, mats.helloSign);
  addDeckSign(2.4, 13.6, Math.PI, false, mats.helloSign);
  addDeckSign(-2.4, 13.6, Math.PI, true, mats.helloSign);

  // Side asymmetric banners: WEST clock & banner (upright) on West, EAST jade banner (inverted) on East
  addDeckSign(-12.2, -1.5, Math.PI * 0.5, false, mats.clockDial);
  addDeckSign(12.2, 1.5, -Math.PI * 0.5, true, mats.eastBanner);

  // Exterior ambient botanical garden visible right outside the open clerestory colonnades!
  const outerLawn = new THREE.Mesh(new THREE.PlaneGeometry(72, 72), mats.pavingSheet0);
  outerLawn.rotation.x = -Math.PI * 0.5;
  outerLawn.position.y = -0.14;
  root.add(outerLawn);
  for (const [tx, tz] of [
    [-21, -13], [-21, -3], [-21, 7], [-21, 16],
    [21, -14], [21, -4], [21, 6], [21, 15],
    [-10, -21], [10, -21], [-10, 21], [10, 21],
  ]) {
    addCedarTree(root, tx, tz, 1.15, mats, false);
  }

  return root;
}

export interface ChiralAvatarHandle {
  group: THREE.Group;
  extraMaterials: THREE.Material[];
  setChiralFlip: (flipped: boolean) => void;
}

/**
 * Crafted chiral third-person brass explorer avatar (matching Solid Worlds!):
 *   - Origin (0, 0, 0) sits at EYE_HEIGHT (1.56 m above feet at y = -1.56)
 *   - Faces local -Z with an ivory directional pointer nose
 *   - Unmistakable chiral shoulders: CYAN LEFT (-X) and MAGENTA RIGHT (+X)
 *   - Ground contact shadow ring right beneath the feet at y = -1.545
 */
export function buildChiralAvatar(mats: SurgeryMaterials): ChiralAvatarHandle {
  const group = new THREE.Group();
  const extraMaterials: THREE.Material[] = [];

  const walnutMat = new THREE.MeshStandardMaterial({ color: 0x5c361c, roughness: 0.55, metalness: 0.08 });
  const ivoryMat = new THREE.MeshStandardMaterial({ color: 0xf6edd8, roughness: 0.22, metalness: 0.06 });
  const leftCyanMat = new THREE.MeshStandardMaterial({
    color: 0x2fd4f4,
    emissive: 0x0b4c5e,
    emissiveIntensity: 0.35,
    roughness: 0.24,
    metalness: 0.12,
  });
  const rightMagentaMat = new THREE.MeshStandardMaterial({
    color: 0xec4894,
    emissive: 0x5c1038,
    emissiveIntensity: 0.35,
    roughness: 0.24,
    metalness: 0.12,
  });
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x1a1510,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  extraMaterials.push(walnutMat, ivoryMat, leftCyanMat, rightMagentaMat, shadowMat);

  // Turned brass pawn body (feet at y = -1.56 up into neck at y = -0.52, zero gap into head!)
  const bodyPts = [
    new THREE.Vector2(0.002, -1.555),
    new THREE.Vector2(0.24, -1.555),
    new THREE.Vector2(0.22, -1.47),
    new THREE.Vector2(0.16, -1.24),
    new THREE.Vector2(0.145, -0.82),
    new THREE.Vector2(0.09, -0.60),
    new THREE.Vector2(0.08, -0.48),
  ];
  const body = new THREE.Mesh(new THREE.LatheGeometry(bodyPts, 24), mats.gildedGold);
  body.castShadow = true;
  group.add(body);

  // Raised walnut collar ring proud of the brass torso
  const collarPts = [
    new THREE.Vector2(0.145, -0.82),
    new THREE.Vector2(0.195, -0.76),
    new THREE.Vector2(0.185, -0.69),
    new THREE.Vector2(0.105, -0.63),
  ];
  const collar = new THREE.Mesh(new THREE.LatheGeometry(collarPts, 24), walnutMat);
  group.add(collar);

  // Brass head seated directly onto the neck (center y = -0.44, top at y = -0.27 -> graceful 1.29 m explorer!)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.175, 20, 16), mats.gildedGold);
  head.position.set(0, -0.44, 0);
  head.castShadow = true;
  group.add(head);

  // Ivory forward nose pointer (-Z)
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.24, 14), ivoryMat);
  nose.rotation.x = -Math.PI * 0.5;
  nose.position.set(0, -0.44, -0.22);
  group.add(nose);

  // Unmistakable chiral shoulder orbs: CYAN LEFT (-X) and MAGENTA RIGHT (+X)
  const leftOrb = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 12), leftCyanMat);
  leftOrb.position.set(-0.27, -0.84, 0);
  group.add(leftOrb);

  const rightOrb = new THREE.Mesh(new THREE.SphereGeometry(0.105, 16, 12), rightMagentaMat);
  rightOrb.position.set(0.27, -0.84, 0);
  group.add(rightOrb);

  // Asymmetric left-hand cyan baton + right-hand magenta ring (extra unmistakable chirality!)
  const baton = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.28, 10), leftCyanMat);
  baton.rotation.z = 0.45;
  baton.position.set(-0.36, -1.03, -0.06);
  group.add(baton);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.022, 8, 20), rightMagentaMat);
  ring.position.set(0.36, -1.03, -0.06);
  group.add(ring);

  // Ground contact shadow right under the feet
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.32, 24), shadowMat);
  shadow.rotation.x = -Math.PI * 0.5;
  shadow.position.set(0, -1.548, 0);
  group.add(shadow);

  let isFlipped = false;
  const setChiralFlip = (flipped: boolean) => {
    if (flipped === isFlipped) return;
    isFlipped = flipped;
    const s = flipped ? -1 : 1;
    leftOrb.position.x = -0.27 * s;
    rightOrb.position.x = 0.27 * s;
    baton.position.x = -0.36 * s;
    baton.rotation.z = 0.45 * s;
    ring.position.x = 0.36 * s;
  };

  return { group, extraMaterials, setChiralFlip };
}
