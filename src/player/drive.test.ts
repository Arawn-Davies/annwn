import { expect, test } from "vitest";
import { buildObstacleIndex, resolve } from "../world/obstacles";
import { newCar } from "./car";
import { driveStep } from "./drive";

const flat = (_x: number, _z: number) => 0;
const solidIn = (...footprints: number[][]) => {
  const index = buildObstacleIndex(footprints, 256);
  return (x: number, z: number, r: number) => resolve(x, z, r, index);
};
const full = { throttle: 1, steer: 0, handbrake: false };
const RADIUS = 1.2;

test("a long frame cannot carry the car through a thin wall", () => {
  // a 0.5 m thick wall across the road 6 m ahead of a car doing 38 m/s north
  const wall = [-20, -6.5, 20, -6.5, 20, -6, -20, -6];
  const car = newCar(0, 0, 0);
  car.speed = 38;
  driveStep(car, full, 0.1, flat, solidIn(wall), RADIUS);
  expect(car.z).toBeGreaterThan(-6 + RADIUS - 0.05); // still on the near side
  for (let i = 0; i < 30; i++) driveStep(car, full, 0.1, flat, solidIn(wall), RADIUS);
  expect(car.z).toBeGreaterThan(-6 + RADIUS - 0.05);
});

test("hitting a wall head on stops the car", () => {
  const wall = [-20, -6.5, 20, -6.5, 20, -6, -20, -6];
  const car = newCar(0, 0, 0);
  car.speed = 10;
  for (let i = 0; i < 60; i++) driveStep(car, { ...full, throttle: 0 }, 1 / 60, flat, solidIn(wall), RADIUS);
  expect(Math.abs(car.speed)).toBeLessThan(0.5);
});

test("grazing a wall at a shallow angle slides along it instead of stopping", () => {
  // wall along the east side of the road; the car is angled 5 degrees into it
  const wall = [1.3, -200, 2, -200, 2, 200, 1.3, 200];
  const car = newCar(0, 0, (-5 * Math.PI) / 180);
  car.speed = 10;
  for (let i = 0; i < 240; i++) driveStep(car, full, 1 / 60, flat, solidIn(wall), RADIUS);
  expect(car.z).toBeLessThan(-25); // it kept going north (it managed 0.3 m before this was fixed)
  expect(car.x).toBeLessThanOrEqual(1.3 - RADIUS + 0.01);
});

test("running beside a diagonal wall without steering into it does not snag", () => {
  // a wall bearing 17 degrees east of north; the car drives parallel, just touching
  const a = (17 * Math.PI) / 180;
  const dir = [Math.sin(a), -Math.cos(a)];
  const out = [Math.cos(a), Math.sin(a)]; // to the wall's right-hand side
  const p = (along: number, across: number) => [dir[0] * along + out[0] * across, dir[1] * along + out[1] * across];
  const wall = [...p(-50, RADIUS), ...p(300, RADIUS), ...p(300, RADIUS + 1), ...p(-50, RADIUS + 1)];
  const free = newCar(0, 0, -a);
  const beside = newCar(0, 0, -a);
  for (const car of [free, beside]) car.speed = 8;
  for (let i = 0; i < 240; i++) {
    driveStep(free, full, 1 / 60, flat, (x, z) => ({ x, z }), RADIUS);
    driveStep(beside, full, 1 / 60, flat, solidIn(wall), RADIUS);
  }
  const travelled = (c: { x: number; z: number }) => Math.hypot(c.x, c.z);
  expect(travelled(beside)).toBeGreaterThan(travelled(free) * 0.9);
});

test("with nothing solid nearby driveStep is just the car model", () => {
  const car = newCar(0, 0, 0);
  for (let i = 0; i < 180; i++) driveStep(car, full, 1 / 60, flat, (x, z) => ({ x, z }), RADIUS);
  expect(car.speed).toBeGreaterThan(8);
  expect(car.x).toBeCloseTo(0);
});

