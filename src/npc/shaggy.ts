import * as THREE from "three";
import type { Job } from "../shared/slices";
import { type Appearance, defaults } from "./appearance";
import { portraitJob } from "./avatar";
import { lighter } from "./lighter";
import type { PedestrianPose } from "./pedestrians";

/**
 * A great shaggy man (a region's character with `hairy`), close to: barrel of a chest, a belly, hands like shovels, bare
 * feet, and hair all over him, every tuft of it modelled. Hung on the joints of an ordinary figure (human.ts), so he
 * walks, runs and falls as anyone does; both games draw him alike. Metres, for a man of ordinary height: he's drawn
 * at his own size.
 */

const HAIR = { root: 0x20130b, dark: 0x3a2416, mid: 0x5b3a22, light: 0x8a5c36, grey: 0x8c8075 };
const SKIN = 0xb98768, SKIN_RED = 0xb4654f, SKIN_DARK = 0x8a5d45;
const CLOTH = 0x3c4034, CLOTH_WORN = 0x5d5f4d, ROPE = 0x9b8358;

type V = readonly [number, number, number];
const rgb = (hex: number): V => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const mix = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const unit = (x: number, y: number, z: number): V => { const d = Math.hypot(x, y, z) || 1; return [x / d, y / d, z / d]; };
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const rise = (lo: number, hi: number, v: number) => { const t = clamp((v - lo) / (hi - lo)); return t * t * (3 - 2 * t); };

/** The same numbers every time: he's one man. */
function dice(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One part of him as it's put together: corners, which way they face, their colours. */
class Shape {
  readonly at: number[] = [];
  readonly facing: number[] = [];
  readonly colour: number[] = [];
  readonly faces: number[] = [];
  corner(p: V, n: V, c: V): number {
    this.at.push(p[0], p[1], p[2]);
    this.facing.push(n[0], n[1], n[2]);
    this.colour.push(c[0], c[1], c[2]);
    return this.at.length / 3 - 1;
  }
  /** Another's points and triangles, each put where `to` says. */
  add(g: THREE.BufferGeometry, to: (p: V, c: V) => [at: V, colour: V]): void {
    const from = this.at.length / 3, p = g.getAttribute("position"), n = g.getAttribute("normal"), c = g.getAttribute("color");
    for (let i = 0; i < p.count; i++) {
      const [at, colour] = to([p.getX(i), p.getY(i), p.getZ(i)], [c.getX(i), c.getY(i), c.getZ(i)]);
      this.corner(at, [n.getX(i), n.getY(i), n.getZ(i)], colour);
    }
    for (const k of g.index!.array) this.faces.push(from + k);
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.at), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(this.facing), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(this.colour), 3));
    g.setIndex(this.faces);
    return g;
  }
}

/** A surface: where it is `v` (0 to 1) along it and `a` (radians, 0 the front, that's -z) round it. */
type Surface = (v: number, a: number) => V;
/** Rings up (or down) a limb or a trunk: height, half width, half depth, and how far forward (-) or back its middle is. */
type Ring = readonly [y: number, wide: number, deep: number, z?: number, x?: number];

const through = (rings: readonly Ring[], x = 0): Surface => (v, a) => {
  const k = clamp(v) * (rings.length - 1), i = Math.min(rings.length - 2, Math.floor(k)), t = k - i;
  const get = (j: number, m: number) => rings[clamp(j, 0, rings.length - 1)][m] ?? 0;
  // (a smooth line through the rings, not a corner at each)
  const at = (m: number) => {
    const p0 = get(i - 1, m), p1 = get(i, m), p2 = get(i + 1, m), p3 = get(i + 2, m);
    return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
  };
  return [x + at(4) + Math.sin(a) * Math.max(0, at(1)), at(0), at(3) - Math.cos(a) * Math.max(0, at(2))];
};
const facingOf = (s: Surface, v: number, a: number, flip: number): V => {
  const e = 0.012, p = s(v - e, a), q = s(v + e, a), l = s(v, a - 0.05), r = s(v, a + 0.05);
  const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], wx = r[0] - l[0], wy = r[1] - l[1], wz = r[2] - l[2];
  return unit((uz * wy - uy * wz) * flip, (ux * wz - uz * wx) * flip, (uy * wx - ux * wy) * flip);
};

