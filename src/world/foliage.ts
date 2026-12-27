/**
 * What a tree or a bush looks like, once, for the web game and the native ports: sprays of leaves painted here into one
 * small picture (no image file to load), and each plant's shape: puffs of those sprays over a dark core, on a trunk, in
 * four strengths, from the one beside you to the one across the valley. The web game draws them in grove.ts, the native
 * ones in ports/core/src/plants.cpp.
 */

export const LEAF_ATLAS = 512; // pixels a side: four sprays, 256 each
const TILE = LEAF_ATLAS / 2;
/** Which spray is where: across then down. */
export const SPRAYS = { broad: 0, twigs: 1, needles: 2, shrub: 3 } as const;

function random(seed: number) {
  let s = seed | 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;
}

/** The sprays, sRGB with their outline in the alpha: greys and pale greens, that a plant's own green is multiplied by. */
export function leafAtlas(): Uint8Array {
  const px = new Uint8Array(LEAF_ATLAS * LEAF_ATLAS * 4);
  // (clear pixels are leaf-coloured too: black ones would darken every leaf's edge as the picture's made smaller)
  for (let i = 0; i < px.length; i += 4) (px[i] = 150), (px[i + 1] = 158), (px[i + 2] = 120);
  let tx = 0, ty = 0;
  const dot = (x: number, y: number, r: number, g: number, b: number) => {
    const i = Math.floor(x), j = Math.floor(y);
    if (i < 1 || j < 1 || i >= TILE - 1 || j >= TILE - 1) return; // (a clear edge round each, so none shows in its neighbour)
    const at = ((ty + j) * LEAF_ATLAS + tx + i) * 4;
    px[at] = Math.min(255, r);
    px[at + 1] = Math.min(255, g);
    px[at + 2] = Math.min(255, b);
    px[at + 3] = 255;
  };
  /** One leaf from its stalk at (x, y), pointing along `a` (0 up), its midrib pale and one side of it in shade. */
  const leaf = (x: number, y: number, a: number, length: number, width: number, light: number, yellow: number) => {
    const s = Math.sin(a), c = -Math.cos(a);
    for (let t = 0; t <= length; t += 0.7) {
      const k = t / length, half = width * 1.9 * k ** 0.62 * (1 - k) ** 0.72;
      for (let u = -half; u <= half; u += 0.7) {
        const vein = Math.abs(u) < 0.45 ? 1.16 : Math.abs(((t + Math.abs(u) * 0.8) % 3.4) - 1.7) < 0.35 ? 0.93 : 1;
        const v = light * (u > 0 ? 1.05 : 0.86) * (0.86 + 0.2 * k) * vein;
        dot(x + s * t - c * u, y + c * t + s * u, v * (0.94 + yellow * 0.34), v, v * (0.74 - yellow * 0.2));
      }
    }
  };
  const twig = (x: number, y: number, a: number, length: number, w: number) => {
    for (let t = 0; t <= length; t += 0.7)
      for (let u = -w; u <= w; u += 0.7) dot(x + Math.sin(a) * t - Math.cos(a) * u, y - Math.cos(a) * t - Math.sin(a) * u, 104, 88, 66);
  };
  const at = (tile: number) => ((tx = (tile % 2) * TILE), (ty = Math.floor(tile / 2) * TILE));

  // a thick bunch of broad leaves, the ones underneath in shade
  at(SPRAYS.broad);
  let r = random(77);
  for (let i = 0; i < 1250; i++) {
    const a = r() * Math.PI * 2, edge = 100 + 12 * Math.sin(3 * a + 1) + 9 * Math.sin(5 * a + 2.2) + 6 * Math.sin(9 * a);
    const d = edge * Math.sqrt(r()) * 0.93, late = i / 1250;
    leaf(TILE / 2 + Math.sin(a) * d * 0.94, TILE / 2 - Math.cos(a) * d * 0.94, a + (r() - 0.5) * 1.9, 8.5 + r() * 5, 3 + r() * 1.5, 112 + 112 * late + r() * 26, r() ** 3);
  }

  // twigs reaching out, their leaves in two rows with sky between them
  at(SPRAYS.twigs);
  r = random(191);
  for (let k = 0; k < 9; k++) {
    const a = (k - 4) * 0.27 + (r() - 0.5) * 0.12, length = 205 * (1 - 0.09 * Math.abs(k - 4)) * (0.82 + r() * 0.2);
    twig(TILE / 2, TILE - 6, a, length, 0.7);
    for (let t = 7; t < length; t += 2.9) {
      const side = r() < 0.5 ? 1 : -1;
      leaf(TILE / 2 + Math.sin(a) * t, TILE - 6 - Math.cos(a) * t, a + side * (0.5 + r() * 0.75), 10 + r() * 6, 3.5 + r() * 1.4, 138 + r() * 92, r() ** 3);
    }
    leaf(TILE / 2 + Math.sin(a) * length, TILE - 6 - Math.cos(a) * length, a, 14, 4.2, 214, 0.2);
  }

  // a fir's branch, seen from above: a stem, its shoots either side, every one thick with needles
  at(SPRAYS.needles);
  r = random(303);
  twig(TILE / 2, TILE - 4, 0, TILE - 26, 1.6);
  const needles = (x: number, y: number, a: number, length: number) => {
    for (let t = 0; t < length; t += 1.7)
      for (const side of [-1, 1]) {
        const b = a + side * (0.62 + r() * 0.35), long = (6.5 + r() * 3.5) * (1 - 0.45 * (t / length)), light = 118 + r() * 104;
        for (let u = 0; u < long; u += 0.7) dot(x + Math.sin(a) * t + Math.sin(b) * u, y - Math.cos(a) * t - Math.cos(b) * u, light * 0.86, light, light * 0.86);
      }
  };
  for (let t = 10; t < TILE - 34; t += 8.5)
    for (const side of [-1, 1]) {
      const reach = (TILE / 2 - 14) * Math.min(1, (TILE - 20 - t) / 150) * (0.8 + r() * 0.24);
      needles(TILE / 2, TILE - 6 - t, side * (0.92 + r() * 0.2), reach);
    }
  needles(TILE / 2, 44, 0, 30);

  // a shrub's small leaves, thick at the foot, shoots standing out of the top
  at(SPRAYS.shrub);
  r = random(411);
  for (let k = 0; k < 17; k++) {
    const x = TILE * (0.2 + 0.6 * r()), length = 96 + r() * 88, a = (x / TILE - 0.5) * 1.1 + (r() - 0.5) * 0.4;
    twig(x, TILE - 14, a, length, 0.8);
    for (let t = 20; t < length; t += 4.4) leaf(x + Math.sin(a) * t, TILE - 14 - Math.cos(a) * t, a + (r() < 0.5 ? 1 : -1) * (0.4 + r() * 0.8), 9 + r() * 5, 3.2 + r(), 126 + r() * 84, r() ** 2);
  }
  for (let i = 0; i < 560; i++) {
    const a = (r() - 0.5) * Math.PI * 1.06, d = Math.sqrt(r()) * (94 + 10 * Math.sin(6 * a)), late = i / 560;
    leaf(TILE / 2 + Math.sin(a) * d * 1.12, TILE - 52 - Math.cos(a) * d * 1.05 + 28 * r(), a + (r() - 0.5) * 2, 9 + r() * 6, 3.3 + r() * 1.5, 104 + 116 * late + r() * 28, r() ** 2);
  }
  return px;
}

