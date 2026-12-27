import * as THREE from "three";
import { expect, test } from "vitest";
import { boreOf, bulletHoles } from "./bulletHoles";
import { hitShape } from "./hitShape";
import { groundFacing } from "./rays";
import { WEAPONS } from "./weapons";

const holes = (most?: number) => {
  let mesh!: THREE.InstancedMesh;
  const made = bulletHoles((o) => (mesh = o as THREE.InstancedMesh), most);
  const at = (i: number) => {
    const m = new THREE.Matrix4();
    mesh.getMatrixAt(i, m);
    return { place: new THREE.Vector3().setFromMatrixPosition(m), facing: new THREE.Vector3(0, 0, 1).transformDirection(m) };
  };
  return { ...made, mesh, at };
};

test("a hole lies in its surface, a little out from it and facing out", () => {
  const h = holes();
  h.mark({ x: 3, y: 1.5, z: -5 }, { x: 1, y: 0, z: 0 }, 0);
  expect(h.mesh.count).toBe(1);
  expect(h.at(0).place.distanceTo(new THREE.Vector3(3, 1.5, -5))).toBeLessThan(0.05);
  expect(h.at(0).place.x).toBeGreaterThan(3);
  expect(h.at(0).facing.x).toBeCloseTo(1, 5);
});

test("past the most there can be, the oldest is used again", () => {
  const h = holes(3);
  for (let i = 0; i < 5; i++) h.mark({ x: i, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, i);
  expect(h.mesh.count).toBe(3);
  expect([0, 1, 2].map((i) => Math.round(h.at(i).place.x))).toEqual([2, 3, 4]);
});

test("they go in the end, and nothing's sent again till something changes", () => {
  const h = holes();
  h.mark({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, 0);
  h.mark({ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, 100);
  const sent = h.mesh.instanceMatrix.version;
  h.update(150);
  expect(h.mesh.instanceMatrix.version).toBe(sent);
  h.update(200);
  expect(h.mesh.count).toBe(1);
  expect(h.at(0).place.x).toBeCloseTo(1);
  h.clear();
  expect(h.mesh.count).toBe(0);
});

test("the ground faces up, and leans with a slope", () => {
  expect(groundFacing(() => 4, 0, 0).y).toBe(1);
  const n = groundFacing((x) => x, 0, 0); // (rising to the east: facing up and west)
  expect(n.x).toBeCloseTo(-Math.SQRT1_2);
  expect(n.y).toBeCloseTo(Math.SQRT1_2);
});

test("one in a vehicle goes where it goes, and with it when it's gone", () => {
  const h = holes(), shape = hitShape([{ geometry: new THREE.BoxGeometry(2, 1, 4) }]), car = new THREE.Object3D();
  let there = true;
  const vehicle = { key: car, shape, matrix: () => (car.updateMatrixWorld(), there ? car.matrixWorld : undefined) };
  h.mark({ x: 5, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, 0);
  h.mark({ x: 1, y: 0.2, z: 0.5 }, { x: 1, y: 0, z: 0 }, 0, 1, vehicle);
  car.position.set(100, 2, 0);
  car.rotation.y = Math.PI / 2;
  h.update(1);
  expect(h.at(1).place.distanceTo(new THREE.Vector3(100.5, 2.2, -1))).toBeLessThan(0.05);
  expect(h.at(1).facing.z).toBeCloseTo(-1);
  expect(h.at(0).place.x).toBeCloseTo(5);
  const sent = h.mesh.instanceMatrix.version;
  h.update(2); // (stood still: nothing to send)
  expect(h.mesh.instanceMatrix.version).toBe(sent);
  there = false;
  h.update(3);
  expect(h.mesh.count).toBe(1);
  expect(h.at(0).place.x).toBeCloseTo(5);
});

test("a pellet's is small, a heavy rifle's big, and what fires no bullet makes none", () => {
  const bore = (id: string) => boreOf(WEAPONS.find((w) => w.id === id)!);
  expect(bore("shotgun")).toBeLessThan(bore("pistol"));
  expect(bore("pistol")).toBeLessThan(bore("rifle"));
  expect(bore("rifle")).toBeLessThan(bore("sniper"));
  for (const id of ["fists", "stun_gun", "flare_gun", "grenade", "rocket_launcher", "flamethrower"]) expect(bore(id), id).toBe(0);
});
