import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Appearance } from "./appearance";
import type { Made } from "./avatar";
import { cord, oval, tint } from "./clothes";
import type { Job } from "../shared/slices";

/**
 * What the police, armed police, soldiers and airmen wear over their clothes: hi-vis, plate carriers, webbing, belts and
 * what hangs on them, laid on whatever they've on under it so it fits any build, and bent by the same bones; and their
 * caps, helmets and berets. For someone already made (avatar.ts makeJob, or lighter.ts after it: it's light already,
 * and thinning it would only lose the pouches). Metres; the front is -z, the right +x, the soles at nought.
 */
export type Service = "police" | "swat" | "army" | "raf";

const BOOTS = { shoes: "Boots", accessory: "None", glasses: "None", hat: "None", outerwear: "None", shoeTrim: "Original" } as const;
export const UNIFORMS: Record<Service, Partial<Appearance>> = {
  police: { ...BOOTS, top: "Long sleeve tee", topColour: "Black", legs: "Cargo trousers", legColour: "Black", shoeColour: "Black" },
  swat: { ...BOOTS, top: "Shirt", topColour: "Charcoal", legs: "Cargo trousers", legColour: "Charcoal", shoeColour: "Black" },
  army: { ...BOOTS, top: "Shirt", topColour: "Moss", legs: "Cargo trousers", legColour: "Moss", shoeColour: "Espresso" },
  raf: { ...BOOTS, top: "Shirt", topColour: "Slate", legs: "Cargo trousers", legColour: "Navy", shoeColour: "Black" },
};

type G = T.BufferGeometry;
type V = [number, number, number];
type Paint = number | ((p: V, y: number, a: number) => number);
const HI_VIS = 0xd7f01e, SILVER = 0xc9d0d4, BLACK = 0x15171b, NYLON = 0x1f2226, STEEL = 0x8d949b, WHITE = 0xeceeec, BLUE = 0x1d3f8f, TAN = 0x7d7454, OLIVE = 0x565b3c;
/** The bones the kit hangs from (body.ts BONES, and the hinge halfway at each knee). */
const BONE = { torso: 0, rightThigh: 4, leftThigh: 9, rightKnee: 17, leftKnee: 21, rightArm: 2, leftArm: 7 } as const;
const { clamp, lerp, smoothstep } = T.MathUtils;

/** Blotches of four colours, as cloth printed for a hillside: the same whichever part it's on. */
export function camouflage([x, y, z]: V): number {
  const n = Math.sin(x * 41 + 1.9 * Math.sin(y * 27 + 1)) + Math.sin(y * 33 + 1.9 * Math.sin(z * 37 + 2)) + Math.sin(z * 43 + 1.9 * Math.sin(x * 31 + 4));
  const m = Math.sin(x * 73 + 2.2 * Math.sin(y * 57)) + Math.sin(y * 67 + 2.2 * Math.sin(z * 61 + 3));
  return m > 1.35 ? 0x3f3426 : n > 0.75 ? 0x59613c : n < -1.2 ? 0xa89b72 : 0x827953;
}

/** How far out whatever's worn comes, round a trunk or a limb: by height and by the way round (0 the front, then to the right). */
type Wrap = { low: number; high: number; at: (y: number, a: number) => V; out: (y: number, a: number, by: number) => V };
const ROUND = 40, STEP = 0.02;
function wrap(sheets: readonly (G | undefined)[], bones: readonly number[], low: number, high: number): Wrap {
  const rows = Math.ceil((high - low) / STEP) + 1, on: V[][] = Array.from({ length: rows }, () => []);
  for (const g of sheets) {
    if (!g) continue;
    const p = g.attributes.position, bone = g.attributes.skinIndex, share = g.attributes.skinWeight;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), r = Math.round((y - low) / STEP);
      if (r < 0 || r >= rows) continue;
      let most = 0, whose = 0;
      for (let k = 0; k < 4; k++) if (share.getComponent(i, k) > most) (most = share.getComponent(i, k)), (whose = bone.getComponent(i, k));
      if (bones.includes(whose)) on[r].push([p.getX(i), y, p.getZ(i)]);
    }
  }
  // the middle of each height, then how far out each way round it is, the gaps filled from either side
  const middles = on.map((ring) => {
    if (!ring.length) return undefined;
    const xs = ring.map((q) => q[0]), zs = ring.map((q) => q[2]);
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2] as const;
  });
  const first = middles.find(Boolean) ?? [0, 0];
  const middle = middles.map((m, r) => m ?? middles.slice(0, r).reverse().find(Boolean) ?? first);
  const reach = on.map((ring, r) => {
    const far = new Float32Array(ROUND);
    for (const [x, , z] of ring) {
      const dx = x - middle[r][0], dz = z - middle[r][1], k = Math.round((Math.atan2(dx, -dz) / (2 * Math.PI)) * ROUND + ROUND) % ROUND;
      far[k] = Math.max(far[k], Math.hypot(dx, dz));
    }
    if (!ring.length) return far;
    for (let k = 0; k < ROUND; k++) if (!far[k]) {
      let i = 1, j = 1;
      while (i < ROUND && !far[(k + i) % ROUND]) i++;
      while (j < ROUND && !far[(k - j + ROUND) % ROUND]) j++;
      far[k] = -lerp(far[(k - j + ROUND) % ROUND], far[(k + i) % ROUND], j / (i + j)); // (less than nought: made up, and not to be measured from)
    }
    return far.map(Math.abs);
  });
  for (let r = 1; r < rows; r++) if (!on[r].length) reach[r] = reach[r - 1];
  for (let r = rows - 2; r >= 0; r--) if (!on[r].length && !reach[r][0]) reach[r] = reach[r + 1];
  // (stiff stuff goes over the hollows, not into them)
  const smooth = reach.map((_, r) => new Float32Array(ROUND).map((__, k) => {
    let sum = 0, most = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const v = reach[clamp(r + i, 0, rows - 1)][(k + j + ROUND) % ROUND];
      sum += v / 9;
      most = Math.max(most, v);
    }
    return lerp(sum, most, 0.6);
  }));
  const out = (y: number, a: number, by: number): V => {
    const v = clamp((y - low) / STEP, 0, rows - 1.001), r = Math.floor(v), t = v - r, u = (((a / (2 * Math.PI)) * ROUND) % ROUND + ROUND) % ROUND, k = Math.floor(u) % ROUND, s = u - Math.floor(u), n = (k + 1) % ROUND;
    const d = lerp(lerp(smooth[r][k], smooth[r][n], s), lerp(smooth[r + 1][k], smooth[r + 1][n], s), t) + by;
    return [lerp(middle[r][0], middle[r + 1][0], t) + Math.sin(a) * d, y, lerp(middle[r][1], middle[r + 1][1], t) - Math.cos(a) * d];
  };
  return { low, high, out, at: (y, a) => out(y, a, 0) };
}

