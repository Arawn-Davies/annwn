import * as THREE from "three";
import { expect, test } from "vitest";
import type { Building } from "./buildings";
import { planOf } from "./storeys";
import { ROOM_LAMPS, ROOM_NUMBERS, ROOM_WINDOWS, type RoomLamp, clearInside, roomLight, roomNumbers } from "./roomLight";

const shop = (w = 12, d = 9, top = 4): Building => ({ id: 41, base: 0, top, points: [0, 0, w, 0, w, d, 0, d], kind: "retail", door: [w / 2, d] }) as Building;
const lit = (b: Building, lights?: unknown) => {
  const room = new THREE.Group();
  if (lights) room.userData.lights = lights;
  return roomLight(b, room, planOf(b, () => 0), () => 0);
};

test("a room nobody's put lamps in has enough of its own: nowhere on its floor is far from one, and all are inside it", () => {
  const b = shop(22, 14), l = lit(b);
  for (const p of l.lamps) expect(clearInside(b.points, p.x, p.z)).toBe(true);
  for (let x = 1; x < 22; x += 2)
    for (let z = 1; z < 14; z += 2) expect(Math.min(...l.lamps.map((p) => Math.hypot(p.x - x, p.z - z)))).toBeLessThan(3.4);
});

test("a room's own lamps are the ones it's lit by", () => {
  const own = [{ x: 3, y: 2.2, z: 3, colour: 0xffd090, power: 2, reach: 6, kind: "pendant" }];
  expect(lit(shop(), own).lamps).toEqual([{ ...own[0], power: expect.any(Number) }]);
});

test("what goes to the shader: the nearest lamps of a long shop, the last of them faded out so none is seen to come on", () => {
  const b = shop(90, 30), l = lit(b);
  expect(l.lamps.length).toBeGreaterThan(ROOM_LAMPS * 2);
  const n = roomNumbers(l, { x: 10, y: 1.6, z: 10 });
  expect(n).toHaveLength(ROOM_NUMBERS);
  expect(n[0]).toBe(ROOM_LAMPS);
  const at = Array.from({ length: ROOM_LAMPS }, (_, k) => n.subarray(16 + k * 8, 24 + k * 8));
  const off = at.map((a) => Math.hypot(a[0] - 10, a[2] - 10));
  const chosen = l.lamps.map((p) => Math.hypot(p.x - 10, p.z - 10)).sort((a, c) => a - c);
  expect(Math.max(...off)).toBeCloseTo(chosen[ROOM_LAMPS - 1], 3);
  // (how strong each is now against its own strength: whole beside you, nearly nothing by the one that's next to go)
  const strength = at.map((a, k) => [off[k], a[4]]).sort((a, c) => a[0] - c[0]).map((a) => a[1]);
  expect(strength[0]).toBeGreaterThan(strength[ROOM_LAMPS - 1] * 8);
});

test("only your floor's lamps are used, upstairs and down", () => {
  const b = shop(12, 9, 11), l = lit(b), floors = new Set(l.lamps.map((p) => p.y));
  expect(floors.size).toBeGreaterThan(1);
  for (const up of [0, 1]) {
    const n = roomNumbers(l, { x: 6, y: up * 2.7 + 1.6, z: 4 });
    for (let k = 0; k < n[0]; k++) {
      expect(n[16 + k * 8 + 1]).toBeGreaterThan(up * 2.7 + 1.6);
      expect(n[16 + k * 8 + 1]).toBeLessThan(up * 2.7 + 2.8);
    }
  }
});

test("daylight comes in by the building's own windows, each looking into the room", () => {
  const b = shop(), l = lit(b), n = roomNumbers(l, { x: 6, y: 1.6, z: 5 });
  expect(l.windows.length).toBeGreaterThan(0);
  expect(n[1]).toBe(Math.min(ROOM_WINDOWS, l.windows.length));
  for (const w of l.windows) expect(clearInside(b.points, w.x + w.nx * 0.5, w.z + w.nz * 0.5)).toBe(true);
});

test("whatever its lamps are given as, a room comes out lit for an eye used to it: brighter shops brighter, none burnt out", () => {
  const at = (power: number, apart: number) => {
    const lights: RoomLamp[] = [];
    for (let x = 1; x < 12; x += apart) for (let z = 1; z < 9; z += apart) lights.push({ x, y: 2.4, z, colour: 0xffffff, power, reach: 8, kind: "strip" });
    return lit(shop(), lights);
  };
  const plain = lit(shop()).mean[0], dim = at(3, 4), usual = at(10, 3), bright = at(10, 1.5);
  for (const l of [dim, usual, bright]) {
    expect(l.mean[0]).toBeGreaterThan(plain * 0.5);
    expect(l.mean[0]).toBeLessThan(plain * 2);
    for (const p of l.lamps) expect(p.power).toBeLessThanOrEqual(2.2);
  }
  expect(dim.mean[0]).toBeLessThan(usual.mean[0]);
  expect(usual.mean[0]).toBeLessThan(bright.mean[0]);
});
