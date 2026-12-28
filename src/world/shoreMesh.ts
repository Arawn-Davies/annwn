/**
 * The distant ground's shore drawn finer than its grid (100 m, over which a cove is one triangle): each cell a channel's
 * coast (channel.ts) runs through is cut into SPLIT by SPLIT, and its neighbours' edges met without a gap. The ground
 * you stand on there is the same.
 */
import * as THREE from "three";
import { type Channel, SHELF, channelBed, channelCover } from "./channel";
import { sampleSurface } from "./heightmap";

export const SPLIT = 4;
const OFF = 1.5; // metres the grid may be out by, before a cell's cut finer
const N = SPLIT + 1;
export type Grid = { heights: Float32Array; samples: number; spacing: number; x0: number; z0: number };
export type Shore = { cells: Map<number, Float32Array>; at(i: number, j: number): Float32Array | undefined };

/** The cells of `grid` (its channels already cut) the coast runs through, with their finer ground. `before`: its heights
 * without the channels. */
export function shoreCells(grid: Grid, before: Float32Array, channels: Channel[]): Shore {
  const { heights, samples: n, spacing, x0, z0 } = grid, step = spacing / SPLIT;
  const cells = new Map<number, Float32Array>(), corners = new Map<number, number[]>();
  const last = n - 2, cell = (v: number) => Math.min(last, Math.max(0, Math.floor(v / spacing)));
  const four = (k: number) => [heights[k], heights[k + 1], heights[k + n], heights[k + n + 1]];
  for (const c of channels)
    for (let j = cell(c.z0 - z0); j <= cell(c.z1 - z0); j++)
      for (let i = cell(c.x0 - x0); i <= cell(c.x1 - x0); i++) {
        const x = x0 + i * spacing, z = z0 + j * spacing, k = j * n + i;
        if (Math.min(x - c.x0, z - c.z0, c.x1 - x - spacing, c.z1 - z - spacing) >= SHELF) {
          i = Math.max(i, cell(c.x1 - x0 - SHELF) - 1); // (open sea all the way over)
          continue;
        }
        if (cells.has(k)) continue;
        const fine = new Float32Array(N * N);
        let out = 0;
        for (let b = 0; b < N; b++)
          for (let a = 0; a < N; a++) {
            const at = (h: Float32Array) => sampleSurface(h, n, spacing, 1, (i + a / SPLIT) * spacing, (j + b / SPLIT) * spacing);
            let h = at(before);
            for (const o of channels) h = channelBed(h, x + a * step, z + b * step, o);
            out = Math.max(out, Math.abs(h - at(heights)));
            fine[b * N + a] = h;
          }
        if (out > OFF) cells.set(k, fine), corners.set(k, four(k));
      }
  // (a cell since sunk under another world's tiles, sinkBackdrop.ts, is the grid's again)
  const held = (i: number, j: number) => {
    const k = j * n + i, was = corners.get(k);
    if (!was || i < 0 || j < 0 || i > last || j > last) return undefined;
    const now = four(k);
    return now.every((h, q) => h === was[q]) ? cells.get(k) : undefined;
  };
  return {
    cells,
    /** Cell (i, j)'s finer ground, N by N, its edges as its neighbours have them; undefined where it's only the grid's. */
    at(i, j) {
      const own = held(i, j);
      if (!own) return undefined;
      const f = own.slice(), k = j * n + i, [a, b, c, d] = four(k);
      const w = !held(i - 1, j), e = !held(i + 1, j), u = !held(i, j - 1), v = !held(i, j + 1);
      for (let q = 0; q < N; q++) {
        const t = q / SPLIT;
        if (u) f[q] = a + (b - a) * t;
        if (v) f[SPLIT * N + q] = c + (d - c) * t;
        if (w) f[q * N] = a + (c - a) * t;
        if (e) f[q * N + SPLIT] = b + (d - b) * t;
      }
      return f;
    },
  };
}

/** The ground at (x, z) metres from the grid's corner, where it's finer; undefined elsewhere. */
export function shoreSurface(shore: Shore, spacing: number, x: number, z: number): number | undefined {
  const i = Math.floor(x / spacing), j = Math.floor(z / spacing), f = shore.at(i, j);
  return f && sampleSurface(f, N, spacing / SPLIT, 1, x - i * spacing, z - j * spacing);
}

/** A piece of the grid's ground (terrainMesh.ts, stride 1, no skirt; `window` its cells) with its shore's cells cut finer. */
export function withShore(g: THREE.BufferGeometry, shore: Shore, grid: Grid, window: { i0: number; j0: number; ni: number; nj: number },
  colour: (h: number, x: number, z: number, out: number[]) => void, sand: THREE.Color, rock: THREE.Color): THREE.BufferGeometry {
  const { i0, j0, ni, nj } = window, step = grid.spacing / SPLIT;
  const found: { i: number; j: number; f: Float32Array }[] = [];
  const old = g.getIndex()!.array, index: number[] = [];
  for (let j = 0; j < nj; j++)
    for (let i = 0; i < ni; i++) {
      const f = shore.at(i0 + i, j0 + j), k = (j * ni + i) * 6;
      if (f) found.push({ i: i0 + i, j: j0 + j, f });
      else for (let q = 0; q < 6; q++) index.push(old[k + q]);
    }
  if (!found.length) return g;
  const had = g.getAttribute("position").count, total = had + found.length * N * N;
  const grown = (name: string) => {
    const a = new Float32Array(total * 3);
    a.set(g.getAttribute(name).array as Float32Array);
    return a;
  };
  const position = grown("position"), normal = grown("normal"), colours = grown("color");
  const rgb = [0, 0, 0], c = new THREE.Color();
  let v = had;
  for (const { i, j, f } of found) {
    const first = v;
    for (let b = 0; b < N; b++)
      for (let a = 0; a < N; a++, v++) {
        const x = i * grid.spacing + a * step, z = j * grid.spacing + b * step, h = f[b * N + a];
        position.set([x, h, z], v * 3);
        const a0 = Math.max(0, a - 1), a1 = Math.min(SPLIT, a + 1), b0 = Math.max(0, b - 1), b1 = Math.min(SPLIT, b + 1);
        const sx = (f[b * N + a0] - f[b * N + a1]) / ((a1 - a0) * step), sz = (f[b0 * N + a] - f[b1 * N + a]) / ((b1 - b0) * step), len = Math.hypot(sx, 1, sz);
        normal.set([sx / len, 1 / len, sz / len], v * 3);
        colour(h, grid.x0 + x, grid.z0 + z, rgb);
        const cover = channelCover(h, Math.hypot(sx, sz));
        c.setRGB(rgb[0], rgb[1], rgb[2], THREE.ColorManagement.workingColorSpace).lerp(sand, cover.sand).lerp(rock, cover.rock);
        colours.set([c.r, c.g, c.b], v * 3);
      }
    for (let b = 0; b < SPLIT; b++)
      for (let a = 0; a < SPLIT; a++) {
        const p = first + b * N + a, q = p + N;
        index.push(p, q, p + 1, q, q + 1, p + 1);
      }
  }
  g.setAttribute("position", new THREE.BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  g.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(index), 1));
  return g;
}