const minus = (p: V, q: V): V => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const cross = (p: V, q: V): V => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const unit = (p: V): V => { const d = Math.hypot(...p) || 1; return [p[0] / d, p[1] / d, p[2] / d]; };
const along = (p: V, u: V, d: number): V => [p[0] + u[0] * d, p[1] + u[1] * d, p[2] + u[2] * d];

/** The kit as it's put together, each piece on one bone. */
class Kit {
  private readonly at: number[] = [];
  private readonly facing: number[] = [];
  private readonly colour: number[] = [];
  private readonly bones: number[] = [];
  private readonly faces: number[] = [];
  private readonly shade = new T.Color();
  bone = 0;
  private corner(p: V, n: V, c: number): number {
    this.at.push(...p);
    this.facing.push(...n);
    this.shade.setHex(c);
    this.colour.push(this.shade.r, this.shade.g, this.shade.b);
    this.bones.push(this.bone);
    return this.bones.length - 1;
  }
  /** A flat four-cornered piece, facing out where its corners go round to the left. */
  quad(a: V, b: V, c: V, d: V, colour: number): void {
    const n = unit(cross(minus(b, a), minus(d, a))), k = [a, b, c, d].map((p) => this.corner(p, n, colour));
    this.faces.push(k[0], k[1], k[2], k[0], k[2], k[3]);
  }
  /** Cloth laid round `w`, between two heights and two ways round, `out` from what's under it, with its edges closed. */
  panel(w: Wrap, y0: number, top: number | ((a: number) => number), a0: number, a1: number, out: number, colour: Paint, rows = 4, cols = 12): void {
    const y1 = typeof top === "number" ? top : 0, topAt = typeof top === "number" ? () => top : top;
    const p = (r: number, c: number, by = out) => { const a = lerp(a0, a1, c / cols); return w.out(lerp(y0, topAt(a), r / rows), a, by); };
    const paint = (q: V, r: number, c: number) => (typeof colour === "number" ? colour : colour(q, lerp(y0, y1, r / rows), lerp(a0, a1, c / cols)));
    const first = this.bones.length;
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
      const q = p(r, c), n = unit(cross(minus(p(r, c + 0.5), p(r, c - 0.5)), minus(p(Math.min(rows, r + 0.5), c), p(Math.max(0, r - 0.5), c))));
      this.corner(q, n[0] * Math.sin(lerp(a0, a1, c / cols)) - n[2] * Math.cos(lerp(a0, a1, c / cols)) < 0 ? [-n[0], -n[1], -n[2]] : n, paint(q, r, c));
    }
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const a = first + r * (cols + 1) + c, b = a + cols + 1;
      this.faces.push(a, b, a + 1, a + 1, b, b + 1);
    }
    const whole = Math.abs(a1 - a0) > 6.2, in_ = -0.004;
    for (let c = 0; c < cols; c++) {
      this.quad(p(rows, c), p(rows, c, in_), p(rows, c + 1, in_), p(rows, c + 1), paint(p(rows, c), rows, c));
      this.quad(p(0, c), p(0, c + 1), p(0, c + 1, in_), p(0, c, in_), paint(p(0, c), 0, c));
    }
    if (!whole) for (let r = 0; r < rows; r++) {
      this.quad(p(r, 0), p(r, 0, in_), p(r + 1, 0, in_), p(r + 1, 0), paint(p(r, 0), r, 0));
      this.quad(p(r, cols), p(r + 1, cols), p(r + 1, cols, in_), p(r, cols, in_), paint(p(r, cols), r, cols));
    }
  }
  /** Squares of two colours, two deep, round a band. */
  chequers(p: (row: number, col: number) => V, cols: number, rows: number, one: number, two: number): void {
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) this.quad(p(r, c), p(r + 1, c), p(r + 1, c + 1), p(r, c + 1), (r + c) % 2 ? one : two);
  }
  /** A pouch: a box standing `deep` off the surface at (y, a), its edges taken off. `lean` tips it over. */
  pouch(w: Wrap, y: number, a: number, wide: number, tall: number, deep: number, colour: Paint, o: { out?: number; lid?: number; lean?: number } = {}): void {
    const from = w.out(y, a, (o.out ?? 0) - 0.004), n: V = [Math.sin(a), 0, -Math.cos(a)], lean = o.lean ?? 0;
    const level: V = [Math.cos(a), 0, Math.sin(a)], u: V = [level[0] * Math.cos(lean), Math.sin(lean), level[2] * Math.cos(lean)], v: V = [-level[0] * Math.sin(lean), Math.cos(lean), -level[2] * Math.sin(lean)];
    this.block(from, u, v, n, wide, tall, deep + 0.004, colour);
    if (o.lid !== undefined) this.block(along(along(from, v, tall * 0.31), n, 0.002), u, v, n, wide * 1.05, tall * 0.4, deep + 0.0055, o.lid);
  }
  /** A box on its base at `from`: `u` its width, `v` its height, `n` out. */
  block(from: V, u: V, v: V, n: V, wide: number, tall: number, deep: number, colour: Paint): void {
    const bevel = Math.min(wide, tall, deep) * 0.24, c = typeof colour === "number" ? colour : colour(along(from, n, deep), from[1], 0);
    const at = (x: number, y: number, z: number): V => along(along(along(from, u, x), v, y), n, z), X = wide / 2, Y = tall / 2, x = X - bevel, y = Y - bevel, z = deep - bevel;
    // (u, v and n are left-handed as they stand: right, up and out ahead of someone facing -z)
    this.quad(at(-x, -y, deep), at(-x, y, deep), at(x, y, deep), at(x, -y, deep), c);
    this.quad(at(-X, Y, 0), at(X, Y, 0), at(X, Y, z), at(-X, Y, z), c);
    this.quad(at(-X, -Y, 0), at(-X, -Y, z), at(X, -Y, z), at(X, -Y, 0), c);
    this.quad(at(-X, -Y, 0), at(-X, Y, 0), at(-X, Y, z), at(-X, -Y, z), c);
    this.quad(at(X, -Y, 0), at(X, -Y, z), at(X, Y, z), at(X, Y, 0), c);
    this.quad(at(-X, Y, z), at(X, Y, z), at(x, y, deep), at(-x, y, deep), c);
    this.quad(at(-X, -Y, z), at(-x, -y, deep), at(x, -y, deep), at(X, -Y, z), c);
    this.quad(at(-X, -Y, z), at(-X, Y, z), at(-x, y, deep), at(-x, -y, deep), c);
    this.quad(at(X, -Y, z), at(x, -y, deep), at(x, y, deep), at(X, Y, z), c);
  }
  /** A strap over a shoulder, between its two edges (`left` the one nearer -x), sloping as the shoulder does. */
  strap([left, right]: readonly [V[], V[]], thick: number, colour: Paint): void {
    const up = (line: V[], k: number): V => { const d = unit(minus(line[Math.min(line.length - 1, k + 1)], line[Math.max(0, k - 1)])); return along(line[k], unit([0, d[2], -d[1]]), thick); };
    for (let k = 0; k + 1 < left.length; k++) {
      const [a, b, p, q] = [left[k], left[k + 1], right[k], right[k + 1]], c = typeof colour === "number" ? colour : colour(a, a[1], 0);
      const [au, bu, pu, qu] = [up(left, k), up(left, k + 1), up(right, k), up(right, k + 1)];
      this.quad(au, bu, qu, pu, c);
      this.quad(a, b, bu, au, c);
      this.quad(p, pu, qu, q, c);
    }
    const e = left.length - 1, c = typeof colour === "number" ? colour : colour(left[0], left[0][1], 0);
    this.quad(left[0], up(left, 0), up(right, 0), right[0], c);
    this.quad(left[e], right[e], up(right, e), up(left, e), c);
  }
  get triangles(): number {
    return this.faces.length / 3;
  }
  geometry(bent = true): G {
    const g = new T.BufferGeometry(), n = this.bones.length;
    g.setAttribute("position", new T.BufferAttribute(new Float32Array(this.at), 3));
    g.setAttribute("normal", new T.BufferAttribute(new Float32Array(this.facing), 3));
    g.setAttribute("color", new T.BufferAttribute(new Float32Array(this.colour), 3));
    if (bent) {
      const bone = new Uint16Array(4 * n), share = new Float32Array(4 * n);
      this.bones.forEach((b, i) => ((bone[4 * i] = b), (share[4 * i] = 1)));
      g.setAttribute("skinIndex", new T.BufferAttribute(bone, 4));
      g.setAttribute("skinWeight", new T.BufferAttribute(share, 4));
    }
    return g.setIndex(this.faces);
  }
}

