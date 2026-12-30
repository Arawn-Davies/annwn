import { expect, test } from "vitest";
import { notStructure, withoutThem } from "./notStructures";

const cell = (x: number, z: number) => [x, z, x + 1, z, x + 1, z + 1, x, z + 1];
const list = [{ x0: 100, z0: 200, x1: 150, z1: 260 }];

test("a structure's one of them by where it stands", () => {
  expect(notStructure(list, { x0: 100, z0: 200, x1: 150, z1: 260 })).toBe(true);
  expect(notStructure(list, { x0: 0, z0: 0, x1: 50, z1: 60 })).toBe(false);
  expect(notStructure(undefined, { x0: 100, z0: 200, x1: 150, z1: 260 })).toBe(false);
});

test("its cells go from the solids; the buildings there, the cells elsewhere and the fences stay, each with its own top", () => {
  const house = [110, 210, 122, 210, 122, 218, 110, 218], fence = [101, 201, 105, 201, 105, 201.1, 101, 201.1];
  const s = { footprints: [house, cell(120, 230), cell(20, 30), cell(149, 259), fence, cell(130, 240)], built: 4, fenced: 1, tops: [9, 20, 30, 21], bottoms: [-Infinity, -Infinity, 4, -Infinity] };
  // (what's after the built ones is walls, trunks and posts: not a structure's)
  expect(withoutThem(s, list)).toEqual({ footprints: [house, cell(20, 30), fence, cell(130, 240)], built: 2, fenced: 1, tops: [9, 30], bottoms: [-Infinity, 4] });
  expect(withoutThem(s, undefined)).toBe(s);
});

test("one of a region joined on, before its solids are moved", () => {
  const s = { footprints: [cell(20, 30)], built: 1, fenced: 0, tops: [30], bottoms: [-Infinity] };
  expect(withoutThem(s, list, { x: 100, z: 200 }).built).toBe(0);
  expect(withoutThem(s, list)).toBe(s);
});
