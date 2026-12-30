import { batches, finish, type Job } from "../shared/slices";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Bridges (Pont Briwet over the Dwyryd, and any other road or railway the map marks as a bridge): a deck
 * running straight from the ground at one end to the ground at the other, never lower than a few metres
 * above the sea, so roads, cars, walkers and trains are carried over what the bridge crosses.
 */

export type BridgeLine = { points: number[]; width: number };
type Segment = { suspended?: boolean; ax: number; az: number; bx: number; bz: number; ya: number; yb: number; half: number };
export type Bridges = { segments: Segment[]; cells: Map<string, Segment[]>; cell: number };

const CLEARANCE = 3; // metres above the sea, at least
const RAIL_CLEAR = 4.8; // metres over the rails: a footbridge or a road over the line clears the trains
const RAIL_SPAN = 3; // metres either side of the line held at that height
const STAIR = 0.7; // rise per metre either side of it (about 35 degrees, a stair)
const CELL = 64;

/** Where `a`-`b` crosses `c`-`d`: the fraction along a-b, or undefined. */
function crossing(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): number | undefined {
  const rx = bx - ax, rz = bz - az, sx = dx - cx, sz = dz - cz;
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return undefined;
  const t = ((cx - ax) * sz - (cz - az) * sx) / den;
  const u = ((cx - ax) * rz - (cz - az) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : undefined;
}

/**
 * `over`: the railway's line and the height of its rails. A road or path bridge that crosses it is held
 * RAIL_CLEAR over the rails there, and comes down either side as steeply as a stair (its ends on the ground:
 * a deck from end to end crossed the line at the rails' own height). `more`: other lines, held clear of the same.
 */
export const buildBridges = (...of: Parameters<typeof buildBridgesJob>): Bridges => finish(buildBridgesJob(...of));

/** buildBridges a few lines at a time (slices.ts). */
export function* buildBridgesJob(
  lines: BridgeLine[],
  ground: (x: number, z: number) => number,
  seaLevel: number,
  over?: { line: number[]; more?: number[][]; height: (x: number, z: number) => number },
): Job<Bridges> {
  const segments: Segment[] = [];
  const liftsOf = (p: number[], along: number[]) => {
    const lifts: { d: number; h: number }[] = [];
    for (const r of over ? [over.line, ...(over.more ?? [])] : [])
      for (let i = 0; i + 3 < p.length; i += 2)
        for (let j = 0; j + 3 < r.length; j += 2) {
          const t = crossing(p[i], p[i + 1], p[i + 2], p[i + 3], r[j], r[j + 1], r[j + 2], r[j + 3]);
          if (t === undefined) continue;
          const x = p[i] + (p[i + 2] - p[i]) * t, z = p[i + 1] + (p[i + 3] - p[i + 1]) * t;
          lifts.push({ d: along[i / 2] + (along[i / 2 + 1] - along[i / 2]) * t, h: over!.height(x, z) + RAIL_CLEAR });
        }
    return lifts;
  };
  const alongOf = (p: number[]) => {
    const along = [0];
    for (let i = 2; i < p.length; i += 2) along.push(along[along.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]));
    return along;
  };
  const liftedDeck = (y0: number, y1: number, total: number, lifts: { d: number; h: number }[]) => (d: number) => {
    let y = Math.max(seaLevel + CLEARANCE, y0 + ((y1 - y0) * d) / total);
    for (const l of lifts) y = Math.max(y, l.h - STAIR * Math.max(0, Math.abs(d - l.d) - RAIL_SPAN));
    return y;
  };
  // the ends of the spans lifted over the railway: a bridge piece that meets one (the steps up to a footbridge)
  // starts at its height there, not the ground's, so it climbs to it instead of a wall
  const raised: { x: number; z: number; h: number }[] = [];
  let done = 0;
  for (const { points: p } of lines) {
    if (++done % 100 === 0) yield;
    if (p.length < 4) continue;
    const along = alongOf(p);
    const lifts = liftsOf(p, along);
    if (!lifts.length) continue;
    const total = along[along.length - 1] || 1;
    const deck = liftedDeck(ground(p[0], p[1]), ground(p[p.length - 2], p[p.length - 1]), total, lifts);
    raised.push({ x: p[0], z: p[1], h: deck(0) }, { x: p[p.length - 2], z: p[p.length - 1], h: deck(total) });
  }
  const endAt = (x: number, z: number) => {
    let h = ground(x, z);
    for (const r of raised) if (Math.hypot(r.x - x, r.z - z) < 1) h = Math.max(h, r.h);
    return h;
  };
  for (const { points: p, width } of lines) {
    if (++done % 100 === 0) yield;
    if (p.length < 4) continue;
    const along = alongOf(p);
    const total = along[along.length - 1] || 1;
    const lifts = liftsOf(p, along);
    const y0 = lifts.length ? ground(p[0], p[1]) : endAt(p[0], p[1]);
    const y1 = lifts.length ? ground(p[p.length - 2], p[p.length - 1]) : endAt(p[p.length - 2], p[p.length - 1]);
    const deck = liftedDeck(y0, y1, total, lifts);
    if (!lifts.length) {
      for (let i = 0; i + 3 < p.length; i += 2) {
        const k = i / 2;
        segments.push({ ax: p[i], az: p[i + 1], bx: p[i + 2], bz: p[i + 3], ya: deck(along[k]), yb: deck(along[k + 1]), half: width / 2 });
      }
      continue;
    }
    // over the railway: a metre at a time, so the rise and the span over the line are where they should be
    // (heights at the map's points alone put the top anywhere along a long segment)
    const at = (d: number) => {
      let k = 0;
      while (k < along.length - 2 && along[k + 1] < d) k++;
      const f = (d - along[k]) / (along[k + 1] - along[k] || 1);
      return { x: p[k * 2] + (p[k * 2 + 2] - p[k * 2]) * f, z: p[k * 2 + 1] + (p[k * 2 + 3] - p[k * 2 + 1]) * f };
    };
    const steps = Math.max(1, Math.ceil(total));
    for (let k = 0; k < steps; k++) {
      const d0 = (total * k) / steps, d1 = (total * (k + 1)) / steps;
      const a0 = at(d0), a1 = at(d1);
      segments.push({ ax: a0.x, az: a0.z, bx: a1.x, bz: a1.z, ya: deck(d0), yb: deck(d1), half: width / 2 });
    }
  }
  return yield* indexedJob(segments);
}