/** Over a shoulder from the front of the chest to the back, `x` out from the middle and `wide` across: its two edges, on top of whatever's there. */
const ACROSS = 16;
function overShoulder(sheets: readonly (G | undefined)[], x: number, wide: number, body: Wrap, front: number, back: number, out: number): [V[], V[]] {
  const edge = (x: number): V[] => {
    const tops = new Map<number, number>();
    for (const g of sheets) {
      if (!g) continue;
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getY(i) > 1.3 && Math.abs(p.getX(i) - x) < 0.016) {
        const k = Math.round(p.getZ(i) / 0.02);
        tops.set(k, Math.max(tops.get(k) ?? 0, p.getY(i)));
      }
    }
    const on = (y: number, ahead: boolean): V => {
      // (the way round that comes out at x, at that height)
      let a = 0;
      for (let k = 0; k < 8; k++) { const q = body.out(y, ahead ? a : Math.PI - a, out); a = Math.asin(clamp(x / Math.max(0.05, Math.hypot(q[0], q[2])), -0.95, 0.95)); }
      return [x, y, body.out(y, ahead ? a : Math.PI - a, out)[2]];
    };
    const line: V[] = [];
    for (let y = front; y < 1.425; y += 0.03) line.push(on(y, true));
    const down: V[] = [];
    for (let y = back; y < 1.425; y += 0.03) down.unshift(on(y, false));
    const from = line[line.length - 1][2] + 0.012, to = down[0][2] - 0.012;
    for (const k of [...tops.keys()].sort((p, q) => p - q)) if (k * 0.02 > from && k * 0.02 < to && tops.get(k)! > 1.42) line.push([x, tops.get(k)! + out * 0.5, k * 0.02]);
    line.push(...down);
    return line;
  };
  // both edges in as many steps, so they can be joined
  const even = (line: V[]): V[] => {
    const far = [0];
    for (let k = 1; k < line.length; k++) far.push(far[k - 1] + Math.hypot(...minus(line[k], line[k - 1])));
    return Array.from({ length: ACROSS + 1 }, (_, i) => {
      const d = (i / ACROSS) * far[far.length - 1];
      let k = 1;
      while (k < line.length - 1 && far[k] < d) k++;
      return along(line[k - 1], minus(line[k], line[k - 1]), clamp((d - far[k - 1]) / (far[k] - far[k - 1] || 1), 0, 1));
    });
  };
  return [even(edge(x - wide / 2)), even(edge(x + wide / 2))];
}

