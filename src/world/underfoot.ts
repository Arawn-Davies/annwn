import type { Job } from "../shared/slices";
import { type RoadIndex, type Segment, roadsBy } from "./roadIndex";
import { PATH_UNDER, ROAD_LIFT, type Road, STEP, surfaceOf } from "./roads";
import { KERB, PAVEMENT, UP, hasPavements, roomBeside, streetGroundJob } from "./streets";

type Height = (x: number, z: number) => number;

/**
 * How far above the ground what you see underfoot is. Roads, footpaths and pavements are drawn a little over the ground
 * they're laid on (roads.ts, streets.ts), and you walk on the ground: a figure not put up on them stood in them to its
 * ankles. They're drawn straight from edge to edge, whatever the ground does between: so it's their own height there, by
 * the same sections they're drawn by, not a set height over the ground (on a hill that left you up to 25 cm down in
 * them). `ground` is what they were laid on, without the bridges' decks; `paved`, how wide the pavement is at a point
 * (true: not known, a full one), or 0.
 */
export function surfaceLift(x: number, z: number, roads: RoadIndex | undefined, paved: (x: number, z: number) => number | boolean, ground: Height): number {
  if (!roads) return 0;
  const here = ground(x, z);
  if (!Number.isFinite(here)) return 0;
  let top = here;
  for (const index of [roads, roads.paths])
    if (index)
      for (const s of roadsBy(x, z, index)) {
        const y = roadHeight(s, x, z, s.road.bridge ? () => here : ground);
        if (y !== undefined && y > top) top = y;
      }
  const wide = paved(x, z);
  if (wide) top = Math.max(top, pavementHeight(roads, x, z, ground, wide === true ? PAVEMENT : wide) ?? top);
  return top - here;
}

/** Which way piece `at` of a road runs (a unit x, z), or undefined for one of no length. */
function way(p: number[], at: number): [number, number] | undefined {
  const dx = p[at * 2 + 2] - p[at * 2], dz = p[at * 2 + 3] - p[at * 2 + 1], len = Math.hypot(dx, dz);
  return len ? [dx / len, dz / len] : undefined;
}
/** Which way its cross-section faces at its `i`th point: between the pieces either side (roads.ts waySections). */
function corner(p: number[], i: number): [number, number] {
  let a: [number, number] | undefined, b: [number, number] | undefined;
  for (let k = i - 1; k >= 0 && !a; k--) a = way(p, k);
  for (let k = i; k < p.length / 2 - 1 && !b; k++) b = way(p, k);
  a ??= b ?? [1, 0];
  b ??= a;
  const x = a[0] + b[0], z = a[1] + b[1], len = Math.hypot(x, z);
  return len < 1e-6 ? b : [x / len, z / len];
}
/** The `k`th of the `steps` + 1 cross-sections along a piece: its middle, which way the road runs, its half-widths. */
function section({ road, at }: Segment, k: number, steps: number) {
  const p = road.points, i = at * 2, t = k / steps;
  const [dx, dz] = k === 0 ? corner(p, at) : k === steps ? corner(p, at + 1) : way(p, at)!;
  return { x: p[i] + (p[i + 2] - p[i]) * t, z: p[i + 1] + (p[i + 3] - p[i + 1]) * t, dx, dz, l: edgeAt(road, at, t, 1), r: edgeAt(road, at, t, -1) };
}
type Corner = { x: number; z: number };
/** The weights of a triangle's corners at (x, z), or undefined if it isn't over it. */
function within(x: number, z: number, a: Corner, b: Corner, c: Corner): [number, number, number] | undefined {
  const d = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
  if (Math.abs(d) < 1e-9) return undefined;
  const v = ((x - a.x) * (c.z - a.z) - (c.x - a.x) * (z - a.z)) / d, w = ((b.x - a.x) * (z - a.z) - (x - a.x) * (b.z - a.z)) / d;
  return v < -1e-6 || w < -1e-6 || v + w > 1 + 1e-6 ? undefined : [1 - v - w, v, w];
}
/** The height a piece of road is drawn at over (x, z) (roads.ts buildRoadGeometry), or undefined where it isn't. */
function roadHeight(s: Segment, x: number, z: number, ground: Height): number | undefined {
  const ex = s.bx - s.ax, ez = s.bz - s.az, len = Math.hypot(ex, ez);
  if (!len) return undefined;
  const t = ((x - s.ax) * ex + (z - s.az) * ez) / (len * len), on = Math.min(1, Math.max(0, t));
  if (Math.hypot(x - s.ax - ex * on, z - s.az - ez * on) > s.reach + 0.01) return undefined;
  const steps = Math.max(1, Math.ceil(len / STEP)), mid = Math.floor(on * steps);
  const up = surfaceOf(s.road.kind) === "paved" ? ROAD_LIFT : ROAD_LIFT - PATH_UNDER;
  let top: number | undefined;
  // (the sections at a bend are turned: a place by one can be in the next stretch along)
  for (let k = Math.max(0, mid - 1); k <= Math.min(steps - 1, mid + 1); k++) {
    const [a, b] = [section(s, k, steps), section(s, k + 1, steps)];
    const left = (c: typeof a) => ({ x: c.x + c.dz * c.l, z: c.z - c.dx * c.l }), right = (c: typeof a) => ({ x: c.x - c.dz * c.r, z: c.z + c.dx * c.r });
    for (const three of [[left(a), right(a), left(b)], [left(b), right(a), right(b)]]) {
      const w = within(x, z, three[0], three[1], three[2]);
      if (!w) continue;
      const y = w[0] * ground(three[0].x, three[0].z) + w[1] * ground(three[1].x, three[1].z) + w[2] * ground(three[2].x, three[2].z) + up;
      if (top === undefined || y > top) top = y;
    }
  }
  return top;
}
/** The height of the pavement at a point there's one: level across its kerbstone, then straight to its far side
 * (streets.ts buildStreets). */