/**
 * A raised surface that follows the ground under it (the stations' platforms): each line's top at
 * `height(x, z)` a metre at a time, not a deck straight from end to end. Looked up as bridges are.
 */
export function buildSurface(lines: BridgeLine[], height: (x: number, z: number) => number): Bridges {
  const segments: Segment[] = [];
  for (const { points: p, width } of lines) {
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3];
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
      for (let k = 0; k < steps; k++) {
        const x0 = ax + ((bx - ax) * k) / steps, z0 = az + ((bz - az) * k) / steps;
        const x1 = ax + ((bx - ax) * (k + 1)) / steps, z1 = az + ((bz - az) * (k + 1)) / steps;
        segments.push({ ax: x0, az: z0, bx: x1, bz: z1, ya: height(x0, z0), yb: height(x1, z1), half: width / 2 });
      }
    }
  }
  return indexed(segments);
}

const indexed = (segments: Segment[]): Bridges => finish(indexedJob(segments));
function* indexedJob(segments: Segment[]): Job<Bridges> {
  const cells = new Map<string, Segment[]>();
  const file = (s: Segment) => {
    const x0 = Math.floor((Math.min(s.ax, s.bx) - s.half) / CELL), x1 = Math.floor((Math.max(s.ax, s.bx) + s.half) / CELL);
    const z0 = Math.floor((Math.min(s.az, s.bz) - s.half) / CELL), z1 = Math.floor((Math.max(s.az, s.bz) + s.half) / CELL);
    for (let i = x0; i <= x1; i++)
      for (let j = z0; j <= z1; j++) {
        const key = `${i}_${j}`;
        const list = cells.get(key);
        if (list) list.push(s);
        else cells.set(key, [s]);
      }
  };
  yield* batches(segments, 200, (some) => some.forEach(file));
  return { segments, cells, cell: CELL };
}

/** The last few squares asked for, with each lot of bridges: SQUARES places, a square always in the same one. */
const SQUARES = 64;
const lately = new WeakMap<Bridges, { i: Int32Array; j: Int32Array; asked: Uint8Array; list: (Segment[] | undefined)[] }>();