type Body = { trunk: Wrap; thigh: Wrap[]; knee: Wrap[]; arm: Wrap[]; sheets: (G | undefined)[] };
const measure = (sheets: (G | undefined)[]): Body => ({
  sheets,
  trunk: wrap(sheets, [0, 1, 16, 20, 24, 14, 18], 0.86, 1.5),
  thigh: [[4, 16], [9, 20]].map((b) => wrap(sheets, b, 0.52, 0.82)),
  knee: [[4, 17, 5], [9, 21, 10]].map((b) => wrap(sheets, b, 0.36, 0.56)),
  arm: [[2, 14], [7, 18]].map((b) => wrap(sheets, b, 1.18, 1.38)),
});

const FRONT = 0.92, PIT = 1.285; // (radians round to where a vest's front has curved down to its side, and how high that is)
/** A vest: its front and back to `top`, its sides to under the arms, and over the shoulders. */
function vest(k: Kit, b: Body, low: number, top: number, out: number, colour: Paint, shoulder = 0.062): void {
  k.bone = BONE.torso;
  // (one piece round, its top edge down in a curve under each arm)
  const edge = (a: number) => { const r = Math.abs(Math.atan2(Math.sin(a), Math.cos(a))), front = r < Math.PI / 2; return lerp(front ? top : top + 0.015, PIT, smoothstep(front ? r : Math.PI - r, FRONT - 0.3, FRONT + 0.25)); };
  k.panel(b.trunk, low, edge, 0, 2 * Math.PI, out, colour, 14, 44);
  for (const s of [1, -1]) k.strap(overShoulder(b.sheets.slice(0, 2), s * 0.104, shoulder, b.trunk, top - 0.03, top - 0.02, out - 0.007), 0.009, colour);
}
const gunmetal = (p: V) => (Math.sin(p[1] * 90) > 0.9 ? 0x2c3036 : 0x202328);
/** A belt, its buckle, and what's on it: a pair of pouches, handcuffs, a baton, a holster with its pistol. */
function belt(k: Kit, b: Body, colour: number, holster: boolean): void {
  k.bone = BONE.torso;
  const y = 0.985;
  k.panel(b.trunk, y - 0.024, y + 0.024, 0, 2 * Math.PI, 0.011, colour, 1, 40);
  k.pouch(b.trunk, y, 0, 0.052, 0.04, 0.006, STEEL, { out: 0.011 });
  k.pouch(b.trunk, y - 0.012, 0.62, 0.05, 0.085, 0.032, colour, { out: 0.01, lid: 0x2a2d32 });
  k.pouch(b.trunk, y - 0.012, -0.62, 0.05, 0.085, 0.032, colour, { out: 0.01, lid: 0x2a2d32 });
  k.pouch(b.trunk, y - 0.006, 2.45, 0.075, 0.07, 0.034, colour, { out: 0.01, lid: 0x2a2d32 });
  k.pouch(b.trunk, y - 0.02, -2.4, 0.06, 0.09, 0.034, colour, { out: 0.01, lid: 0x2a2d32 });
  k.pouch(b.trunk, y - 0.07, -1.55, 0.03, 0.2, 0.03, 0x111317, { out: 0.012, lean: 0.1 }); // (the baton)
  if (holster) {
    k.pouch(b.trunk, y - 0.055, 1.55, 0.05, 0.15, 0.036, NYLON, { out: 0.012, lean: 0.12 });
    k.pouch(b.trunk, y + 0.035, 1.5, 0.03, 0.062, 0.028, gunmetal, { out: 0.018, lean: 0.35 });
  }
}
/** A radio on the chest, its aerial and the curled lead to its microphone. */
function radio(k: Kit, b: Body, y: number, a: number, out: number, colour = 0x101216): void {
  k.bone = BONE.torso;
  k.pouch(b.trunk, y, a, 0.05, 0.1, 0.032, colour, { out });
  k.pouch(b.trunk, y + 0.012, a, 0.032, 0.032, 0.036, 0x3a4048, { out });
  k.pouch(b.trunk, y + 0.09, a + 0.09, 0.011, 0.085, 0.012, 0x0c0d10, { out: out + 0.008 });
}

function police(k: Kit, b: Body): void {
  const out = 0.02, bands = [1.075, 1.215];
  // (hi-vis with two bright bands round it, edged darker: rows fall on their edges)
  vest(k, b, 1.005, 1.43, out, HI_VIS);
  for (const y of bands) k.panel(b.trunk, y - 0.024, y + 0.024, 0, 2 * Math.PI, out + 0.0035, SILVER, 1, 44);
  for (const s of [1, -1]) k.strap(overShoulder(b.sheets.slice(0, 2), s * 0.104, 0.036, b.trunk, 1.235, 1.235, out + 0.005), 0.0045, SILVER);
  // chequers over the chest and across the back
  for (const [mid, half] of [[0, 0.62], [Math.PI, 0.8]] as const) k.chequers((r, c) => b.trunk.out(1.315 + r * 0.021, mid - half + (2 * half * c) / 16, out + 0.0042), 16, 2, BLUE, WHITE);
  // its zip, and a dark collar edge
  k.panel(b.trunk, 1.01, 1.425, -0.03, 0.03, out + 0.0065, 0x3b4046, 6, 1);
  radio(k, b, 1.365, 0.66, out + 0.004);
  k.pouch(b.trunk, 1.36, -0.62, 0.05, 0.028, 0.012, 0x20252c, { out: out + 0.004 }); // (a body camera, its lens and its light)
  k.pouch(b.trunk, 1.36, -0.62, 0.018, 0.018, 0.017, 0x4e5a66, { out: out + 0.004 });
  k.pouch(b.trunk, 1.12, -0.62, 0.085, 0.085, 0.02, 0xc3da1c, { out, lid: 0xb2c919 });
  belt(k, b, BLACK, false);
}

