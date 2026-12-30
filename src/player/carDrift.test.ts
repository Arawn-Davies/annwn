import { expect, test } from "vitest";
import { newCar } from "./car";
import { coast } from "./drive";

const flat = () => 0;
const open = (x: number, z: number) => ({ x, z });

test("a car left at speed rolls on, slowing only gently", () => {
  const car = newCar(0, 0, 0);
  car.speed = 30;
  for (let k = 0; k < 60; k++) coast(car, 1 / 60, flat, open, 0.9);
  expect(car.speed).toBeGreaterThan(26); // about a second later it is still going almost as fast
  expect(car.z).toBeLessThan(-27);
});

test("it comes to rest in the end and then stays put on a slope", () => {
  const car = newCar(0, 0, 0);
  car.speed = 8;
  for (let k = 0; k < 60 * 60; k++) coast(car, 1 / 60, flat, open, 0.9);
  expect(car.speed).toBe(0);
  const hill = (_x: number, z: number) => -z * 0.1;
  const z = car.z;
  for (let k = 0; k < 60 * 5; k++) coast(car, 1 / 60, hill, open, 0.9);
  expect(car.z).toBeCloseTo(z, 3);
});

test("a rolling car still stops at walls", () => {
  const wall = (x: number, z: number) => (z < -20.9 ? { x, z: -20.9 } : { x, z });
  const car = newCar(0, 0, 0);
  car.speed = 25;
  for (let k = 0; k < 120; k++) coast(car, 1 / 60, flat, wall, 0.9);
  expect(car.z).toBeGreaterThanOrEqual(-20.91);
  expect(Math.abs(car.speed)).toBeLessThan(1);
});

test("one standing still is left alone, but goes the moment it's hit, and down with the ground under it", () => {
  const car = newCar(0, 0, 0);
  let asked = 0, ground = 5;
  const floor = () => (asked++, ground);
  const on = (steps: number) => { asked = 0; for (let k = 0; k < steps; k++) coast(car, 1 / 60, floor, open, 0.9); return asked; };
  const first = on(1);
  on(600);
  expect(on(150)).toBeLessThanOrEqual(first * 10); // (a look about four times a second, not sixty)
  expect(car.y).toBeCloseTo(5, 3);
  car.speed = 6; // (another car runs into it)
  on(1);
  expect(car.z).toBeLessThan(-0.05);
  car.speed = 0;
  on(600);
  ground = 2; // (an earthquake)
  on(120);
  expect(car.y).toBeCloseTo(2, 1);
});
