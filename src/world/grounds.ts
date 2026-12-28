/**
 * Sports grounds and an open market, as landmarks (landmarks.ts): made from their measures, not from anyone's drawings.
 * Everything's cut from upright pieces with any four-sided footprint, laid into one mesh, so a ground of thirty thousand
 * seats is one draw. Each says what's solid of it (userData.blocks): you can walk in under a stand, up its aisles and
 * onto the pitch. Built about the middle of the pitch, its length along z, standing on y 0.
 */
import * as THREE from "three";
import { type Block, Mason, type Opening, type Paint } from "./mason";

type P = [number, number];
type Quad = [P, P, P, P];

/** The ground each covers about its middle, metres (x from, x to, z from, z to): nothing grows up through it. */
const COVERS: Record<string, [number, number, number, number]> = { bowl: [-76, 76, -94, 94], fourStands: [-69, 87, -88, 89], market: [-24, 16, -40, 48] };
/** Whether (x, z) is on one of `list`'s grounds. */
export const onGrounds = (list: readonly { model: string; x: number; z: number; heading?: number }[], x: number, z: number): boolean =>
  list.some((l) => {
    const r = COVERS[l.model], dx = x - l.x, dz = z - l.z;
    if (!r || Math.abs(dx) > 130 || Math.abs(dz) > 130) return false;
    const c = Math.cos(l.heading ?? 0), s = Math.sin(l.heading ?? 0), u = dx * c - dz * s, v = dx * s + dz * c;
    return u > r[0] && u < r[1] && v > r[2] && v < r[3];
  });

const CONCRETE = 0xa5a49f, GRASS = 0x2c5a26, MOWN = 0x35682d, WHITE = 0xf1f1ec, STEEL = 0xc9cdd0, PAVING = 0x85847f, DARK = 0x3b4046, GLASS = 0x9fb8c4;

/** Pieces with an upright side on each edge of `foot` (either way round), in one mesh coloured by corner. */
function pieces() {
  const pos: number[] = [], normal: number[] = [], colour: number[] = [];
  const c = new THREE.Color();
  const face = (a: number[], b: number[], d: number[], e: number[], n: number[], tint: number) => {
    c.setHex(tint);
    for (const p of [a, b, d, a, d, e]) pos.push(...p), normal.push(...n), colour.push(c.r, c.g, c.b);
  };
  return {
    /** `open`: the sides (by edge) that can't be seen, left out; `under`: its underside's drawn. */
    put(foot: Quad, y0: number, y1: number, tint: number, { open = [], under = false, top = true }: { open?: number[]; under?: boolean; top?: boolean } = {}) {
      const area = foot.reduce((s, [x, z], i) => s + x * foot[(i + 1) % 4][1] - foot[(i + 1) % 4][0] * z, 0);
      for (let i = 0; i < 4; i++) {
        if (open.includes(i)) continue;
        let [p, q] = [foot[i], foot[(i + 1) % 4]];
        if (area < 0) [p, q] = [q, p];
        const dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz);
        if (l < 1e-4) continue;
        face([p[0], y0, p[1]], [p[0], y1, p[1]], [q[0], y1, q[1]], [q[0], y0, q[1]], [dz / l, 0, -dx / l], tint);
      }
      const [a, b, d, e] = area < 0 ? foot : ([...foot].reverse() as Quad);
      if (top) face([a[0], y1, a[1]], [b[0], y1, b[1]], [d[0], y1, d[1]], [e[0], y1, e[1]], [0, 1, 0], tint);
      if (under) face([e[0], y0, e[1]], [d[0], y0, d[1]], [b[0], y0, b[1]], [a[0], y0, a[1]], [0, -1, 0], tint);
    },
    mesh(name: string) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(colour, 3));
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
      m.name = `landmark:${name}`; // (a bomb brings down what's called that: devastation.ts wasteKind)
      m.castShadow = m.receiveShadow = true;
      return m;
    },
  };
}
type Pieces = ReturnType<typeof pieces>;
/** What a ground's built with: its plain pieces, its walls' masonry, and its lamps, which are lit after dark. */
type Kit = { p: Pieces; m: Mason; lamps: Pieces };
const kit = (): Kit => ({ p: pieces(), m: new Mason(TRIM), lamps: pieces() });
const box = (x: number, z: number, w: number, d: number): Quad => [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];