/** Lay a surface down, `rows` by `round`. `flip` is -1 for one that runs upwards (its outside is still out). */
function skinOver(g: Shape, s: Surface, rows: number, round: number, flip: number, colour: (v: number, a: number, p: V) => V): void {
  const first = g.at.length / 3;
  for (let r = 0; r <= rows; r++) for (let k = 0; k <= round; k++) {
    const v = r / rows, a = (k / round) * Math.PI * 2, p = s(v, a);
    g.corner(p, facingOf(s, clamp(v, 0.02, 0.98), a, flip), colour(v, a, p));
  }
  for (let r = 0; r < rows; r++) for (let k = 0; k < round; k++) {
    const a = first + r * (round + 1) + k, b = a + round + 1;
    if (flip > 0) g.faces.push(a, a + 1, b, a + 1, b + 1, b);
    else g.faces.push(a, b, a + 1, a + 1, b, b + 1);
  }
}
/** A ball, pulled about: noses, knuckles, eyes. */
function ball(g: Shape, c: V, r: V, colour: V | ((n: V) => V), across = 10, down = 7, tip = 0): void {
  const first = g.at.length / 3, ct = Math.cos(tip), st = Math.sin(tip);
  for (let j = 0; j <= down; j++) for (let i = 0; i <= across; i++) {
    const t = (j / down) * Math.PI, a = (i / across) * Math.PI * 2;
    const n: V = [Math.sin(t) * Math.sin(a), Math.cos(t), -Math.sin(t) * Math.cos(a)];
    const y = n[1] * r[1], z = n[2] * r[2], m = unit(n[0] / r[0], n[1] / r[1], n[2] / r[2]);
    g.corner([c[0] + n[0] * r[0], c[1] + y * ct - z * st, c[2] + y * st + z * ct], [m[0], m[1] * ct - m[2] * st, m[1] * st + m[2] * ct], typeof colour === "function" ? colour(n) : colour);
  }
  for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) {
    const a = first + j * (across + 1) + i, b = a + across + 1;
    g.faces.push(a, a + 1, b, a + 1, b + 1, b);
  }
}
/** A finger, a toe, a rope: round, along a line of points, as thick as `thick` says at each. */
function rod(g: Shape, line: readonly V[], thick: readonly number[], colour: (t: number) => V, sides = 6): void {
  const first = g.at.length / 3, n = line.length;
  for (let k = 0; k < n; k++) {
    const p = line[Math.max(0, k - 1)], q = line[Math.min(n - 1, k + 1)], d = unit(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
    const ref: V = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const u = unit(d[1] * ref[2] - d[2] * ref[1], d[2] * ref[0] - d[0] * ref[2], d[0] * ref[1] - d[1] * ref[0]);
    const w: V = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), m: V = [u[0] * c + w[0] * s, u[1] * c + w[1] * s, u[2] * c + w[2] * s];
      g.corner([line[k][0] + m[0] * thick[k], line[k][1] + m[1] * thick[k], line[k][2] + m[2] * thick[k]], m, colour(k / (n - 1)));
    }
  }
  for (let k = 0; k + 1 < n; k++) for (let i = 0; i < sides; i++) {
    const a = first + k * sides + i, b = first + k * sides + ((i + 1) % sides);
    g.faces.push(a, b, a + sides, b, b + sides, a + sides);
  }
  const end = g.corner(line[n - 1], unit(line[n - 1][0] - line[n - 2][0], line[n - 1][1] - line[n - 2][1], line[n - 1][2] - line[n - 2][2]), colour(1)), last = first + (n - 1) * sides;
  for (let i = 0; i < sides; i++) g.faces.push(last + i, last + ((i + 1) % sides), end);
}

const TONES = [rgb(HAIR.dark), rgb(HAIR.mid), rgb(HAIR.light), rgb(HAIR.grey)], ROOT = rgb(HAIR.root);
/** One tuft's colour: brown, lighter here and there, and grey in it by `grey`. */
const tone = (rand: () => number, light = 0.35, grey = 0.03): V => {
  const r = rand();
  return rand() < grey ? mix(TONES[1], TONES[3], 0.25 + 0.5 * rand()) : r < light ? mix(TONES[1], TONES[2], rand()) : mix(TONES[0], TONES[1], rand());
};

/** A tuft: out of `p`, on skin facing `n`, and over the way it lies (`lie`), dark at its root and light at its tip. */
function tuft(g: Shape, p: V, n: V, lie: V, long: number, wide: number, c: V, stands: number): void {
  const d1 = unit(n[0] * stands + lie[0], n[1] * stands + lie[1], n[2] * stands + lie[2]), d2 = unit(n[0] * stands * 0.3 + lie[0], n[1] * stands * 0.3 + lie[1] - 0.25 * (1 - Math.max(0, n[1])), n[2] * stands * 0.3 + lie[2]);
  const u = unit(d1[1] * n[2] - d1[2] * n[1], d1[2] * n[0] - d1[0] * n[2], d1[0] * n[1] - d1[1] * n[0]);
  const from: V = [p[0] - n[0] * 0.004, p[1] - n[1] * 0.004, p[2] - n[2] * 0.004];
  const mid: V = [from[0] + d1[0] * long * 0.5, from[1] + d1[1] * long * 0.5, from[2] + d1[2] * long * 0.5];
  const tip: V = [mid[0] + d2[0] * long * 0.5, mid[1] + d2[1] * long * 0.5, mid[2] + d2[2] * long * 0.5];
  const first = g.at.length / 3, low = mix(ROOT, c, 0.35), high = mix(c, TONES[2], 0.25);
  // (three-cornered: two edges on the skin and a ridge along its back)
  for (const [at, w, col] of [[from, wide, low], [mid, wide * 0.72, c]] as const) for (const s of [-1, 1, 0]) {
    const up = s ? 0 : 0.6;
    g.corner([at[0] + u[0] * w * s + n[0] * w * up, at[1] + u[1] * w * s + n[1] * w * up, at[2] + u[2] * w * s + n[2] * w * up], unit(n[0] + u[0] * s * 0.8, n[1] + u[1] * s * 0.8, n[2] + u[2] * s * 0.8), col);
  }
  const end = g.corner(tip, unit(n[0] + d2[0] * 0.3, n[1] + d2[1] * 0.3, n[2] + d2[2] * 0.3), high);
  const [l0, r0, t0, l1, r1, t1] = [0, 1, 2, 3, 4, 5].map((k) => first + k);
  g.faces.push(l0, t0, l1, t0, t1, l1, t0, r0, t1, r0, r1, t1, r0, l0, r1, l0, l1, r1, l1, t1, end, t1, r1, end, r1, l1, end);
}

