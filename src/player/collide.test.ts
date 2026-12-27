import { expect, test } from "vitest";
import { type Moving, knock, meeting, shareOf } from "./collide";

const car = (o: Partial<Moving> = {}): Moving => ({ x: 0, z: 0, heading: 0, length: 4, width: 1.7, vx: 0, vz: 0, spin: 0, mass: 1200, ...o });

test("they touch as they lie: nose to tail at 3.9 m, side by side at 1.6, and not past that", () => {
  expect(meeting(car(), car({ z: -3.9 }))).toMatchObject({ nx: expect.closeTo(0), nz: -1 });
  expect(meeting(car(), car({ z: -4.1 }))).toBeUndefined();
  expect(meeting(car(), car({ x: 1.6 }))).toMatchObject({ nx: 1 });
  expect(meeting(car(), car({ x: 1.8 }))).toBeUndefined();
  // (one across the other's bows: its half width, not its half length)
  expect(meeting(car(), car({ z: -3, heading: Math.PI / 2 }))).toBeUndefined();
  expect(meeting(car(), car({ z: -2.7, heading: Math.PI / 2 }))).toBeDefined();
});

test("one run into from behind is knocked on, and the one that hit it slowed: what they had between them is kept", () => {
  const a = car({ vz: -20 }), b = car({ z: -3.95 });
  expect(knock(a, b, meeting(a, b)!)).toBeCloseTo(20, 5);
  expect(b.vz).toBeLessThan(-10);
  expect(a.vz).toBeGreaterThan(-10);
  expect(a.vz).toBeLessThanOrEqual(0);
  expect(a.vz + b.vz).toBeCloseTo(-20, 5);
  expect(b.spin).toBeCloseTo(0, 5);
});

test("a heavy one ploughs on; a light one's thrown", () => {
  const bus = car({ vz: -10, mass: 11000 }), b = car({ z: -3.95 });
  knock(bus, b, meeting(bus, b)!);
  expect(bus.vz).toBeLessThan(-8.5);
  expect(b.vz).toBeLessThan(-9.5);
});

test("hit on its back corner, it's spun round; hit on the other, the other way", () => {
  const hit = (side: number) => {
    const b = car(), a = car({ x: side * 2.8, z: 1.7, heading: Math.PI / 2, vx: -side * 15 });
    knock(a, b, meeting(a, b)!);
    return b.spin;
  };
  expect(Math.abs(hit(1))).toBeGreaterThan(1);
  expect(Math.sign(hit(1))).toBe(-Math.sign(hit(-1)));
});

test("moving apart already, nothing's done to either; and what can't be moved isn't", () => {
  const a = car({ vz: 5 }), b = car({ z: -3.9 });
  expect(knock(a, b, meeting(a, b)!)).toBe(0);
  const w = car({ z: -3.9, mass: Infinity }), c = car({ vz: -12 });
  expect(knock(c, w, meeting(c, w)!)).toBeCloseTo(12, 5);
  expect([w.vx, w.vz, w.spin]).toEqual([0, 0, 0]);
  expect(c.vz).toBeGreaterThanOrEqual(0);
});

test("the harm's shared by weight: a car into a bus takes most of it, the bus hardly any", () => {
  expect(shareOf(20, 1200, Infinity)).toBe(20);
  expect(shareOf(20, 1200, 11000)).toBeGreaterThan(18);
  expect(shareOf(20, 11000, 1200)).toBeLessThan(3);
});