const ROW = 0.8; // metres from one row's front to the next
const AISLE = 1.2;
const HEADROOM = 2.9; // over the ways in
const WAY = 4; // and their width

type Stand = {
  rows: number;
  /** Metres each row's higher than the one before. */
  rise: number;
  seats: number;
  /** The roof's height, and how much of the stand it covers from the back (1: to the front row). */
  roof: number;
  cover?: number;
  cladding: number;
  /** A band of clear sheet under the roof at the back. */
  clear?: boolean;
  /** The ground floor's brick. */
  brick: number;
};
/** The ground floor outside: brick up to here, the cladding above it. */
const BASE = 4.2;
const TRIM: Paint = { sheet: "plain", tint: 0xb9bcbd };
/**
 * The outside of a strip's back wall, from `a` to `b` as you face it (`a` on your left): brick with turnstile doors and
 * small windows, a glazed front to the way in, and over it sheets of cladding between steel columns.
 */
function outside(m: Mason, s: Stand, a: P, b: P, kind: "way" | "entrance" | "plain", nth: number) {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]), rx = (b[0] - a[0]) / long, rz = (b[1] - a[1]) / long, out: P = [-rz, rx];
  const at = (u: number, d: number, y: number) => [a[0] + rx * u + out[0] * d, y, a[1] + rz * u + out[1] * d] as const;
  /** A piece standing out from the wall: from `u0` to `u1` along it, `d` out. */
  const piece = (u0: number, u1: number, y0: number, y1: number, d: number, paint: Paint) => {
    m.face([at(u0, d, y0), at(u1, d, y0), at(u1, d, y1), at(u0, d, y1)], paint, [out[0], 0, out[1]]);
    m.face([at(u0, 0, y0), at(u0, d, y0), at(u0, d, y1), at(u0, 0, y1)], paint, [-rx, 0, -rz]);
    m.face([at(u1, 0, y0), at(u1, d, y0), at(u1, d, y1), at(u1, 0, y1)], paint, [rx, 0, rz]);
    m.face([at(u0, 0, y1), at(u1, 0, y1), at(u1, d, y1), at(u0, d, y1)], paint, [0, 1, 0]);
    m.face([at(u0, 0, y0), at(u1, 0, y0), at(u1, d, y0), at(u0, d, y0)], paint, [0, -1, 0]);
  };
  const top = s.clear ? s.roof - 2.4 : s.roof, brick: Paint = { sheet: "stone", tint: s.brick, skin: "brickRed" }, sheets: Paint = { sheet: "stone", tint: s.cladding, skin: "metal" };
  const steel: Paint = { sheet: "plain", tint: 0x7d8388 };
  if (kind === "way") m.wall(a, b, HEADROOM, BASE, brick, [], 0.25);
  else {
    const holes: Opening[] = [], n = Math.floor(long / 2.4);
    for (let k = 0; k < n; k++) {
      const mid = ((k + 0.5) * long) / n;
      if (kind === "entrance") holes.push({ at: mid, width: long / n - 0.35, sill: 0.12, spring: 3.5, lights: 2, plain: true });
      else if (nth % 2 && n > 3) holes.push({ at: mid, width: 1.05, sill: 0.02, spring: 2.25, door: true, plain: true }); // (turnstiles)
      else if (k % 2) holes.push({ at: mid, width: 1.3, sill: 2.3, spring: 3.2, lights: 2 });
    }
    m.wall(a, b, 0, BASE, brick, holes, 0.25);
    if (kind === "entrance") piece(0.2, long - 0.2, 3.7, 3.95, 2.6, steel); // (a canopy over the doors)
  }
  if (kind === "entrance") {
    // glass up the front of it, floor by floor
    const floors = Math.max(1, Math.floor((top - BASE - 1.5) / 3.2)), high = BASE + floors * 3.2, n = Math.max(2, Math.round(long / 2.8));
    m.wall(a, b, BASE, high, sheets, Array.from({ length: floors * n }, (_, i) => ({ at: ((i % n) + 0.5) * (long / n), width: long / n - 0.3, sill: BASE + Math.floor(i / n) * 3.2 + 0.35, spring: BASE + Math.floor(i / n) * 3.2 + 3, lights: 2, plain: true })), 0.2);
    m.wall(a, b, high, top, sheets);
  } else m.wall(a, b, BASE, top, sheets);
  piece(0, long, BASE - 0.12, BASE + 0.12, 0.14, TRIM);
  for (let y = BASE + 4; y < top - 1.5; y += 4) piece(0, long, y - 0.05, y + 0.05, 0.07, steel);
  const posts = Math.max(1, Math.round(long / 5));
  for (let k = 0; k < posts; k++) piece((k * long) / posts, (k * long) / posts + 0.32, kind === "way" ? HEADROOM : 0, s.roof, 0.38, steel);
}
const DEPTH = (s: Stand) => s.rows * ROW + 2.4; // (its rows, and the walk behind them)