/** Hair over a surface: `count` tufts, evenly by its area, where `grows` has them (0 to 1). */
function* coat(g: Shape, s: Surface, flip: number, rand: () => number, count: number, o: {
  long: number; wide: number; stands?: number; grows?: (v: number, a: number, p: V) => number; lie?: (p: V, n: V, a: number) => V; light?: number; grey?: number;
}): Job {
  // how much of it is at each height, for as many tufts to a hand's breadth everywhere
  const rows = 24, areas: number[] = [];
  let all = 0;
  for (let r = 0; r < rows; r++) {
    const v = (r + 0.5) / rows, p = s(v, 0), q = s(v, Math.PI), l = s(v, -Math.PI / 2), m = s(v, Math.PI / 2), up = s(r / rows, 1), dn = s((r + 1) / rows, 1);
    all += (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) + Math.hypot(l[0] - m[0], l[1] - m[1], l[2] - m[2])) * Math.hypot(up[0] - dn[0], up[1] - dn[1], up[2] - dn[2]);
    areas.push(all);
  }
  for (let k = 0; k < count; k++) {
    if (k % 60 === 59) yield;
    const pick = rand() * all, r = areas.findIndex((x) => x >= pick), v = (r + rand()) / rows, a = rand() * Math.PI * 2, p = s(v, a);
    if (o.grows && rand() > o.grows(v, a, p)) continue;
    const n = facingOf(s, clamp(v, 0.02, 0.98), a, flip), way = o.lie?.(p, n, a) ?? [0, -1, 0];
    // (in clumps, each leaning its own way)
    const swirl = 0.35 * Math.sin(p[0] * 31 + p[1] * 17) + 0.35 * Math.sin(p[1] * 41 - p[2] * 29);
    const wx = way[0] + swirl + (rand() - 0.5) * 0.5, wy = way[1], wz = way[2] + swirl * 0.5 + (rand() - 0.5) * 0.4, into = wx * n[0] + wy * n[1] + wz * n[2];
    const lie = unit(wx - n[0] * into, wy - n[1] * into, wz - n[2] * into); // (along the skin, never into it)
    tuft(g, p, n, lie, o.long * (0.6 + 0.8 * rand()), o.wide * (0.7 + 0.6 * rand()), tone(rand, o.light, o.grey), o.stands ?? 0.55);
  }
}

/** A lock: long hair, from a root and off the way it's set, falling, kept off his head, neck and shoulders. */
function lock(g: Shape, from: V, set: V, long: number, thick: number, c: V, rand: () => number, curl = 1, pieces = 8): void {
  const step = long / pieces, line: V[] = [from], turn = rand() * 6.28, waves = 9 + rand() * 9;
  let d: V = set, p = from;
  for (let k = 1; k <= pieces; k++) {
    d = unit(d[0], d[1] - 0.55, d[2]);
    const w = curl * 0.17 * Math.sin(turn + (k * step) * waves * 5), w2 = curl * 0.17 * Math.cos(turn * 1.7 + (k * step) * waves * 4);
    p = keptOff([p[0] + (d[0] + w) * step, p[1] + d[1] * step, p[2] + (d[2] + w2) * step], thick * 0.6);
    line.push(p);
  }
  const low = mix(ROOT, c, 0.45), high = mix(c, TONES[2], 0.35);
  rod(g, line, line.map((_, k) => thick * (k === 0 ? 0.7 : 1) * Math.sqrt(Math.max(0.02, 1 - (k / pieces) ** 2.4))), (t) => (t < 0.4 ? mix(low, c, t / 0.4) : mix(c, high, (t - 0.4) / 0.6)), 4);
}
/** How far out hair hangs at each height of the head's: its own bulk, the neck, and over the shoulders and chest. */
const KEEPS: readonly (readonly [y: number, side: number, front: number, back: number])[] = [
  [0.37, 0.0, 0.0, 0.0], [0.358, 0.045, 0.045, 0.05], [0.338, 0.08, 0.085, 0.09], [0.305, 0.11, 0.12, 0.128], [0.255, 0.133, 0.142, 0.152], [0.17, 0.142, 0.148, 0.165], [0.08, 0.14, 0.13, 0.165], [0.0, 0.17, 0.15, 0.18],
  [-0.06, 0.24, 0.19, 0.2], [-0.14, 0.34, 0.225, 0.225], [-0.4, 0.37, 0.28, 0.25],
];
function keptOff(p: V, by: number): V {
  let k = 0;
  while (k < KEEPS.length - 2 && KEEPS[k + 1][0] > p[1]) k++;
  const [a, b] = [KEEPS[k], KEEPS[k + 1]], t = clamp((a[0] - p[1]) / (a[0] - b[0]));
  const side = a[1] + (b[1] - a[1]) * t + by, fore = (p[2] < 0 ? a[2] + (b[2] - a[2]) * t : a[3] + (b[3] - a[3]) * t) + by;
  const out = Math.hypot(p[0] / side, p[2] / fore);
  return out >= 1 || out < 1e-6 ? p : [p[0] / out, p[1], p[2] / out];
}

