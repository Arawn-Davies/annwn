import * as T from "three";
import { expect, test } from "vitest";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { finish } from "../shared/slices";
import { makeJob } from "./avatar";
import { lighter, lighterMade } from "./lighter";
import { pedestrianLook } from "./human";

const size = (g: T.BufferGeometry) => g.index!.count / 3;

test("a shape with fewer points: every attribute kept, whole, and where it was", () => {
  const g = new T.SphereGeometry(0.12, 80, 60);
  g.setAttribute("color", new T.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(0.5), 3));
  const l = lighter(g, () => 0.013);
  expect(size(l)).toBeLessThan(size(g) / 3);
  expect(size(l)).toBeGreaterThan(400);
  expect(Object.keys(l.attributes).sort()).toEqual(Object.keys(g.attributes).sort());
  const p = l.attributes.position, n = l.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    expect(Math.abs(Math.hypot(p.getX(i), p.getY(i), p.getZ(i)) - 0.12)).toBeLessThan(0.004);
    expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 4);
  }
  // (no hole: each edge has a triangle on both sides, by where its ends are)
  const at = (i: number) => [p.getX(i), p.getY(i), p.getZ(i)].map((v) => +v.toFixed(5) + 0).join(), edges = new Map<string, number>();
  for (let i = 0; i < l.index!.count; i += 3) for (let k = 0; k < 3; k++) {
    const a = at(l.index!.getX(i + k)), b = at(l.index!.getX(i + ((k + 1) % 3)));
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    edges.set(key, (edges.get(key) ?? 0) + 1);
  }
  expect([...edges.values()].filter((c) => c === 1)).toHaveLength(0);
});

test("a hem stays the line it was, and the two sides of a turned-in one stay two", () => {
  // a tube, open at both ends, with another just inside it facing in
  const tube = (r: number, inward: boolean) => {
    const g = new T.CylinderGeometry(r, r, 0.4, 120, 60, true);
    if (inward) { const i = g.index!; for (let k = 0; k < i.count; k += 3) { const a = i.getX(k); i.setX(k, i.getX(k + 1)); i.setX(k + 1, a); } g.computeVertexNormals(); }
    return g;
  };
  const both = mergeGeometries([tube(0.15, false), tube(0.147, true)])!, l = lighter(both, () => 0.021), p = l.attributes.position;
  expect(size(l)).toBeLessThan(size(both) / 4);
  let outside = 0, inside = 0, top = 0;
  for (let i = 0; i < p.count; i++) {
    const r = Math.hypot(p.getX(i), p.getZ(i));
    if (Math.abs(r - 0.15) < 1e-4) outside++;
    else if (Math.abs(r - 0.147) < 1e-4) inside++;
    if (Math.abs(p.getY(i) - 0.2) < 1e-5) top++;
  }
  expect(outside + inside).toBe(p.count);
  expect(Math.min(outside, inside)).toBeGreaterThan(100);
  expect(top).toBeGreaterThan(100); // (round both hems, no further apart than 13 mm)
});

test("someone in a room is a quarter of the triangles of someone in the street, the face the finest", () => {
  const made = finish(makeJob(pedestrianLook(1), "clear")), light = lighterMade(made);
  const count = (m: typeof made) => [...Object.values(m.worn!.sheets), m.worn!.leftShoe, m.worn!.rightShoe, m.head, m.lengths, m.short].reduce((s, g) => s + (g ? size(g) : 0), 0);
  expect(count(light)).toBeLessThan(count(made) / 4);
  expect(size(light.head!)).toBeGreaterThan(5000);
  const bones = light.worn!.sheets.skin!.attributes;
  expect(bones.skinIndex.count).toBe(bones.position.count);
}, 60000);
