import { expect, test } from "vitest";
import { type ObstacleIndex, type Spans, buildObstacleIndex, insideAny } from "../world/obstacles";
import { type Body, airContact, carSolid, clearOfBodies, flown, planeSolid } from "./contact";
import { type Aircraft, meetObstacles, newAircraft, stepAircraft } from "./flight";
import { AIRCRAFT, type AircraftKind } from "./types";

const box = (x0: number, z0: number, x1: number, z1: number) => [x0, z0, x1, z0, x1, z1, x0, z1];
const flat = () => 0;
const town = (feet: number[][], top: number): [ObstacleIndex, Spans] => [buildObstacleIndex(feet, 64), new Map(feet.map((f) => [f, { bottom: -Infinity, top }]))];
const KINDS = Object.keys(AIRCRAFT) as AircraftKind[];

/** One step of an aircraft, as both games take it. */
const fly = (a: Aircraft, dt: number, [index, spans]: [ObstacleIndex, Spans], input = {}, bodies: Body[] = []) => {
  const was = flown(a);
  const ev = stepAircraft(a, { throttle: 1, pitch: 0, roll: 0, yaw: 0, ...input }, dt, flat);
  return meetObstacles(a, ev, airContact(a, was, index, spans, bodies), false);
};
/** Flying north at (0, y, 0), its engines `power` times as strong. */
const northbound = (kind: AircraftKind, y: number, power = 1): Aircraft =>
  Object.assign(newAircraft(0, 0, 0, flat, 0, kind), { y, grounded: false, throttle: 1, speed: Math.max(30, AIRCRAFT[kind].liftOff * 1.3), power, vtol: kind === "jumpjet" ? "jet" as const : undefined });

// the near face of each is 100 m north
const SCENES: Record<string, number[][]> = {
  house: [box(-5, -110, 5, -100)],
  terrace: Array.from({ length: 8 }, (_, k) => box(-20 + k * 5, -110, -15 + k * 5, -100)),
  wall: [box(-50, -100.6, 50, -100)],
  castle: Array.from({ length: 200 }, (_, k) => box(-10 + (k % 20), -110 + Math.floor(k / 20), -9 + (k % 20), -109 + Math.floor(k / 20))),
};
for (const [name, feet] of Object.entries(SCENES))
  test(`indestructible (God Mode), however fast, no aircraft goes through a ${name}, nor its nose into it`, () => {
    const scene = town(feet, 500);
    for (const kind of KINDS)
      for (const [power, dt] of [[1, 1 / 60], [1, 1 / 30], [8, 1 / 20]]) {
        const a = Object.assign(northbound(kind, 15, power), { unbreakable: true });
        for (let t = 0; t < 12; t += dt) {
          fly(a, dt, scene);
          if (Math.abs(a.x) > 5) continue;
          const nose = AIRCRAFT[kind].length / 2 - 0.5;
          expect(a.z - Math.cos(a.heading) * Math.cos(a.pitch) * nose, `${kind} x${power}`).toBeGreaterThan(-100);
        }
        expect(a.wrecked).toBe(false);
      }
  });

test("flown into a building by its nose or a wingtip, an ordinary one's wrecked against it, not inside it", () => {
  const scene = town(SCENES.house, 30);
  const a = northbound("fighter", 15), b = Object.assign(northbound("fighter", 15), { x: 5 + AIRCRAFT.fighter.span / 2 - 0.5 });
  for (const p of [a, b]) {
    let ev;
    for (let k = 0; k < 120 && !p.wrecked; k++) ev = fly(p, 1 / 30, scene);
    expect(ev).toBe("crash");
    expect(insideAny(p.x, p.z, scene[0])).toBe(false);
    expect(p.z).toBeGreaterThan(-104);
  }
  const past = Object.assign(northbound("fighter", 15), { x: 5 + AIRCRAFT.fighter.span / 2 + 0.5 }), over = northbound("fighter", 40);
  for (const p of [past, over]) for (let k = 0; k < 90; k++) fly(p, 1 / 30, scene);
  expect([past.wrecked, over.wrecked]).toEqual([false, false]);
  expect(past.z).toBeLessThan(-110);
});

test("indestructible, a helicopter let down on a roof sits on it, and lifts off again", () => {
  const scene = town([box(-20, -20, 20, 20)], 12);
  const a: Aircraft = Object.assign(newAircraft(0, 0, 0, flat, 0, "helicopter"), { y: 25, grounded: false, throttle: 0.2, unbreakable: true });
  for (let k = 0; k < 900; k++) fly(a, 1 / 60, scene, { throttle: -1 });
  expect(a.y).toBeGreaterThan(12);
  expect(a.y).toBeLessThan(12 + AIRCRAFT.helicopter.gear + 0.5);
  expect(Math.hypot(a.x, a.z)).toBeLessThan(5); // (it was put out at the building's side)
  const sat = a.y;
  for (let k = 0; k < 300; k++) fly(a, 1 / 60, scene, { throttle: 1 });
  expect(a.y).toBeGreaterThan(sat + 5);
});

test("one that's in a building already (put there, or the town only just loaded) is free to leave", () => {
  const scene = town(SCENES.house, 30), a = Object.assign(northbound("light", 15), { z: -105 });
  for (let k = 0; k < 90; k++) fly(a, 1 / 30, scene);
  expect(a.wrecked).toBe(false);
  expect(a.z).toBeLessThan(-115);
});

test("a parked aircraft and a parked car are solid: to an aircraft, to a car and to you on foot", () => {
  const none = town([], 0), jet = newAircraft(0, 0, -60, flat, Math.PI / 2, "twinjet"), car = { x: 0, y: 0, z: -60, heading: 0 };
  for (const bodies of [[planeSolid(jet)], [carSolid(car, 1.15)]]) {
    const a = Object.assign(newAircraft(0, 0, 0, flat), { speed: 5 });
    for (let k = 0; k < 1200; k++) fly(a, 1 / 60, none, { throttle: a.speed < 5 ? 1 : -1 }, bodies);
    expect(a.wrecked).toBe(false);
    expect(a.z).toBeGreaterThan(-60 + 3);
    const p = clearOfBodies({ x: 0.1, z: -59.5 }, 0.35, 0, bodies);
    expect(Math.hypot(p.x, p.z + 60)).toBeGreaterThan(1.4);
    expect(clearOfBodies({ x: 0.1, z: -59.5 }, 0.35, 20, bodies)).toEqual({ x: 0.1, z: -59.5 }); // (over it)
  }
});