// --- his parts, each from its own joint (human.ts PARTS: hips, neck, shoulders, elbows, knees, ankles)

const UNDER = mix(rgb(HAIR.dark), rgb(SKIN_DARK), 0.35);

function* torso(rand: () => number): Generator<void, Shape> {
  const g = new Shape();
  const trunk = through([[-0.13, 0.17, 0.15, 0.01], [-0.06, 0.25, 0.205, -0.005], [0.03, 0.285, 0.25, -0.03], [0.13, 0.3, 0.28, -0.052], [0.24, 0.3, 0.268, -0.045], [0.35, 0.318, 0.24, -0.02], [0.45, 0.35, 0.228, 0.0], [0.54, 0.358, 0.212, 0.012], [0.61, 0.305, 0.178, 0.022], [0.66, 0.2, 0.145, 0.02], [0.75, 0.115, 0.115, 0.004]]);
  skinOver(g, trunk, 30, 34, -1, (_, a, p) => mix(UNDER, rgb(SKIN), clamp(0.55 * rise(0.75, 0.95, Math.cos(a)) * rise(0.02, 0.2, p[1]))));
  yield;
  const back = (a: number) => rise(-0.2, 0.9, -Math.cos(a));
  yield* coat(g, trunk, -1, rand, 3400, {
    long: 0.085, wide: 0.0065, stands: 0.42,
    grows: (_, a, p) => (p[1] < -0.02 ? 0 : clamp(0.85 + 0.4 * back(a) + 0.35 * rise(0.3, 0.45, p[1]))),
    // (in towards the middle down his front, and out over his shoulders)
    lie: (p, _, a) => [Math.cos(a) > 0 ? -p[0] * 1.6 : p[0] * 0.8, -1, 0],
  });
  // his trousers' top, sagging under the belly, and the rope that holds them up
  const waist = through([[0.055, 0.293, 0.262, -0.036], [0.02, 0.296, 0.262, -0.033], [-0.05, 0.272, 0.23, -0.01], [-0.12, 0.225, 0.19, 0.004], [-0.17, 0.12, 0.12, 0.01]]);
  skinOver(g, waist, 9, 34, 1, (v, a) => mix(rgb(CLOTH), rgb(CLOTH_WORN), clamp(0.35 + 0.35 * Math.sin(a * 9 + v * 11) * Math.sin(v * 17))));
  const round = Array.from({ length: 33 }, (_, k): V => { const p = waist(0.1, (k / 32) * Math.PI * 2); return [p[0] * 1.02, p[1] + 0.004 * Math.sin(k * 2.4), -0.034 + (p[2] + 0.034) * 1.02]; });
  rod(g, round, round.map(() => 0.0125), (t) => mix(rgb(ROPE), rgb(0x6b5836), 0.5 + 0.5 * Math.sin(t * 260)), 6);
  const knot = waist(0.1, 0.12);
  ball(g, [knot[0], knot[1], knot[2] - 0.012], [0.026, 0.02, 0.018], rgb(ROPE));
  for (const s of [-1, 1]) rod(g, [knot, [knot[0] + s * 0.022, knot[1] - 0.05, knot[2] - 0.022], [knot[0] + s * 0.036, knot[1] - 0.15, knot[2] - 0.004]], [0.011, 0.0105, 0.013], () => rgb(ROPE), 6);
  return g;
}

