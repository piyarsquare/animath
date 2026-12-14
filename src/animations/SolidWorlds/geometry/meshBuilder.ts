import * as THREE from 'three';

/**
 * Procedural geometry merger + per-vertex craft attribute builder.
 *
 * Adapted from the menorah-generator's mesh builder (`grid`, `lathe`, `tube`)
 * for Three.js `InstancedMesh` rendering across a covering space:
 *  - Every vertex sits in fundamental-cube coordinates (`position`, `normal`),
 *    so one merged `BufferGeometry` draws an entire room's furniture in a
 *    single instanced draw call across all `N` deck-translates.
 *  - `aCol` (vec3): linear-ish RGB albedo tint per vertex.
 *  - `aTan` (vec4): `xyz` = surface grain / brushing tangent following the shape
 *    (along planks, up turned stems, curving around arches), `w` = 1 for turned
 *    lathe parts (circumferential metal polishing), 0 otherwise.
 *  - `aMat` (vec4):
 *      x = surface id (0 metal, 1 wood, 2 glaze, 3 clay/stone/plaster, 4 wax, 5 glass, 6 emissive)
 *      y = metalness (0..1)
 *      z = gloss (0..1)
 *      w = surface sub-mode / aux (e.g. 1 floor/ceiling, 2 ashlar stone, 3 wall plaster, 4 linen, 5 embers)
 */

export const SURF_METAL = 0;
export const SURF_WOOD = 1;
export const SURF_GLAZE = 2;
export const SURF_STONE = 3;
export const SURF_WAX = 4;
export const SURF_GLASS = 5;
export const SURF_EMISSIVE = 6;

export const AUX_NONE = 0;
export const AUX_FLOOR_CEIL = 1;
export const AUX_ASHLAR = 2;
export const AUX_WALL_PLASTER = 3;
export const AUX_LINEN = 4;
export const AUX_EMBERS = 5;
export const AUX_LEAF = 6;

export interface CraftSpec {
  color: number | [number, number, number];
  surf: number;
  metal: number;
  gloss: number;
  aux?: number;
}

export class CraftMeshBuilder {
  private pos: number[] = [];
  private nrm: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private tan: number[] = [];
  private mat: number[] = [];
  private idx: number[] = [];

  private rgb(c: number | [number, number, number]): [number, number, number] {
    if (Array.isArray(c)) return c;
    const tc = new THREE.Color(c);
    // Keep sRGB-authored hex converted cleanly to linear working space for PBR shading.
    tc.convertSRGBToLinear();
    return [tc.r, tc.g, tc.b];
  }

  get empty(): boolean {
    return this.idx.length === 0;
  }

  /** Append any Three.js BufferGeometry transformed by `matrix`, assigning uniform
   *  craft attributes and a local grain tangent (transformed by `matrix`). */
  addGeometry(
    geo: THREE.BufferGeometry,
    spec: CraftSpec,
    matrix?: THREE.Matrix4,
    localTangent: [number, number, number] = [0, 1, 0],
    turned = 0,
    customTangentFn?: (pLocal: THREE.Vector3, nLocal: THREE.Vector3) => [number, number, number],
  ): void {
    const posAttr = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!posAttr) return;
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    const nrmAttr = geo.getAttribute('normal') as THREE.BufferAttribute;
    const uvAttr = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;

    const base = this.pos.length / 3;
    const [r, g, b] = this.rgb(spec.color);
    const aux = spec.aux ?? 0;

    const nMat = matrix ? new THREE.Matrix3().getNormalMatrix(matrix) : null;
    const linMat = matrix ? new THREE.Matrix3().setFromMatrix4(matrix) : null;
    const vP = new THREE.Vector3();
    const vPLocal = new THREE.Vector3();
    const vN = new THREE.Vector3();
    const vNLocal = new THREE.Vector3();
    const vT = new THREE.Vector3();

    for (let i = 0; i < posAttr.count; i++) {
      vPLocal.fromBufferAttribute(posAttr, i);
      vNLocal.fromBufferAttribute(nrmAttr, i);
      vP.copy(vPLocal);
      vN.copy(vNLocal);
      const tLoc = customTangentFn ? customTangentFn(vPLocal, vNLocal) : localTangent;
      vT.set(tLoc[0], tLoc[1], tLoc[2]);

      if (matrix) {
        vP.applyMatrix4(matrix);
        vN.applyMatrix3(nMat!).normalize();
        vT.applyMatrix3(linMat!).normalize();
      } else {
        vN.normalize();
        if (vT.lengthSq() > 1e-8) vT.normalize();
      }
      if (vT.lengthSq() < 1e-8) vT.set(0, 1, 0);

      this.pos.push(vP.x, vP.y, vP.z);
      this.nrm.push(vN.x, vN.y, vN.z);
      if (uvAttr) this.uv.push(uvAttr.getX(i), uvAttr.getY(i));
      else this.uv.push(0, 0);
      this.col.push(r, g, b);
      this.tan.push(vT.x, vT.y, vT.z, turned);
      this.mat.push(spec.surf, spec.metal, spec.gloss, aux);
    }