/**
 * A strip of a stand between two lines running back from the pitch: `at(u, v)` is the place `u` (0 to 1) along it and
 * `v` metres back from its front. `way`: a way in goes through under it here, from the back to the front.
 */
function strip({ p, m, lamps }: Kit, blocks: Block[], s: Stand, at: (u: number, v: number) => P, back: (x: number, z: number) => number, { way = false, aisle = 0, length = 1, ends = [] as number[], nth = 0, entrance = false } = {}) {
  const quad = (u0: number, u1: number, v0: number, v1: number): Quad => [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
  const depth = DEPTH(s), over = way ? Math.ceil(HEADROOM / s.rise) : 0, hidden = [1, 3].filter((e) => !ends.includes(e));
  for (let k = over; k < s.rows; k++) {
    const y = (k + 1) * s.rise, v = k * ROW, foot = way ? HEADROOM - 0.15 : y - s.rise;
    // (its front's the step up; what's behind and beside is the next row's, but for the stand's own ends)
    p.put(quad(0, 1, v, v + ROW), k === over ? foot : y - s.rise, y, CONCRETE, { open: [2, ...hidden] });
    for (const e of ends) p.put(e === 3 ? quad(0, 0.02 / length, v, v + ROW) : quad(1 - 0.02 / length, 1, v, v + ROW), way ? foot : 0, y, CONCRETE, { open: [2] });
    const gap = aisle / length;
    if (gap < 1) {
      p.put(quad(gap, 1, v + 0.38, v + 0.74), y, y + 0.42, s.seats, { open: [2] });
      p.put(quad(gap, 1, v + 0.7, v + 0.76), y + 0.42, y + 0.8, s.seats, { open: [1, 3] });
    }
  }
  const last = s.rows * s.rise, v0 = s.rows * ROW;
  p.put(quad(0, 1, v0, depth), way ? HEADROOM - 0.15 : last - s.rise, last, CONCRETE, { open: [0, ...hidden] });
  if (way) p.put(quad(0, 1, over * ROW, depth), HEADROOM - 0.15, HEADROOM, CONCRETE, { under: true, top: false, open: [1, 3] });
  // the back wall, from the ground up to the roof
  const wall = (y0: number, y1: number, tint: number) => p.put(quad(0, 1, depth, depth + 0.3), y0, y1, tint, { open: tint === GLASS ? hidden : [2, ...hidden] });
  if (!way) wall(0, HEADROOM, DARK);
  const [l, r] = [at(0, depth + 0.32), at(1, depth + 0.32)], o = at(0.5, depth + 5), left = (r[0] - l[0]) * (o[1] - l[1]) - (r[1] - l[1]) * (o[0] - l[0]) > 0;
  outside(m, s, left ? l : r, left ? r : l, way ? "way" : entrance ? "entrance" : "plain", nth);
  // (paved round about it, and through the way in)
  p.put(quad(0, 1, way ? -3 : depth, depth + 4), -1, 0.05, PAVING);
  const strips = s.clear ? s.roof - 2.4 : s.roof;
  wall(HEADROOM, strips, s.cladding);
  if (s.clear) wall(strips, s.roof, GLASS);
  const lip = depth * (1 - (s.cover ?? 1));
  p.put(quad(0, 1, lip, depth + 1), s.roof, s.roof + 0.35, STEEL, { under: true, open: hidden });
  p.put(quad(0, 1, lip, lip + 0.4), s.roof - 0.7, s.roof + 0.9, WHITE, { under: true, open: hidden });
  // lamps along the front of the roof
  if (!way && length > 5) lamps.put(quad(0.2, 0.8, lip - 0.3, lip - 0.02), s.roof + 0.1, s.roof + 0.6, 0xffffff, { under: true });
  // what's solid: the rake to stand on, then the wall behind
  const rake = (x: number, z: number) => Math.min(s.rows, Math.max(over + 1, Math.floor(back(x, z) / ROW + 1e-6) + 1)) * s.rise;
  const flat = (q: Quad) => q.flat();
  blocks.push({ points: flat(quad(0, 1, over * ROW, depth)), bottom: way ? HEADROOM - 0.15 : -Infinity, top: last, height: rake });
  blocks.push({ points: flat(quad(0, 1, depth, depth + 0.3)), bottom: way ? HEADROOM : -Infinity, top: s.roof });
}

/** The pitch's stripes, lines and goals. */
function pitch(p: Pieces, blocks: Block[], width: number, length: number, posts: "football" | "rugby") {
  const w = width / 2, l = length / 2, y = 0.06, line = (x: number, z: number, a: number, b: number) => p.put(box(x, z, a, b), 0, y + 0.02, WHITE);
  const bands = Math.round(length / 6);
  for (let k = 0; k < bands; k++) p.put([[-w - 3, -l - 3 + (k * (length + 6)) / bands], [w + 3, -l - 3 + (k * (length + 6)) / bands], [w + 3, -l - 3 + ((k + 1) * (length + 6)) / bands], [-w - 3, -l - 3 + ((k + 1) * (length + 6)) / bands]], -1, y, k % 2 ? GRASS : MOWN);
  for (const s of [-1, 1]) line(s * w, 0, 0.12, length), line(0, s * l, width, 0.12);
  line(0, 0, width, 0.12);
  const post = (x: number, z: number, r: number, h: number) => (p.put(box(x, z, r, r), 0, h, WHITE), blocks.push({ points: box(x, z, r, r).flat(), bottom: -Infinity, top: h }));
  const ring = (cx: number, cz: number, r: number, from: number, to: number) => {
    const n = Math.max(6, Math.round((to - from) * 6));
    for (let k = 0; k < n; k++) {
      const [a, b] = [from + ((to - from) * k) / n, from + ((to - from) * (k + 1)) / n], on = (t: number, q: number): P => [cx + Math.cos(t) * q, cz + Math.sin(t) * q];
      p.put([on(a, r - 0.06), on(b, r - 0.06), on(b, r + 0.06), on(a, r + 0.06)], 0, y + 0.02, WHITE);
    }
  };
  if (posts === "football") {
    ring(0, 0, 9.15, 0, Math.PI * 2);
    p.put(box(0, 0, 0.3, 0.3), 0, y + 0.02, WHITE);
    for (const s of [-1, 1]) {
      for (const [half, deep] of [[20.16, 16.5], [9.16, 5.5]]) {
        for (const e of [-1, 1]) line(e * half, s * (l - deep / 2), 0.12, deep);
        line(0, s * (l - deep), half * 2, 0.12);
      }
      p.put(box(0, s * (l - 11), 0.25, 0.25), 0, y + 0.02, WHITE);
      const arc = Math.acos(5.5 / 9.15), way = s > 0 ? -Math.PI / 2 : Math.PI / 2;
      ring(0, s * (l - 11), 9.15, way - arc, way + arc);
      for (const e of [-1, 1]) post(e * 3.72, s * l, 0.12, 2.5), p.put(box(e * 3.72, s * (l + 1), 0.05, 2), 2.2, 2.25, WHITE);
      p.put(box(0, s * l, 7.56, 0.12), 2.44, 2.56, WHITE, { under: true });
    }
  } else {
    for (const s of [-1, 1]) {
      line(0, s * (l - 22), width, 0.12);
      for (let k = -5; k <= 5; k++) line((k * width) / 11, s * 10, width / 22, 0.12);
      for (const e of [-1, 1]) post(e * 2.86, s * l, 0.16, 14);
      p.put(box(0, s * l, 5.6, 0.14), 2.93, 3.07, WHITE, { under: true });
    }
  }
}

function ground(name: string, p: Pieces, blocks: Block[], k?: Kit): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  g.add(p.mesh(name));
  if (k) {
    g.add(...k.m.group(name).children);
    const lamps = k.lamps.mesh(`${name}:lamps`);
    lamps.castShadow = false;
    (lamps.material as THREE.MeshStandardMaterial).emissive.setHex(0xfff4dc);
    g.add(lamps);
  }
  g.userData.blocks = blocks;
  return g;
}

