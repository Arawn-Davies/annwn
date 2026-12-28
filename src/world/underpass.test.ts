import { expect, test } from "vitest";
import * as THREE from "three";
import { closesMouth, floorUnder, goesUnder, groundOver, underpassFloor, underpassParts, within, type Underpass } from "./underpass";

// 100 m along +x, climbing a metre, the ground 5.6 m over its floor
const U: Underpass = { from: [10, 20, 50], to: [110, 20, 51], half: 8, headroom: 5, divided: true, ways: [7, 8].map((id) => ({ id, points: [10, 20, 110, 20], width: 6.5 })) };
const all = [U];

test("its floor runs from the foot of one cutting to the foot of the other, and is nowhere else", () => {
  expect(floorUnder(all, 10, 20)!.floor).toBeCloseTo(50);
  expect(floorUnder(all, 60, 27)!.floor).toBeCloseTo(50.5);
  expect(floorUnder(all, 110, 13)!.floor).toBeCloseTo(51);
  for (const [x, z] of [[9, 20], [111, 20], [60, 29], [60, 11]]) expect(floorUnder(all, x, z)).toBeUndefined();
});

test("who's down in it is on its floor, and who's on top of it isn't", () => {
  expect(underpassFloor(all, 60, 20, 50.5)).toBeCloseTo(50.5);
  expect(underpassFloor(all, 60, 20, 53)).toBeCloseTo(50.5); // (jumping)
  expect(underpassFloor(all, 60, 20, 56.1)).toBeUndefined();
  expect(groundOver(all, 60, 20, 57)).toBe(57);
  expect(groundOver(all, 12, 20, 52)).toBeCloseTo(50.02 + 5.6); // (on the lid, where the survey's still climbing)
  expect(groundOver(all, 5, 20, 52)).toBe(52);
});

test("the ground that closes a mouth is left out, and what's on top of it isn't", () => {
  const at = (x: number, z: number, y: number, up = 0) => [x, y, z, x + 1, y + up, z, x, y, z + 1];
  expect(closesMouth(all, at(13, 20, 51, 3))).toBe(true);
  expect(closesMouth(all, at(105, 24, 54))).toBe(true);
  expect(closesMouth(all, at(13, 20, 57))).toBe(false); // on top
  expect(closesMouth(all, at(5, 20, 50))).toBe(false); // the cutting's own floor
  expect(closesMouth(all, at(13, 32, 52))).toBe(false); // its bank
  expect(closesMouth(all, at(60, 20, 54))).toBe(false); // (a dip in the middle isn't a mouth)
});

test("the map's own roads through it are known by their ids", () => {
  expect(goesUnder(all, "7:0")).toBe(true);
  expect(goesUnder(all, "8:3")).toBe(true);
  expect(goesUnder(all, "78:0")).toBe(false);
});

test("the way through is clear from end to end, both sides of the wall between, whichever way it runs", () => {
  for (const u of [U, { ...U, from: [-1645.5, 5655.4, 56.6], to: [-1709.3, 5520.6, 58] } as Underpass]) {
    const { road, concrete, lights } = underpassParts(u), mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const solid = new THREE.Mesh(concrete, mat), floor = new THREE.Mesh(road, mat), length = Math.hypot(u.to[0] - u.from[0], u.to[1] - u.from[1]);
    const a = new THREE.Vector3(u.from[0], u.from[2], u.from[1]), way = new THREE.Vector3(u.to[0], u.to[2], u.to[1]).sub(a), across = new THREE.Vector3(-way.z, 0, way.x).normalize();
    for (const side of [-4, 4]) for (const up of [0.5, 2, 4.5]) {
      const eye = a.clone().addScaledVector(across, side).addScaledVector(way.clone().normalize(), -3);
      eye.y += up;
      expect(new THREE.Raycaster(eye, way.clone().normalize(), 0, length + 6).intersectObject(solid).length).toBe(0);
      const mid = a.clone().addScaledVector(way, 0.4).addScaledVector(across, side);
      expect(within(u, mid.x, mid.z).across).toBeCloseTo(side, 3);
      // a floor under it where it says, a ceiling over, walls either side
      const down = new THREE.Raycaster(mid.clone().setY(mid.y + up), new THREE.Vector3(0, -1, 0)).intersectObject(floor)[0];
      expect(down.point.y).toBeCloseTo(floorUnder([u], mid.x, mid.z)!.floor + 0.02, 2);
      const over = new THREE.Raycaster(mid.clone().setY(mid.y + up), new THREE.Vector3(0, 1, 0)).intersectObject(solid)[0];
      expect(over.distance).toBeCloseTo(u.headroom - up, 2);
      for (const s of [-1, 1]) expect(new THREE.Raycaster(mid.clone().setY(mid.y + up), across.clone().multiplyScalar(s)).intersectObject(solid)[0].distance).toBeLessThan(8);
    }
    for (const g of [road, concrete, lights]) expect([...g.getAttribute("position").array].every(Number.isFinite)).toBe(true);
  }
});