    const index = geo.getIndex();
    if (index) {
      for (let i = 0; i < index.count; i++) this.idx.push(base + index.getX(i));
    } else {
      for (let i = 0; i < posAttr.count; i++) this.idx.push(base + i);
    }
  }

  /** Add an axis-aligned or rotated box with grain running along its longest (or specified) axis. */
  addBox(
    w: number,
    h: number,
    d: number,
    spec: CraftSpec,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0,
    grainAxis?: [number, number, number],
  ): void {
    const geo = new THREE.BoxGeometry(w, h, d);
    const m = new THREE.Matrix4()
      .makeRotationFromEuler(new THREE.Euler(rx, ry, rz))
      .setPosition(x, y, z);
    const t: [number, number, number] =
      grainAxis ?? (w >= h && w >= d ? [1, 0, 0] : d >= h && d >= w ? [0, 0, 1] : [0, 1, 0]);
    this.addGeometry(geo, spec, m, t, 0);
    geo.dispose();
  }

  /** Add a turned lathe surface around local Y (menorah-generator style: tangent runs
   *  up the profile, `turned = 1` so metal polishing marks run circumferentially). */
  addLathe(
    profile: [number, number][],
    cx: number,
    cy: number,
    cz: number,
    spec: CraftSpec,
    seg = 24,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    const pts = profile.map(([rad, y]) => new THREE.Vector2(Math.max(1e-4, rad), y));
    const geo = new THREE.LatheGeometry(pts, Math.max(8, seg));
    const m = new THREE.Matrix4()
      .makeRotationFromEuler(new THREE.Euler(rx, ry, rz))
      .setPosition(cx, cy, cz);
    // For a lathe around Y, local row tangent follows the profile meridian (roughly Y + radial slope)
    this.addGeometry(geo, spec, m, [0, 1, 0], 1, (p, n) => {
      // Meridian tangent = orthogonal to azimuthal vector (-z, 0, x) and normal n
      const az = new THREE.Vector3(-p.z, 0, p.x);
      if (az.lengthSq() < 1e-7) return [0, 1, 0];
      az.normalize();
      const mer = new THREE.Vector3().crossVectors(az, n);
      if (mer.lengthSq() < 1e-7) return [0, 1, 0];
      mer.normalize();
      return [mer.x, mer.y, mer.z];
    });
    geo.dispose();
  }

  /** Add a smooth swept tube along a 3D polyline with grain running strictly along the tube. */
  addTube(
    points: [number, number, number][],
    radius: number | ((t: number) => number),
    spec: CraftSpec,
    radialSeg = 10,
    closed = false,
  ): void {
    const nPts = points.length;
    if (nPts < 2) return;
    const tangents: THREE.Vector3[] = [];
    const normals: THREE.Vector3[] = [];
    const binormals: THREE.Vector3[] = [];

    for (let i = 0; i < nPts; i++) {
      const prev = points[closed ? (i - 1 + nPts) % nPts : Math.max(0, i - 1)];
      const next = points[closed ? (i + 1) % nPts : Math.min(nPts - 1, i + 1)];
      const t = new THREE.Vector3(next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]);
      if (t.lengthSq() < 1e-10) t.set(0, 1, 0);
      else t.normalize();
      tangents.push(t);
      if (i === 0) {
        const ref = Math.abs(t.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
        const b = new THREE.Vector3().crossVectors(t, ref).normalize();
        const n = new THREE.Vector3().crossVectors(b, t).normalize();
        normals.push(n);
        binormals.push(b);
      } else {
        // Parallel-transport frame (no twist jump)
        const prevT = tangents[i - 1];
        const prevN = normals[i - 1].clone();
        const d = prevN.dot(t);
        const den = 1 + prevT.dot(t);
        if (den > 1e-5) {
          prevN.addScaledVector(prevT, -d / den).addScaledVector(t, -d / den);
        } else {
          prevN.addScaledVector(t, -d);
        }
        prevN.normalize();
        const b = new THREE.Vector3().crossVectors(t, prevN).normalize();
        normals.push(prevN);
        binormals.push(b);
      }
    }

    const base = this.pos.length / 3;
    const [rCol, gCol, bCol] = this.rgb(spec.color);
    const aux = spec.aux ?? 0;
    const ringCount = closed ? nPts + 1 : nPts;
    const R = Math.max(6, radialSeg);

    for (let i = 0; i < ringCount; i++) {
      const pi = i % nPts;
      const frac = nPts > 1 ? pi / (nPts - 1) : 0;
      const rad = typeof radius === 'function' ? radius(frac) : radius;
      const p = points[pi];
      const n = normals[pi];
      const b = binormals[pi];
      const t = tangents[pi];

      for (let j = 0; j < R; j++) {
        const ang = (j / R) * Math.PI * 2;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const nx = ca * n.x + sa * b.x;
        const ny = ca * n.y + sa * b.y;
        const nz = ca * n.z + sa * b.z;
        this.pos.push(p[0] + rad * nx, p[1] + rad * ny, p[2] + rad * nz);
        this.nrm.push(nx, ny, nz);
        this.uv.push(j / R, frac);
        this.col.push(rCol, gCol, bCol);
        this.tan.push(t.x, t.y, t.z, 0);
        this.mat.push(spec.surf, spec.metal, spec.gloss, aux);
      }
    }

    for (let i = 0; i < ringCount - 1; i++) {
      for (let j = 0; j < R; j++) {
        const j1 = (j + 1) % R;
        const a = base + i * R + j;
        const b = base + i * R + j1;
        const c = base + (i + 1) * R + j;
        const d = base + (i + 1) * R + j1;
        this.idx.push(a, b, c, b, d, c);
      }
    }
  }

  /** Add a sphere (with circumferential meridian tangent). */
  addSphere(
    rad: number,
    spec: CraftSpec,
    x: number,
    y: number,
    z: number,
    wSeg = 16,
    hSeg = 12,
  ): void {
    const geo = new THREE.SphereGeometry(rad, wSeg, hSeg);
    const m = new THREE.Matrix4().makeTranslation(x, y, z);
    this.addGeometry(geo, spec, m, [0, 1, 0], 1);
    geo.dispose();
  }

  /** Add a cylinder with grain running along its axis. */
  addCylinder(
    rt: number,
    rb: number,
    ht: number,
    spec: CraftSpec,
    x: number,
    y: number,
    z: number,
    seg = 16,
    rx = 0,
    ry = 0,
    rz = 0,
    turned = 1,
  ): void {
    const geo = new THREE.CylinderGeometry(rt, rb, ht, seg);
    const m = new THREE.Matrix4()
      .makeRotationFromEuler(new THREE.Euler(rx, ry, rz))
      .setPosition(x, y, z);
    this.addGeometry(geo, spec, m, [0, 1, 0], turned);
    geo.dispose();
  }

  /** Finalize all accumulated parts into one GPU-ready BufferGeometry. */
  build(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setAttribute('aCol', new THREE.Float32BufferAttribute(this.col, 3));
    geo.setAttribute('aTan', new THREE.Float32BufferAttribute(this.tan, 4));
    geo.setAttribute('aMat', new THREE.Float32BufferAttribute(this.mat, 4));
    geo.setIndex(this.idx);
    geo.computeBoundingSphere();
    return geo;
  }
}

