import { expect, test } from "vitest";
import { PLANE_SPAWNS, besidePlane, planeInReach, spawnPlane } from "./airport";
import { type Aircraft, type FlightInput, chaseFrom, fixedGear, hoversOrFlies, meetObstacles, newAircraft, stepAircraft, stopAt } from "./flight";
import { AIRCRAFT } from "./types";

const flat = () => 0;
const idle: FlightInput = { throttle: 0, pitch: 0, roll: 0, yaw: 0 };
const bike = (y = 0) => newAircraft(0, y, 0, flat, 0, "helibike");
const run = (a: Aircraft, input: FlightInput, seconds: number, ground: (x: number, z: number) => number = flat) => {
  const events: string[] = [];
  for (let t = 0; t < seconds; t += 1 / 60) {
    const e = stepAircraft(a, input, 1 / 60, ground);
    if (e) events.push(e);
  }
  return events;
};
const gear = AIRCRAFT.helibike.gear;

test("left alone it stands on its skids", () => {
  const a = bike();
  run(a, idle, 3);
  expect(a).toMatchObject({ grounded: true, x: 0, z: 0, y: gear });
});

test("W lifts it off and away the way it faces, and it skims the ground", () => {
  const a = bike();
  expect(run(a, { ...idle, throttle: 1 }, 4)).toEqual(["takeoff"]);
  expect(a.z).toBeLessThan(-60);
  expect(a.speed).toBeGreaterThan(30);
  expect(a.y - gear).toBeGreaterThan(0.5);
  expect(a.y - gear).toBeLessThan(2);
});

test("Space takes it up; let go, it stops and hangs there at the height it was left", () => {
  const a = bike();
  run(a, { ...idle, rise: 1 }, 4);
  const up = a.y;
  expect(up).toBeGreaterThan(25);
  run(a, idle, 2);
  const at = a.y;
  run(a, idle, 20);
  expect(a.y).toBeCloseTo(at, 1);
  expect(Math.abs(a.speed)).toBeLessThan(0.5);
  expect(a.grounded).toBe(false);
});

test("the stick back, or the down arrow, climbs too, as in any aircraft", () => {
  for (const input of [{ ...idle, pitch: 1 }, { ...idle, tilt: 1 }]) {
    const a = bike();
    run(a, input, 3);
    expect(a.y).toBeGreaterThan(15);
  }
});

test("D and the right arrow turn it right, leaning into it, at a standstill or at speed", () => {
  for (const input of [{ ...idle, roll: 1 }, { ...idle, turn: 1 }])
    for (const speed of [0, 40]) {
      const a = bike(20);
      Object.assign(a, { grounded: false, speed });
      run(a, { ...input, throttle: speed ? 1 : 0 }, 1);
      expect(a.heading).toBeLessThan(-0.5);
      expect(a.roll).toBeGreaterThan(0.05);
    }
});

test("S slows it, then backs it up", () => {
  const a = bike(10);
  Object.assign(a, { grounded: false, speed: 30 });
  run(a, { ...idle, throttle: -1 }, 5);
  expect(a.speed).toBeLessThan(-3);
  expect(a.speed).toBeGreaterThan(-12);
});

test("it comes down gently on its skids, and never into the ground", () => {
  const a = bike(40);
  a.grounded = false;
  expect(run(a, { ...idle, rise: -1 }, 8)).toEqual(["landed"]);
  expect(a).toMatchObject({ grounded: true, wrecked: false, y: gear });
});

test("up a hillside it rides up over the ground, however fast", () => {
  const hill = (_x: number, z: number) => Math.max(0, (-z - 50) * 0.8);
  const a = bike();
  for (let t = 0; t < 8; t += 1 / 60) {
    stepAircraft(a, { ...idle, throttle: 1 }, 1 / 60, hill);
    expect(a.y - gear).toBeGreaterThanOrEqual(hill(a.x, a.z) - 1e-6);
  }
  expect(a.wrecked).toBe(false);
  expect(a.y).toBeGreaterThan(100);
});

test("out of fuel it falls, and from high up that wrecks it", () => {
  const a = bike(80);
  Object.assign(a, { grounded: false, fuel: 0 });
  expect(run(a, idle, 10)).toEqual(["crash"]);
  expect(a.wrecked).toBe(true);
  const low = bike(2);
  Object.assign(low, { grounded: false, fuel: 0 });
  expect(run(low, idle, 5)).toEqual(["landed"]);
});

test("nitrous makes it quicker", () => {
  const a = bike(), b = bike();
  run(a, { ...idle, throttle: 1 }, 5);
  run(b, { ...idle, throttle: 1, nitro: true }, 5);
  expect(b.speed).toBeGreaterThan(a.speed * 1.15);
  expect(b.boosting).toBe(true);
});

test("it bumps to a stop against a wall it touches slowly, and hovers over water rather than ditching", () => {
  const into = { x: 1, y: 3, z: 1, heading: 0, pitch: 0, roll: 0, q: undefined, kept: 0.2, flat: false };
  const a = bike(3);
  Object.assign(a, { grounded: false, speed: 8 });
  expect(meetObstacles(a, undefined, into, false)).toBeUndefined();
  expect(a.wrecked).toBe(false);
  a.speed = 40;
  expect(meetObstacles(a, undefined, into, false)).toBe("crash");
  const wet = bike();
  expect(meetObstacles(wet, "landed", undefined, true)).toBeUndefined();
  expect(wet).toMatchObject({ grounded: false, wrecked: false });
});

test("you can get off from a low hover: it's set down; not from high up, or going fast", () => {
  const low = bike(1.5);
  low.grounded = false;
  expect(stopAt(low, flat)).toBe(true);
  expect(low).toMatchObject({ grounded: true, y: gear, speed: 0 });
  const high = bike(30), quick = bike(1.5);
  high.grounded = quick.grounded = false;
  quick.speed = 20;
  expect(stopAt(high, flat)).toBe(false);
  expect(stopAt(quick, flat)).toBe(false);
  const plane = newAircraft(0, 1.5, 0, flat);
  plane.grounded = false;
  expect(stopAt(plane, flat)).toBe(false);
});

test("/spawn helibike puts one close by; you get on it from beside it, and off beside it", () => {
  expect(PLANE_SPAWNS.helibike).toBe("helibike");
  let at: { x: number; z: number } | undefined;
  expect(spawnPlane((s) => (at = s), 0, 0, 0, "helibike")).toBe("Helibike · 5 m ahead");
  expect(Math.hypot(at!.x, at!.z)).toBeCloseTo(5);
  const a = bike(), mesh = undefined as never;
  expect(planeInReach([{ craft: a, mesh }], 2.5, 0, 0)?.craft).toBe(a);
  expect(planeInReach([{ craft: a, mesh }], 6, 0, 0)).toBeUndefined();
  const off = besidePlane(a);
  expect(Math.hypot(off.x, off.z)).toBeLessThan(2);
});

test("its skids are fixed, it has no jet mode, and the camera's right behind it", () => {
  const a = bike();
  expect(fixedGear(a)).toBe(true);
  expect(hoversOrFlies(a)).toBe(false);
  expect(chaseFrom("helibike").back).toBeLessThan(8);
  expect(chaseFrom("light")).toEqual({ back: 16, up: 4.5 });
});