type P3 = [number, number, number];
export type Plant = "broad" | "spreading" | "conifer" | "bush";
export const PLANTS: readonly Plant[] = ["broad", "spreading", "conifer", "bush"];
/** How far off each strength of a plant is drawn to, metres (the last: as far as plants are drawn at all). */
export const PLANT_REACH = [36, 115, 320] as const;

/** Which a tree is, by where it stands: firs keep together in plantations, the rest one shape or the other. */
export function plantAt(x: number, z: number, height: number): Plant {
  const stand = Math.sin(x * 0.021 + 1.7) * Math.cos(z * 0.017 - 0.6) + 0.3 * Math.sin(x * 0.11 + z * 0.09);
  if (height > 6 && stand > 0.72) return "conifer";
  return Math.floor(Math.abs(x) * 3.1 + Math.abs(z) * 5.3) % 2 ? "spreading" : "broad";
}

/** Each kind's green (sRGB), and how far one plant's strays from the next: told by two numbers from 0 to 1. In linear
 * light, and never below nought (a quarter of the trees were black: their lightness was moved in linear light by the
 * steps meant for sRGB). */
export const PLANT_GREENS: Record<Plant, number> = { broad: 0x4b642f, spreading: 0x566a34, conifer: 0x2f4a35, bush: 0x4a6338 };
export function plantTint(plant: Plant, one: number, two: number): P3 {
  const hex = PLANT_GREENS[plant], light = 0.74 + 0.5 * one;
  const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return [lin((hex >> 16) / 255) * light * (0.8 + 0.3 * two), lin(((hex >> 8) & 255) / 255) * light, lin((hex & 255) / 255) * light * (1.15 - 0.3 * two)];
}

