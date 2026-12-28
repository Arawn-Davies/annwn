import * as THREE from "three";
import { expect, test } from "vitest";
import { channelBed, cutChannels, landOf } from "./channel";
import { SPLIT, shoreCells, shoreSurface, withShore } from "./shoreMesh";
import { buildTerrainGeometry } from "./terrainMesh";

const sea = landOf(Array.from({ length: 30 }, (_, k) => [k - 26, -100, 500]).flat(), 256); // (ground north of z = 1024)
const grid = () => {
  const samples = 81, g = { samples, spacing: 100, x0: 8000, z0: 0, heights: new Float32Array(samples * samples).fill(90) };
  const before = g.heights.slice();
  cutChannels(g.heights, g, sea);
  return { g, shore: shoreCells(g, before, sea) };
};
const drawn = ({ g, shore }: ReturnType<typeof grid>, window = { i0: 0, j0: 0, ni: 80, nj: 80 }) =>
  withShore(buildTerrainGeometry(g.heights, g.samples, g.spacing, 1, { window, colour: (_i, _j, o) => o.fill(0.5) }), shore, g, window, (_h, _x, _z, o) => o.fill(0.5), new THREE.Color(1, 1, 0), new THREE.Color(1, 0, 0));

test("only the cells the coast runs through are cut finer, and there the ground's the coast's own", () => {
  const { g, shore } = grid();
  expect(shore.cells.size).toBeGreaterThan(80);
  expect(shore.cells.size).toBeLessThan(80 * 32);
  let out = 0, n = 0;
  for (const k of shore.cells.keys()) {
    const i = k % g.samples, j = Math.floor(k / g.samples), x = i * 100 + 50, z = j * 100 + 50;
    out = Math.max(out, Math.abs(shoreSurface(shore, 100, x, z)! - channelBed(90, g.x0 + x, g.z0 + z, sea))), n++;
  }
  expect(n).toBeGreaterThan(80);
  expect(out).toBeLessThan(0.01);
  expect(shoreSurface(shore, 100, 4000, 200)).toBeUndefined();
});

test("no gap anywhere: every edge inside the piece is two triangles', or lies along its neighbours'", () => {
  const all = grid(), p = drawn(all).getAttribute("position"), at = drawn(all).getIndex()!;
  const flat = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i)},${p.getZ(i)}`, y = flat.get(key);
    if (y !== undefined) expect(p.getY(i)).toBeCloseTo(y, 3);
    else flat.set(key, p.getY(i));
  }
  let area = 0;
  for (let t = 0; t < at.count; t += 3) {
    const [a, b, c] = [at.getX(t), at.getX(t + 1), at.getX(t + 2)];
    area += ((p.getZ(b) - p.getZ(a)) * (p.getX(c) - p.getX(a)) - (p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a))) / 2;
  }
  expect(area / 8000 ** 2).toBeCloseTo(1, 5);
  // where a finer cell lies by a coarse one, its edge is straight between their corners
  const { g, shore } = all;
  for (const k of shore.cells.keys()) {
    const i = k % g.samples, j = Math.floor(k / g.samples), f = shore.at(i, j)!;
    if (shore.at(i, j - 1)) continue;
    expect(f[SPLIT / 2]).toBeCloseTo((g.heights[k] + g.heights[k + 1]) / 2, 3);
  }
});

test("a cell sunk since under another world's ground is the grid's again", () => {
  const { g, shore } = grid(), k = [...shore.cells.keys()][0], i = k % g.samples, j = Math.floor(k / g.samples);
  expect(shore.at(i, j)).toBeDefined();
  g.heights[k] -= 20;
  expect(shore.at(i, j)).toBeUndefined();
});
