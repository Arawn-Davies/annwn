import type { Building } from "./buildings";
import { blockOf, clearRoof, hasRoof, heightOn, leftOf, setRoof } from "./roofs";

/**
 * Solid footprints (flattened x, z corners, not closed), found by chunk: the large in chunks of `size`, the
 * small (a metre across or less: the castle's cells, tree trunks, lampposts) in FINE ones of their own, so a
 * step by the castle checks the few cells round it, not the thousands in its chunk.
 */
export type ObstacleIndex = {
  size: number;
  chunks: Map<number, number[][]>;
  fine: Map<number, number[][]>;
  /** Those passed over (a jump's index: the fences), the cells shared with the index of everything. */
  except?: Set<number[]>;
  felled?: Set<number[]>;
};

/** A cell's key in the indices: a number (cheaper to hold than a string, at a county's millions of cells), good to
 * a million cells either way of the origin. */
const cellKey = (cx: number, cz: number) => (cx + 1048576) * 2097152 + (cz + 1048576);

/** The chunks the solids are found by (the ports pass the same): a step checks the few dozen footprints round
 * it, not a whole tile's thousands. */
export const SOLID_CHUNK = 32;
/** The small footprints' chunks, metres (each filed in every one it's in: filed by its middle alone, in 2 or 4 m
 * chunks looked through further round, the castle's steps measured 1-2.5 ms a frame slower, for 56 MB less). */
const FINE = 2;
/** How far across a footprint may be and still go in the fine chunks. */
const SMALL = 1.01;

export function buildObstacleIndex(footprints: number[][], size: number): ObstacleIndex {
  const index: ObstacleIndex = { size, chunks: new Map(), fine: new Map(), felled: new Set() };
  addToIndex(index, footprints);
  return index;
}

/** The cells a footprint is filed under, by `each(map, key)`: the fine ones for a small footprint, else the chunks. */
function eachCell<T>(f: ArrayLike<number>, size: number, chunks: Map<number, T[]>, fine: Map<number, T[]>, each: (map: Map<number, T[]>, key: number) => void): void {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < f.length; i += 2) {
    x0 = Math.min(x0, f[i]);
    x1 = Math.max(x1, f[i]);
    z0 = Math.min(z0, f[i + 1]);
    z1 = Math.max(z1, f[i + 1]);
  }
  const small = x1 - x0 <= SMALL && z1 - z0 <= SMALL;
  const into = small ? fine : chunks;
  const s = small ? FINE : size;
  for (let cx = Math.floor(x0 / s); cx <= Math.floor(x1 / s); cx++) for (let cz = Math.floor(z0 / s); cz <= Math.floor(z1 / s); cz++) each(into, cellKey(cx, cz));
}

/** Footprints filed in an index (those of a sector come). */
export function addToIndex(index: ObstacleIndex, footprints: number[][]): void {
  for (const f of footprints)
    eachCell(f, index.size, index.chunks, index.fine, (map, key) => {
      const list = map.get(key);
      if (list) list.push(f);
      else map.set(key, [f]);
    });
}

/** Footprints taken out of the cells they were filed in (those of a sector gone): each cell gone through once. */
function unfile<T>(size: number, chunks: Map<number, T[]>, fine: Map<number, T[]>, footprints: number[][], of: (t: T) => number[]): void {
  const gone = new Map<Map<number, T[]>, Map<number, Set<number[]>>>([[chunks, new Map()], [fine, new Map()]]);
  for (const f of footprints)
    eachCell(f, size, chunks, fine, (map, key) => {
      const byKey = gone.get(map)!;
      const set = byKey.get(key);
      if (set) set.add(f);
      else byKey.set(key, new Set([f]));
    });
  for (const [map, byKey] of gone)
    for (const [key, set] of byKey) {
      const list = map.get(key);
      if (!list) continue;
      const kept = list.filter((t) => !set.has(of(t)));
      if (kept.length) map.set(key, kept);
      else map.delete(key);
    }
}
export function removeFromIndex(index: ObstacleIndex, footprints: number[][]): void {
  unfile(index.size, index.chunks, index.fine, footprints, (f) => f);
}

