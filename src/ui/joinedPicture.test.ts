import { expect, test } from "vitest";
import { landOf } from "../world/channel";
import { ownGround, pastGround, plainEdge } from "./joinedPicture";
import { COAST as COAST_CELL, LAND as LAND_CELL, SEA as SEA_CELL } from "./seaMap";

const COAST = [0xe4, 0xd8, 0xb0, 255], LAND = [0x3f, 0x5a, 0x35, 255], SEA = [0x3d, 0x6a, 0x8a, 255], ROAD = [0xd9, 0xd6, 0xcf, 255];
/** A row of pixels 100 m apart, from x 0. */
const row = (...px: number[][]) => new Uint8ClampedArray(px.flat());
const pixels = (d: Uint8ClampedArray) => Array.from({ length: d.length / 4 }, (_, i) => [...d.slice(i * 4, i * 4 + 4)]);
const at = { x0: 0, z0: 0, scale: 0.01, width: 5 };
// (world 0 up to x 300, world 1 beyond it, no ground past x 1000)
const worldAt = (x: number, z: number) => (z < -300 || z > 300 || x < 0 || x > 1000 ? -1 : x < 300 ? 0 : 1);

test("no coast where another region's ground goes on; a coast by the sea is kept", () => {
  const d = row(COAST, SEA, COAST, LAND, LAND);
  ownGround(d, at, 0, 0, worldAt, false);
  expect(pixels(d)).toEqual([COAST, SEA, LAND, LAND, LAND]);
});

test("a region joined on is drawn over its own ground alone", () => {
  const d = row(SEA, SEA, COAST, ROAD, COAST);
  ownGround(d, at, 0, 1, worldAt, true);
  expect(pixels(d).map((p) => p[3])).toEqual([0, 0, 0, 255, 255]);
  expect(pixels(d)[3]).toEqual(ROAD);
  expect(pixels(d)[4]).toEqual(LAND); // (its edge, 150 m from the first's)
});

test("a strip further down the picture is read where it lies", () => {
  const d = row(ROAD, ROAD, ROAD, ROAD, ROAD);
  ownGround(d, at, 9, 1, worldAt, true); // (z 950: no ground)
  expect(pixels(d).every((p) => p[3] === 0)).toBe(true);
});

test("past the regions' ground the map has the world's own shore: land, the line of the coast, then sea to the map's edge", () => {
  const land = landOf([0, 0, 3, 1, 0, 3], 256), job = pastGround({ x0: -2000, z0: -2000, scale: 0.01, wide: 50, deep: 50 }, {
    worldAt: (x, z) => (x >= 0 && x < 1024 && z >= 0 && z < 512 ? 0 : -1), land, height: (x, z) => 700 - land.depth(x, z), seaLevel: 0 });
  let step = job.next();
  while (!step.done) step = job.next();
  const is = (x: number, z: number) => step.value!.is(Math.floor((z + 2000) / 100) * 50 + Math.floor((x + 2000) / 100));
  expect(is(500, 250)).toBeUndefined(); // (the region's own)
  expect(is(500, 750)).toBe(LAND_CELL);
  expect(is(500, 950)).toBe(COAST_CELL);
  expect(is(500, 1050)).toBe(SEA_CELL);
  expect(is(-1950, -1950)).toBe(SEA_CELL);
  expect(is(2950, 2950)).toBe(SEA_CELL);
});

test("the map's outermost pixels, carried on past its edges, are land or sea and nothing else", () => {
  const d = row(SEA, ROAD, COAST, LAND);
  plainEdge(d);
  expect(pixels(d)).toEqual([SEA, LAND, LAND, LAND]);
});

test("the first region's sea stops at another's ground, and at the pixel beside it: a line of it showed through", () => {
  // (x 50 to 450: world 1 from x 300)
  const d = row(SEA, SEA, SEA, SEA, ROAD);
  ownGround(d, at, 0, 0, worldAt, false);
  expect(pixels(d)).toEqual([SEA, SEA, LAND, LAND, ROAD]);
  // and a joined region's own, beside the first's
  const e = row(SEA, SEA, SEA, SEA, SEA);
  ownGround(e, at, 0, 1, worldAt, true);
  expect(pixels(e).slice(3)).toEqual([LAND, SEA]);
});

test("no line at a region's edge where the land's carried on past it to the shore; by the sea it's kept", () => {
  const d = row(LAND, ROAD, COAST, LAND, LAND), e = d.slice();
  const place = { ...at, x0: 700 }; // (the last pixels by x 1000, where the ground stops)
  ownGround(d, place, 0, 1, worldAt, true, () => true);
  expect(pixels(d)[2]).toEqual(LAND);
  ownGround(e, place, 0, 1, worldAt, true, () => false);
  expect(pixels(e)[2]).toEqual(COAST);
});
