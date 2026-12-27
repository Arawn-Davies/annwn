import * as THREE from "three";

/**
 * What the insides of buildings are made of: boxes and turned pieces in vertex colours, gathered into one mesh for each
 * material, so a room full of things costs a handful of draws. A material is a pattern the surface shader draws
 * (userData.detailKind), with how rough and how metallic it is.
 */
export const MAT = { plain: 0, boards: 20, tiles: 21, carpet: 22, plaster: 23, wood: 24, brick: 25, cloth: 26, metal: 27, glass: 90, glow: 91 } as const;
const SURFACE: Record<number, [roughness: number, metalness: number]> = {
  0: [0.75, 0], 20: [0.6, 0], 21: [0.3, 0], 22: [1, 0], 23: [0.95, 0], 24: [0.38, 0], 25: [0.95, 0], 26: [0.95, 0], 27: [0.35, 0.65], 90: [0.08, 0], 91: [1, 0],
};

/** Upright box; round and upright (`w` across its foot, `d` across its top); round, lying along x, or along z (`w` long, `h` across). */
type Shape = 0 | 1 | 2 | 3;
/** A piece of a thing: x, y (its foot), z, w, h, d, colour, in the thing's own place (z to its front); then its shape, its material (else by its colour) and how many sides, if round. */
export type Part = [x: number, y: number, z: number, w: number, h: number, d: number, hex: number, shape?: Shape, mat?: number, sides?: number];
export type Thing = { w: number; d: number; parts: Part[] };

export const WOOD = 0xa9835a, DARK = 0x5a4632, WHITE = 0xe8e8e4, STEEL = 0x9aa0a6, BLACK = 0x23262a, BLUE = 0x4a6c94, GREEN = 0x5c8a5a, RED = 0x9c3f3a, CREAM = 0xd9cfb8, GREY = 0x6d7278, GLASS = 0xbfd6dc, GOLD = 0xc9a24a;
const BY_COLOUR = new Map<number, number>([[WOOD, MAT.wood], [DARK, MAT.wood], [STEEL, MAT.metal], [GOLD, MAT.metal], [GLASS, MAT.glass]]);

export const box = (x: number, y: number, z: number, w: number, h: number, d: number, hex: number, mat?: number): Part => [x, y, z, w, h, d, hex, 0, mat];
/** Round and upright: `r` at its foot, `top` at its top. */
export const turned = (x: number, y: number, z: number, r: number, h: number, hex: number, mat?: number, top = r, sides = 10): Part => [x, y, z, r * 2, h, top * 2, hex, 1, mat, sides];
/** Round and lying down, `long` along x (or z): y is its underside. */
export const lying = (x: number, y: number, z: number, r: number, long: number, hex: number, mat?: number, along: "x" | "z" = "x", sides = 10): Part => [x, y, z, long, r * 2, r * 2, hex, along === "x" ? 2 : 3, mat, sides];
/** Things on a thing: its parts moved. */
export const on = (parts: Part[], x: number, y: number, z: number): Part[] => parts.map(([a, b, c, ...rest]) => [a + x, b + y, c + z, ...rest] as Part);

/** The same number every time for the j-th thing on shelf k: 0 to 1. */
export const vary = (seed: number, k: number, j: number) => { const h = Math.sin(seed * 12.9 + k * 78.2 + j * 37.7) * 43758.5; return h - Math.floor(h); };
export const pick = <T>(from: readonly T[], seed: number, k: number, j: number): T => from[Math.floor(vary(seed, k, j) * from.length)];

class Batch {
  position: number[] = [];
  normal: number[] = [];
  colour: number[] = [];
  index: number[] = [];
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.position), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(this.normal), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(this.colour), 3));
    g.setIndex(this.index);
    return g;
  }
}

