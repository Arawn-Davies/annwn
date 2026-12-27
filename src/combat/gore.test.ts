import * as THREE from "three";
import { expect, test } from "vitest";
import { type GoreLevel, type GoreVehicle, createGore } from "./gore";

function made(ground: (x: number, z: number, y?: number) => number = () => 0, cars: GoreVehicle[] = []) {
  const meshes: THREE.InstancedMesh[] = [];
  let level: GoreLevel = "extreme", s = 7;
  const g = createGore({ add: (m) => meshes.push(m as THREE.InstancedMesh), ground, vehicles: () => cars, level: () => level, rand: () => (s = (s * 16807) % 2147483647) / 2147483647 });
  const run = (seconds: number, each?: () => void) => { for (let k = 0; k < seconds * 60; k++) each?.(), g.step(1 / 60, { x: 0, z: 0 }); };
  const m = new THREE.Matrix4();
  const at = (name: string) => meshes.filter((mesh) => mesh.name.startsWith(`gore:${name}`)).flatMap((mesh) => Array.from({ length: mesh.visible ? mesh.count : 0 }, (_, i) => {
    mesh.getMatrixAt(i, m);
    const place = new THREE.Vector3().setFromMatrixPosition(m), size = new THREE.Vector3().setFromMatrixScale(m), c = new THREE.Color();
    mesh.getColorAt(i, c);
    return { place, size, colour: c, matrix: m.clone(), mesh };
  })).filter((one) => one.size.x > 0);
  const all = () => ["pool", "spot", "smear", "drop", "chunk", "entrails"].reduce((n, name) => n + at(name).length, 0);
  return { ...g, meshes, run, at, all, set: (l: GoreLevel) => (level = l) };
}
const O = { x: 0, y: 1, z: 0 }, UP = { x: 0, y: 2, z: 0 };

test("how much there is goes by the setting, and off is nothing, what's lying there gone at once", () => {
  for (const [level, pools, chunks] of [["off", 0, 0], ["low", 0, 0], ["full", 1, 0], ["extreme", 1, 1]] as const) {
    const g = made();
    g.set(level);
    g.hit(O, { x: 1, y: 0, z: 0 }, 40);
    g.pool(O, 1.5, g);
    g.burst({ x: 3, y: 1, z: 0 }, UP, 6);
    g.smear({ x: 0, y: 0, z: 3 }, { x: 2, y: 0, z: 3 });
    g.run(4);
    expect(g.at("spot").length > 0, level).toBe(level !== "off");
    expect(g.at("pool").length > 0, level).toBe(!!pools);
    expect(g.at("smear").length > 0, level).toBe(!!pools);
    expect(g.at("chunk").length > 0 && g.at("entrails").length > 0, level).toBe(!!chunks);
    g.set("off");
    g.run(1 / 60);
    expect(g.all()).toBe(0);
    expect(g.meshes.every((m) => !m.visible)).toBe(true);
  }
});

test("a shot sprays on the way it was going, and lands as spots there", () => {
  const g = made();
  g.hit(O, { x: 9, y: 0, z: 0 }, 60);
  g.run(3);
  const spots = g.at("spot");
  expect(spots.length).toBeGreaterThan(8);
  expect(spots.reduce((n, s) => n + s.place.x, 0) / spots.length).toBeGreaterThan(0.7);
  expect(g.at("drop")).toHaveLength(0);
});

test("a pool spreads over ten seconds, browns as it dries, and goes; asked again for the same body it's the one pool", () => {
  const g = made(), body = {};
  g.pool(O, 1.6, body);
  g.run(0.2);
  const first = g.at("pool")[0];
  expect(first.size.x).toBeLessThan(0.7);
  g.run(11);
  expect(g.at("pool")[0].size.x).toBeCloseTo(1.6, 1);
  g.pool(O, 2, body);
  g.run(1);
  expect(g.at("pool")).toHaveLength(1);
  expect(g.at("pool")[0].size.x).toBeCloseTo(2, 1);
  g.run(200);
  const dry = g.at("pool")[0];
  expect(dry.colour.r).toBeLessThan(first.colour.r / 2);
  expect(dry.colour.g / dry.colour.r).toBeGreaterThan(first.colour.g / first.colour.r);
  g.run(110);
  expect(g.all()).toBe(0);
});