/** The deck's height at (x, z), or undefined off every bridge. */
export function deckAt(b: Bridges, x: number, z: number): number | undefined {
  // (the squares asked for lately, kept with the bridges: along a line or over a grid it's nearly always the same one, and
  // for a street full of people the same few. A key made of text each time was a sixth of the whole native bake)
  if (!b.segments.length) return undefined;
  const i = Math.floor(x / b.cell), j = Math.floor(z / b.cell), k = (i * 5 + j * 11) & (SQUARES - 1);
  let at = lately.get(b);
  if (!at) lately.set(b, (at = { i: new Int32Array(SQUARES), j: new Int32Array(SQUARES), asked: new Uint8Array(SQUARES), list: new Array(SQUARES).fill(undefined) }));
  if (!at.asked[k] || at.i[k] !== i || at.j[k] !== j) (at.asked[k] = 1), (at.i[k] = i), (at.j[k] = j), (at.list[k] = b.cells.get(`${i}_${j}`));
  const list = at.list[k];
  if (!list) return undefined;
  let best: number | undefined;
  let bestD = Infinity;
  for (const s of list) {
    const dx = s.bx - s.ax, dz = s.bz - s.az;
    const len2 = dx * dx + dz * dz || 1;
    const t = Math.min(1, Math.max(0, ((x - s.ax) * dx + (z - s.az) * dz) / len2));
    const d = Math.hypot(s.ax + dx * t - x, s.az + dz * t - z);
    if (d <= s.half && d < bestD) {
      bestD = d;
      best = s.ya + (s.yb - s.ya) * t;
    }
  }
  return best;
}

/** Every deck that's stood on: the road and railway bridges (not where a way at ground level passes under them:
 * `level`), and the stations' platforms. */
export type Decks = { road?: Bridges; rail?: Bridges; platforms?: Bridges; level?: Bridges };

/** How far below a deck someone can be and still be on it (coming up a ramp onto it, a step off it). */
export const DECK_REACH = 1.5;

/** Whether someone at height `y` is up on a deck at `deck` (not on a way passing under it): unknown, no. */
export const upOnDeck = (deck: number, y: number | undefined) => y !== undefined && y >= deck - DECK_REACH;

/** Metres from the ground to a deck's top to walk under it, a head just clear of it: less, where the bank comes up to
 * meet it or over a brook, and it's as a wall. */
export const HEADROOM = 1.75;
/** Heights this near are the one bridge's, at a joint of it: farther apart, one crosses over another. */
const APART = 1.2;