/** Whose face he has, under it all. */
const FACE: Appearance = { ...defaults, skin: "Peach", face: "Angular", eyes: "Green", hair: "Bald", dye: "Espresso" };
function* head(rand: () => number): Generator<void, Shape> {
  const g = new Shape(), red = rgb(SKIN_RED), dark = rgb(SKIN_DARK);
  // neck and skull: a heavy jaw, a broad brow
  const skull: Surface = (v, a) => {
    const t = v * Math.PI, y = Math.cos(t), r = Math.sin(t), front = Math.max(0, Math.cos(a)), side = Math.abs(Math.sin(a));
    const jaw = 1 + 0.1 * rise(0.1, -0.75, y) * (0.4 + side), brow = 0.012 * Math.exp(-(((y - 0.24) / 0.13) ** 2)) * front ** 2, socket = -0.016 * Math.exp(-(((y - 0.03) / 0.12) ** 2)) * Math.exp(-(((side - 0.38) / 0.2) ** 2)) * front;
    const cheek = 0.011 * Math.exp(-(((y + 0.2) / 0.16) ** 2)) * Math.exp(-(((side - 0.6) / 0.22) ** 2)) * front, flat = 1 - 0.07 * front ** 3;
    const out = brow + socket + cheek;
    return [Math.sin(a) * r * (0.121 * jaw + out), 0.175 + y * 0.158, -Math.cos(a) * r * (0.143 * flat * jaw + out) + 0.004];
  };
  skinOver(g, through([[-0.06, 0.12, 0.12, 0.01], [0.0, 0.1, 0.105, 0.008], [0.07, 0.094, 0.1, 0.004], [0.13, 0.09, 0.1, 0]]), 6, 18, -1, () => dark);
  // his scalp and the back of his head, dark under all that hair; the face itself is a person's (avatar.ts), his size
  skinOver(g, (v, a) => { const p = skull(v, a), c = Math.cos(a), in_ = 1 - 0.16 * rise(0.05, 0.4, c) * rise(0.3, 0.24, p[1]); return [p[0] * in_, p[1], p[2] * in_]; }, 16, 24, 1, () => mix(ROOT, TONES[0], 0.6));
  yield;
  const face = lighter(yield* portraitJob(FACE), (_x, y, z) => (z > -0.06 || y > 0.2 ? 0.012 : 0.0032));
  yield;
  g.add(face, (p, c) => {
    const q: V = [p[0] * 1.3, p[1] * 1.27 + 0.014, p[2] * 1.16 - 0.004];
    // a great nose, broken once and red with the weather, and his cheeks the same
    const nose = Math.exp(-((q[0] / 0.026) ** 2) - ((q[1] - 0.139) / (q[1] > 0.139 ? 0.03 : 0.014)) ** 2) * rise(-0.1, -0.13, q[2]);
    const cheek = Math.exp(-(((q[1] - 0.15) / 0.024) ** 2) - ((Math.abs(q[0]) - 0.066) / 0.028) ** 2) * rise(-0.04, -0.09, q[2]);
    const scalp = Math.max(rise(0.292, 0.306, q[1]), rise(-0.05, 0, q[2]) * rise(0.09, 0.12, q[1]));
    return [[q[0] * (1 + 0.6 * nose) * (1 - 0.1 * scalp) + 0.004 * nose, q[1] - 0.004 * nose - 0.012 * scalp, (q[2] - 0.024 * nose) * (1 - 0.1 * scalp)],
      mix(mix(c, mix(c, red, 0.75), clamp(0.7 * nose + 0.55 * cheek)), mix(ROOT, TONES[0], 0.6), scalp)];
  });
  yield;
  // eyebrows: a hedge of them
  for (const s of [-1, 1]) for (let k = 0; k < 46; k++) {
    const t = k / 45, x = s * (0.012 + 0.066 * t), y = 0.2025 + 0.011 * Math.sin(t * 2.5) + (rand() - 0.5) * 0.013;
    tuft(g, [x, y, -0.123 + 3.4 * x * x], unit(x * 4, 0.35, -1), unit(s * (0.55 + t), 0.35 - 0.75 * t, -0.35), 0.026 + 0.016 * rand(), 0.0036, tone(rand, 0.15, 0.12), 0.55);
  }
  // the short hair of his cheeks, up to his eyes nearly, and his neck
  yield* coat(g, skull, 1, rand, 620, {
    long: 0.04, wide: 0.0045, stands: 0.5, light: 0.45, grey: 0.1,
    grows: (_, a, p) => (Math.cos(a) < -0.2 ? 0 : p[1] < 0.075 ? 1 : p[1] < 0.14 && Math.abs(p[0]) > 0.052 + 0.2 * Math.max(0, p[1] - 0.115) ? 0.95 : 0),
    lie: (p) => [p[0] * 2.5, -1, 0],
  });
  // the beard: down over his chest, thickest at the chin
  for (let k = 0; k < 210; k++) {
    if (k % 20 === 19) yield;
    const a = (rand() + rand() - 1) * 1.75, low = rand(), v = 0.715 + 0.2 * low - 0.1 * rise(0.7, 1.6, Math.abs(a)), p = skull(v, a);
    const chin = Math.max(0, Math.cos(a * 0.9)), long = (0.13 + 0.25 * chin) * (0.75 + 0.45 * rand());
    if (Math.abs(p[0]) < 0.034 && p[1] > 0.082) continue; // (not over his lip)
    lock(g, p, unit(p[0] * 5, 0.05 - 0.4 * low, p[2] * (5 + 3 * chin)), long, 0.0105 + 0.006 * rand(), tone(rand, 0.4, 0.04 + 0.16 * rise(0.06, 0.02, Math.abs(p[0]))), rand, 1.2);
  }
  // the moustache, parted, out over the beard
  for (const s of [-1, 1]) for (let k = 0; k < 26; k++) {
    const t = rand(), x = s * (0.004 + 0.032 * t);
    lock(g, [x, 0.112 + 0.008 * rand(), -0.137 + 0.012 * t], unit(s * (0.9 + 0.5 * rand()), -0.45 - 0.4 * rand(), -0.6), 0.07 + 0.055 * rand(), 0.0062 + 0.003 * rand(), tone(rand, 0.45, 0.12), rand, 0.7, 6);
  }
  // and the mane: from a low hairline, back off his face and down past his shoulders
  for (let k = 0; k < 330; k++) {
    if (k % 20 === 19) yield;
    const a = rand() * Math.PI * 2, front = Math.cos(a), lowest = front > 0.35 ? 0.3 - 0.06 * front : 0.52 + 0.14 * rise(0.35, -0.4, front);
    const v = Math.sqrt(rand()) * lowest, p = skull(v, a), part = p[0] >= 0 ? 1 : -1;
    const n = facingOf(skull, clamp(v, 0.02, 0.98), a, 1), fore = rise(-0.02, -0.11, p[2]);
    const set = unit(n[0] * 0.8 + part * (0.35 + 1.1 * fore), n[1] * 0.75 + 0.12 * fore, n[2] * 0.8 + 0.15 + 0.75 * fore);
    lock(g, p, set, (0.26 + 0.24 * rand()) * (1 - 0.18 * fore), 0.0125 + 0.0075 * rand(), tone(rand, 0.32, 0.05), rand, 1);
  }
  return g;
}

