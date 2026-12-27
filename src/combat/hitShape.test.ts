import * as THREE from "three";
import { expect, test } from "vitest";
import { CAR_KINDS, type CarKind, sizeOf } from "../player/carKinds";
import { vehicleShape } from "../player/plainVehicle";
import { type Shootable, hitShape, meets } from "./hitShape";

const at = (shape: Shootable["shape"], matrix = new THREE.Matrix4()): Shootable => ({ key: {}, shape, matrix: () => matrix });
const box = hitShape([{ geometry: new THREE.BoxGeometry(2, 1, 4) }]);

test("a shot meets the side it's fired at, that faces it", () => {
  const side = meets(at(box), { x: 10, y: 0.1, z: 0.3 }, { x: -1, y: 0, z: 0 }, 50)!;
  expect(side.distance).toBeCloseTo(9);
  expect(side.facing.x).toBeCloseTo(1);
  const top = meets(at(box), { x: 0.2, y: 8, z: 0.3 }, { x: 0, y: -1, z: 0 }, 50)!;
  expect(top.distance).toBeCloseTo(7.5);
  expect(top.facing.y).toBeCloseTo(1);
  expect(meets(at(box), { x: 0.2, y: 0.2, z: -9 }, { x: 0, y: 0, z: 1 }, 50)!.distance).toBeCloseTo(7);
});

test("one past it, over it, short of it or away from it doesn't", () => {
  expect(meets(at(box), { x: 10, y: 0, z: 2.2 }, { x: -1, y: 0, z: 0 }, 50)).toBeUndefined();
  expect(meets(at(box), { x: 10, y: 0.6, z: 0 }, { x: -1, y: 0, z: 0 }, 50)).toBeUndefined();
  expect(meets(at(box), { x: 10, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }, 8)).toBeUndefined();
  expect(meets(at(box), { x: 10, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, 50)).toBeUndefined();
  expect(meets({ ...at(box), matrix: () => undefined }, { x: 10, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }, 50)).toBeUndefined();
});

test("wherever it stands, turned and sized, the same as every triangle tried", () => {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(130000, 60, -16600), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.1, 0.8, 0.05)), new THREE.Vector3(1.1, 1.1, 1.2));
  const shape = vehicleShape("hatchback"), geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(shape.tris, 3));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  mesh.matrixWorld.copy(m);
  let met = 0;
  for (let k = 0; k < 60; k++) {
    const turn = k * 2.4, from = new THREE.Vector3(Math.cos(turn) * 7, 0.3 + (k % 5), Math.sin(turn) * 7).applyMatrix4(m);
    const dir = new THREE.Vector3(Math.sin(k * 5) * 0.8, 0.3 + (k % 4) * 0.3, Math.cos(k * 3) * 2).applyMatrix4(m).sub(from).normalize();
    const all = new THREE.Raycaster(from, dir, 0, 50).intersectObject(mesh)[0], ours = meets(at(shape, m), from, dir, 50);
    expect(ours === undefined).toBe(all === undefined);
    if (all) expect(ours!.distance, String(k)).toBeCloseTo(all.distance, 3);
    if (all) met++;
  }
  expect(met).toBeGreaterThan(30);
});

test("every kind of vehicle can be hit, about the size it is", () => {
  for (const kind of Object.keys(CAR_KINDS) as CarKind[]) {
    const shape = vehicleShape(kind), size = shape.box.getSize(new THREE.Vector3()), { length, width } = sizeOf(kind);
    expect(size.z, kind).toBeGreaterThan(length * 0.8);
    expect(size.z, kind).toBeLessThan(length * 1.5);
    expect(size.x, kind).toBeGreaterThan(width * 0.8);
    expect(meets(at(shape), { x: 20, y: size.y * 0.4, z: length * 0.2 }, { x: -1, y: 0, z: 0 }, 50)?.distance, kind).toBeLessThan(20 - width * 0.3);
  }
});
