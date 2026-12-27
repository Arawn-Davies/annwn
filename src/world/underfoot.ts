import type { Job } from "../shared/slices";
import { type RoadIndex, onRoad } from "./roadIndex";
import { PATH_UNDER, ROAD_LIFT, type Road, STEP } from "./roads";
import { PAVEMENT, UP, hasPavements, roomBeside, streetGroundJob } from "./streets";

/**
 * How far above the ground what you see underfoot is. Roads, footpaths and pavements are drawn a little over the ground
 * they're laid on (roads.ts, streets.ts), and you walk on the ground: a figure not put up on them stood in them to its
 * ankles.
 */
export function surfaceLift(x: number, z: number, roads: RoadIndex | undefined, paved: (x: number, z: number) => boolean): number {
  if (paved(x, z)) return ROAD_LIFT + UP;
  if (!roads) return 0;
  if (onRoad(x, z, roads)) return ROAD_LIFT;
  return roads.paths && onRoad(x, z, roads.paths) ? ROAD_LIFT - PATH_UNDER : 0;
}

/** Whether there's a pavement at a point, for a game whose streets were drawn beforehand: by the rule buildStreets lays
 * them by, looked for only where it's asked (each two metres of a road once). `blocked`: in a building, wall or fence. */
export function* onPavementJob(roads: Road[], buildings: { points: number[]; kind?: string }[], blocked: (x: number, z: number) => boolean): Job<(x: number, z: number) => boolean> {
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
      if (a && b && out <= a + (b - a) * f) return true;
    }
    return false;
  };
}
/** How far a road's edge is from its middle, `t` along its `at`th piece, on its left (1) or right (-1). */
function edgeAt(road: Road, at: number, t: number, side: number): number {
  if (!road.edges) return road.width / 2;
  const i = at * 2 + (side > 0 ? 0 : 1);
  return road.edges[i] + (road.edges[i + 2] - road.edges[i]) * t;
}