const OUT = 0.105; // metres his arms hang out past an ordinary man's: there's more of him
function* upperArm(side: number, rand: () => number): Generator<void, Shape> {
  const g = new Shape(), x = side * OUT;
  const s = through([[0.045, 0.03, 0.035, 0, -side * 0.03], [0.025, 0.08, 0.09, 0, -side * 0.02], [-0.02, 0.113, 0.12], [-0.09, 0.118, 0.124], [-0.17, 0.105, 0.112, -0.004], [-0.26, 0.09, 0.094], [-0.34, 0.082, 0.084, 0.012], [-0.375, 0.05, 0.055, 0.016]], x);
  skinOver(g, s, 14, 20, 1, () => UNDER);
  yield* coat(g, s, 1, rand, 900, { long: 0.085, wide: 0.0064, stands: 0.42, lie: (p) => [side * 0.35 + (p[0] - x), -1, 0.25] });
  return g;
}
function* foreArm(side: number, rand: () => number): Generator<void, Shape> {
  const g = new Shape(), x = side * OUT, skin = rgb(SKIN);
  const s = through([[0.05, 0.045, 0.05, 0.0], [0.015, 0.08, 0.084], [-0.06, 0.092, 0.095, -0.006], [-0.14, 0.08, 0.083, -0.006], [-0.21, 0.06, 0.064, -0.004], [-0.25, 0.05, 0.057, -0.004], [-0.275, 0.038, 0.05, -0.004]], x);
  skinOver(g, s, 12, 18, 1, (v) => mix(UNDER, mix(skin, UNDER, 0.4), rise(0.7, 1, v)));
  yield* coat(g, s, 1, rand, 760, { long: 0.078, wide: 0.0058, stands: 0.4, lie: (p) => [side * 0.25 + (p[0] - x), -1, 0.35] });
  // the hand: a palm, four fingers half closed and a thumb, its back to the outside
  ball(g, [x, -0.315, -0.006], [0.036, 0.062, 0.056], (n) => mix(skin, rgb(SKIN_RED), 0.25 + 0.2 * n[0] * -side), 14, 9);
  const nail = rgb(0xcbb39a);
  for (let f = 0; f < 4; f++) {
    const z = -0.05 + f * 0.0275, long = [0.88, 1, 0.95, 0.76][f], w = [0.0148, 0.0155, 0.0148, 0.013][f];
    const line: V[] = [[x + side * 0.008, -0.352, z], [x + side * 0.006, -0.352 - 0.04 * long, z - 0.002], [x - side * 0.012, -0.352 - 0.075 * long, z - 0.003], [x - side * 0.036, -0.352 - 0.093 * long, z - 0.003]];
    rod(g, line, [w * 1.05, w, w * 0.95, w * 0.8], (t) => mix(skin, rgb(SKIN_RED), 0.2 + 0.25 * t), 8);
    ball(g, [line[1][0] + side * 0.004, line[1][1], line[1][2]], [w * 0.95, w, w * 0.98], mix(skin, rgb(SKIN_RED), 0.45), 8, 6); // (a knuckle)
    ball(g, [line[3][0] + side * 0.008, line[3][1] - 0.007, z - 0.003], [0.008, 0.005, w * 0.62], nail, 8, 5);
  }
  rod(g, [[x - side * 0.004, -0.288, -0.048], [x - side * 0.012, -0.325, -0.076], [x - side * 0.024, -0.362, -0.082], [x - side * 0.032, -0.388, -0.076]], [0.021, 0.0185, 0.0165, 0.013], (t) => mix(skin, rgb(SKIN_RED), 0.2 + 0.25 * t), 8);
  // hair on the back of it, and the fingers
  for (let k = 0; k < 70; k++) {
    const y = -0.262 - 0.1 * rand(), z = -0.05 + 0.085 * rand(), low = clamp((-0.262 - y) / 0.1);
    tuft(g, [x + side * (0.036 - 0.012 * low), y, z], unit(side, 0, (z + 0.006) * 5), unit(side * 0.1, -1, 0.2), 0.034, 0.0048, tone(rand, 0.35), 0.4);
  }
  return g;
}

