import { expect, test } from "vitest";
import { MOST, depthOf, metAt, press } from "./crumple";

/** A flat panel facing the nose (-z) at z = -1.9, 1.6 m across, and another 0.5 m behind it. */
const panel = () => {
  const p: number[] = [], n: number[] = [];
  for (const z of [-1.9, -1.4]) for (let i = 0; i <= 16; i++) for (let j = 0; j <= 6; j++) p.push(-0.8 + i * 0.1, 0.2 + j * 0.1, z), n.push(0, 0, -1);
  return { p: new Float32Array(p), n: new Float32Array(n), rest: new Float32Array(p) };
};
const nose = { at: { x: 0, y: 0.5, z: -1.9 }, into: { x: 0, y: 0, z: 1 } };

test("a hit presses the bodywork in where it lands, deepest in the middle, and leaves the rest as it was", () => {
  const { p, n, rest } = panel();
  expect(press(p, n, rest, { ...nose, depth: 0.2, reach: 0.5 })).toBe(true);
  let deepest = 0, where = 0;
  for (let k = 0; k < p.length; k += 3) {
    const moved = p[k + 2] - rest[k + 2];
    expect(moved).toBeGreaterThanOrEqual(0); // (in, never out)
    if (Math.hypot(rest[k], rest[k + 1] - 0.5) >= 0.5) expect(moved).toBe(0);
    if (moved > deepest) (deepest = moved), (where = rest[k]);
  }
  expect(deepest).toBeGreaterThan(0.14);
  expect(deepest).toBeLessThan(0.27);
  expect(Math.abs(where)).toBeLessThanOrEqual(0.15);
});

test("what's behind is squashed up less, so the front never comes through it", () => {
  const { p, n, rest } = panel();
  for (let k = 0; k < 6; k++) press(p, n, rest, { ...nose, depth: 0.4, reach: 1 });
  const half = p.length / 2;
  for (let k = 0; k < half; k += 3) expect(p[k + 2]).toBeLessThan(p[half + k + 2]);
});

test("however often it's hit, no point goes further than MOST from where it was made", () => {
  const { p, n, rest } = panel();
  for (let k = 0; k < 20; k++) press(p, n, rest, { at: { x: 0, y: 0.5, z: -1.9 + k * 0.05 }, into: { x: 0, y: 0, z: 1 }, depth: 0.3, reach: 1 });
  for (let k = 0; k < p.length; k += 3) expect(Math.hypot(p[k] - rest[k], p[k + 1] - rest[k + 1], p[k + 2] - rest[k + 2])).toBeLessThan(MOST + 1e-4);
});

test("the light shows it: the panel's normals turn about the dent, and stay unit length", () => {
  const { p, n, rest } = panel();
  press(p, n, rest, { ...nose, depth: 0.25, reach: 0.6 });
  let turned = 0;
  for (let k = 0; k < n.length; k += 3) {
    expect(Math.hypot(n[k], n[k + 1], n[k + 2])).toBeCloseTo(1, 4);
    turned = Math.max(turned, Math.acos(Math.min(1, -n[k + 2])));
  }
  expect(turned).toBeGreaterThan(0.35);
});

test("two corners made at one point move together: no seam opens", () => {
  const p = new Float32Array([0.1, 0.5, -1.9, 0.1, 0.5, -1.9]), n = new Float32Array([0, 0, -1, 1, 0, 0]);
  press(p, n, p.slice(), { ...nose, depth: 0.3, reach: 0.6 });
  expect([p[0], p[1], p[2]]).toEqual([p[3], p[4], p[5]]);
});

test("a bump leaves no dent; harder goes deeper", () => {
  expect(depthOf(2)).toBe(0);
  expect(depthOf(15)).toBeGreaterThan(0.25);
  expect(depthOf(8)).toBeLessThan(depthOf(15));
  expect(depthOf(90)).toBe(MOST);
});

test("where it's met: head on, the middle of the nose, right across; at an angle, the corner", () => {
  const head = metAt(1.67, 3.8, 0, 1), corner = metAt(1.67, 3.8, Math.SQRT1_2, Math.SQRT1_2), side = metAt(1.67, 3.8, -1, 0);
  expect(head.at.x).toBeCloseTo(0, 6);
  expect(head.at.z).toBeCloseTo(-1.9, 6);
  expect(corner.at.x).toBeCloseTo(-0.835, 6);
  expect(corner.at.z).toBeCloseTo(-1.9, 6);
  expect(corner.reach).toBeLessThan(head.reach);
  expect(side.at.x).toBeCloseTo(0.835, 6);
});
