import { type Road, surfaceOf } from "./roads";
import { batches, finish, type Job } from "../shared/slices";
import { tileKey } from "./tileGrid";

/** A piece of a road: its `road`'s from point `at` on. `reach`: how far out it's drawn at most (one fitted between houses
 * can be wider on one side: Road.edges). */
export type Segment = { ax: number; az: number; bx: number; bz: number; half: number; reach: number; road: Road; at: number };
/** Carriageways a car can drive on, found by chunk; `near`, those by each small cell asked about so far. */
export type RoadIndex = { size: number; chunks: Map<string, Segment[]>; near: Map<number, Segment[]>; paths: RoadIndex | undefined };

/** The small cells along a chunk's side (16 m each in a 256 m one): a town's chunk has thousands of pieces of road,
 * a cell a few, and grass, animals and props ask about hundreds of points at once. */
const CELLS = 16;
const MOST_CELLS = 20000; // (kept for the places you've been: a long drive starts them afresh)

/** Index the roads and tracks (the footpaths and steps apart, as its `paths`) by the chunks they pass through. */
export const buildRoadIndex = (roads: Road[], size: number): RoadIndex => finish(roadIndexJob(roads, size));
/** buildRoadIndex a few roads at a time (slices.ts). */
export function* roadIndexJob(roads: Road[], size: number): Job<RoadIndex> {
  const ways = new Map<string, Segment[]>(), paths = new Map<string, Segment[]>();
  const file = (road: Road) => {
    const chunks = surfaceOf(road.kind) === "path" ? paths : ways;
    const half = road.width / 2;
    for (let i = 0; i + 3 < road.points.length; i += 2) {
      const seg = { ax: road.points[i], az: road.points[i + 1], bx: road.points[i + 2], bz: road.points[i + 3], half, reach: road.edges ? Math.max(half, ...road.edges.slice(i, i + 4)) : half, road, at: i / 2 };
      const x0 = Math.floor((Math.min(seg.ax, seg.bx) - seg.reach) / size);
      const x1 = Math.floor((Math.max(seg.ax, seg.bx) + seg.reach) / size);
      const z0 = Math.floor((Math.min(seg.az, seg.bz) - seg.reach) / size);
      const z1 = Math.floor((Math.max(seg.az, seg.bz) + seg.reach) / size);
      for (let cx = x0; cx <= x1; cx++) {
        for (let cz = z0; cz <= z1; cz++) {
          const key = tileKey(cx, cz);
          const list = chunks.get(key);
          if (list) list.push(seg);
          else chunks.set(key, [seg]);
        }
      }
    }
  };
  yield* batches(roads, 40, (some) => some.forEach(file));
  return { size, chunks: ways, near: new Map(), paths: { size, chunks: paths, near: new Map(), paths: undefined } };
}

/** The pieces of road that reach the small cell (cx, cz): looked for once. */
function nearCell(index: RoadIndex, cx: number, cz: number): Segment[] {
  const key = (cx + 1048576) * 2097152 + (cz + 1048576);
  let list = index.near.get(key);
  if (!list) {
    const cell = index.size / CELLS;
    const x0 = cx * cell, z0 = cz * cell, x1 = x0 + cell, z1 = z0 + cell;
    list = (index.chunks.get(tileKey(Math.floor(cx / CELLS), Math.floor(cz / CELLS))) ?? []).filter((s) => {
      const reach = s.reach + 0.01;
      return Math.min(s.ax, s.bx) - reach <= x1 && Math.max(s.ax, s.bx) + reach >= x0 && Math.min(s.az, s.bz) - reach <= z1 && Math.max(s.az, s.bz) + reach >= z0;
    });
    if (index.near.size >= MOST_CELLS) index.near.clear();
    index.near.set(key, list);
  }
  return list;
}

/** The pieces of road that may be drawn at (x, z), or `within` metres of it. */
export const roadsBy = (x: number, z: number, index: RoadIndex, within = 0): Iterable<Segment> => {
  const cell = index.size / CELLS, x0 = Math.floor((x - within) / cell), x1 = Math.floor((x + within) / cell), z0 = Math.floor((z - within) / cell), z1 = Math.floor((z + within) / cell);
  if (x0 === x1 && z0 === z1) return nearCell(index, x0, z0);
  const all = new Set<Segment>();
  for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) for (const s of nearCell(index, cx, cz)) all.add(s);
  return all;
};

/** Whether (x, z) is on a carriageway. */
export function onRoad(x: number, z: number, index: RoadIndex): boolean {
  const cell = index.size / CELLS;
  for (const s of nearCell(index, Math.floor(x / cell), Math.floor(z / cell))) {
    const ex = s.bx - s.ax;
    const ez = s.bz - s.az;
    const len2 = ex * ex + ez * ez;
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - s.ax) * ex + (z - s.az) * ez) / len2));
    if (Math.hypot(x - s.ax - ex * t, z - s.az - ez * t) <= s.half) return true;
  }
  return false;
}
