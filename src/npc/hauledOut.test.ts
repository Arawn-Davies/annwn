import { expect, test } from "vitest";
import { type Actor, newPlayer, stepBehaviour } from "./behaviour";
import { doorOf, haulOut, someDriver } from "./hauledOut";
import { buildWalkGraph, pedestrianPose, stepPedestrians } from "./pedestrians";

const g = buildWalkGraph([{ id: "1:0", kind: "footway", width: 1, points: [0, 0, 0, -400] }]);
const person = (t: number, over: Partial<Actor> = {}): Actor => ({ from: g.find(0, 0)!, to: g.find(0, -400)!, t, speed: 1.2, seed: 3, health: 100, ...over });
const open = (x: number, z: number) => ({ x, z });

test("the driver's is the right-hand door, the passenger's the left", () => {
  // facing north (-z), right is east (+x)
  const at = { x: 10, z: 20, heading: 0 };
  expect(doorOf(at, 1.8, 0).x).toBeGreaterThan(10.9);
  expect(doorOf(at, 1.8, 1).x).toBeLessThan(9.1);
  // facing west, right is north
  expect(doorOf({ ...at, heading: Math.PI / 2 }, 1.8, 0).z).toBeLessThan(19.1);
});

test("hauled out, they land beside the car, lie there a moment, get up and run", () => {
  const p = person(0.5), at = { x: 40, z: -60, heading: 0 }, you = newPlayer(41.5, -60);
  haulOut(p, at, 1.8, 0, false);
  expect(p.down).toBeDefined();
  const door = pedestrianPose(p, g);
  expect(Math.hypot(door.x - 40, door.z + 60)).toBeLessThan(2);
  let up = 0, most = 0;
  for (let k = 0; k < 160; k++) {
    stepBehaviour([p], g, you, 0.05, k * 0.05, open, () => true, () => {});
    stepPedestrians([p], g, 0.05);
    const now = pedestrianPose(p, g);
    if (p.down) most = Math.max(most, Math.hypot(now.x - 40, now.z + 60));
    else up ||= k * 0.05;
  }
  expect(most).toBeGreaterThan(1.8); // (clear of the car)
  expect(most).toBeLessThan(5); // (and not thrown across the road)
  expect(up).toBeGreaterThan(1.5);
  expect(up).toBeLessThan(5);
  expect(p.health).toBe(100);
  const far = pedestrianPose(p, g);
  expect(Math.hypot(far.x - you.x, far.z - you.z)).toBeGreaterThan(8);
});

test("the angry sort come at you for it", () => {
  const p = person(0.5), you = newPlayer(41.5, -60);
  haulOut(p, { x: 40, z: -60, heading: 0 }, 1.8, 0, true);
  let punched = false;
  for (let k = 0; k < 200; k++) {
    stepBehaviour([p], g, you, 0.05, k * 0.05, open, () => true, (e) => (punched ||= e.kind === "punch"));
    stepPedestrians([p], g, 0.05);
  }
  expect(punched).toBe(true);
});

test("a driver is someone out of your sight with nowhere in particular to be", () => {
  const near = person(0.05), far = person(0.9), named = person(0.95, { home: { x: 0, z: 0, r: 9 } }), officer = person(1, { police: true });
  const dealer = person(0.99, { free: { x: 0, z: -399, heading: 0 } });
  expect(someDriver([near, named, far, officer, dealer], g, { x: 0, z: 0 })).toBe(2);
  expect(someDriver([near, officer], g, { x: 0, z: 0 })).toBeUndefined(); // (nobody's whisked away from in front of you)
});
