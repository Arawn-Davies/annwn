import * as THREE from "three";
import { expect, test } from "vitest";
import { buildDriveGraph } from "../npc/traffic";
import { finish } from "../shared/slices";
import { createBusStops } from "./busStops";

type At = { x: number; z: number };
const road = (...points: number[]) => ({ id: points.join(), kind: "residential", width: 5, points }) as never;
/** A road every 60 m along z = `z` from x0 to x1. */
const along = (z: number, x0: number, x1: number) => road(...Array.from({ length: Math.round((x1 - x0) / 60) + 1 }, (_, k) => [x0 + k * 60, z]).flat());
const village = (name: string, x: number, z: number, kind = "village") => ({ name, kind, x, z });
const make = (places: unknown[], stations: unknown[] = [], gone: (x: number, z: number) => boolean = () => false) => {
  const scene = new THREE.Group();
  const stops = createBusStops({ add: (o) => scene.add(o), remove: (o) => scene.remove(o), ground: () => 3, gone });
  stops.want([{ stations, points: [-9000, 0, 9000, 0] }] as never, { places, areas: [] } as never);
  return { scene, stops };
};
const all = () => true;
const where = (list: readonly (At & { name: string })[]) => [...list].map((s) => `${s.name} ${s.x.toFixed(2)} ${s.z.toFixed(2)}`).sort();

test("a stop at the kerb of the plain road nearest each village and station, and none where there's no road within 400 m", () => {
  const { stops } = make([village("Near", 30, 90), village("Far", 30, 900), village("Peak", 0, 0, "peak")], [{ name: "Halt", x: 1500, z: 40 }]);
  finish(stops.lookJob(buildDriveGraph([along(0, -300, 1800)]), all, { x: 0, z: 0 }));
  expect(stops.list.map((s) => s.name).sort()).toEqual(["Halt station", "Near"]);
  const halt = stops.list.find((s) => s.station === "Halt")!;
  expect(Math.abs(halt.z)).toBeCloseTo(4, 5); // (half the road, and 1.5 m)
  expect(halt.x).toBe(1500);
});

test("nothing's put in till the roads that could change it are all in", () => {
  const { stops } = make([village("A", 0, 200)]);
  const first = buildDriveGraph([along(0, -300, 300)]), both = buildDriveGraph([along(0, -300, 300), along(260, -300, 300)]);
  const held = (edge: number) => (_x: number, z: number, r: number) => z + r <= edge;
  finish(stops.lookJob(first, held(250), { x: 0, z: 0 }));
  expect(stops.list).toHaveLength(0); // (a road 200 m off, but what's 60 m the other way isn't known)
  finish(stops.lookJob(both, held(600), { x: 0, z: 0 }));
  expect(stops.list).toHaveLength(1);
  expect(Math.abs(stops.list[0].z - 260)).toBeCloseTo(4, 5);
});

test("the same stops whichever way you come, and however much of the map's held", () => {
  let seed = 11;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const roads = Array.from({ length: 160 }, () => {
    let x = rand() * 10000, z = rand() * 10000;
    const turn = rand() * 6.28, points: number[] = [];
    for (let k = 0; k < 16; k++) points.push((x += 50 * Math.cos(turn + k * 0.1)), (z += 50 * Math.sin(turn + k * 0.1)));
    return { id: `r${x}`, kind: "residential", width: 5, points };
  });
  const places = Array.from({ length: 220 }, (_, k) => village(`V${k}`, rand() * 10000, rand() * 10000));
  const S = 1000;
  /** The stops after going through `way`, holding the squares within `reach` (each road whole in every square it touches). */
  const after = (way: At[], reach: number, order: 1 | -1) => {
    const { stops } = make(places);
    for (const at of way) {
      const inIt = (i: number, j: number) => Math.hypot(Math.max(i * S - at.x, 0, at.x - (i + 1) * S), Math.max(j * S - at.z, 0, at.z - (j + 1) * S)) <= reach;
      const list = roads.filter((r) => r.points.some((_, k) => k % 2 === 0 && inIt(Math.floor(r.points[k] / S), Math.floor(r.points[k + 1] / S))));
      const held = (x: number, z: number, r: number) => {
        for (let i = Math.floor((x - r) / S); i <= Math.floor((x + r) / S); i++) for (let j = Math.floor((z - r) / S); j <= Math.floor((z + r) / S); j++) if (!inIt(i, j)) return false;
        return true;
      };
      finish(stops.lookJob(buildDriveGraph((order === 1 ? list : [...list].reverse()) as never), held, at));
    }
    return stops;
  };
  const rows = Array.from({ length: 11 }, (_, i) => Array.from({ length: 11 }, (_, j) => ({ x: i * 1000, z: j * 1000 }))).flat();
  const one = where(after(rows, 1400, 1).list), other = where(after([...rows].reverse(), 4000, -1).list);
  expect(one.length).toBeGreaterThan(60);
  expect(other).toEqual(one);
});

test("two places by the same bit of road have one stop between them, the station's", () => {
  const { stops } = make([village("Town", 0, 30), village("End", 900, 30)], [{ name: "Town", x: 60, z: 20 }]);
  finish(stops.lookJob(buildDriveGraph([along(0, -600, 1500)]), all, { x: 0, z: 0 }));
  expect(stops.list.map((s) => s.name).sort()).toEqual(["End", "Town station"]);
});

