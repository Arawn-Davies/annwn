import * as THREE from "three";
import { expect, test } from "vitest";
import { createSteam } from "./steam";
import { CHIMNEY, steamEngine } from "./steamEngine";

type Puff = { x: number; y: number; z: number; age: number; life: number };
/** A steam train at (0, 0) heading north, an engine at each end, going `speed` with `dir`. */
function train(speed: number, dir: 1 | -1 = 1) {
  const front = steamEngine(), back = steamEngine(), coach = new THREE.Group();
  front.position.set(0, 10, -30);
  back.position.set(0, 10, 30);
  back.rotation.y = Math.PI;
  return { t: { speed, dir }, cars: [front, coach, back] };
}
const run = (tr: ReturnType<typeof train>, seconds: number, viewer = { x: 0, z: 0 }) => {
  const out: Puff[] = [], steam = createSteam((p) => void out.push(p));
  for (let t = 0; t < seconds; t += 1 / 60) steam.step(1 / 60, [tr], viewer);
  return out;
};

test("steam goes up out of the chimney of the engine in front, more of it the faster it goes", () => {
  const slow = run(train(3), 10), fast = run(train(20), 10);
  expect(slow.length).toBeGreaterThan(10);
  expect(fast.length).toBeGreaterThan(slow.length);
  const front = fast.filter((p) => p.z < 0);
  for (const p of front) expect([Math.abs(p.x) < 0.3, Math.abs(p.z - (-30 + CHIMNEY.z)) < 0.3, p.y >= 10 + CHIMNEY.y]).toEqual([true, true, true]);
  expect(front.length).toBeGreaterThan(2 * (fast.length - front.length)); // (the one behind only simmers)
});

test("going the other way, it's the other engine that's working, its chimney the other way round", () => {
  const out = run(train(20, -1), 10), back = out.filter((p) => p.z > 0);
  expect(back.length).toBeGreaterThan(2 * (out.length - back.length));
  for (const p of back) expect(Math.abs(p.z - (30 - CHIMNEY.z))).toBeLessThan(0.3);
});

test("standing, an engine only simmers", () => {
  const out = run(train(0), 10);
  expect(out.length).toBeGreaterThan(2);
  expect(out.length).toBeLessThan(30);
});

test("never more about than leaves smoke for what's on fire", () => {
  const out = run(train(40), 20);
  let most = 0;
  // (each lives `life` seconds from when it's made: how many are about at once is how many are made in one life)
  most = (out.length / 20) * Math.max(...out.map((p) => p.life));
  expect(most).toBeLessThan(60);
});

test("none from a train far off, done, out of sight, or without steam", () => {
  expect(run(train(20), 5, { x: 3000, z: 0 })).toEqual([]);
  expect(run({ ...train(20), done: true } as ReturnType<typeof train>, 5)).toEqual([]);
  const away = train(20);
  for (const c of away.cars) c.visible = false;
  expect(run(away, 5)).toEqual([]);
  expect(run({ ...train(20), cars: [new THREE.Group()] }, 5)).toEqual([]);
});