/** Every bridge's deck over (x, z), highest first: each its nearest segment's height there. */
function decksOver(x: number, z: number, ...of: (Bridges | undefined)[]): number[] {
  const found: { d: number; y: number }[] = [];
  for (const b of of) for (const s of b?.cells.get(`${Math.floor(x / b.cell)}_${Math.floor(z / b.cell)}`) ?? []) {
    const dx = s.bx - s.ax, dz = s.bz - s.az;
    const t = Math.min(1, Math.max(0, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(s.ax + dx * t - x, s.az + dz * t - z);
    if (d > s.half) continue;
    const y = s.ya + (s.yb - s.ya) * t, same = found.find((f) => Math.abs(f.y - y) < APART);
    if (!same) found.push({ d, y });
    else if (d < same.d) (same.d = d), (same.y = y);
  }
  return found.length > 1 ? found.map((f) => f.y).sort((a, b) => b - a) : found.map((f) => f.y);
}

/**
 * The bridge's deck to stand on at (x, z), of those over it: for someone at height `y`, the highest they're up on (a
 * car crossing doesn't fall through where a lane or another bridge runs underneath), or none if they're under them all,
 * on a way at ground level (`level`) or anywhere there's room between the deck and the `ground`. For nobody in
 * particular (no `y`), the top one, but the way's ground where one passes under.
 */
export function bridgeDeck(d: Decks, x: number, z: number, y?: number, ground?: () => number): number | undefined {
  if (!bridgeAt(d, x, z)) return undefined;
  const over = decksOver(x, z, d.road, d.rail);
  for (const deck of over) if (upOnDeck(deck, y)) return deck;
  if (d.level && deckAt(d.level, x, z) !== undefined) return undefined;
  return y !== undefined && ground && over[over.length - 1] - ground() >= HEADROOM ? undefined : over[0];
}

/** Whether there's a bridge at (x, z), over you or underfoot. */
export const bridgeAt = (d: Decks, x: number, z: number): boolean =>
  (d.road && deckAt(d.road, x, z)) !== undefined || (d.rail && deckAt(d.rail, x, z)) !== undefined;

/** The deck you stand on at (x, z), whichever is highest of a bridge's (bridgeDeck) and a platform's; undefined off
 * them all. The world's floor and the ports' alike. `ground`: the ground's height there. */
export function deckFloor(d: Decks, x: number, z: number, y?: number, ground?: number): number | undefined {
  const top = bridgeDeck(d, x, z, y, ground === undefined ? undefined : () => ground);
  const pl = d.platforms ? deckAt(d.platforms, x, z) : undefined;
  return pl === undefined ? top : top === undefined ? pl : Math.max(pl, top);
}

/** The decks as JSON for the ports' bake: each set its segments, seven numbers each (to the centimetre). */
export function decksToJson(d: Decks): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  const cm = (v: number) => Math.round(v * 100) / 100;
  for (const [k, b] of Object.entries(d) as [keyof Decks, Bridges | undefined][])
    if (b) out[k] = b.segments.flatMap((s) => [s.ax, s.az, s.bx, s.bz, s.ya, s.yb, s.half].map(cm));
  return out;
}

/** The decks back from decksToJson's JSON. */
export const decksFromJson = (j: Record<string, number[]>): Decks => finish(decksJob(j));
/** decksFromJson a few decks at a time (slices.ts). */
export function* decksJob(j: Record<string, number[]>): Job<Decks> {
  const out: Decks = {};
  for (const k of ["road", "rail", "platforms", "level"] as const) {
    const v = j?.[k];
    if (!Array.isArray(v)) continue;
    const segments: Segment[] = [];
    for (let i = 0; i + 6 < v.length; i += 7) {
      if (i && i % 3500 === 0) yield;
      segments.push({ ax: v[i], az: v[i + 1], bx: v[i + 2], bz: v[i + 3], ya: v[i + 4], yb: v[i + 5], half: v[i + 6] });
    }
    out[k] = yield* indexedJob(segments);
  }
  return out;
}

const SLAB = 0.9; // metres thick, under the deck
/** How thick a deck's slab is, `room` metres over the ground: thinner where that leaves somebody the height to walk. */
export const slabAt = (room: number): number => (room < HEADROOM ? SLAB : Math.min(SLAB, Math.max(0.12, room - HEADROOM)));
const PIER_EVERY = 25;
const PIER = 1.4; // metres square

/** Whether a pier at (x, z) would stand in a road or a path passing under the bridge. */
export const inWay = (level: Bridges, x: number, z: number): boolean =>
  [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].some(([i, j]) => deckAt(level, x + (i * PIER) / 2, z + (j * PIER) / 2) !== undefined);

/** How far along each of a deck's piers stands: every PIER_EVERY metres. */
export function* pierSpots(s: Segment): Generator<{ x: number; z: number; d: number }> {
  const dx = s.bx - s.ax, dz = s.bz - s.az, len = Math.hypot(dx, dz);
  if (!s.suspended) for (let d = PIER_EVERY / 2; d < len; d += PIER_EVERY) yield { x: s.ax + (dx * d) / len, z: s.az + (dz * d) / len, d };
}

/** The bridges' structure: a slab under each deck and piers down to the ground, none in a way passing under (`level`),
 * as one geometry. */
export function bridgeGeometry(b: Bridges, ground: (x: number, z: number) => number, level?: Bridges): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const s of b.segments) {
    const dx = s.bx - s.ax, dz = s.bz - s.az;
    const len = Math.hypot(dx, dz);
    if (len < 0.1) continue;
    const angle = Math.atan2(-dz, dx);
    // the slab, a little short of the deck's top so the road shows on it
    const top = (s.ya + s.yb) / 2 - 0.05;
    const slab = new THREE.BoxGeometry(len + 0.2, SLAB, s.half * 2, Math.max(1, Math.ceil(len / 3)));
    // (sloping as the deck does: flat at its middle's height, a long slab hid the road at its low end and hung under it
    // at the high one)
    const p = slab.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const along = p.getX(i) / len, rise = (s.yb - s.ya) * along;
      const thick = p.getY(i) < 0 ? slabAt(top + 0.05 + rise - ground((s.ax + s.bx) / 2 + dx * along, (s.az + s.bz) / 2 + dz * along)) : 0;
      p.setY(i, (thick ? SLAB / 2 - thick : p.getY(i)) + rise);
    }
    slab.computeVertexNormals();
    slab.rotateY(angle);
    slab.translate((s.ax + s.bx) / 2, top - SLAB / 2, (s.az + s.bz) / 2);
    parts.push(slab);
    for (const { x, z, d } of pierSpots(s)) {
      if (level && inWay(level, x, z)) continue;
      const road = s.ya + ((s.yb - s.ya) * d) / len, foot = ground(x, z) - 1;
      const deck = road - 0.05 - slabAt(road - foot - 1);
      if (deck - foot < 1.5) continue; // the deck is barely off the ground here
      const pier = new THREE.BoxGeometry(PIER, deck - foot, PIER);
      pier.translate(x, (deck + foot) / 2, z);
      parts.push(pier);
    }
  }
  const out = parts.length ? mergeGeometries(parts.map((p) => p.toNonIndexed())) : new THREE.BufferGeometry();
  for (const p of parts) p.dispose();
  return out;
}
