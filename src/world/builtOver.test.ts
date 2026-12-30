import { expect, test } from "vitest";
import { builtOver, withoutBuilt } from "./builtOver";

test("only a landmark with its site given takes the map's building from under it", () => {
  expect([...builtOver([{ model: "clockTower", x: 0, z: 0, replaces: [1] }, { model: "bowl", x: 0, z: 0, replaces: [2, 3], site: [[0, 0, 1, 0, 1, 1]] }])]).toEqual([2, 3]);
});

test("a building taken out leaves the others, the fences and their heights in step", () => {
  const s = { footprints: [[1], [2], [3], [9]], built: 3, tops: [10, 20, 30], bottoms: [-1, -2, -3], fenced: 1 };
  expect(withoutBuilt(s, new Set([1]))).toEqual({ footprints: [[1], [3], [9]], built: 2, tops: [10, 30], bottoms: [-1, -3], fenced: 1 });
  expect(withoutBuilt(s, new Set())).toBe(s);
});
