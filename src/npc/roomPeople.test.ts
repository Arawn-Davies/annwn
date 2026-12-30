import * as THREE from "three";
import { expect, test } from "vitest";
import { customerLook, staffLook } from "./looks";
import { createRoomPeople } from "./roomPeople";
import { tailorFor } from "./tailor";

const run = (folk: ReturnType<typeof createRoomPeople>, who: Parameters<typeof folk.step>[0], you: { x: number; y: number; z: number }, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 30) folk.step(who, you, 1 / 30);
};
const head = (f: { group: THREE.Group }) => f.group.getObjectByName("head")!.parent!;

test("someone at work looks up at you as you come to them, and back to the room when you've gone", () => {
  const folk = createRoomPeople(() => null);
  const one = folk.person(staffLook("bank", 0), { x: 0, z: 0, yaw: 0, role: "counter" }, 0); // (facing -z)
  run(folk, [one], { x: 1.5, y: 0, z: -2 }, 3);
  expect(head(one.figure).rotation.y).toBeCloseTo(Math.atan2(-1.5, 2) , 1);
  run(folk, [one], { x: 40, y: 0, z: -2 }, 3);
  expect(Math.abs(head(one.figure).rotation.y)).toBeLessThan(0.45);
  expect(one.figure.group.rotation.y).toBeCloseTo(0, 2);
});

test("spoken to from behind, someone standing turns round, and turns back once you've gone; someone sat down doesn't", () => {
  const folk = createRoomPeople(() => null);
  const up = folk.person(customerLook(1), { x: 0, z: 0, yaw: 0, role: "customer" }, 0), sat = folk.person(customerLook(2), { x: 3, z: 0, yaw: 0, role: "seated", seat: 0.45 }, 0);
  for (const o of [up, sat]) folk.spokenTo(o);
  run(folk, [up, sat], { x: 1, y: 0, z: 1.5 }, 2);
  expect(Math.cos(up.figure.group.rotation.y - Math.atan2(-1, -1.5))).toBeGreaterThan(0.98);
  expect(sat.figure.group.rotation.y).toBe(0);
  run(folk, [up, sat], { x: 30, y: 0, z: 30 }, 4);
  expect(Math.cos(up.figure.group.rotation.y)).toBeGreaterThan(0.99);
});

test("hands up stay up until they're let down", () => {
  const folk = createRoomPeople(() => null), one = folk.person(staffLook("bank", 1), { x: 0, z: 0, yaw: 0, role: "till" }, 0);
  const arm = one.figure.group.getObjectByName("rightArm")!.parent!;
  one.figure.cheer(true);
  run(folk, [one], { x: 0, y: 0, z: -2 }, 1);
  expect(arm.rotation.x).toBeGreaterThan(2.5);
  one.figure.cheer(false);
  run(folk, [one], { x: 0, y: 0, z: -2 }, 1);
  expect(arm.rotation.x).toBeLessThan(1);
});

test("dressed as soon as their clothes are made, and the same person's there again in the next room", () => {
  let ready = false;
  const id = staffLook("pub", 0), folk = createRoomPeople((n) => (ready ? tailorFor(n) : null));
  const one = folk.person(id, { x: 0, z: 0, yaw: 0, role: "bar" }, 0);
  const worn = () => { let n = 0; one.figure.group.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) n++; }); return n; };
  run(folk, [one], { x: 0, y: 0, z: -2 }, 0.2);
  expect(worn()).toBe(0);
  ready = true;
  run(folk, [one], { x: 0, y: 0, z: -2 }, 0.2);
  expect(worn()).toBeGreaterThan(0);
  folk.leave([one]);
  const next = folk.person(id, { x: 5, z: 5, yaw: 1, role: "bar" }, 0);
  expect(next.figure).toBe(one.figure);
  expect(next.figure.group.position.x).toBe(5);
}, 60000);