const APART = 0.045; // metres his legs are wider set
const patched = (v: number, a: number): V => mix(rgb(CLOTH), rgb(CLOTH_WORN), clamp(0.3 + 0.3 * Math.sin(a * 5 + v * 9) * Math.cos(v * 23 - a * 2)));
function thigh(side: number): Shape {
  const g = new Shape();
  skinOver(g, through([[0.06, 0.06, 0.08], [0.02, 0.135, 0.16], [-0.08, 0.152, 0.17], [-0.2, 0.138, 0.152], [-0.33, 0.12, 0.128, -0.004], [-0.44, 0.112, 0.118, -0.006], [-0.49, 0.075, 0.08, -0.004]], side * APART), 16, 20, 1, patched);
  return g;
}
function* shin(side: number, rand: () => number): Generator<void, Shape> {
  const g = new Shape(), x = side * APART;
  const leg = through([[0.06, 0.05, 0.06], [-0.02, 0.1, 0.106, 0.006], [-0.14, 0.1, 0.112, 0.016], [-0.24, 0.078, 0.084, 0.012], [-0.32, 0.058, 0.063, 0.006], [-0.375, 0.052, 0.062, 0.004], [-0.4, 0.045, 0.055, 0.0]], x);
  skinOver(g, leg, 12, 18, 1, () => UNDER);
  yield* coat(g, leg, 1, rand, 760, { long: 0.082, wide: 0.006, stands: 0.4, grows: (_, __, p) => (p[1] < -0.12 && p[1] > -0.33 ? 1 : 0), lie: (p) => [(p[0] - x) * 2, -1, 0.2] });
  // the trouser leg, torn off below the knee, and the knee of it
  ball(g, [x, -0.005, 0.002], [0.108, 0.1, 0.112], (n) => patched(0.5 - n[1] * 0.2, Math.atan2(n[0], -n[2])), 16, 10);
  const cuff = (a: number) => -0.185 - 0.026 * Math.abs(Math.sin(a * 3.5 + side)) - 0.014 * Math.sin(a * 11);
  skinOver(g, (v, a) => { const y = 0.05 + (cuff(a) - 0.05) * v, w = 0.112 + 0.012 * Math.sin(v * 3) + 0.004 * Math.sin(v * 21 + a * 3); return [x + Math.sin(a) * w, y, 0.006 - Math.cos(a) * w * 1.07]; }, 10, 30, 1, patched);
  return g;
}
function* foot(side: number, rand: () => number): Generator<void, Shape> {
  const g = new Shape(), x = side * APART, skin = rgb(SKIN), sole = mix(skin, rgb(0x3a2a20), 0.5);
  // (from the ankle: the ground's 0.1 m under it) heel to the ball of it, then the toes
  const long: Surface = (v, a) => {
    const z = 0.085 - 0.24 * v, tall = 0.05 + 0.045 * rise(0.75, 0.15, v) - 0.012 * rise(0.6, 1, v), wide = 0.043 + 0.026 * rise(0.2, 0.95, v) - 0.012 * rise(0.12, 0, v), end = Math.sqrt(clamp(1 - Math.max(0, (Math.abs(v - 0.5) - 0.42) / 0.08) ** 2));
    const up = Math.cos(a);
    return [x + side * 0.012 * v + Math.sin(a) * wide * (0.35 + 0.65 * end), -0.1 + tall * 0.5 + (up > 0 ? up : up * 0.98) * tall * 0.5 * (0.3 + 0.7 * end), z];
  };
  skinOver(g, long, 16, 16, -1, (_, a) => (Math.cos(a) < -0.4 ? sole : mix(skin, rgb(SKIN_RED), 0.15)));
  ball(g, [x, -0.045, 0.02], [0.05, 0.062, 0.06], mix(skin, UNDER, 0.3), 12, 8);
  for (let t = 0; t < 5; t++) {
    // (the big one's on the inside)
    const across = x - side * (0.05 - t * 0.0265) + side * 0.012, w = [0.0205, 0.0145, 0.0135, 0.0125, 0.0115][t], reach = [0.052, 0.052, 0.046, 0.038, 0.028][t], z = -0.142 + [0.004, 0, 0.004, 0.012, 0.024][t];
    rod(g, [[across, -0.076, z], [across, -0.074, z - reach * 0.5], [across, -0.083, z - reach]], [w, w * 1.02, w * 0.9], (k) => mix(skin, rgb(SKIN_RED), 0.2 + 0.3 * k), 8);
    ball(g, [across, -0.083, z - reach], [w * 0.9, w * 0.85, w * 0.75], mix(skin, rgb(SKIN_RED), 0.45), 8, 6);
    ball(g, [across, -0.083 + w * 0.62, z - reach - w * 0.2], [w * 0.62, w * 0.25, w * 0.6], rgb(0xbfa588), 8, 5);
  }
  for (let k = 0; k < 90; k++) {
    if (k % 45 === 44) yield;
    const v = 0.28 + 0.66 * rand(), a = (rand() - 0.5) * 2.1, p = long(v, a);
    tuft(g, p, facingOf(long, v, a, -1), unit((p[0] - x) * 3, 0.12, -1), 0.034, 0.005, tone(rand), 0.45);
  }
  return g;
}