/** What a vertex is, in the number a native vertex carries (skins.ts skinCode's place; below nought): a leafy card, its
 * colour then u, v and how light it is in there; the leaves behind them, a tree's or a shrub's; or bark, in its own colour. */
export const CARD = -1, CORE = -2, SHRUB_CORE = -2.4, BARK = -3;

export type PlantShape = { position: number[]; normal: number[]; colour: number[]; code: number[]; index: number[] };
const len = (p: P3) => Math.hypot(...p) || 1;
const unit = (p: P3): P3 => { const l = len(p); return [p[0] / l, p[1] / l, p[2] / l]; };
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// a ball of 20 faces, and of 80
const G = (1 + Math.sqrt(5)) / 2;
const BALL: P3[] = ([[-1, G, 0], [1, G, 0], [-1, -G, 0], [1, -G, 0], [0, -1, G], [0, 1, G], [0, -1, -G], [0, 1, -G], [G, 0, -1], [G, 0, 1], [-G, 0, -1], [-G, 0, 1]] as P3[]).map(unit);
const FACES = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
function ball(fine: boolean): { points: P3[]; faces: number[] } {
  if (!fine) return { points: BALL, faces: FACES };
  const points = BALL.slice(), faces: number[] = [], seen = new Map<string, number>();
  const middle = (a: number, b: number) => {
    const key = a < b ? `${a}_${b}` : `${b}_${a}`;
    let k = seen.get(key);
    if (k === undefined) {
      k = points.push(unit([points[a][0] + points[b][0], points[a][1] + points[b][1], points[a][2] + points[b][2]])) - 1;
      seen.set(key, k);
    }
    return k;
  };
  for (let i = 0; i < FACES.length; i += 3) {
    const [a, b, c] = [FACES[i], FACES[i + 1], FACES[i + 2]], ab = middle(a, b), bc = middle(b, c), ca = middle(c, a);
    faces.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca);
  }
  return { points, faces };
}

/** Each plant's proportions, for one a metre tall: its crown's middle, half its width and height, its puffs and their size. */
const FORM: Record<Plant, { middle: number; wide: number; tall: number; puffs: number; puff: number; seed: number }> = {
  broad: { middle: 0.61, wide: 0.27, tall: 0.37, puffs: 11, puff: 0.15, seed: 31 },
  spreading: { middle: 0.6, wide: 0.34, tall: 0.33, puffs: 12, puff: 0.165, seed: 57 },
  conifer: { middle: 0.54, wide: 0.19, tall: 0.46, puffs: 0, puff: 0, seed: 83 },
  bush: { middle: 0.44, wide: 0.6, tall: 0.46, puffs: 10, puff: 0.27, seed: 101 },
};
/** A plant's instance is scaled by its crown's width across and its height up (vegetation.ts): what a width of 1 is here. */
const ACROSS: Record<Plant, number> = { broad: 0.4, spreading: 0.4, conifer: 0.4, bush: 1.3 };
const TRUNK: P3 = [0.115, 0.086, 0.06];