/** A football ground whose stands run on round its corners, all of a height: about 118 by 83 m inside, 35 rows. */
export function buildBowl(): THREE.Group {
  const k = kit(), p = k.p, blocks: Block[] = [];
  const s: Stand = { rows: 34, rise: 0.42, seats: 0x1f4fa8, roof: 21.5, cover: 0.93, cladding: 0x5f7fa6, clear: true, brick: 0x8a4a38 };
  pitch(p, blocks, 68, 105, "football");
  const inX = 41.5, inZ = 59.5, r = 7; // the stands' front, and how round its corners are
  const sides = [
    { from: [inX, inZ - r], along: [0, -1], out: [1, 0], length: 2 * (inZ - r) },
    { from: [inX - r, -inZ], along: [-1, 0], out: [0, -1], length: 2 * (inX - r) },
    { from: [-inX, -inZ + r], along: [0, 1], out: [-1, 0], length: 2 * (inZ - r) },
    { from: [-inX + r, inZ], along: [1, 0], out: [0, 1], length: 2 * (inX - r) },
  ];
  /** How far back from the front (x, z) is. */
  const back = (x: number, z: number) => {
    const ax = Math.abs(x) - (inX - r), az = Math.abs(z) - (inZ - r);
    return (ax > 0 && az > 0 ? Math.hypot(ax, az) : Math.max(ax, az)) - r;
  };
  sides.forEach(({ from, along, out, length }, side) => {
    // blocks of seats with an aisle by each, and a way in under the middle
    const n = Math.round((length - WAY) / 2 / 14), seat = (length - WAY) / 2 / n;
    const cuts = [...Array.from({ length: n }, (_, k) => [k * seat, seat, 0]), [n * seat, WAY, 1], ...Array.from({ length: n }, (_, k) => [n * seat + WAY + k * seat, seat, 0])];
    cuts.forEach(([start, wide, way], nth) =>
      strip(k, blocks, s, (u, v) => [from[0] + along[0] * (start + u * wide) + out[0] * v, from[1] + along[1] * (start + u * wide) + out[1] * v], back, { way: !!way, aisle: AISLE, length: wide, nth, entrance: side === 0 && Math.abs(nth - n) === 1 }));
  });
  const N = 6; // pieces to a corner
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, -1], [-1, 1]])
    for (let c = 0; c < N; c++) {
      const turn = (u: number) => ((c + u) / N) * (Math.PI / 2), cx = sx * (inX - r), cz = sz * (inZ - r);
      // (the chord between two of its lines, so neighbours meet)
      const on = (u: number, v: number): P => [cx + sx * Math.cos(turn(u)) * (r + v), cz + sz * Math.sin(turn(u)) * (r + v)];
      strip(k, blocks, s, (u, v) => { const a = on(0, v), b = on(1, v); return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]; }, back, { aisle: c % 2 ? 0 : 0.7, length: 6 });
    }
  return ground("bowl", p, blocks, k);
}