// --- damage ---
import { crashDamage, stepCar } from "./car";

test("hitting a wall hard dents the car badly and tells the game how hard it hit", () => {
  const wall = [-20, -6.5, 20, -6.5, 20, -6, -20, -6];
  const car = newCar(0, 0, 0);
  car.speed = 20;
  for (let i = 0; i < 60; i++) driveStep(car, { ...full, throttle: 0 }, 1 / 60, flat, solidIn(wall), RADIUS);
  expect(car.crash).toBeGreaterThan(15);
  expect(car.damage).toBeGreaterThan(50);
});

test("a gentle nudge does next to nothing; grazing a wall does a little", () => {
  const wall = [-20, -6.5, 20, -6.5, 20, -6, -20, -6];
  const nudge = newCar(0, 0, 0);
  nudge.speed = 2;
  for (let i = 0; i < 300; i++) driveStep(nudge, { throttle: 0.15, steer: 0, handbrake: false }, 1 / 60, flat, solidIn(wall), RADIUS);
  expect(nudge.damage).toBeLessThan(2);
  const graze = newCar(0, 0, 0);
  graze.speed = 20;
  graze.heading = 0;
  const side = [1.3, -200, 2, -200, 2, 200, 1.3, 200];
  graze.steerAngle = -0.05;
  for (let i = 0; i < 120; i++) driveStep(graze, full, 1 / 60, flat, solidIn(side), RADIUS);
  expect(graze.damage).toBeLessThan(30);
});

test("damage grows faster than the speed of the hit", () => {
  expect(crashDamage(2)).toBe(0);
  expect(crashDamage(20)).toBeGreaterThan(crashDamage(10) * 2.5);
  expect(crashDamage(60)).toBe(100);
});

test("a badly damaged car loses power; a wrecked one won't go at all", () => {
  const ground = () => 0;
  const go = (damage: number) => {
    const car = newCar(0, 0, 0);
    car.damage = damage;
    for (let i = 0; i < 600; i++) stepCar(car, full, 1 / 60, ground);
    return car.speed;
  };
  expect(go(80)).toBeLessThan(go(0) * 0.85);
  expect(go(30)).toBeCloseTo(go(0), 1);
  expect(go(100)).toBe(0);
});

test("a car that hits a wall nose first hit it there, on the wall: so the window it went into is the one that breaks", () => {
  for (const way of [1, -1]) {
    const face = -8 * way, wall = [-20, face, 20, face, 20, face - way, -20, face - way], car = newCar(0, 0, 0);
    car.ends = 1.1;
    car.speed = 12 * way;
    for (let i = 0; i < 90 && !car.contact; i++) driveStep(car, { ...full, throttle: 0 }, 1 / 60, flat, solidIn(wall), 0.9);
    expect(car.contact, String(way)).toBeDefined();
    expect(Math.abs(car.contact!.z - face), String(way)).toBeLessThan(0.05);
    expect(car.contact!.x).toBeCloseTo(0);
  }
});

test("a car sliding sideways into a wall is stopped and dented by it, at any frame rate", () => {
  // a thin wall along the east side; the car points north and slides east at 40 m/s
  const wall = [5, -200, 5.4, -200, 5.4, 200, 5, 200];
  for (const dt of [1 / 60, 1 / 10]) {
    const car = newCar(0, 0, 0);
    car.slip = 40;
    for (let t = 0; t < 1; t += dt) driveStep(car, { throttle: 0, steer: 0, handbrake: true }, dt, flat, solidIn(wall), RADIUS);
    expect(car.x).toBeLessThan(5 - RADIUS + 0.05);
    expect(Math.abs(car.slip)).toBeLessThan(0.5);
    expect(car.crash).toBeGreaterThan(25);
    expect(car.damage).toBeGreaterThan(5);
    expect(car.struck!.x).toBeCloseTo(-1); // (pushed in from the east)
  }
});
