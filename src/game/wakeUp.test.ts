import { expect, test } from "vitest";
import { type WalkGraph, createWalkNetwork } from "../npc/pedestrians";
import { hospitalsOf, releasedAt, wakeHospitals } from "./wakeUp";

const graph = (pts: [number, number][]): WalkGraph =>
  ({ count: pts.length, find: () => undefined, neighbours: () => [1], x: (k: number) => pts[k][0], z: (k: number) => pts[k][1], streets: [] }) as unknown as WalkGraph;
const area = (name: string, x: number, z: number) => ({ name, kind: "hospital", points: [x, z, x + 40, z, x + 40, z + 40, x, z + 40], size: 1600 });

test("you wake at the path nearest a hospital; a hospital with no path near isn't one to wake at (not inside its ward)", () => {
  const places = { places: [], areas: [area("Near", 0, 0), area("The Willows", 5000, 5000)] };
  const wakes = hospitalsOf(places, graph([[25, 60]]));
  expect(wakes).toEqual([{ name: "Near", x: 25, z: 60 }]);
});

test("a dropped sector's points (kept, with no way on from them) don't count as a path near a hospital", () => {
  const places = { places: [], areas: [area("Dropped", 0, 0)] };
  const g = { count: 1, find: () => undefined, neighbours: () => [], x: () => 25, z: () => 60, streets: [] } as unknown as WalkGraph;
  expect(hospitalsOf(places, g)).toEqual([]);
});

test("the hospitals to wake at are worked out again when the roads change (a sector held later has its hospital)", () => {
  const places = { places: [], areas: [area("Later", 1000, 1000)] };
  const pts: [number, number][] = [[0, 0]];
  const wakes = wakeHospitals(places, graph(pts));
  expect(wakes.list()).toEqual([]);
  pts.push([1025, 1060]);
  const later = wakeHospitals(places, graph(pts));
  expect(later.list()).toEqual([{ name: "Later", x: 1025, z: 1060 }]);
  const g = { ...graph(pts) } as WalkGraph;
  const held = wakeHospitals(places, g);
  held.list();
  (g as { count: number }).count = 1;
  expect(held.list(), "cached until the roads change").toHaveLength(1);
  held.reset();
  expect(held.list()).toEqual([]);
});

test("after an arrest you're let out on a path in the nearest town; not a village, nor a town with none of its streets here", () => {
  const place = (name: string, kind: string, x: number) => ({ name, kind, x, z: 0 });
  const places = { places: [place("Village", "village", 50), place("Bare", "town", 900), place("Town", "town", 2000)], areas: [] } as unknown as Parameters<typeof releasedAt>[0];
  expect(releasedAt(places, graph([[60, 0], [2050, 10]]), { x: 0, z: 0 })).toEqual({ name: "Town", x: 2050, z: 10 });
  expect(releasedAt(places, graph([[60, 0]]), { x: 0, z: 0 })).toBeUndefined();
});

test("coming round doesn't look at every path on the map for every hospital on it (it stopped a console for half a minute)", () => {
  const net = createWalkNetwork();
  // 40 roads of 100 points each, 100 m apart, with a gap; some then dropped again, their points kept
  const road = (id: string, z: number) => ({ id, kind: "footway", width: 2, points: Array.from({ length: 100 }, (_, i) => [i * 20, z]).flat() });
  const roads = Array.from({ length: 40 }, (_, k) => road(`${k}:0`, k * 100));
  net.setRoads(roads);
  net.setRoads(roads.filter((_, k) => k < 10 || k > 18));
  let looked = 0;
  const plain = { ...net.graph, count: net.graph.count, streets: net.graph.streets, within: undefined } as WalkGraph;
  const counted = Object.assign(Object.create(net.graph), { neighbours: (n: number) => (looked++, net.graph.neighbours(n)), x: (n: number) => (looked++, net.graph.x(n)) }) as WalkGraph;
  const areas = Array.from({ length: 90 }, (_, k) => area(`H${k}`, (k % 9) * 260 - 300, Math.floor(k / 9) * 470 - 350));
  areas.push(...Array.from({ length: 60 }, (_, k) => area(`Far${k}`, 40000 + k * 900, 20000)));
  const places = { places: [], areas };
  const wakes = hospitalsOf(places, counted);
  expect(wakes.length).toBeGreaterThan(20);
  expect(wakes.length).toBeLessThan(90); // (some are further than 300 m from any path held)
  expect(wakes, "the same as looking at them all").toEqual(hospitalsOf(places, plain));
  expect(looked).toBeLessThan(1000);

  looked = 0;
  const towns = { areas: [], places: [["Bare", 3000], ["Town", 1500]].map(([name, z]) => ({ name, kind: "town", x: -350, z })) } as unknown as Parameters<typeof releasedAt>[0];
  for (const z of [100, 1450, 2900, 5000]) expect(releasedAt(towns, counted, { x: 0, z })).toEqual(releasedAt(towns, plain, { x: 0, z }));
  expect(looked).toBeLessThan(100);
});