function pavementHeight(roads: RoadIndex, x: number, z: number, ground: Height, wide: number): number | undefined {
  // (each road's nearest piece, as onPavementJob looks; and none past either end of it)
  const nearest = new Map<Road, { s: Segment; t: number; off: number; side: number; past: boolean }>();
  for (const s of roadsBy(x, z, roads, PAVEMENT)) {
    const ex = s.bx - s.ax, ez = s.bz - s.az, len2 = ex * ex + ez * ez;
    if (!len2 || !hasPavements(s.road)) continue;
    const along = ((x - s.ax) * ex + (z - s.az) * ez) / len2, t = Math.min(1, Math.max(0, along)), px = x - s.ax - ex * t, pz = z - s.az - ez * t, off = Math.hypot(px, pz);
    if (off >= (nearest.get(s.road)?.off ?? Infinity)) continue;
    nearest.set(s.road, { s, t, off, side: px * ez - pz * ex > 0 ? 1 : -1, past: (along < 0 && s.at === 0) || (along > 1 && s.at === s.road.points.length / 2 - 2) });
  }
  let top: number | undefined;
  for (const { s, t, off, side, past } of nearest.values()) {
    const out = off - edgeAt(s.road, s.at, t, side), len = Math.hypot(s.bx - s.ax, s.bz - s.az);
    if (past || out < -0.01 || out > PAVEMENT + 0.05) continue;
    const steps = Math.max(1, Math.ceil(len / STEP)), k = Math.min(steps - 1, Math.floor(t * steps)), f = t * steps - k;
    const over = (n: number, off: number) => {
      const c = section(s, n, steps), e = (side > 0 ? c.l : c.r) + off;
      return ground(c.x + side * c.dz * e, c.z - side * c.dx * e);
    };
    const edge = over(k, 0) * (1 - f) + over(k + 1, 0) * f, far = over(k, wide) * (1 - f) + over(k + 1, wide) * f;
    const y = edge + (far - edge) * Math.min(1, Math.max(0, (out - KERB) / (wide - KERB))) + ROAD_LIFT + UP;
    if (top === undefined || y > top) top = y;
  }
  return top;
}

