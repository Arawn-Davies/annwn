import * as THREE from "three";
import { expect, test } from "vitest";
import { nearestNode } from "../npc/busroute";
import { buildDriveGraph, type DriveGraph } from "../npc/traffic";
import { boardSpots, buildCoach, placeBusStops } from "./busService";
import { nearestAlong, parseRailway, trackAt } from "./railway";

test("the coach and the bus are modelled: on six wheels, a windscreen and a destination blind, lights, mirrors and a door", () => {
  for (const bus of [false, true]) {
    const c = buildCoach(bus);
    let wheels = 0;
    c.traverse((o) => o.name === "wheel" && wheels++);
    expect(wheels, bus ? "bus" : "coach").toBe(6);
    for (const name of ["windscreen", "destination", "headlights", "taillights", "mirrors", "door"]) expect(c.getObjectByName(name), name).toBeDefined();
    const size = new THREE.Box3().setFromObject(c).getSize(new THREE.Vector3());
    expect(size.z).toBeCloseTo(11.5, 0);
    expect(new THREE.Box3().setFromObject(c).min.y).toBeCloseTo(0, 1);
  }
});

test("the coach's body is wound outwards", async () => {
  const { signedVolume } = await import("../shared/geometryChecks");
  const c = buildCoach(false);
  expect(signedVolume((c.children[0] as THREE.Mesh).geometry)).toBeGreaterThan(0);
});

test("a departure board stands beside the line, on the station's side, and faces across it towards the track", () => {
  // a line running north (-z), a station beside it to the east, no platform mapped
  const rail = parseRailway({ line: [0, 0, 0, -200], stations: [{ name: "A", x: 6, z: -100 }] });
  const [spot] = boardSpots(rail);
  expect(spot.x).toBeGreaterThan(2.5); // (off the track, on the station's side)
  expect(spot.z).toBeCloseTo(-100, 0);
  // its face across the line, towards the track: its normal (sin, cos of facing) points west
  expect(Math.sin(spot.facing)).toBeCloseTo(-1, 5);
  expect(Math.cos(spot.facing)).toBeCloseTo(0, 5);
});

const realRail = Object.values(import.meta.glob("../../public/regions/gogledd-cymru/railway.json", { eager: true, import: "default" }))[0];
test.skipIf(!realRail)("a departure board stands on its platform, not on the track", () => {
  const r = parseRailway(realRail);
  for (const b of boardSpots(r)) {
    for (const road of [r, ...r.loops]) {
      const a = nearestAlong(road, b.x, b.z), p = trackAt(road, a);
      expect(Math.hypot(b.x - p.x, b.z - p.z), b.name).toBeGreaterThanOrEqual(2.5);
    }
  }
});

test("a coach sent after the roads held have changed (you've gone on to another sector) goes by the new roads", async () => {
  const { createCoaches } = await import("./busService");
  const { buildDriveGraph } = await import("../npc/traffic");
  const road = (id: string, points: number[]) => ({ id, kind: "primary", width: 7, points });
  let graph = buildDriveGraph([road("1:0", [0, 0, 500, 0])]); // the start: a road here only
  const coaches = createCoaches(() => graph, () => 0, () => {});
  graph = buildDriveGraph([road("2:0", [5000, 0, 5800, 0])]); // gone east: the roads there
  coaches.sendVia([{ x: 5000, z: 0, name: "A" }, { x: 5800, z: 0, name: "B" }], "test", false);
  expect(coaches.coaches.length, "sent: by the roads held now").toBe(1);
  expect(coaches.coaches[0].path.at(-1)!.x).toBeGreaterThan(5700);
});

/** A county's worth of lanes, and villages by them (some by none): the same each time. */
function county(lanes: number, villages: number) {
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const roads = Array.from({ length: lanes }, () => {
    let x = rand() * 40000 - 20000, z = rand() * 40000 - 20000;
    const turn = rand() * 6.28, points: number[] = [];
    for (let k = 0; k < 20; k++) points.push((x += 60 * Math.cos(turn + k * 0.1)), (z += 60 * Math.sin(turn + k * 0.1)));
    return { kind: "residential", width: 5, points } as never;
  });
  const places = Array.from({ length: villages }, (_, k) => ({ name: `V${k}`, kind: "village", x: rand() * 44000 - 22000, z: rand() * 44000 - 22000 }));
  return { graph: buildDriveGraph(roads), places: { places, streets: [] } as never, at: places };
}

test("each stop's on the plain road nearest its village, and a village with no road within 400 m has none", () => {
  const { graph, places, at } = county(300, 400);
  const { stops } = placeBusStops([], places, graph, () => 0, () => {});
  expect(stops.length).toBeGreaterThan(20);
  expect(stops.length).toBeLessThan(400);
  for (const s of stops) {
    const v = at.find((p) => p.name === s.name)!;
    let best = Infinity;
    for (let n = 0; n < graph.count; n++) if (graph.neighbours(n).length === 2) best = Math.min(best, Math.hypot(graph.x(n) - v.x, graph.z(n) - v.z));
    expect(best).toBeLessThanOrEqual(400);
    // (at the kerb: half the road's width and 1.5 m from that point)
    expect(Math.abs(Math.hypot(s.x - v.x, s.z - v.z) - best)).toBeLessThanOrEqual(4.01);
  }
});

test("the stops of a whole map are found going through its roads once, not once for every village", () => {
  const { graph, places } = county(300, 400);
  let asked = 0;
  const counted: DriveGraph = { ...graph, x: (n) => (asked++, graph.x(n)) };
  placeBusStops([], places, counted, () => 0, () => {});
  expect(asked).toBeLessThan(graph.count * 3);
});

test("roads with nothing but ends and junctions still get a stop, at the nearest", () => {
  const graph = buildDriveGraph([{ kind: "residential", width: 5, points: [0, 0, 50, 0] } as never]);
  const { stops } = placeBusStops([], { places: [{ name: "A", kind: "village", x: 60, z: 5 }], streets: [] } as never, graph, () => 0, () => {});
  expect(stops).toHaveLength(1);
  const n = nearestNode(graph, 60, 5)!;
  expect(Math.hypot(stops[0].x - graph.x(n), stops[0].z - graph.z(n))).toBeCloseTo(4, 1);
});