/** What joint each part hangs from, by a part of the figure's that hangs there already (human.ts). */
type Figure = { group: THREE.Group; animate: (phase: number) => void };

/** His parts, by the joint each hangs from. */
export type Shaggy = Record<string, THREE.BufferGeometry>;
/** Make him, a little at a time: on a thread of its own where there's one (tailor.ts). */
export function* shaggyParts(): Job<Shaggy> {
  const rand = dice(77), made: Shaggy = {};
  made.torso = (yield* torso(rand)).geometry();
  made.head = (yield* head(rand)).geometry();
  for (const [name, side] of [["left", -1], ["right", 1]] as const) {
    made[`${name}Arm`] = (yield* upperArm(side, rand)).geometry();
    made[`${name}Elbow`] = (yield* foreArm(side, rand)).geometry();
    made[`${name}Leg`] = thigh(side).geometry();
    yield;
    made[`${name}Shin`] = (yield* shin(side, rand)).geometry();
    made[`${name}Ankle`] = (yield* foot(side, rand)).geometry();
    yield;
  }
  return made;
}
/** Put him on the figure `f`: its own parts put away under his. */
export function wearShaggy(f: Figure, made: Shaggy): void {
  const joints = Object.keys(made).map((name) => { const o = f.group.getObjectByName(name)!; return /Elbow|Ankle/.test(name) ? o : o.parent!; });
  f.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.visible = false; });
  Object.entries(made).forEach(([name, g], k) => {
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }));
    m.name = `shaggy:${name}`;
    m.castShadow = true;
    joints[k].add(m);
  });
  f.group.userData.cullRadius = 4;
  f.group.userData.drape ??= () => {};
}

const UP = new THREE.Vector3(0, 1, 0), ACROSS = new THREE.Vector3(1, 0, 0), FORWARD = new THREE.Vector3(0, 0, 1);
const turn = new THREE.Quaternion(), tip = new THREE.Quaternion(), roll = new THREE.Quaternion(), middle = new THREE.Vector3();
/** Knocked down, or thrown: the figure where the crowd's own would be (human.ts update). `limbs` in the crowd's order. */
export function layShaggy(f: Figure, pose: PedestrianPose, ground: number, scale: number): void {
  f.animate(0); // (stood straight, then bent as he's been thrown)
  const rag = pose.rag;
  f.group.scale.setScalar(scale);
  if (!rag) {
    f.group.position.set(pose.x, ground + 0.2 * scale * pose.fallen, pose.z);
    f.group.quaternion.setFromAxisAngle(UP, pose.heading).multiply(tip.setFromAxisAngle(ACROSS, (-Math.PI / 2) * pose.fallen));
    return;
  }
  f.group.quaternion.copy(turn.setFromAxisAngle(UP, rag.heading)).multiply(tip.setFromAxisAngle(ACROSS, rag.pitch)).multiply(roll.setFromAxisAngle(FORWARD, rag.roll));
  f.group.position.set(rag.x, rag.y, rag.z).add(middle.set(0, -0.9 * scale, 0).applyQuaternion(f.group.quaternion));
  ["leftLeg", "rightLeg", "torso", "leftArm", "rightArm", "head"].forEach((name, k) => {
    const j = f.group.getObjectByName(name)!.parent!, side = Math.sign(j.position.x), loose = side ? 1 : 0.35;
    j.rotation.set(rag.limbs[k].angle * loose, 0, rag.limbs[(k + 3) % rag.limbs.length].angle * 0.5 * loose * (1 - rag.lying) + side * rag.limbs[k].out * rag.lying);
  });
}

/** Whether he can be drawn so: whole. (With an arm off, he's drawn as the rest of the crowd are: severed.ts.) */
export const whole = (p: PedestrianPose): boolean => !p.rag?.off?.some(Boolean);