test("a road with nothing but ends and junctions still has a stop, at the nearest", () => {
  const { stops } = make([village("A", 60, 5)]);
  finish(stops.lookJob(buildDriveGraph([road(0, 0, 50, 0)]), all, { x: 0, z: 0 }));
  expect(stops.list).toHaveLength(1);
  expect(Math.hypot(stops.list[0].x - 50, stops.list[0].z)).toBeCloseTo(4, 5);
});

test("the ones near you are drawn, with someone waiting beside the post and not in the road; far off or laid waste, not", () => {
  let wasted = false;
  const { stops, scene } = make([village("A", 0, 30), village("B", 3000, 30)], [], () => wasted);
  finish(stops.lookJob(buildDriveGraph([along(0, -600, 3600)]), all, { x: 1500, z: 0 }));
  const go = (x: number) => { for (let k = 0; k < 90; k++) stops.step(x, 0, 1 / 60); };
  go(0);
  expect(scene.children).toHaveLength(1);
  const a = stops.list.find((s) => s.name === "A")!, drawn = scene.children[0];
  expect([drawn.position.x, drawn.position.y, drawn.position.z]).toEqual([a.x, 3, a.z]);
  const people = drawn.children.filter((c) => c.name === "waiting");
  expect(people.length).toBeGreaterThanOrEqual(1);
  for (const p of people) expect(Math.abs(a.z + p.position.z)).toBeGreaterThan(3); // (the road's 2.5 m either side of nought)
  go(3000);
  expect(scene.children.map((c) => c.position.x)).toEqual([stops.list.find((s) => s.name === "B")!.x]);
  wasted = true;
  go(3000);
  expect(scene.children).toHaveLength(0);
});

test("the bus calls at the stops of the line you're near, in its order", () => {
  const scene = new THREE.Group();
  const stops = createBusStops({ add: (o) => scene.add(o), remove: (o) => scene.remove(o), ground: () => 0, gone: () => false });
  const places = [village("C", 1500, 30), village("A", -1500, 30), village("B", 0, 30), village("Off", 60000, 30), village("Off too", 61500, 30)];
  stops.want([{ stations: [], points: [-9000, 0, 9000, 0] }, { stations: [], points: [50000, 0, 70000, 0] }] as never, { places, areas: [] } as never);
  const graph = buildDriveGraph([along(0, -2400, 2400), along(0, 59400, 62400)]);
  finish(stops.lookJob(graph, all, { x: 0, z: 0 }));
  finish(stops.lookJob(graph, all, { x: 60000, z: 0 }));
  expect(stops.route(100, 0).map((s) => s.name)).toEqual(["A", "B", "C"]);
  expect(stops.route(60500, 0).map((s) => s.name)).toEqual(["Off", "Off too"]);
});

test("in ERYRI they're its own people, there when you're near, moving when you're by them, and kept for the next place", () => {
  const scene = new THREE.Group(), left: unknown[] = [];
  let made = 0, moved = 0;
  const folk = {
    person: (look: number, place: At, floor: number) => {
      const group = new THREE.Group();
      group.position.set(place.x, floor, place.z);
      group.name = "person";
      return made++, { figure: { group }, look, place };
    },
    step: () => void moved++,
    leave: (people: { figure: { group: THREE.Object3D } }[]) => people.forEach((p) => (left.push(p), p.figure.group.removeFromParent())),
  };
  const stops = createBusStops({ add: (o) => scene.add(o), remove: (o) => scene.remove(o), ground: () => 3, gone: () => false, folk: () => folk as never });
  stops.want([], { places: [village("A", 0, 30)], areas: [] } as never);
  finish(stops.lookJob(buildDriveGraph([along(0, -600, 600)]), all, { x: 0, z: 0 }));
  const go = (x: number) => { for (let k = 0; k < 60; k++) stops.step(x, 0, 1 / 60); };
  const people = () => scene.children.filter((c) => c.name === "person").length;
  go(300);
  expect([scene.children.length, people()]).toEqual([1, 0]); // (the post, and nobody to be made out from there)
  go(100);
  expect(people()).toBe(made);
  expect([made > 0, moved]).toEqual([true, 0]);
  go(5);
  expect(moved).toBeGreaterThan(30);
  go(300);
  expect([people(), left.length]).toEqual([0, made]);
});

test("put up before the road's drawn, it's laid again on top once it is", () => {
  const scene = new THREE.Group();
  let height = 3;
  const stops = createBusStops({ add: (o) => scene.add(o), remove: (o) => scene.remove(o), ground: () => height, gone: () => false });
  stops.want([], { places: [village("A", 0, 20)], areas: [] } as never);
  finish(stops.lookJob(buildDriveGraph([along(0, -300, 300)]), all, { x: 0, z: 0 }));
  for (let k = 0; k < 40; k++) stops.step(0, 0, 1 / 60);
  expect(stops.shown().map((s) => s.y)).toEqual([3]);
  height = 3.12; // (the road comes in, drawn over the ground)
  for (let k = 0; k < 120; k++) stops.step(0, 0, 1 / 60);
  expect(stops.shown().map((s) => s.y)).toEqual([3.12]);
  const was = scene.children[0];
  for (let k = 0; k < 120; k++) stops.step(0, 0, 1 / 60);
  expect(scene.children, "and left alone after").toEqual([was]);
});
