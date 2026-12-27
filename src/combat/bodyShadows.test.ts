import * as THREE from "three";
import { afterEach, expect, test } from "vitest";
import { clearDevastation, devastate, devastated, devastation, diedAt, parseDevastation, restoreDevastation, stepDevastation } from "../world/devastation";
import { bodyShadows, stoodAbout } from "./bodyShadows";

afterEach(clearDevastation);

/** A long street running east, a corner every 60 m. */
const street = (reversed = false) => {
  const xs = Array.from({ length: 40 }, (_, i) => -1200 + i * 60);
  if (reversed) xs.reverse();
  const graph = { x: (n: number) => xs[n], z: () => 10, neighbours: (n: number) => [n - 1, n + 1].filter((k) => k >= 0 && k < xs.length) };
  return { graph, townNodes: (x: number) => xs.flatMap((at, n) => (Math.abs(at - x) < 110 ? [n] : [])) };
};
const none = { graph: street().graph, townNodes: () => [] };
function made(streets: Parameters<typeof bodyShadows>[0]["streets"] = none, surface: (x: number, z: number) => number = () => 5, bare?: (x: number, z: number) => boolean) {
  const meshes: THREE.InstancedMesh[] = [];
  const s = bodyShadows({ add: (m) => meshes.push(m as THREE.InstancedMesh), streets, surface, bare });
  const m = new THREE.Matrix4();
  const all = () => meshes.flatMap((mesh) => Array.from({ length: mesh.count }, (_, i) => {
    mesh.getMatrixAt(i, m);
    const foot = new THREE.Vector3(0, 0, 0).applyMatrix4(m), head = new THREE.Vector3(0, 0, 1).applyMatrix4(m), up = new THREE.Vector3(0, 1, 0).transformDirection(m);
    return { foot, head, up };
  }));
  return { ...s, meshes, all };
}

test("with no bomb there's nothing made at all", () => {
  const s = made(street());
  s.update(0, 0, 1);
  expect(s.meshes).toHaveLength(0);
});

test("where somebody stood as the front went over: on the ground, thrown away from the middle, longer further off", () => {
  devastate(-3000, 0, 9000);
  stepDevastation(3.05);
  diedAt(20, 0);
  diedAt(5000, 0); // (it hasn't got there)
  const s = made();
  s.update(0, 0, 1);
  expect(s.all()).toHaveLength(1);
  const [a] = s.all();
  expect(a.foot.x).toBeCloseTo(20);
  expect(a.foot.y).toBeGreaterThan(5);
  expect(a.foot.y).toBeLessThan(5.1);
  expect(a.head.x - a.foot.x).toBeCloseTo(1.7 + 3020 / 2500, 1);
  expect(a.head.z).toBeCloseTo(0);
  expect(a.up.y).toBeCloseTo(1);
  expect(s.meshes.every((m) => m.userData.still)).toBe(true);
});

test("on a slope it lies along the slope, and none's burnt into water", () => {
  devastate(-500, 0, 5000);
  stepDevastation(1);
  diedAt(10, 0);
  const s = made(none, (x) => x * 0.2);
  s.update(0, 0, 1);
  const [a] = s.all();
  expect(a.head.y - a.foot.y).toBeCloseTo((a.head.x - a.foot.x) * 0.2);
  expect(a.up.x).toBeLessThan(0);
  const wet = made(none, () => 0, () => true);
  wet.update(0, 0, 1);
  expect(wet.all()).toHaveLength(0);
});

test("along the pavements of any town laid waste: the same ones each time, whichever way its streets are read", () => {
  const key = (p: { x: number; z: number }) => `${p.x.toFixed(2)} ${p.z.toFixed(2)}`;
  const one = stoodAbout(street(), 0, 0).map(key).sort();
  expect(one.length).toBeGreaterThan(1);
  expect(stoodAbout(street(true), 0, 0).map(key).sort()).toEqual(one);
  const s = made(street());
  devastate(-300, 10, 9000);
  stepDevastation(9);
  let most = 0;
  for (let x = -900; x < 900; x += 60) s.update(x, 10, 1), (most = Math.max(most, s.all().length));
  expect(most).toBeGreaterThan(1);
  expect(s.all().every((a) => devastated(a.foot.x, a.foot.z))).toBe(true);
  // the land put back: gone with it
  clearDevastation();
  s.update(900, 10, 0.01);
  expect(s.all()).toHaveLength(0);
});

test("who died where is in the saved game, near enough; not those found dead there afterwards", () => {
  devastate(100, 50, 2000);
  stepDevastation(0.5);
  diedAt(120.04, 60);
  stepDevastation(10);
  diedAt(130, 60);
  const kept = parseDevastation(JSON.parse(JSON.stringify(devastation())));
  expect(kept[0].dead).toEqual([200, 100]);
  restoreDevastation(kept);
  const s = made();
  s.update(110, 60, 1);
  expect(s.all()[0].foot.x).toBeCloseTo(120);
  expect(parseDevastation([{ ...kept[0], dead: [1, "x"] }])[0].dead).toBeUndefined();
  expect(parseDevastation([{ ...kept[0], dead: [1] }])[0].dead).toBeUndefined();
});
