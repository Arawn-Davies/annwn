import * as THREE from "three";
import { expect, test } from "vitest";
import { buildDriveGraph, spawnVehicle } from "../npc/traffic";
import { createTraffic } from "../npc/trafficSystem";
import { plainVehicle } from "../player/plainVehicle";
import { firstHit } from "./rays";
import { trafficBoxes, unitBoxes } from "./vehicleBoxes";

test("a car in the traffic is hit where it's drawn, and is gone once it's taken off the road", () => {
  const roads = [{ id: "r", kind: "residential", width: 6, points: [0, 0, 0, -200] }];
  const traffic = createTraffic(roads as never, () => 3), graph = buildDriveGraph(roads as never);
  traffic.vehicles.push(spawnVehicle(graph, graph.find(0, 0)!, graph.find(0, -200)!, () => 0.5));
  traffic.step({ me: { x: 0, z: 0 }, camera: { x: 0, z: 0 }, minutes: 720, scale: 0, inTheWay: [], dt: 0.1, now: 0, lampsOn: false });
  const [b] = trafficBoxes(traffic);
  const hit = firstHit({ x: b.x + 20, y: 3.6, z: b.z }, { x: -1, y: 0, z: 0 }, 50, [], () => 0, undefined, undefined, [b]);
  expect(hit.kind).toBe("vehicle");
  expect(hit.distance).toBeGreaterThan(18.5);
  expect(hit.distance).toBeLessThan(19.6);
  expect(hit.vehicle!.matrix()).toBeDefined();
  traffic.remove(0);
  expect(hit.vehicle!.matrix()).toBeUndefined();
});

test("so is a police car, till it's taken away", () => {
  const drawn = plainVehicle("police"), scene = new THREE.Scene().add(drawn.mesh);
  drawn.mesh.position.set(0, 0, -10);
  const u = { kind: "police", x: 0, y: 0, z: -10, heading: 0, drawn } as never;
  const hit = firstHit({ x: 0, y: 0.6, z: 0 }, { x: 0, y: 0, z: -1 }, 50, [], () => -1, undefined, undefined, unitBoxes([u]));
  expect(hit).toMatchObject({ kind: "vehicle", index: 0 });
  expect(hit.distance).toBeGreaterThan(7);
  scene.remove(drawn.mesh);
  expect(hit.vehicle!.matrix()).toBeUndefined();
});