function swat(k: Kit, b: Body): void {
  const out = 0.03;
  vest(k, b, 1.045, 1.42, out, (p) => (Math.abs((p[1] * 26) % 1) < 0.14 ? 0x26292f : BLACK), 0.07);
  // the plate's edge, magazines in a row, and an admin pouch over them
  k.panel(b.trunk, 1.21, 1.41, -0.66, 0.66, out + 0.009, NYLON, 6, 10);
  for (const a of [-0.45, 0, 0.45]) {
    k.pouch(b.trunk, 1.125, a, 0.072, 0.125, 0.036, 0x1b1e22, { out, lid: 0x2a2d32 });
    k.pouch(b.trunk, 1.2, a, 0.05, 0.03, 0.026, 0x0d0e11, { out: out + 0.004 });
  }
  k.pouch(b.trunk, 1.32, -0.28, 0.105, 0.08, 0.02, 0x1b1e22, { out: out + 0.009, lid: 0x2a2d32 });
  k.pouch(b.trunk, 1.352, 0.27, 0.085, 0.03, 0.013, 0x9aa1a8, { out: out + 0.009 }); // (where the word goes)
  k.pouch(b.trunk, 1.35, Math.PI, 0.2, 0.05, 0.014, 0x9aa1a8, { out });
  k.pouch(b.trunk, 1.2, Math.PI, 0.19, 0.17, 0.05, 0x1b1e22, { out, lid: 0x24272c });
  radio(k, b, 1.33, 0.86, out);
  for (const s of [1, -1]) k.pouch(b.trunk, 1.13, s * 1.45, 0.07, 0.12, 0.035, 0x1b1e22, { out: out * 0.92, lid: 0x2a2d32 });
  belt(k, b, BLACK, false);
  legs(k, b, NYLON, 0x101215, true);
  // shoulder pads
  for (const [i, s] of [[0, 1], [1, -1]] as const) { k.bone = i ? BONE.leftArm : BONE.rightArm; k.panel(b.arm[i], 1.25, (a) => 1.345 + 0.03 * Math.cos(a - s * 1.55), s * 1.55 - 0.95, s * 1.55 + 0.95, 0.008, BLACK, 5, 8); }
}
/** Knee pads, and a holster strapped to the right thigh. */
function legs(k: Kit, b: Body, soft: number, hard: number, holster: boolean): void {
  for (const i of [0, 1]) {
    k.bone = i ? BONE.leftKnee : BONE.rightKnee;
    k.panel(b.knee[i], 0.4, 0.525, -0.85, 0.85, 0.009, soft, 4, 8);
    k.pouch(b.knee[i], 0.46, 0, 0.08, 0.095, 0.02, hard, { out: 0.008 });
  }
  if (!holster) return;
  k.bone = BONE.rightThigh;
  for (const y of [0.64, 0.73]) k.panel(b.thigh[0], y - 0.013, y + 0.013, 0, 2 * Math.PI, 0.008, soft, 1, 18);
  k.pouch(b.thigh[0], 0.69, 1.5, 0.075, 0.18, 0.02, soft, { out: 0.006 });
  k.pouch(b.thigh[0], 0.69, 1.45, 0.045, 0.16, 0.046, hard, { out: 0.01, lean: 0.06 });
  k.pouch(b.thigh[0], 0.785, 1.35, 0.03, 0.07, 0.036, gunmetal, { out: 0.018, lean: 0.3 });
}

function army(k: Kit, b: Body): void {
  const out = 0.028, cloth: Paint = (p) => camouflage(p);
  vest(k, b, 1.05, 1.42, out, cloth, 0.066);
  for (let r = 0; r < 4; r++) k.panel(b.trunk, 1.222 + r * 0.045, 1.24 + r * 0.045, -0.7, 0.7, out + 0.004, TAN, 1, 10); // (the webbing across it)
  for (const a of [-0.66, -0.22, 0.22, 0.66]) k.pouch(b.trunk, 1.13, a, 0.066, 0.13, 0.04, cloth, { out, lid: TAN });
  k.pouch(b.trunk, 1.335, -0.36, 0.08, 0.07, 0.024, cloth, { out: out + 0.004, lid: TAN });
  radio(k, b, 1.34, 0.6, out + 0.004, OLIVE);
  // a pack on the back, its lid and side pockets, and a water bottle
  k.pouch(b.trunk, 1.245, Math.PI, 0.25, 0.31, 0.12, cloth, { out });
  k.pouch(b.trunk, 1.375, Math.PI, 0.262, 0.07, 0.132, 0x6b6847, { out });
  k.pouch(b.trunk, 1.19, Math.PI, 0.17, 0.14, 0.158, cloth, { out, lid: TAN });
  k.bone = BONE.torso;
  const y = 0.985;
  k.panel(b.trunk, y - 0.026, y + 0.026, 0, 2 * Math.PI, 0.012, OLIVE, 1, 40);
  k.pouch(b.trunk, y, 0, 0.05, 0.036, 0.006, 0x3a3c2c, { out: 0.012 });
  for (const a of [0.75, 1.35, -0.75, -1.35, 2.3, -2.3]) k.pouch(b.trunk, y - 0.022, a, 0.078, 0.11, 0.045, cloth, { out: 0.012, lid: OLIVE });
  legs(k, b, OLIVE, 0x4a4c36, false);
  // on the left arm, a flag; on the right, a badge
  for (const [i, s] of [[0, 1], [1, -1]] as const) {
    k.bone = i ? BONE.leftArm : BONE.rightArm;
    k.pouch(b.arm[i], 1.34, s * 1.5, 0.055, 0.036, 0.003, i ? 0x6f6a4a : 0x4b4f35, { out: 0.003 });
    if (i) for (const [w, h] of [[0.055, 0.009], [0.011, 0.036]]) k.pouch(b.arm[i], 1.34, s * 1.5, w, h, 0.0045, 0x2e3324, { out: 0.003 });
  }
}