/** Each footprint whose chunk meets the box x0..x1, z0..z1, once (`seen` holds those already given). */
export function eachNear(index: ObstacleIndex, x0: number, z0: number, x1: number, z1: number, seen: Set<number[]>, each: (f: number[]) => void): void {
  for (let which = 0; which < 2; which++) {
    const map = which ? index.fine : index.chunks, s = which ? FINE : index.size;
    const cx1 = Math.floor(x1 / s), cz0 = Math.floor(z0 / s), cz1 = Math.floor(z1 / s);
    for (let cx = Math.floor(x0 / s); cx <= cx1; cx++)
      for (let cz = cz0; cz <= cz1; cz++) {
        const filed = map.get(cellKey(cx, cz));
        if (!filed) continue;
        for (const f of filed) {
          if (seen.has(f) || index.except?.has(f) || index.felled?.has(f) || leftOf(f) === "none") continue;
          seen.add(f);
          each(f);
        }
      }
  }
}

/** Each footprint filed in a square the line from (x0, z0) to (x1, z1) passes through, once; until `each` says stop
 * (true). (By the squares it crosses, not those round it: the small ones are two metres, thousands round a street.) */
export function eachAlong(index: ObstacleIndex, x0: number, z0: number, x1: number, z1: number, each: (f: number[]) => boolean | void): void {
  if (!Number.isFinite(x0 + z0 + x1 + z1)) return;
  const seen = new Set<number[]>(), dx = x1 - x0, dz = z1 - z0;
  for (const [map, s] of [[index.chunks, index.size], [index.fine, FINE]] as const) {
    if (!map.size) continue;
    let cx = Math.floor(x0 / s), cz = Math.floor(z0 / s);
    const wayX = Math.sign(dx), wayZ = Math.sign(dz);
    // (how far along the line, 0 to 1, the next square's edge is each way, and from one edge to the next)
    let nextX = wayX ? ((cx + (wayX > 0 ? 1 : 0)) * s - x0) / dx : Infinity, nextZ = wayZ ? ((cz + (wayZ > 0 ? 1 : 0)) * s - z0) / dz : Infinity;
    const overX = wayX ? s / Math.abs(dx) : Infinity, overZ = wayZ ? s / Math.abs(dz) : Infinity;
    for (;;) {
      const list = map.get(cellKey(cx, cz));
      if (list)
        for (const f of list) {
          if (seen.has(f) || index.except?.has(f) || index.felled?.has(f) || leftOf(f) === "none") continue;
          seen.add(f);
          if (each(f)) return;
        }
      if (Math.min(nextX, nextZ) > 1) break;
      if (nextX < nextZ) (cx += wayX), (nextX += overX);
      else (cz += wayZ), (nextZ += overZ);
    }
  }
}

/** Each footprint's extent, found when it's first asked about: they never change once filed (joined.ts moveFootprints
 * comes before). */
const extents = new WeakMap<number[], [x0: number, z0: number, x1: number, z1: number]>();
/** Whether a footprint's whole extent is at least `radius` from (x, z): nothing of it to go round the walls for. */
function clearOf(x: number, z: number, radius: number, f: number[]): boolean {
  let e = extents.get(f);
  if (!e) {
    e = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < f.length; i += 2) {
      e[0] = Math.min(e[0], f[i]);
      e[1] = Math.min(e[1], f[i + 1]);
      e[2] = Math.max(e[2], f[i]);
      e[3] = Math.max(e[3], f[i + 1]);
    }
    extents.set(f, e);
  }
  return x <= e[0] - radius || x >= e[2] + radius || z <= e[1] - radius || z >= e[3] + radius;
}