/** Everything in a building, by material. `count`: how much there is of it, in boxes' worth. */
export class Pieces {
  count = 0;
  private batches = new Map<number, Batch>();
  private c = new THREE.Color();
  private batch(mat: number) {
    let b = this.batches.get(mat);
    if (!b) this.batches.set(mat, (b = new Batch()));
    return b;
  }
  /** Centred at (x, y, z), `w` along the unit (ux, uz), `h` up, `d` across. */
  add(x: number, y: number, z: number, ux: number, uz: number, w: number, h: number, d: number, hex: number, mat: number = BY_COLOUR.get(hex) ?? MAT.plain) {
    this.count++;
    this.c.setHex(hex);
    const to = this.batch(mat);
    const axes = [[ux, 0, uz, w / 2], [0, 1, 0, h / 2], [-uz, 0, ux, d / 2]];
    for (let k = 0; k < 3; k++)
      for (const s of [1, -1]) {
        const n = axes[k], p = axes[(k + 1) % 3], q = axes[(k + 2) % 3];
        const base = to.position.length / 3;
        for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          to.position.push(
            x + s * n[0] * n[3] + i * p[0] * p[3] + j * q[0] * q[3],
            y + s * n[1] * n[3] + i * p[1] * p[3] + j * q[1] * q[3],
            z + s * n[2] * n[3] + i * p[2] * p[3] + j * q[2] * q[3],
          );
          to.normal.push(s * n[0], s * n[1], s * n[2]);
          to.colour.push(this.c.r, this.c.g, this.c.b);
        }
        for (const i of s > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) to.index.push(base + i);
      }
  }
  /** Round, from the middle of its foot along the unit `axis`: `r0` across there to `r1` at its far end, both ends closed. */
  round(foot: THREE.Vector3, axis: THREE.Vector3, long: number, r0: number, r1: number, hex: number, mat: number = BY_COLOUR.get(hex) ?? MAT.plain, sides = 10) {
    this.count += sides / 5;
    this.c.setHex(hex);
    const to = this.batch(mat);
    const p = new THREE.Vector3(Math.abs(axis.y) > 0.9 ? 1 : 0, Math.abs(axis.y) > 0.9 ? 0 : 1, 0), q = new THREE.Vector3().crossVectors(axis, p);
    const slope = (r0 - r1) / Math.hypot(long, r0 - r1), flat = Math.sqrt(1 - slope * slope);
    const put = (v: THREE.Vector3, n: THREE.Vector3) => {
      to.position.push(v.x, v.y, v.z);
      to.normal.push(n.x, n.y, n.z);
      to.colour.push(this.c.r, this.c.g, this.c.b);
      return to.position.length / 3 - 1;
    };
    const end = foot.clone().addScaledVector(axis, long), out = new THREE.Vector3(), n = new THREE.Vector3(), v = new THREE.Vector3();
    const side: number[] = [], caps: number[][] = [[], []];
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      out.copy(p).multiplyScalar(Math.cos(a)).addScaledVector(q, Math.sin(a));
      n.copy(out).multiplyScalar(flat).addScaledVector(axis, slope);
      side.push(put(v.copy(foot).addScaledVector(out, r0), n), put(v.copy(end).addScaledVector(out, r1), n));
      if (i === sides) break;
      caps[0].push(put(v.copy(foot).addScaledVector(out, r0), n.copy(axis).negate()));
      caps[1].push(put(v.copy(end).addScaledVector(out, r1), n.copy(axis)));
    }
    // (p, q and the axis the right way round: outward is anticlockwise seen from outside)
    const hand = new THREE.Vector3().crossVectors(p, q).dot(axis) > 0;
    const face = (a: number, b: number, c: number) => (hand ? to.index.push(a, b, c) : to.index.push(a, c, b));
    for (let i = 0; i < sides; i++) {
      const a = side[i * 2], b = side[i * 2 + 1], c = side[i * 2 + 2], d = side[i * 2 + 3];
      face(a, c, d);
      face(a, d, b);
    }
    for (let i = 1; i < sides - 1; i++) {
      if (r1 > 0) face(caps[1][0], caps[1][i], caps[1][i + 1]);
      if (r0 > 0) face(caps[0][0], caps[0][i + 1], caps[0][i]);
    }
  }
  /** A thing at (px, py, pz), its x along (X.x, X.z) and its front to (Z.x, Z.z). */
  thing(thing: Thing, px: number, py: number, pz: number, X: { x: number; z: number }, Z: { x: number; z: number }) {
    for (const [bx, by, bz, w, h, d, hex, shape, mat, sides] of thing.parts) {
      const x = px + X.x * bx + Z.x * bz, z = pz + X.z * bx + Z.z * bz;
      if (!shape) this.add(x, py + by + h / 2, z, X.x, X.z, w, h, d, hex, mat);
      else if (shape === 1) this.round(new THREE.Vector3(x, py + by, z), new THREE.Vector3(0, 1, 0), h, w / 2, d / 2, hex, mat, sides);
      else {
        const a = shape === 2 ? X : Z;
        this.round(new THREE.Vector3(x - (a.x * w) / 2, py + by + h / 2, z - (a.z * w) / 2), new THREE.Vector3(a.x, 0, a.z), w, h / 2, d / 2, hex, mat, sides);
      }
    }
  }
  meshes(): THREE.Mesh[] {
    return [...this.batches].map(([mat, batch]) => {
      const [roughness, metalness] = SURFACE[mat];
      const m = mat === MAT.glow
        ? new THREE.MeshBasicMaterial({ vertexColors: true })
        : new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness, ...(mat === MAT.glass ? { transparent: true, opacity: 0.28, depthWrite: false } : {}) });
      if (mat >= 20 && mat < 90) m.userData.detailKind = mat;
      const mesh = new THREE.Mesh(batch.geometry(), m);
      mesh.name = mat === MAT.plain ? "fitout" : mat === MAT.glow ? "roomGlow" : `fitout:${mat}`;
      return mesh;
    });
  }
}