function raf(k: Kit, b: Body): void {
  k.bone = BONE.torso;
  // rank slides on the shoulders, the tie, a name over one pocket and wings over the other
  for (const s of [1, -1]) {
    const line = overShoulder(b.sheets.slice(0, 2), s * 0.13, 0.046, b.trunk, 1.4, 1.4, 0.004), part = (from: number, to: number) => line.map((e) => e.slice(from, to)) as [V[], V[]];
    k.strap(part(4, 13), 0.006, 0x2b3a4c);
    k.strap(part(6, 8), 0.009, 0x9fb7c9);
    k.pouch(b.trunk, 1.27, s * 0.56, 0.085, 0.09, 0.006, 0x465a6d, { out: 0.002, lid: 0x3f5264 });
  }
  k.pouch(b.trunk, 1.332, 0.56, 0.07, 0.016, 0.004, 0x15181d, { out: 0.002 });
  k.pouch(b.trunk, 1.338, -0.56, 0.08, 0.014, 0.004, 0xd9d3bd, { out: 0.002 });
  k.pouch(b.trunk, 1.338, -0.56, 0.018, 0.022, 0.006, 0xb99b45, { out: 0.002 });
  belt(k, b, 0x2b3a4c, true);
  // a brassard: the service's colours, and a guard's band
  k.bone = BONE.leftArm;
  k.panel(b.arm[1], 1.2, 1.285, 0, 2 * Math.PI, 0.015, 0x1b2430, 4, 20);
  k.pouch(b.arm[1], 1.243, -1.5, 0.058, 0.04, 0.005, 0x23376f, { out: 0.015 });
  k.pouch(b.arm[1], 1.243, -1.5, 0.034, 0.028, 0.007, WHITE, { out: 0.015 });
  k.pouch(b.arm[1], 1.243, -1.5, 0.017, 0.015, 0.0085, 0xb3272d, { out: 0.015 });
}

// --- on their heads (the head joint's own space: the crown at 0.25 or so, the eyes at 0.133)

type Skull = { wide: number; front: number; back: number; top: number };
/** The size of a head at the brow, hair and all as it'd be pressed under a hat. */
function skullOf(head: G): Skull {
  const p = head.attributes.position, s = { wide: 0, front: 0, back: 0, top: 0 };
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    s.top = Math.max(s.top, y);
    if (y < 0.165 || y > 0.2) continue;
    s.wide = Math.max(s.wide, Math.abs(x));
    s.front = Math.min(s.front, z);
    s.back = Math.max(s.back, z);
  }
  return s;
}
/** A place on something round a head: `a` round from the front, `out` from the head, how much of its width is left. */
const about = (s: Skull, a: number, y: number, out: number, much = 1): V => {
  const mid = (s.front + s.back) / 2, deep = (s.back - s.front) / 2;
  return [Math.sin(a) * (s.wide + out) * much, y, mid - Math.cos(a) * (deep + out) * much];
};
const COLS = 28;
/** A shell over the head from the line `edge` up to `top`: a helmet, a hat's crown. `turn` is how squarely it rounds over. */
function dome(s: Skull, edge: (a: number) => number, top: number, out: number, colour: (p: V) => number, o: { square?: number; rows?: number; lip?: number; shift?: (p: V, up: number) => V } = {}): G {
  const rows = o.rows ?? 8, square = o.square ?? 2.4, k = new Kit(), grid: V[][] = [];
  for (let r = 0; r <= rows; r++) grid.push(Array.from({ length: COLS + 1 }, (_, c) => {
    const a = (c / COLS) * 2 * Math.PI, low = edge(a), t = Math.sin((r / rows) * (Math.PI / 2)), y = lerp(low, top, t), base = Math.max(0, (y - 0.15) / (top - 0.15));
    const p = about(s, a, y, out, r === rows ? 0 : (1 - base ** square) ** (1 / square));
    return o.shift ? o.shift(p, base) : p;
  }));
  const g = new T.BufferGeometry(), at: number[] = [], rgb: number[] = [], faces: number[] = [], c3 = new T.Color();
  for (const row of grid) for (let c = 0; c < COLS; c++) { at.push(...row[c]); c3.setHex(colour(row[c])).toArray(rgb, rgb.length); }
  for (let r = 0; r < rows; r++) for (let c = 0; c < COLS; c++) {
    const a = r * COLS + c, b = r * COLS + ((c + 1) % COLS);
    faces.push(a, a + COLS, b);
    if (r < rows - 1) faces.push(b, a + COLS, b + COLS);
  }
  g.setAttribute("position", new T.Float32BufferAttribute(at, 3));
  g.setIndex(faces);
  g.computeVertexNormals();
  g.setAttribute("color", new T.Float32BufferAttribute(rgb, 3));
  // its edge, turned in to the head
  const lip = o.lip ?? out + 0.003;
  for (let c = 0; c < COLS; c++) {
    const [p, q] = [grid[0][c], grid[0][c + 1]], inside = (v: V): V => { const mid = (s.front + s.back) / 2, d = Math.hypot(v[0], v[2] - mid) || 1; return [v[0] * (1 - lip / d), v[1] + 0.001, mid + (v[2] - mid) * (1 - lip / d)]; };
    k.quad(p, q, inside(q), inside(p), colour(p));
  }
  return mergeGeometries([g, k.geometry(false)])!;
}
/** A band round the head, straight up from `low` to `high`. */
function band(s: Skull, low: number, high: number, out: number, colour: number, two?: number): G {
  const k = new Kit(), rows = two === undefined ? 1 : 3, cols = two === undefined ? COLS : 36;
  k.chequers((r, c) => about(s, (c / cols) * 2 * Math.PI, lerp(low, high, r / rows), out), cols, rows, colour, two ?? colour);
  return k.geometry(false);
}
const solid = (g: G, colour: number): G => { const t = tint(g, colour) as unknown as G | void; return (t ?? g) as G; };