/** Push (x, z) out of one footprint if a circle of `radius` there overlaps it. */
export function pushOut(x: number, z: number, radius: number, f: number[]): { x: number; z: number } | undefined {
  const n = f.length / 2;
  let best = Infinity;
  let bx = 0;
  let bz = 0;
  let inside = false;
  for (let i = 0; i < n; i++) {
    const ax = f[i * 2];
    const az = f[i * 2 + 1];
    const cx = f[((i + 1) % n) * 2];
    const cz = f[((i + 1) % n) * 2 + 1];
    if (az > z !== cz > z && x < ax + ((z - az) * (cx - ax)) / (cz - az)) inside = !inside;
    const ex = cx - ax;
    const ez = cz - az;
    const len2 = ex * ex + ez * ez;
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / len2));
    const px = ax + ex * t;
    const pz = az + ez * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) {
      best = d;
      bx = px;
      bz = pz;
    }
  }
  if (!inside && best >= radius) return undefined;
  let dx = x - bx;
  let dz = z - bz;
  if (best < 1e-9) {
    // exactly on the wall: step off it square to the nearest corner pair
    dx = 1;
    dz = 0;
    for (let i = 0; i < n; i++) {
      const ax = f[i * 2], az = f[i * 2 + 1];
      const cx = f[((i + 1) % n) * 2], cz = f[((i + 1) % n) * 2 + 1];
      const cross = (cx - ax) * (z - az) - (cz - az) * (x - ax);
      const within = (x - ax) * (cx - ax) + (z - az) * (cz - az);
      const len2 = (cx - ax) ** 2 + (cz - az) ** 2;
      if (Math.abs(cross) < 1e-9 && within >= 0 && within <= len2 && len2 > 0) {
        const len = Math.sqrt(len2);
        dx = (cz - az) / len;
        dz = -(cx - ax) / len;
        break;
      }
    }
    return { x: bx + dx * radius, z: bz + dz * radius };
  }
  const sign = inside ? -1 : 1; // from inside, leave through the nearest wall
  return { x: bx + (sign * dx * radius) / best, z: bz + (sign * dz * radius) / best };
}

/** Whether (x, z) is inside any footprint (of `only` those, if given), or within 5 cm of one. Stops at the first. */
export function insideAny(x: number, z: number, index: ObstacleIndex, only?: (f: number[]) => boolean): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false; // (its cell loop would never end)
  const r = 0.05;
  for (const [map, s] of [[index.chunks, index.size], [index.fine, FINE]] as const)
    for (let cx = Math.floor((x - r) / s); cx <= Math.floor((x + r) / s); cx++)
      for (let cz = Math.floor((z - r) / s); cz <= Math.floor((z + r) / s); cz++) {
        const list = map.get(cellKey(cx, cz));
        if (!list) continue;
        for (const f of list) {
          if (clearOf(x, z, r, f) || index.except?.has(f) || index.felled?.has(f) || leftOf(f) === "none" || (only && !only(f))) continue;
          const p = pushOut(x, z, r, f);
          if (p && Math.abs(p.x - x) + Math.abs(p.z - z) > 1e-6) return true;
        }
      }
  return false;
}

/** How far up you step without a jump: a top this little above your feet (or below them) you walk onto. */
export const STEP_UP = 0.5;

/**
 * Pushed clear of every footprint near (x, z), `radius` away; `below` (a footprint) says those you're above
 * (stood on a wall's top, its footprint is under your feet, not in your way).
 */
export function resolve(x: number, z: number, radius: number, index: ObstacleIndex, below?: (f: number[], x: number, z: number) => boolean): { x: number; z: number } {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return { x, z }; // (its cell loop would never end)
  let p = { x, z };
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    const at = p;
    eachNear(index, at.x - radius, at.z - radius, at.x + radius, at.z + radius, new Set(), (f) => {
      if (clearOf(p.x, p.z, radius, f) || below?.(f, p.x, p.z)) return;
      const out = pushOut(p.x, p.z, radius, f);
      if (out) {
        p = out;
        moved = true;
      }
    });
    if (!moved) break;
  }
  return p;
}

/**
 * Footprints with the height of their tops, looked up by place: what an aircraft flies into (a building's
 * roof, the castle's walls), where a footprint alone (a fence, a tree's trunk) says nothing of how high.
 */
export type TopIndex = { cells: Map<number, { f: number[]; top: number }[]>; fine: Map<number, { f: number[]; top: number }[]>; size: number };

export function buildTopIndex(footprints: number[][], tops: number[], size: number): TopIndex {
  const index: TopIndex = { cells: new Map(), fine: new Map(), size };
  addTops(index, footprints, tops);
  return index;
}

