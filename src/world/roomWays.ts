import type { Solid, Wall } from "./fitout";

/**
 * Whether you can still get about a room once what stands in it is solid. A counter that shuts off the stairs, a door
 * or a good part of the floor stops being solid (you walk through that one, as before); a place behind a counter where
 * somebody serves is left shut.
 */
type Pt = { x: number; z: number };
export type Ways = {
  /** Whether you can stand at (x, z), nothing being in the room but its walls. */
  open: (x: number, z: number) => boolean;
  walls: Wall[];
  /** The footprint's corners, x then z. */
  points: number[];
  /** Where you must be able to get to and from, on the storey whose floor's at `y`: the doors, the stairs' ends. */
  ends: (Pt & { y: number })[];
  /** Who serves, and so whose side of the counter is their own. */
  staff: Pt[];
  radius: number;
};
const MOST_CELLS = 24000; // (a supermarket's in bigger squares)
const ROOMY = 5, STAFF_ONLY = 14; // square metres: any less, shut off, is only a corner behind something, or behind a counter

export function keepWaysOpen(solids: Solid[], floors: number[], w: Ways): Solid[] {
  if (!solids.length) return solids;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < w.points.length; i += 2) {
    x0 = Math.min(x0, w.points[i]), x1 = Math.max(x1, w.points[i]);
    z0 = Math.min(z0, w.points[i + 1]), z1 = Math.max(z1, w.points[i + 1]);
  }
  const step = Math.max(0.2, Math.sqrt(((x1 - x0) * (z1 - z0)) / MOST_CELLS));
  const nx = Math.ceil((x1 - x0) / step), nz = Math.ceil((z1 - z0) / step), all = nx * nz;
  const shut = new Uint8Array(all); // (a wall, or outside)
  for (let j = 0, c = 0; j < nz; j++) for (let i = 0; i < nx; i++, c++) if (!w.open(x0 + (i + 0.5) * step, z0 + (j + 0.5) * step)) shut[c] = 1;
  /** Each square within `r` of a rectangle about (x, z). */
  const under = (x: number, z: number, ux: number, uz: number, hw: number, hd: number, r: number, f: (c: number) => void) => {
    const ex = Math.abs(ux) * hw + Math.abs(uz) * hd + r, ez = Math.abs(uz) * hw + Math.abs(ux) * hd + r;
    const i1 = Math.min(nx - 1, Math.floor((x + ex - x0) / step)), j1 = Math.min(nz - 1, Math.floor((z + ez - z0) / step));
    for (let j = Math.max(0, Math.floor((z - ez - z0) / step)); j <= j1; j++) for (let i = Math.max(0, Math.floor((x - ex - x0) / step)); i <= i1; i++) {
      const dx = x0 + (i + 0.5) * step - x, dz = z0 + (j + 0.5) * step - z;
      const a = Math.max(0, Math.abs(dx * ux + dz * uz) - hw), b = Math.max(0, Math.abs(dz * ux - dx * uz) - hd);
      if (a * a + b * b < r * r) f(j * nx + i);
    }
  };
  for (const { x0: ax, z0: az, x1: bx, z1: bz } of w.walls) {
    const L = Math.hypot(bx - ax, bz - az) || 1;
    under((ax + bx) / 2, (az + bz) / 2, (bx - ax) / L, (bz - az) / L, L / 2, 0, w.radius + 0.06, (c) => (shut[c] = 1));
  }
  const cell = (p: Pt) => Math.max(0, Math.min(nz - 1, Math.floor((p.z - z0) / step))) * nx + Math.max(0, Math.min(nx - 1, Math.floor((p.x - x0) / step)));
  const dropped = new Set<number>();
  for (const [storey, y] of floors.entries()) {
    const ends = w.ends.filter((e) => Math.abs(e.y - y) < 0.5).map((e) => {
      // (the nearest square you can stand on)
      let best = -1, d = 1;
      under(e.x, e.z, 1, 0, 0, 0, 1, (c) => { const o = Math.hypot(x0 + ((c % nx) + 0.5) * step - e.x, z0 + (Math.floor(c / nx) + 0.5) * step - e.z); if (!shut[c] && o < d) (best = c), (d = o); });
      return best;
    }).filter((c) => c >= 0);
    if (!ends.length) continue;
    const owner = new Int16Array(all);
    solids.forEach((s, k) => { if (Math.abs(s.y - y) < 0.5) under(s.x, s.z, s.ux, s.uz, s.w / 2, s.d / 2, w.radius, (c) => { if (!shut[c]) owner[c] = k + 1; }); });
    // out from the first door: over the open floor first, then through as few things as there are in the way
    const from = new Int32Array(all).fill(-1), part = new Int16Array(all), size = [0], serves = [false];
    const around = (c: number) => {
      const i = c % nx, out: number[] = [];
      if (i > 0) out.push(c - 1);
      if (i < nx - 1) out.push(c + 1);
      if (c >= nx) out.push(c - nx);
      if (c < all - nx) out.push(c + nx);
      return out;
    };
    let edge: number[] = [], next: number[] = [];
    /** All of the open floor `c` is on, come to from `by`; the things it ends at are next. */
    const flood = (c: number, by: number) => {
      const n = size.push(0) - 1, stack = [c];
      serves.push(false);
      from[c] = by;
      while (stack.length) {
        const at = stack.pop()!;
        part[at] = n;
        size[n]++;
        for (const d of around(at)) if (from[d] < 0 && !shut[d]) { from[d] = at; (owner[d] ? next : stack).push(d); }
      }
    };
    if (owner[ends[0]]) (from[ends[0]] = ends[0]), next.push(ends[0]);
    else flood(ends[0], ends[0]);
    while (next.length) {
      edge = next;
      next = [];
      for (const c of edge) for (const d of around(c)) if (from[d] < 0 && !shut[d]) { if (owner[d]) (from[d] = c), next.push(d); else flood(d, c); }
    }
    if (storey === 0) for (const p of w.staff) serves[part[cell(p)]] = true;
    const first = part[ends[0]];
    const wanted = new Map<number, number>();
    for (let c = 0; c < all; c++) { const p = part[c]; if (p && p !== first && !wanted.has(p) && size[p] * step * step > (serves[p] ? STAFF_ONLY : ROOMY)) wanted.set(p, c); }
    for (let c of [...ends, ...wanted.values()]) for (; from[c] >= 0; c = from[c]) {
      if (owner[c]) dropped.add(owner[c] - 1);
      if (from[c] === c) break;
    }
  }
  return dropped.size ? solids.filter((_, k) => !dropped.has(k)) : solids;
}