/** A rugby ground: four stands of their own sizes round the pitch, open at the corners. */
export function buildFourStands(): THREE.Group {
  const kit4 = kit(), p = kit4.p, blocks: Block[] = [];
  pitch(p, blocks, 70, 100, "rugby");
  const GREEN = 0x1d6b3a, RED = 0xa32530;
  const stands: { s: Stand; from: P; along: P; out: P; length: number }[] = [
    // the great one down a side, 10,000 seats in one tier; the old one across from it; and one at each end
    { s: { rows: 50, rise: 0.42, seats: GREEN, roof: 27, cover: 0.9, cladding: 0x4e6b58, brick: 0x7c4334 }, from: [40, 58], along: [0, -1], out: [1, 0], length: 116 },
    { s: { rows: 27, rise: 0.38, seats: RED, roof: 14.5, cover: 1, cladding: 0x6e4a40, brick: 0x86483a }, from: [-40, -52], along: [0, 1], out: [-1, 0], length: 104 },
    { s: { rows: 24, rise: 0.4, seats: GREEN, roof: 15, cover: 0.95, cladding: 0x55606a, clear: true, brick: 0x7c4334 }, from: [34, -61], along: [-1, 0], out: [0, -1], length: 68 },
    { s: { rows: 26, rise: 0.4, seats: RED, roof: 16, cover: 0.95, cladding: 0x55606a, brick: 0x86483a }, from: [-34, 61], along: [1, 0], out: [0, 1], length: 68 },
  ];
  for (const { s, from, along, out, length } of stands) {
    const back = (x: number, z: number) => (x - from[0]) * out[0] + (z - from[1]) * out[1];
    const n = Math.round((length - WAY) / 2 / 14), seat = (length - WAY) / 2 / n;
    const cuts = [...Array.from({ length: n }, (_, k) => [k * seat, seat, 0]), [n * seat, WAY, 1], ...Array.from({ length: n }, (_, k) => [n * seat + WAY + k * seat, seat, 0])];
    cuts.forEach(([start, wide, way], k) =>
      strip(kit4, blocks, s, (u, v) => [from[0] + along[0] * (start + u * wide) + out[0] * v, from[1] + along[1] * (start + u * wide) + out[1] * v], back, { way: !!way, aisle: AISLE, length: wide, nth: k, entrance: s === stands[0].s && Math.abs(k - n) === 1, ends: k === 0 ? [3] : k === cuts.length - 1 ? [1] : [] }));
  }
  return ground("fourStands", p, blocks, kit4);
}