/** Footprints with their tops filed in a top index (a footprint with no finite top isn't). */
export function addTops(index: TopIndex, footprints: number[][], tops: number[]): void {
  footprints.forEach((f, k) => {
    const top = tops[k];
    if (!Number.isFinite(top)) return;
    // (the small, the castle's cells, in fine chunks of their own: as the obstacles')
    eachCell(f, index.size, index.cells, index.fine, (map, key) => {
      const list = map.get(key);
      if (list) list.push({ f, top });
      else map.set(key, [{ f, top }]);
    });
  });
}
export function removeTops(index: TopIndex, footprints: number[][]): void {
  unfile(index.size, index.cells, index.fine, footprints, (t) => t.f);
}

/** A building come down to `top`, a flat heap, or stood up again (no `top`): what you walk into and stand on is that. */
export function lowerBlock(index: TopIndex | undefined, spans: Spans, b: Building, top: number | undefined): void {
  const f = blockOf(b), was = spans.get(f), now = top ?? b.top;
  if (!was || was.top === now) return; // (its square of the map isn't here, or it's done)
  spans.set(f, { bottom: was.bottom, top: now });
  if (top === undefined) setRoof(f, b);
  else clearRoof(f);
  if (!index) return;
  removeTops(index, [f]);
  addTops(index, [f], [now]);
}

/** The highest top of any footprint within `radius` of (x, z), or -Infinity if there's none. */
/**
 * The top you stand on at (x, z) with your feet at `feet`: a building's or the castle's under you, if you're up
 * on it (a step below your feet or less: come down onto it, or walked along it), else -Infinity (the ground).
 */
export function topUnder(x: number, z: number, feet: number, tops: TopIndex | undefined): number {
  if (!tops) return -Infinity;
  let best = -Infinity;
  const seen = new Set<number[]>();
  for (const [map, s] of [[tops.cells, tops.size], [tops.fine, FINE]] as const)
    for (const { f, top } of map.get(cellKey(Math.floor(x / s), Math.floor(z / s))) ?? []) {
      if (top <= best || seen.has(f)) continue;
      seen.add(f);
      if (!insideOrNear(f, x, z, 0)) continue;
      // (each by itself: one over your head doesn't take away the one you're on)
      const h = heightOn(f, x, z, top);
      if (h <= feet + STEP_UP) best = Math.max(best, h);
      else if (onSlope(f, x, z, feet, top)) best = Math.max(best, Math.min(h, feet + STEEP));
    }
  return best;
}
const SUNK = 1.2; // metres into a slope that a jump or a slow frame can put your feet, and still be on it
const STEEP = 0.7; // metres over your feet at most that a slope too steep to step up is said to be: enough to stop you (walker.ts)
/** Whether you're on the slope of `f` just beside (x, z), where it's too far up to step to: it's a steep bit ahead of
 * you, not something over your head (that was no floor at all, and down through it you went). */
function onSlope(f: number[], x: number, z: number, feet: number, top: number): boolean {
  if (!hasRoof(f)) return false;
  for (let k = 0; k < 8; k++) {
    const px = x + 0.6 * Math.cos((k * Math.PI) / 4), pz = z + 0.6 * Math.sin((k * Math.PI) / 4);
    if (insideOrNear(f, px, pz, 0) && heightOn(f, px, pz, top) <= feet + SUNK) return true;
  }
  return false;
}

/** How tall you are: a lintel higher than this over your feet, you walk under. */
export const HEADROOM = 1.8;

/**
 * A solid as a block: where its masonry starts (-Infinity: from the ground; a passage's or an arch's lintel)
 * and its top. What the world draws is what's solid: a building to its roof, the castle's columns.
 */
export type Span = { bottom: number; top: number };
/** The blocks' spans, by footprint. A footprint with none (a wall, a fence, a tree's trunk) is solid all the way up. */
export type Spans = Map<number[], Span>;

/**
 * Whether a solid is in the way of a body with its feet at `feet`: its block overlaps you from a step over
 * your feet (lower, you step or stand on it) to your head (higher, you walk under it). Where you are, (x, z), says
 * how high a pitched roof is there: walked up from its eaves, its ridge is over you, not in your way.
 */
export const inTheWay = (spans: Spans, feet: number) => (f: number[], x?: number, z?: number) => {
  const s = spans.get(f);
  if (!s) return true;
  if (s.bottom >= feet + HEADROOM || s.top <= feet + STEP_UP) return false;
  return x === undefined || z === undefined || heightOn(f, x, z, s.top) > feet + STEP_UP;
};

