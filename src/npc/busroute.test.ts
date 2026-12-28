import { expect, test } from "vitest";
import { buildDriveGraph } from "./traffic";
import { finish } from "../shared/slices";
import { nearestNode, routeBetween, routeJob } from "./busroute";

const road = (id: string, points: number[]) => ({ id, kind: "primary", width: 6.5, points });

test("the nearest point on the road network to somewhere", () => {
  const g = buildDriveGraph([road("1", [0, 0, 100, 0, 200, 0])]);
  expect(g.x(nearestNode(g, 95, 20)!)).toBe(100);
});

test("a route follows the roads from one place to another, the shortest way", () => {
  // a square of roads with a long way round and a short cut
  const g = buildDriveGraph([
    road("a", [0, 0, 100, 0]),
    road("b", [100, 0, 100, 100]),
    road("c", [0, 0, 0, 300, 100, 300, 100, 100]),
  ]);
  const path = routeBetween(g, { x: 0, z: 0 }, { x: 100, z: 100 })!;
  expect(path[0]).toEqual({ x: 0, z: 0 });
  expect(path[path.length - 1]).toEqual({ x: 100, z: 100 });
  expect(path).toHaveLength(3); // via (100, 0), not round the long way
});

test("no route between roads that never meet", () => {
  const g = buildDriveGraph([road("a", [0, 0, 100, 0]), road("b", [500, 500, 600, 500])]);
  expect(routeBetween(g, { x: 0, z: 0 }, { x: 600, z: 500 })).toBeUndefined();
});

test("a way between two stops starts and ends at the road points nearest them, and a second on the same roads hardly looks", () => {
  const g = buildDriveGraph(Array.from({ length: 40 }, (_, k) => [road(`a${k}`, Array.from({ length: 160 }, (_, i) => (i % 2 ? k * 60 : (i / 2) * 60))), road(`b${k}`, Array.from({ length: 80 }, (_, i) => (i % 2 ? (i >> 1) * 60 : k * 60)))]).flat());
  const slices = (job: ReturnType<typeof routeJob>) => { let n = 0; while (!job.next().done) n++; return n; };
  const from = { x: 611, z: 587 }, to = { x: 1289, z: 1500 };
  const way = finish(routeJob(g, from, to, 600))!;
  expect(way[0]).toEqual({ x: g.x(nearestNode(g, from.x, from.z)!), z: g.z(nearestNode(g, from.x, from.z)!) });
  expect(way.at(-1)).toEqual({ x: g.x(nearestNode(g, to.x, to.z)!), z: g.z(nearestNode(g, to.x, to.z)!) });
  expect(way).toEqual(routeBetween(g, from, to));
  expect(slices(routeJob(g, { x: 90000, z: 0 }, to, 600))).toBe(0);
});