/** An open market: rows of stalls under striped awnings, their goods out on the boards, ways between them. */
export function buildMarket(): THREE.Group {
  const p = pieces(), blocks: Block[] = [];
  const AWNING = [0xb8323a, 0x2c6e49, 0x2b5c94, 0xd08c2c], GOODS = [0xc0392b, 0xe08e2b, 0x6a9a3a, 0xd9c04a, 0x7d4a8c, 0xb5835a, 0xdedad0];
  const W = 3, D = 2.2;
  // (its ground's a wedge between streets, straight down one side: each row's shorter than the last, and past them it's
  // open, for whatever's put on there)
  const rows = [{ z: -34, n: 12, x: -4.5 }, { z: -25, n: 12, x: -4 }, { z: -16, n: 11, x: -2.8 }, { z: -7, n: 10, x: -1.5 }];
  let stall = 0;
  for (const row of rows)
    for (const face of [-1, 1])
      for (let k = 0; k < row.n; k++) {
        const x = row.x + (k - (row.n - 1) / 2) * W, z = row.z + face * (D / 2 + 0.05), tint = AWNING[(stall * 7 + (stall >> 2)) % AWNING.length];
        if (k === Math.floor(row.n / 2)) continue; // (a way through the middle)
        for (const [px, pz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) p.put(box(x + px * (W / 2 - 0.08), z + pz * (D / 2 - 0.08), 0.07, 0.07), 0, 2.5, STEEL);
        // its board, and what's on it
        const front = z + face * (D / 2 - 0.45);
        p.put(box(x, front, W - 0.3, 0.9), 0.1, 0.85, 0x5d6b52);
        for (let g = 0; g < 6; g++) p.put(box(x + (g - 2.5) * 0.44, front, 0.4, 0.78), 0.85, 0.97 + ((stall * 5 + g * 3) % 4) * 0.05, GOODS[(stall * 3 + g * (1 + (stall % 3))) % GOODS.length]);
        // striped, and lower at the front than the back
        for (let b = 0; b < 6; b++) {
          const bx = x + (b - 2.5) * (W / 6);
          for (let t = 0; t < 4; t++) p.put(box(bx, z + face * (-D / 2 + 0.2 + (t + 0.5) * 0.65), W / 6, 0.65), 2.85 - t * 0.12, 2.98 - t * 0.12, b % 2 ? WHITE : tint, { under: true });
          p.put(box(bx, z + face * (D / 2 + 0.6), W / 6, 0.04), 2.2, 2.6, b % 2 ? WHITE : tint, { under: true });
        }
        blocks.push({ points: box(x, front, W - 0.3, 0.9).flat(), bottom: -Infinity, top: 0.97 });
        stall++;
      }
  return ground("market", p, blocks);
}
