import * as THREE from "three";
import { expect, test } from "vitest";
import { sizeOf } from "./carKinds";
import { createLoose } from "./loose";
import { armyPosts, createParked, policePosts } from "./parkedForces";

const street = (id: string, z: number, width = 6) => ({ id, kind: "residential", width, points: [-400, z, 400, z] });
const roads = Array.from({ length: 9 }, (_, k) => street(`r${k}`, (k - 4) * 90));

test("a town has police cars at its kerbs, clear of the traffic's side of the road, the same ones each time; the country has none", () => {
  const town = [{ name: "Y Dref", kind: "town", x: 0, z: 0 }], got = policePosts(roads, town);
  expect(got.length).toBe(3);
  expect(got).toEqual(policePosts(roads, town));
  for (const p of got) {
    expect(p.kind).toBe("police");
    const road = roads.find((r) => Math.abs(r.points[1] - p.z) < 10)!, off = Math.abs(p.z - road.points[1]);
    expect(off - sizeOf("police").width / 2).toBeGreaterThan(2.2);
    expect(Math.abs(Math.sin(p.heading))).toBeCloseTo(1);
  }
  expect(policePosts(roads, [{ name: "Fferm", kind: "farm", x: 0, z: 0 }])).toEqual([]);
});

const square = (x: number, z: number, s: number) => [x - s, z - s, x + s, z - s, x + s, z + s, x - s, z + s];

test("jeeps, a carrier and a tank on an airfield's apron, facing in, apart, and not where the aircraft are", () => {
  const plane = { x: -60 + 30, z: -60 + 9 }, got = armyPosts([square(0, 0, 60)], [], [plane]);
  expect(got.length).toBe(5);
  expect(got.map((p) => p.kind)).toContain("tank");
  expect(got.map((p) => p.kind)).toContain("jeep");
  for (const p of got) {
    expect(Math.hypot(p.x - plane.x, p.z - plane.z)).toBeGreaterThan(16);
    // (its nose towards the middle)
    expect(-Math.sin(p.heading) * -p.x + -Math.cos(p.heading) * -p.z).toBeGreaterThan(0);
    for (const q of got) if (q !== p) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(9);
  }
});

test("a civil airport has none while there's an air base on the map, but does if it's all there is", () => {
  const airport = square(0, 0, 60), base = square(9000, 0, 60), places = [{ name: "Liverpool John Lennon Airport", kind: "aerodrome", x: 100, z: 0 }, { name: "RAF Valley", kind: "aerodrome", x: 9000, z: 100 }];
  expect(armyPosts([airport, base], places, []).every((p) => p.x > 5000)).toBe(true);
  expect(armyPosts([airport], places, []).length).toBeGreaterThan(0);
});

test("they're stood there when you come near and taken in when you've gone; one you've taken isn't back till you've been well away", () => {
  const seen: THREE.Object3D[] = [];
  const loose = createLoose({ add: (m) => void seen.push(m), remove: (m) => void seen.splice(seen.indexOf(m), 1), ground: () => 0, clear: (x, z) => ({ x, z }) });
  const parked = createParked(loose, () => true), step = (x: number) => (parked.step(1, { x, z: 0 }), loose.step(1 / 60, { x, z: 0 }));
  parked.set([{ key: "a", kind: "police", x: 0, z: 0, heading: 0 }, { key: "b", kind: "jeep", x: 20, z: 0, heading: 0 }]);
  step(5000);
  expect(loose.list()).toHaveLength(0);
  step(100);
  step(100);
  expect(loose.list()).toHaveLength(2);
  step(5000);
  expect(loose.list()).toHaveLength(0);
  step(10);
  const police = loose.list().find((l) => l.kind === "police")!;
  parked.taken(police.place);
  loose.take(police);
  step(10);
  expect(loose.list().map((l) => l.kind)).toEqual(["jeep"]);
  step(900);
  step(10);
  expect(loose.list()).toHaveLength(2);
  expect(seen).toHaveLength(2);
});

test("one that's been run into is left where it's knocked to, and another isn't put in its place", () => {
  const loose = createLoose({ add: () => {}, remove: () => {}, ground: () => 0, clear: (x, z) => ({ x, z }) });
  const parked = createParked(loose, () => true);
  parked.set([{ key: "a", kind: "police", x: 0, z: 0, heading: 0 }]);
  parked.step(1, { x: 10, z: 0 });
  const l = loose.list()[0];
  l.vx = 6;
  for (let k = 0; k < 120; k++) (loose.step(1 / 60, { x: 10, z: 0 }), parked.step(1 / 60, { x: 10, z: 0 }));
  expect(loose.list()).toEqual([l]);
  expect(l.place).toBeUndefined();
  expect(l.x).toBeGreaterThan(1);
});
