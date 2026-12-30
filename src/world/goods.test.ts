import { expect, test } from "vitest";
import { GOODS, GOOD_NAMES, PLAIN_CELL, bayOf, plain, printed, shapeOf } from "./goods";

test("a good stands on the shelf the size it is, its faces outward and its print the right way up", () => {
  for (const plainer of [false, true]) for (const name of GOOD_NAMES) {
    const { points, faces } = shapeOf(name, plainer), g = GOODS[name];
    const at = (i: number) => points.slice(i * 9, i * 9 + 9);
    let low = Infinity, high = -Infinity, wide = 0;
    for (let i = 0; i < points.length / 9; i++) {
      const p = at(i);
      low = Math.min(low, p[1]);
      high = Math.max(high, p[1]);
      wide = Math.max(wide, Math.abs(p[0]));
      expect(Math.hypot(p[3], p[4], p[5]), name).toBeCloseTo(1, 2);
      expect(Math.floor(p[8]), name).toBeLessThanOrEqual(PLAIN_CELL);
    }
    expect(low, name).toBeCloseTo(0, 5);
    expect(high, name).toBeCloseTo(g.h, 5);
    expect(wide, name).toBeLessThan((g.w / 2) * 1.03);
    for (let f = 0; f < faces.length; f += 3) {
      const [a, b, c] = [at(faces[f]), at(faces[f + 1]), at(faces[f + 2])];
      const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], d = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [e[1] * d[2] - e[2] * d[1], e[2] * d[0] - e[0] * d[2], e[0] * d[1] - e[1] * d[0]];
      expect(n[0] * a[3] + n[1] * a[4] + n[2] * a[5], `${name}, face ${f / 3}`).toBeGreaterThan(0);
    }
  }
});

test("the print's a cell and a place in it, whatever the rounding", () => {
  for (const cell of [0, 7, PLAIN_CELL]) for (const bright of [0, 0.5, 1]) expect(Math.floor(Math.fround(printed(cell, 0, 0, bright)[2]))).toBe(cell);
  expect(Math.floor(plain("milk")[2])).toBe(PLAIN_CELL);
});

test("in a big hall each is a third of the drawing or less", () => {
  const all = (plainer: boolean) => GOOD_NAMES.reduce((n, name) => n + shapeOf(name, plainer).points.length, 0);
  expect(all(true)).toBeLessThan(all(false) * 0.45);
});

test("a chemist's has medicine and no beer; the fridge at the shop has cold drinks", () => {
  const chemist = Array.from({ length: 12 }, (_, i) => bayOf("chemist", i)).flat();
  expect(chemist).toContain("painkillers");
  expect(chemist).not.toContain("ale");
  expect(bayOf("shop", 0, true)).toContain("cola");
  expect(bayOf("somewhere else", 3).length).toBeGreaterThan(1);
  expect(bayOf("shop", -5).length).toBeGreaterThan(1);
});