/** A plant one unit tall, its foot at 0, in strength 0 (beside you) to 3 (across the valley). */
export function plantShape(plant: Plant, strength: number): PlantShape {
  const f = FORM[plant], rand = random(f.seed), out: PlantShape = { position: [], normal: [], colour: [], code: [], index: [] };
  const across = 1 / ACROSS[plant], middle: P3 = [0, f.middle, 0];
  const vertex = (p: P3, n: P3, c: P3, code: number) => {
    out.position.push(p[0] * across, p[1], p[2] * across);
    // (the normal for the shape as it'll stand once it's scaled: its instance's scaling is undone where it's drawn)
    const m = unit(n);
    out.normal.push(m[0] / across, m[1], m[2] / across);
    out.colour.push(...c);
    out.code.push(code);
    return out.code.length - 1;
  };
  /** How much light gets to a leaf there: least inside the crown and under it. */
  const lit = (p: P3) => {
    const d = Math.hypot((p[0] - middle[0]) / f.wide, (p[1] - middle[1]) / f.tall, (p[2] - middle[2]) / f.wide);
    return Math.min(1, 0.3 + 0.55 * Math.min(1, d) ** 2 + 0.24 * Math.max(-0.6, (p[1] - middle[1]) / f.tall));
  };
  const card = (at: P3, facing: P3, shade: P3, half: number, spray: number, roll: number) => {
    const n = unit(facing), side = unit(cross(Math.abs(n[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0], n)), up = cross(n, side);
    const c = Math.cos(roll), s = Math.sin(roll), u0 = (spray % 2) / 2, v0 = Math.floor(spray / 2) / 2;
    const k = out.code.length;
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const x = (a * c - b * s) * half, y = (a * s + b * c) * half;
      const p: P3 = [at[0] + side[0] * x + up[0] * y, at[1] + side[1] * x + up[1] * y, at[2] + side[2] * x + up[2] * y];
      vertex(p, [shade[0] + (p[0] - at[0]) * 0.9, shade[1] + (p[1] - at[1]) * 0.9, shade[2] + (p[2] - at[2]) * 0.9], [u0 + (a + 1) / 4, v0 + (1 - b) / 4, lit(p)], CARD);
    }
    out.index.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  /** A lump of leaves: a ball pushed in and out, its light and its normals the crown's. */
  const lump = (at: P3, wide: number, tall: number, fine: boolean, dark: number) => {
    const b = ball(fine), k = out.code.length;
    for (const q of b.points) {
      const bump = 1 + 0.13 * Math.sin(q[0] * 7.3 + q[1] * 5.1 + f.seed) * Math.cos(q[2] * 6.7 - q[1] * 3.9) + 0.06 * Math.sin((q[0] + q[2]) * 13);
      const p: P3 = [at[0] + q[0] * wide * bump, Math.max(0, at[1] + q[1] * tall * bump), at[2] + q[2] * wide * bump];
      const l = lit(p) * dark;
      vertex(p, [q[0], q[1] * (wide / tall) + 0.12, q[2]], [l, l, l], plant === "bush" ? SHRUB_CORE : CORE);
    }
    for (const i of b.faces) out.index.push(k + i);
  };
  const trunk = (top: number, r: number, sides: number) => {
    const k = out.code.length;
    for (let i = 0; i <= sides; i++)
      for (const [y, w] of [[-0.03, 1.35], [top, 0.55]]) {
        const a = (i / sides) * Math.PI * 2;
        vertex([Math.sin(a) * r * w, y, Math.cos(a) * r * w], [Math.sin(a), 0, Math.cos(a)], TRUNK, BARK);
      }
    for (let i = 0; i < sides; i++) out.index.push(k + i * 2, k + i * 2 + 2, k + i * 2 + 1, k + i * 2 + 1, k + i * 2 + 2, k + i * 2 + 3);
  };

  if (plant === "conifer") {
    const tip = 1, foot = 0.13;
    const width = (y: number) => f.wide * ((tip - y) / (tip - foot)) ** 0.85;
    // the dark of its middle, a cone; then its branches, tier on tier, drooping
    const sides = strength > 2 ? 5 : 8, k = out.code.length, body = strength > 1 ? 1 : 0.66;
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2, jag = 1 + 0.16 * Math.sin(i * 2.4);
      vertex([Math.sin(a) * f.wide * body * jag, foot + 0.02 * Math.sin(i * 3), Math.cos(a) * f.wide * body * jag], [Math.sin(a), 0.25, Math.cos(a)], [0.42, 0.42, 0.42], CORE);
      vertex([Math.sin(a) * f.wide * body * 0.52, 0.55, Math.cos(a) * f.wide * body * 0.52], [Math.sin(a), 0.35, Math.cos(a)], [0.62, 0.62, 0.62], CORE);
      vertex([0, tip, 0], [Math.sin(a), 0.8, Math.cos(a)], [0.9, 0.9, 0.9], CORE);
    }
    for (let i = 0; i < sides; i++) {
      const a = k + i * 3, b = a + 3;
      out.index.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2);
    }
    if (strength < 3) trunk(0.3, 0.017, strength ? 4 : 6);
    const tiers = strength > 1 ? 0 : strength ? 7 : 12, round = strength ? 4 : 6;
    for (let t = 0; t < tiers; t++) {
      const y = foot + 0.05 + (0.8 * t) / tiers, w = width(y);
      for (let i = 0; i < round; i++) {
        const a = (i / round) * Math.PI * 2 + t * 1.13 + rand() * 0.4, droop = 0.3 + rand() * 0.25, half = Math.max(0.035, w * (strength ? 0.78 : 0.62));
        const out1: P3 = [Math.sin(a), 0, Math.cos(a)];
        // (laid out flat along the branch, its far end down: the needles' picture runs from the stem at its foot)
        const along = unit([out1[0], -droop, out1[2]]), n = unit(cross(cross(along, [0, 1, 0]), along));
        const at: P3 = [along[0] * half * 1.02, y + along[1] * half * 0.7, along[2] * half * 1.02];
        const side = unit(cross(along, n)), k2 = out.code.length;
        for (const [p1, q1] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const p: P3 = [at[0] + side[0] * p1 * half * 0.85 + along[0] * q1 * half, at[1] + side[1] * p1 * half * 0.85 + along[1] * q1 * half - Math.abs(p1) * half * 0.16, at[2] + side[2] * p1 * half * 0.85 + along[2] * q1 * half];
          vertex(p, [out1[0] + side[0] * p1 * 0.5, 0.75, out1[2] + side[2] * p1 * 0.5], [(p1 + 1) / 4, 0.5 + (1 - q1) / 4, Math.min(1, 0.42 + 0.3 * (q1 + 1) + 0.12 * y)], CARD);
        }
        out.index.push(k2, k2 + 1, k2 + 2, k2, k2 + 2, k2 + 3);
      }
    }
    return out;
  }

  const bush = plant === "bush";
  const spray = bush ? SPRAYS.shrub : SPRAYS.broad;
  if (!bush && strength < 3) trunk(0.5, 0.021, strength ? 4 : 7);
  if (strength > 1) {
    // from here on it's its outline that's seen: one lump, as wide as the crown
    lump(middle, f.wide * 1.06, f.tall * 1.04, strength === 2 && !bush, 1.05);
    return out;
  }
  lump(middle, f.wide * (bush ? 0.68 : 0.76), f.tall * (bush ? 0.72 : 0.78), !bush || !strength, 0.55);
  if (!strength && !bush)
    // the boughs, seen between the leaves underneath
    for (let i = 0; i < 4; i++) {
      const a = i * 1.7 + 0.4, foot: P3 = [0, 0.26 + i * 0.05, 0], end: P3 = [Math.sin(a) * f.wide * 0.7, 0.46 + i * 0.06, Math.cos(a) * f.wide * 0.7];
      const d = unit([end[0] - foot[0], end[1] - foot[1], end[2] - foot[2]]), s = unit(cross(d, [0, 1, 0])), t = cross(s, d), k = out.code.length;
      for (const [p, w] of [[foot, 0.011], [end, 0.004]] as [P3, number][])
        for (let j = 0; j <= 4; j++) {
          const b = (j / 4) * Math.PI * 2, n: P3 = [s[0] * Math.cos(b) + t[0] * Math.sin(b), s[1] * Math.cos(b) + t[1] * Math.sin(b), s[2] * Math.cos(b) + t[2] * Math.sin(b)];
          vertex([p[0] + n[0] * w, p[1] + n[1] * w, p[2] + n[2] * w], n, TRUNK, BARK);
        }
      for (let j = 0; j < 4; j++) out.index.push(k + j, k + j + 5, k + j + 1, k + j + 1, k + j + 5, k + j + 6);
    }
  const puffs = f.puffs, each = strength ? (bush ? 3 : 2) : bush ? 7 : 6;
  for (let i = 0; i < puffs; i++) {
    // spread over the crown, a few more on top than underneath
    const y = 1 - ((bush ? 1.42 : 1.72) * (i + 0.5)) / puffs, ring = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.39996 + rand() * 0.5;
    const out1: P3 = [Math.sin(a) * ring, y, Math.cos(a) * ring], size = f.puff * (0.84 + rand() * 0.34);
    const at: P3 = [out1[0] * (f.wide - size * 0.45), Math.max(size * 0.55, middle[1] + out1[1] * (f.tall - size * 0.45)), out1[2] * (f.wide - size * 0.45)];
    for (let j = 0; j < each; j++) {
      const b = j * 2.39996 + rand() * 1.2, up = strength ? 0.35 : 1 - (1.7 * (j + 0.5)) / each, r1 = Math.sqrt(Math.max(0, 1 - up * up));
      const way = unit([out1[0] * 0.9 + Math.sin(b) * r1, out1[1] * 0.55 + up, out1[2] * 0.9 + Math.cos(b) * r1]);
      const p: P3 = [at[0] + way[0] * size * 0.52, at[1] + way[1] * size * 0.52, at[2] + way[2] * size * 0.52];
      const face: P3 = [way[0] + (rand() - 0.5) * 0.9, way[1] * 0.7 + (rand() - 0.5) * 0.7, way[2] + (rand() - 0.5) * 0.9];
      const which = bush ? spray : j % 3 === 2 ? SPRAYS.twigs : spray;
      const roll = bush ? (rand() - 0.5) * 0.9 : which === SPRAYS.twigs ? (rand() - 0.5) * 1.6 : rand() * 6.28;
      card(p, face, [way[0] + out1[0] * 0.8, way[1] + out1[1] * 0.8 + 0.25, way[2] + out1[2] * 0.8], size * (strength ? 1.25 : 0.82) * (0.9 + rand() * 0.25), which, roll);
    }
  }
  return out;
}