/** How wide the pavement is at a point (0: there's none), for a game whose streets were drawn beforehand: by the rule buildStreets lays
 * them by, looked for only where it's asked (each two metres of a road once). `blocked`: in a building, wall or fence. */
export function* onPavementJob(roads: Road[], buildings: { points: number[]; kind?: string }[], blocked: (x: number, z: number) => boolean): Job<(x: number, z: number) => number> {
  const ground = yield* streetGroundJob(roads, buildings, blocked, []);
  const widths = new Map<string, number>();
  /** How wide it is by the `at`th piece of road `n`, `t` along it, on its left (1) or right (-1). */
  const widthAt = (n: number, at: number, k: number, steps: number, side: number): number => {
    const key = `${n},${at},${k},${side}`;
    let w = widths.get(key);
    if (w === undefined) {
      const p = roads[n].points, i = at * 2, t = k / steps;
      const x = p[i] + (p[i + 2] - p[i]) * t, z = p[i + 1] + (p[i + 3] - p[i + 1]) * t;
      const len = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]), dx = (p[i + 2] - p[i]) / len, dz = (p[i + 3] - p[i + 1]) / len;
      const e = edgeAt(roads[n], at, t, side);
      w = ground.builtUp(x, z) ? roomBeside(ground, (out) => [x + side * dz * (e + out), z - side * dx * (e + out)], n) : 0;
      if (widths.size > 20000) widths.clear();
      widths.set(key, w);
    }
    return w;
  };
  // (the nearest piece of each road there: round a bend, a place on one piece is off the end of the next)
  const nearest = new Map<number, { at: number; t: number; off: number; side: number; len: number }>();
  return (x, z) => {
    nearest.clear();
    for (const s of ground.near(x, z)) {
      const ex = s.bx - s.ax, ez = s.bz - s.az, len = Math.hypot(ex, ez);
      if (!len || !hasPavements(roads[s.road])) continue;
      const t = ((x - s.ax) * ex + (z - s.az) * ez) / (len * len), on = Math.min(1, Math.max(0, t));
      const px = x - s.ax - ex * on, pz = z - s.az - ez * on, off = Math.hypot(px, pz);
      if (off > (nearest.get(s.road)?.off ?? s.half + PAVEMENT + 6)) continue;
      // (past either end of the road there's none: it stops square)
      const past = (t < 0 && s.at === 0) || (t > 1 && s.at === roads[s.road].points.length / 2 - 2);
      nearest.set(s.road, { at: s.at, t: on, off: past ? 0 : off, side: px * ez - pz * ex > 0 ? 1 : -1, len });
    }
    for (const [n, { at, t, off, side, len }] of nearest) {
      const out = off - edgeAt(roads[n], at, t, side);
      if (out < 0 || out > PAVEMENT) continue;
      const steps = Math.max(1, Math.ceil(len / STEP)), k = Math.min(steps - 1, Math.floor(t * steps)), f = t * steps - k;
      const a = widthAt(n, at, k, steps, side), b = widthAt(n, at, k + 1, steps, side);
      if (a && b && out <= a + (b - a) * f) return a + (b - a) * f;
    }
    return 0;
  };
}
/** How far a road's edge is from its middle, `t` along its `at`th piece, on its left (1) or right (-1). */
function edgeAt(road: Road, at: number, t: number, side: number): number {
  if (!road.edges) return road.width / 2;
  const i = at * 2 + (side > 0 ? 0 : 1);
  return road.edges[i] + (road.edges[i + 2] - road.edges[i]) * t;
}
