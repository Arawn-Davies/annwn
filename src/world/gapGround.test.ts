import { expect, test } from "vitest";
import { EDGE, landOf } from "./channel";
import { carriedOn, gapGround } from "./gapGround";

// a square of tiles 0 to 5120 m each way
const land = landOf(Array.from({ length: 20 }, (_, k) => [k, 0, 19]).flat(), 256);
const hill = (x: number, z: number) => 60 + 20 * Math.sin(x / 700) + z / 200;

test("the nearest place on the ground, from any side and off a corner", () => {
  expect(land.nearest(-300, 1000)).toEqual({ x: 0, z: 1000 });
  expect(land.nearest(6000, 6000)).toEqual({ x: 5120, z: 5120 });
  expect(land.nearest(700, 900)).toEqual({ x: 700, z: 900 });
  expect(land.nearest(50000, 0)).toEqual({ x: 5120, z: 0 });
  expect(land.nearest(0, 50000)).toBeUndefined();
});

test("the ground carries on from the tiles' edge at its height, and smoother the further out", () => {
  expect(carriedOn(land, 2000, 5120, hill)).toBeCloseTo(hill(2000, 5120), 6);
  expect(carriedOn(land, 2000, 5130, hill)!).toBeCloseTo(hill(2000, 5120), 0);
  const range = (out: number) => {
    const s = Array.from({ length: 30 }, (_, k) => carriedOn(land, 1000 + k * 100, 5120 + out, hill)!);
    return Math.max(...s) - Math.min(...s);
  };
  expect(range(2400)).toBeLessThan(range(0) - 5);
});

test("only what no other distant ground covers is filled, and it meets the one beside it", () => {
  const other = { x0: -9000, z0: -9000, x1: 3000, z1: 14000, rim: () => 30 };
  const g = gapGround({ land, within: { x0: -3500, z0: -3500, x1: 8620, z1: 8620 }, others: [other], spacing: 100, edge: hill })!;
  const at = (x: number, z: number) => g.heights[Math.round((z - g.z0) / 100) * g.samples + Math.round((x - g.x0) / 100)];
  expect((g.samples - 1) % 8).toBe(0);
  expect(g.x0).toBe(2900);
  expect(at(3000, 6000)).toBe(30); // (the other's own height where they meet)
  expect(at(4000, 6000)).toBeCloseTo(carriedOn(land, 4000, 6000, hill)!, 4);
  expect(at(6000, 6000)).toBeGreaterThan(40); // (round the corner)
  expect(at(6000, -1000)).toBeGreaterThan(40);
  expect(at(4000, 2500)).toBeLessThan(-14); // (deep under the tiles)
  expect(land.depth(4000, 2500)).toBe(EDGE);
  // all of it covered: nothing to make
  expect(gapGround({ land, within: { x0: -3500, z0: -3500, x1: 8620, z1: 8620 }, others: [{ ...other, x1: 20000 }], spacing: 100, edge: hill })).toBeUndefined();
});