function capped(s: Skull): G[] {
  const y0 = 0.178, k = new Kit(), out = 0.0085, crown = dome(s, () => 0.207, 0.262, out + 0.001, () => 0x14171d, { rows: 5, square: 5, shift: (p, up) => { const t = smoothstep(up, 0.52, 0.76); return [p[0] * (1 + 0.21 * t), p[1] + (p[2] < 0 ? -p[2] * 0.16 : -p[2] * 0.06) * t, p[2] * (1 + 0.2 * t)]; } });
  // the peak: out and down, dark over and under
  const n = 14, edge = (c: number, far: number, drop: number): V => { const a = lerp(-0.98, 0.98, c / n), reach = Math.cos((a / 0.98) * (Math.PI / 2)) ** 0.7; const p = about(s, a, y0 + 0.004, out); return [p[0] * (1 + 0.1 * far * reach), p[1] - (0.02 * far + drop) * (0.35 + 0.65 * reach), p[2] - 0.052 * far * reach]; };
  for (let c = 0; c < n; c++) for (const [f0, f1] of [[0, 0.55], [0.55, 1]]) {
    k.quad(edge(c, f0, 0), edge(c, f1, 0), edge(c + 1, f1, 0), edge(c + 1, f0, 0), 0x0b0c0f);
    k.quad(edge(c, f0, 0.003), edge(c + 1, f0, 0.003), edge(c + 1, f1, 0.003), edge(c, f1, 0.003), 0x191c22);
  }
  for (let c = 0; c < n; c++) k.quad(edge(c, 1, 0), edge(c, 1, 0.003), edge(c + 1, 1, 0.003), edge(c + 1, 1, 0), 0x2a2e35);
  return [band(s, y0, 0.218, out, 0x14171d, WHITE), crown, k.geometry(false), badge(s, 0, 0.232, out + 0.012)];
}
const badge = (s: Skull, a: number, y: number, out: number, colour = 0xb8bfc6): G => { const p = about(s, a, y, out); return solid(oval(p[0], p[1], p[2], 0.0115, 0.0155, 0.005, 10), colour); };
function bowler(s: Skull): G[] {
  const out = 0.0085, brim = new Kit(), n = 28, at = (c: number, far: number, under: number): V => { const a = (c / n) * 2 * Math.PI, p = about(s, a, 0.181 - under, out + 0.03 * far); return [p[0], p[1] + 0.013 * far * Math.sin(a) ** 2 - 0.004 * far, p[2]]; };
  for (let c = 0; c < n; c++) {
    brim.quad(at(c, 0, 0), at(c, 1, 0), at(c + 1, 1, 0), at(c + 1, 0, 0), 0x14171d);
    brim.quad(at(c, 0, 0.003), at(c + 1, 0, 0.003), at(c + 1, 1, 0.003), at(c, 1, 0.003), 0x0e1013);
    brim.quad(at(c, 1, 0), at(c, 1, 0.003), at(c + 1, 1, 0.003), at(c + 1, 1, 0), 0x22262d);
  }
  return [dome(s, () => 0.205, 0.283, out, () => 0x14171d, { square: 2.9 }), band(s, 0.18, 0.207, out + 0.0012, 0x14171d, WHITE), brim.geometry(false), badge(s, 0, 0.226, out + 0.004)];
}
function beret(s: Skull, colour: number, metal: number): G[] {
  const out = 0.0075, k = new Kit();
  // pulled down over the right ear, up over the badge
  const crown = dome(s, () => 0.19, 0.263, out, () => colour, { rows: 7, square: 3.2, lip: 0.004, shift: (p, up) => { const over = Math.sin(Math.min(1, up * 1.35) * Math.PI) ** 0.8, right = clamp(p[0] / s.wide, -1, 1); return [p[0] + 0.024 * over * (0.4 + right), p[1] - 0.036 * over * Math.max(0, right) + 0.006 * up * (1 - right), p[2] * (1 + 0.1 * over)]; } });
  const p = about(s, -0.42, 0.217, out + 0.011), n = unit([p[0], 0.15, p[2]]);
  k.block(along(p, n, -0.002), unit(cross([0, 1, 0], n)), [0, 1, 0], n, 0.022, 0.03, 0.009, metal);
  return [band(s, 0.176, 0.193, out, 0x15171b), crown, k.geometry(false)];
}
/** Where a helmet's edge comes, by the way round: high over the ears, low behind. */
const helmetEdge = (a: number) => { const back = smoothstep(-Math.cos(a), 0.1, 0.9), side = Math.exp(-(((Math.abs(Math.sin(a)) - 1) / 0.25) ** 2)) * (Math.cos(a) > -0.35 ? 1 : 0.4); return 0.176 + 0.012 * side - 0.062 * back; };
/** A helmet cut high over the ears; `cover` colours it. */
function helmet(s: Skull, cover: (p: V) => number, o: { goggles?: boolean; headset: number; rail: number }): G[] {
  const out = 0.021, edge = helmetEdge;
  const k = new Kit(), parts = [dome(s, edge, 0.288, out, cover, { rows: 9, square: 2.5 })];
  // what a night sight clips to, the rails at the sides, a patch behind
  const front = about(s, 0, 0.226, out - 0.001);
  k.block(front, [1, 0, 0], unit([0, 1, 0.35]), unit([0, 0.35, -1]), 0.036, 0.042, 0.011, 0x14161a);
  for (const side of [1, -1]) {
    const p = about(s, side * 1.72, 0.213, out - 0.002), n: V = [side, 0, 0];
    k.block(p, [0, 0, side], [0, 1, 0], n, 0.06, 0.014, 0.008, o.rail);
  }
  if (o.goggles) {
    // pushed up on the front of it: the strap round, the frame and the lens
    k.chequers((r, c) => { const p = about(s, (c / COLS) * 2 * Math.PI, 0.211 + r * 0.021, out * 0.99 + 0.0045, 0.985); return p; }, COLS, 1, 0x0f1114, 0x0f1114);
    const n = 10, shell = (half: number, low: number, high: number, deep: number, c: number) => {
      const at = (i: number, y: number, far: number): V => { const p = about(s, lerp(-half, half, i / n), y, far - (y - 0.2) * 0.35); return p; };
      for (let i = 0; i < n; i++) {
        k.quad(at(i, low, deep), at(i, high, deep), at(i + 1, high, deep), at(i + 1, low, deep), c);
        k.quad(at(i, high, deep), at(i, high, 0), at(i + 1, high, 0), at(i + 1, high, deep), c);
        k.quad(at(i, low, deep), at(i + 1, low, deep), at(i + 1, low, 0), at(i, low, 0), c);
      }
      k.quad(at(0, low, 0), at(0, high, 0), at(0, high, deep), at(0, low, deep), c);
      k.quad(at(n, low, 0), at(n, low, deep), at(n, high, deep), at(n, high, 0), c);
    };
    shell(0.92, 0.193, 0.246, out + 0.022, 0x0f1114);
    shell(0.8, 0.201, 0.238, out + 0.0265, 0x39434c);
  }
  parts.push(k.geometry(false));
  // a headset under its edge, the microphone, and the chin strap
  for (const side of [1, -1]) {
    parts.push(solid(oval(side * (s.wide + 0.013), 0.128, (s.front + s.back) / 2 + 0.006, 0.019, 0.036, 0.029, 12), o.headset), solid(oval(side * (s.wide + 0.027), 0.128, (s.front + s.back) / 2 + 0.006, 0.0085, 0.023, 0.018, 10), 0x2b2f35));
    parts.push(solid(cord(0.0042, [side * (s.wide + 0.009), 0.18, -0.03], [side * (s.wide - 0.004), 0.09, -0.045], [side * 0.036, 0.021, -0.078], [0, 0.0145, -0.083]), 0x17191d));
  }
  parts.push(solid(cord(0.0024, [-(s.wide + 0.018), 0.112, -0.012], [-(s.wide + 0.005), 0.076, -0.066], [-0.034, 0.066, s.front + 0.0]), 0x0f1114), solid(oval(-0.032, 0.066, s.front + 0.001, 0.0075, 0.0055, 0.0055, 8), 0x0f1114));
  return parts;
}