/**
 * Classic immersed Klein bottle geometry normalized to unit height (y in [0, 1]),
 * centered in x/z so its circular base sits flush at y = 0, with smooth normals.
 * Note: u spans [0, pi] (not 2*pi, which would double-cover the surface).
 */
export function buildKleinBottleGeometry(seg = 32): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const P = (u: number, v: number): [number, number, number] => {
    const cu = Math.cos(u), su = Math.sin(u), cv = Math.cos(v), sv = Math.sin(v);
    const x = (-2 / 15) * cu * (3 * cv - 30 * su + 90 * cu ** 4 * su - 60 * cu ** 6 * su + 5 * cu * cv * su);
    const y = (-1 / 15) * su * (
      3 * cv - 3 * cv * cu ** 2 - 48 * cv * cu ** 4 + 48 * cv * cu ** 6
      - 60 * su + 5 * cu * cv * su - 5 * cu ** 3 * cv * su - 80 * cu ** 5 * cv * su + 80 * cu ** 7 * cv * su
    );
    const z = (2 / 15) * (3 + 5 * cu * su) * sv;
    return [x, y, z];
  };
  for (let i = 0; i <= seg; i++) {
    for (let j = 0; j <= seg; j++) {
      const u = (i / seg) * Math.PI;
      const v = (j / seg) * Math.PI * 2;
      const [x, y, z] = P(u, v);
      pos.push(x, y, z);
      uv.push(i / seg, j / seg);
    }
  }
  const row = seg + 1;
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * row + j;
      const b = (i + 1) * row + j;
      const c = (i + 1) * row + j + 1;
      const d = i * row + j + 1;
      idx.push(a, b, d, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const sz = new THREE.Vector3();
  const ctr = new THREE.Vector3();
  bb.getSize(sz);
  bb.getCenter(ctr);
  const inv = 1 / Math.max(sz.x, sz.y, sz.z);
  // Rest circular base flush at y = 0, centered horizontally in x/z
  g.translate(-ctr.x, -bb.min.y, -ctr.z);
  g.scale(inv, inv, inv);
  g.computeVertexNormals();
  return g;
}