test.each([["flat", () => 0], ["a slope", (x: number, z: number) => x * 0.3 - z * 0.15], ["a kerb", (x: number) => (x > 0.3 ? 0.12 : 0)]] as const)("on %s, no stain's sunk or stood on end", (_name, ground) => {
  const g = made(ground);
  for (let k = 0; k < 12; k++) g.pool({ x: Math.cos(k) * 2, y: ground(Math.cos(k) * 2, Math.sin(k) * 2), z: Math.sin(k) * 2 }, 1.4);
  g.run(12);
  const pools = g.at("pool");
  expect(pools.length).toBeGreaterThan(10);
  for (const p of pools)
    for (const [x, z] of [[0, 0], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]]) {
      const v = new THREE.Vector3(x, 0, z).applyMatrix4(p.matrix), over = v.y - ground(v.x, v.z);
      expect(over).toBeGreaterThan(0);
      expect(over).toBeLessThan(0.14);
    }
});

const car = (x = 0): GoreVehicle => ({ x, y: 0, z: 0, heading: 0, length: 4.4, width: 1.8, height: 1.45, key: {} });
test("what lands on a car stays on it and goes with it; stopped dead, what's on its roof and bonnet is thrown off the front", () => {
  const c = car(), g = made(() => 0, [c]);
  for (let k = 0; k < 6; k++) g.burst({ x: 0, y: 2.6, z: 0 }, { x: 0, y: 0, z: 0 }, 6);
  g.run(3);
  const on = () => [...g.at("chunk"), ...g.at("entrails")].filter((b) => b.place.y > 0.7);
  const start = on().length;
  expect(start).toBeGreaterThan(2);
  // away it goes, to -z, at an ordinary pull
  let v = 0;
  g.run(3, () => { v = Math.min(12, v + 5 / 60); c.z -= v / 60; });
  expect(on().length).toBe(start);
  expect(on().every((b) => Math.abs(b.place.z - c.z) < 2.3 && Math.abs(b.place.x) < 1)).toBe(true);
  const z = c.z;
  g.run(3);
  // (what was on its boot comes up against the back of the cabin, and may stay)
  expect(on().length).toBeLessThan(start);
  expect(on().every((b) => b.place.z - c.z > 4.4 * 0.3)).toBe(true);
  expect(Math.min(...g.at("chunk").map((b) => b.place.z))).toBeLessThan(z - 3);
});
test("and when the car's gone, so is what was on it", () => {
  const cars = [car()], g = made(() => 0, cars);
  for (let k = 0; k < 6; k++) g.burst({ x: 0, y: 2.6, z: 0 }, { x: 0, y: 0, z: 0 }, 6);
  g.run(3);
  cars.length = 0;
  g.run(0.1);
  expect([...g.at("chunk"), ...g.at("entrails")].every((b) => b.place.y < 0.2)).toBe(true);
});

test("however much of it there's been, there's never more than was allowed for: under 15,000 triangles", () => {
  const g = made();
  for (let k = 0; k < 150; k++) {
    const at = { x: (k % 13) - 6, y: 1, z: (k % 7) - 3 };
    g.burst(at, UP, 8);
    g.hit(at, { x: 1, y: 0, z: 1 }, 100);
    g.pool(at, 2);
    g.smear(at, { x: at.x + 5, y: 1, z: at.z });
    g.run(0.2);
  }
  expect(g.meshes.length).toBe(10);
  expect(g.all()).toBeGreaterThan(200);
  expect(g.meshes.reduce((n, m) => n + (m.geometry.getIndex()?.count ?? m.geometry.getAttribute("position").count) / 3 * m.instanceMatrix.count, 0)).toBeLessThanOrEqual(15000);
  expect(g.meshes.every((m) => m.name.startsWith("gore:"))).toBe(true);
  // (or the native games leave them all out a way from the middle of the map)
  expect(g.meshes.every((m) => m.userData.cullRadius === 1e9)).toBe(true);
  g.clear();
  expect(g.all()).toBe(0);
});