/** Hair, pressed down under whatever's on the head: nothing of it past the hat's own inside. `up` is where the hair's own middle is. */
function pressed(g: G | undefined, s: Skull, edge: (a: number) => number, top: number, up: number): void {
  if (!g) return;
  const p = g.attributes.position as T.BufferAttribute, mid = (s.front + s.back) / 2, deep = (s.back - s.front) / 2;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i) + up, z = p.getZ(i) - mid;
    const line = edge(Math.atan2(x, -z));
    if (y < line - 0.02) continue;
    const h = Math.max(0, (y - 0.15) / (top - 0.012 - 0.15)), room = Math.max(0.05, 1 - Math.min(0.999, h) ** 2.4) ** (1 / 2.4), far = Math.hypot(x / (s.wide + 0.003), z / (deep + 0.003)) / room, give = smoothstep(y, line - 0.02, line);
    if (far <= 1) { if (h > 1) p.setY(i, lerp(y, top - 0.014, give) - up); continue; }
    p.setXYZ(i, lerp(x, x / far, give), Math.min(y, lerp(y, top - 0.014, give)) - up, lerp(z, z / far, give) + mid);
  }
  g.computeVertexNormals();
}

/** Their shirt and trousers printed all over (a soldier's), what shading they had kept. */
function printed(g: G | undefined): void {
  if (!g) return;
  const p = g.attributes.position, c = g.attributes.color as T.BufferAttribute, one = new T.Color(), was = new T.Color(0x777958);
  const light = (v: { r: number; g: number; b: number }) => 0.3 * v.r + 0.59 * v.g + 0.11 * v.b, plain = light(was);
  for (let i = 0; i < p.count; i++) {
    const k = clamp((0.3 * c.getX(i) + 0.59 * c.getY(i) + 0.11 * c.getZ(i)) / plain, 0.5, 1.4);
    one.setHex(camouflage([p.getX(i), p.getY(i), p.getZ(i)]));
    c.setXYZ(i, one.r * k, one.g * k, one.b * k);
  }
}

const KITS = { police, swat, army, raf };
/** `made`, in uniform: what they wear over their clothes joined to the cloth, their hat to the head. It's `made`'s own hair that's pressed flat and a soldier's own shirt that's printed, so it's to be nobody else's. */
export function* uniformJob(made: Made, who: Appearance, service: Service): Job<Made> {
  const worn = made.worn;
  let sheets = worn?.sheets;
  if (worn && sheets) {
    if (service === "army") printed(sheets.woven), printed(sheets.cloth);
    const b = measure([sheets.woven, sheets.cloth, sheets.skin]);
    yield;
    const k = new Kit();
    KITS[service](k, b);
    yield;
    sheets = { ...sheets, cloth: sheets.cloth ? mergeGeometries([sheets.cloth, k.geometry()])! : k.geometry() };
    yield;
  }
  let head = made.head;
  if (head) {
    const s = skullOf(head), her = who.sex === "Female";
    const hat = service === "police" ? (her ? bowler(s) : capped(s)) : service === "swat" ? helmet(s, (p) => (Math.sin(p[0] * 60) * Math.sin(p[2] * 55) > 0.93 ? 0x24272c : 0x17191d), { goggles: true, headset: 0x1c1f24, rail: 0x0e1013 })
      : service === "army" ? helmet(s, camouflage, { headset: OLIVE, rail: 0x3c3e2d }) : beret(s, 0x46586b, 0xc2a552);
    const top = service === "police" ? (her ? 0.283 : 0.262) : service === "raf" ? 0.262 : 0.288;
    yield;
    const line = service === "swat" || service === "army" ? (a: number) => helmetEdge(a) + 0.006 : () => 0.182;
    pressed(made.short, s, line, top, 0.15);
    pressed(made.lengths, s, line, top, 0);
    pressed(head, s, (a) => line(a) + 0.01, top, 0);
    yield;
    for (const g of hat) for (const name of Object.keys(g.attributes)) if (name !== "position" && name !== "normal" && name !== "color") g.deleteAttribute(name);
    head = mergeGeometries([head, ...hat])!;
  }
  return { ...made, ...(worn && sheets ? { worn: { ...worn, sheets } } : {}), head };
}
