import { expect, test } from "vitest";
import type { Underpass } from "./underpass";
import { underLight, underNumbers } from "./underLight";

// 100 m long running south, 9 m to each wall, 5 m high, on the level at 50 m; a wall down the middle
const u: Underpass = { from: [1000, 2000, 50], to: [1000, 2100, 50], half: 9, headroom: 5, divided: true, ways: [] };
const k = underNumbers(u), UP: V = [0, 1, 0], DOWN: V = [0, -1, 0];
type V = [number, number, number];
const unit = (x: number, y: number, z: number): V => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
const at = (along: number, across: number, up: number): V => [1000 - across, 50 + up, 2000 + along];

test("outside it and on top of it, the light's as it was", () => {
  const noon = unit(0, 1, -0.5);
  for (const p of [at(-3, 0, 0), at(103, 4, 0), at(50, 12, 0), at(50, 4, 5.6), at(50, 4, 7)]) expect(underLight(k, p, UP, noon)).toEqual({ sun: 1, sky: 1, lamps: 0 });
  expect(underLight(k, at(0.02, 0, 2), [0, 0, -1], noon)).toEqual({ sun: 1, sky: 1, lamps: 0 }); // (the end of the wall down its middle, seen from outside)
  expect(underLight(new Array(12).fill(0), at(50, 4, 0), UP, noon)).toEqual({ sun: 1, sky: 1, lamps: 0 });
});

test("the sun comes in at a mouth as far as its height lets it, and not from the other end", () => {
  const north = unit(0, 1, -1); // over the north mouth, 45 degrees up: 5 m of ceiling, so 5 m in on the floor
  expect(underLight(k, at(3, 4, 0), UP, north).sun).toBeCloseTo(1, 2);
  expect(underLight(k, at(7, 4, 0), UP, north).sun).toBeCloseTo(0, 2);
  expect(underLight(k, at(50, 4, 0), UP, north).sun).toBe(0);
  expect(underLight(k, at(97, 4, 0), UP, north).sun).toBe(0);
  expect(underLight(k, at(3, 4, 3), UP, north).sun).toBeCloseTo(0, 2); // (higher up, the lid's edge is nearer)
});

test("the walls and the one down the middle keep it out too", () => {
  const west = unit(-1, 0.3, -0.2); // nearly straight across
  expect(underLight(k, at(4, -4, 0), UP, west).sun).toBe(0);
  expect(underLight(k, at(4, 4, 0), UP, west).sun).toBe(0);
  expect(underLight(k, at(0.5, 4, 1), UP, west).sun).toBeGreaterThan(0.9);
});

test("the daylight's nearly gone a few metres in", () => {
  const sun = unit(0, 1, 0);
  expect(underLight(k, at(0.04, 4, 0), UP, sun).sky).toBeGreaterThan(0.95);
  expect(underLight(k, at(6, 4, 0), UP, sun).sky).toBeLessThan(0.5);
  expect(underLight(k, at(50, 4, 0), UP, sun).sky).toBeLessThan(0.1);
  expect(underLight(k, at(50, 4, 0), UP, sun).sky).toBeGreaterThan(0.02);
});

test("its lamps light the road most, then the walls, then the ceiling, all the way along (the pools under them are in its colours)", () => {
  const sun = unit(0, 1, 0), lit = (along: number, n: V) => underLight(k, at(along, 4, 1), n, sun).lamps;
  expect(lit(44, UP)).toBe(lit(48, UP));
  expect(lit(48, UP)).toBeGreaterThan(lit(48, [1, 0, 0]));
  expect(lit(48, [1, 0, 0])).toBeGreaterThan(lit(48, DOWN));
  expect(lit(48, DOWN)).toBeGreaterThan(0.1);
  expect(lit(48, UP)).toBeLessThan(1);
});
