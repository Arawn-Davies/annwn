import * as T from "three";
import type { Made } from "./avatar";
import { type Job, finish } from "../shared/slices";

/**
 * Someone made with fewer triangles, for a room with a dozen people in it. Points along the surface from one that's kept,
 * within `cell` metres and facing much the same way, become that one, each the nearest; so what's kept is where it was,
 * as it was. An edge (a hem, a cuff) and a seam between two pieces keep points of their own, closer together, so a hem
 * stays a line and nothing opens.
 */
export function lighter(g: T.BufferGeometry, cell: (x: number, y: number, z: number) => number): T.BufferGeometry {
  const p = g.attributes.position.array, n = g.attributes.normal.array, from = g.index!.array, count = g.attributes.position.count;
  const apart = [g.attributes.uv, g.attributes.color, g.attributes.normal].filter(Boolean).map(({ array, itemSize }) => ({ array, itemSize }));
  /** How unlike each other two points in the one place are, but for where they are and their bones. */
  const unlike = (a: number, b: number) => {
    let d = 0;
    for (const { array, itemSize } of apart) for (let k = 0; k < itemSize; k++) d += Math.abs(array[a * itemSize + k] - array[b * itemSize + k]);
    return d;
  };
  // the points in one place are one place: the first of them, and the rest in a ring from it
  const place = new Uint32Array(count), ring = new Uint32Array(count), firsts = new Map<number, number>(), kind = new Uint8Array(count); // (1: a seam, 2: an edge)
  for (let i = 0; i < count; i++) {
    // (to a fiftieth of a millimetre, within 1.3 m of its own middle)
    const key = (Math.round((p[3 * i] + 1.3) * 5e4) * 131072 + Math.round((p[3 * i + 1] + 0.6) * 5e4)) * 131072 + Math.round((p[3 * i + 2] + 1.3) * 5e4);
    const f = firsts.get(key);
    ring[i] = i;
    if (f === undefined) { firsts.set(key, i); place[i] = i; continue; }
    place[i] = f; ring[i] = ring[f]; ring[f] = i;
    if (unlike(i, f) > 0.05) kind[f] = 1;
  }
  // who's next to whom, and the edges with a triangle on one side only
  const start = new Uint32Array(count + 1), corners = from.length;
  for (let i = 0; i < corners; i++) start[place[from[i]] + 1] += 2;
  for (let i = 0; i < count; i++) start[i + 1] += start[i];
  const beside = new Uint32Array(2 * corners), fill = start.slice(0, count);
  for (let i = 0; i < corners; i += 3) for (let k = 0; k < 3; k++) {
    const a = place[from[i + k]];
    beside[fill[a]++] = place[from[i + ((k + 1) % 3)]];
    beside[fill[a]++] = place[from[i + ((k + 2) % 3)]];
  }
  for (let a = 0; a < count; a++) for (let i = start[a]; i < start[a + 1]; i++) {
    let times = 0;
    for (let j = start[a]; j < start[a + 1]; j++) if (beside[j] === beside[i]) times++;
    if (times === 1) kind[a] = 2;
  }
  // which are kept, the edges' first; and each of the others goes to the nearest within reach along the surface
  const to = new Int32Array(count).fill(-1), near = new Float32Array(count).fill(Infinity), seen = new Int32Array(count).fill(-1), queue: number[] = [];
  for (const now of [2, 1, 0]) for (let a = 0; a < count; a++) {
    if (place[a] !== a || kind[a] !== now || to[a] >= 0) continue;
    const x = p[3 * a], y = p[3 * a + 1], z = p[3 * a + 2], reach = cell(x, y, z) * (now ? 0.6 : 1), most = reach * reach;
    to[a] = a; near[a] = 0; seen[a] = a;
    queue.length = 0;
    queue.push(a);
    for (let q = 0; q < queue.length; q++) for (let i = start[queue[q]]; i < start[queue[q] + 1]; i++) {
      const b = beside[i];
      if (seen[b] === a) continue;
      seen[b] = a;
      if (kind[b] !== now || to[b] === b) continue;
      const d = (p[3 * b] - x) ** 2 + (p[3 * b + 1] - y) ** 2 + (p[3 * b + 2] - z) ** 2;
      if (d > most || n[3 * a] * n[3 * b] + n[3 * a + 1] * n[3 * b + 1] + n[3 * a + 2] * n[3 * b + 2] < (now ? -0.2 : 0.6)) continue;
      if (d < near[b]) { near[b] = d; to[b] = a; }
      queue.push(b);
    }
  }
  // the triangles that are left, each corner the one most like it of those in its new place
  const number = new Int32Array(count).fill(-1), kept: number[] = [], index: number[] = [];
  const corner = (i: number) => {
    const a = to[place[i]];
    let best = a;
    if (ring[a] !== a) for (let j = ring[a], least = unlike(i, a); j !== a; j = ring[j]) { const d = unlike(i, j); if (d < least) { least = d; best = j; } }
    if (number[best] < 0) { number[best] = kept.length; kept.push(best); }
    return number[best];
  };
  for (let i = 0; i < corners; i += 3) {
    const a = to[place[from[i]]], b = to[place[from[i + 1]]], c = to[place[from[i + 2]]];
    if (a !== b && b !== c && a !== c) index.push(corner(from[i]), corner(from[i + 1]), corner(from[i + 2]));
  }
  const out = new T.BufferGeometry();
  for (const [name, { array, itemSize }] of Object.entries(g.attributes)) {
    const own = new (array.constructor as Float32ArrayConstructor)(kept.length * itemSize);
    kept.forEach((k, j) => { for (let d = 0; d < itemSize; d++) own[j * itemSize + d] = array[k * itemSize + d]; });
    out.setAttribute(name, new T.BufferAttribute(own, itemSize));
  }
  return out.setIndex(new T.BufferAttribute(Uint32Array.from(index), 1));
}

/** Everything someone's wearing, and they themselves, lighter: the face finest, then the back of the head and the hands. `coarse` below 1 keeps more. */
export function* lighterJob({ worn, head, lengths, short }: Made, coarse = 1): Job<Made> {
  const one = (g: T.BufferGeometry | undefined, size: (x: number, y: number, z: number) => number) => g && lighter(g, (x, y, z) => size(x, y, z) * coarse);
  const sheets: Record<string, T.BufferGeometry | undefined> = {};
  for (const [k, g] of Object.entries(worn?.sheets ?? {})) {
    sheets[k] = one(g, k === "skin" ? (x) => (Math.abs(x) > 0.24 ? 0.0055 : 0.016) : () => 0.017);
    yield;
  }
  const leftShoe = one(worn?.leftShoe, () => 0.015), rightShoe = one(worn?.rightShoe, () => 0.015);
  yield;
  // (its own middle is at the neck: the face is what's ahead, and below the brow)
  const face = one(head, (_x, y, z) => (z < -0.03 && y < 0.17 ? 0.0032 : 0.0095));
  yield;
  return {
    worn: worn && { ...worn, sheets: sheets as typeof worn.sheets, leftShoe: leftShoe!, rightShoe: rightShoe! },
    head: face,
    lengths: one(lengths, () => 0.01), short: one(short, () => 0.01),
  };
}
export const lighterMade = (made: Made, coarse = 1): Made => finish(lighterJob(made, coarse));