/** The light in leaves, for both games' shaders: through them as well as off them, and never quite dark inside. */
export const FOLIAGE_GLSL = `
vec3 leafLight(vec3 base, vec3 n, vec3 toEye, vec3 toSun, vec3 direct, vec3 fill) {
  float facing = dot(n, toSun);
  float wrapped = max(0.0, (facing + 0.45) / 1.45);
  float through = pow(max(0.0, dot(-toEye, toSun)), 4.0) * (0.55 + 0.45 * max(0.0, -facing));
  return base * (direct * wrapped + fill * 1.3) + base * vec3(1.25, 1.2, 0.42) * direct * through * 0.75;
}
/** The leaves too many to draw, behind the ones that are: light and dark in clumps, whichever way that side of it faces. */
vec3 leafMass(sampler2D leaves, float shrub, vec3 p, vec3 n, float off) {
  vec3 a = abs(n);
  vec2 uv = a.y > a.x && a.y > a.z ? p.xz : a.x > a.z ? p.zy : p.xy;
  // (the thick of its spray, folded back and fore so it never shows an edge)
  vec2 fold = abs(fract(uv * mix(0.42, 1.35, shrub)) * 2.0 - 1.0) - 0.5;
  vec3 near = texture(leaves, mix(vec2(0.25), vec2(0.75, 0.82), shrub) + fold * mix(0.21, 0.18, shrub)).rgb * 2.4;
  float clumps = 1.0 + 0.6 * stoneGrain(uv * 1.3 + 7.0) + 0.9 * stoneGrain(uv * 3.7) * (1.0 - smoothstep(90.0, 420.0, off));
  return mix(near, vec3(1.0), smoothstep(40.0, 160.0, off)) * max(0.2, clumps);
}
`;