/** Whether a circle at (x, z) overlaps any footprint `blocks` says is in the way. */
function overlapsAny(x: number, z: number, radius: number, index: ObstacleIndex, blocks: (f: number[], x: number, z: number) => boolean): boolean {
  let hit = false;
  eachNear(index, x - radius, z - radius, x + radius, z + radius, new Set(), (f) => {
    if (!hit && blocks(f, x, z) && pushOut(x, z, radius, f)) hit = true;
  });
  return hit;
}

/**
 * A body of `radius` with its feet at `feet`, moving from `from` (where it stood, clear) towards `to`: pushed
 * clear of what's in its way, and judged as one move: if that still leaves it in a solid (a wall made of many
 * small blocks pushes it along their seams, not out), it slides along the wall, else stays where it was.
 */
export function moveBody(from: { x: number; z: number } | undefined, to: { x: number; z: number }, radius: number, index: ObstacleIndex, spans: Spans, feet: number, clearance = 0): { x: number; z: number } {
  const solid = inTheWay(spans, feet);
  const blocks = clearance > 2 ? (f: number[], x: number, z: number) => spans.has(f) ? solid(f, x, z) : clearance < 12 && f.length === 8 && Math.abs(f[2]-f[0]-0.44) < 0.018 : solid;
  const pass = (f: number[], x: number, z: number) => !blocks(f, x, z);
  const clear = (p: { x: number; z: number }) => !overlapsAny(p.x, p.z, radius * 0.98, index, blocks);
  const p = resolve(to.x, to.z, radius, index, pass);
  // (up on a roof or a fallen side, a bit of it too steep ahead: you stop there, not out through its nearest wall)
  const far = (q: { x: number; z: number }, x: number, z: number) => Math.hypot(q.x - x, q.z - z) > radius + 0.1;
  const roof = from && !clear(to) && onRoof(from.x, from.z, feet, index, spans);
  if (!from || (clear(p) && !(roof && far(p, to.x, to.z)))) return p;
  for (const [x, z] of [[to.x, from.z], [from.x, to.z]]) {
    const q = resolve(x, z, radius, index, pass);
    if (clear(q) && !(roof && far(q, x, z))) return q;
  }
  return roof || clear(from) ? { ...from } : p;
}

/** Whether (x, z) is on a roof or a slope, or over one, your feet at `feet` (or a little way into it). */
function onRoof(x: number, z: number, feet: number, index: ObstacleIndex, spans: Spans): boolean {
  let on = false;
  eachNear(index, x, z, x, z, new Set(), (f) => {
    const s = on || !hasRoof(f) ? undefined : spans.get(f);
    if (s && insideOrNear(f, x, z, 0) && heightOn(f, x, z, s.top) <= feet + SUNK) on = true;
  });
  return on;
}

export function topNear(x: number, z: number, radius: number, index: TopIndex): number {
  let best = -Infinity;
  const seen = new Set<number[]>();
  for (const [map, s] of [[index.cells, index.size], [index.fine, FINE]] as const)
    for (let cx = Math.floor((x - radius) / s); cx <= Math.floor((x + radius) / s); cx++)
      for (let cz = Math.floor((z - radius) / s); cz <= Math.floor((z + radius) / s); cz++)
        for (const { f, top } of map.get(cellKey(cx, cz)) ?? []) {
          if (top <= best || seen.has(f)) continue;
          seen.add(f);
          if (insideOrNear(f, x, z, radius)) best = Math.max(best, heightOn(f, x, z, top));
        }
  return best;
}

function insideOrNear(f: number[], x: number, z: number, radius: number): boolean {
  let inside = false;
  const n = f.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = f[i * 2], zi = f[i * 2 + 1], xj = f[j * 2], zj = f[j * 2 + 1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    const ex = xj - xi, ez = zj - zi, len2 = ex * ex + ez * ez;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - xi) * ex + (z - zi) * ez) / len2));
    if (Math.hypot(x - xi - ex * t, z - zi - ez * t) <= radius) return true;
  }
  return inside;
}
