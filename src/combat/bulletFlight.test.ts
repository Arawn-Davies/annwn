import { expect, test } from "vitest";
import * as THREE from "three";
import { BULLET_SPEED, createBulletFlight } from "./bulletFlight";

const at = (m: THREE.InstancedMesh, k = 0) => {
  const one = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  m.getMatrixAt(k, one);
  one.decompose(p, q, s);
  return { p, s, ahead: new THREE.Vector3(0, 0, 1).applyQuaternion(q) };
};
const eye = { x: 0, y: 1.6, z: 0 };

test("a bullet flies from the gun to where it went, nose first, and is gone", () => {
  const scene = new THREE.Scene(), b = createBulletFlight(scene);
  expect(b.mesh.visible).toBe(false);
  b.fire({ x: 0, y: 1.3, z: 0 }, { x: 0, y: 1.3, z: -100 }, 10);
  let was = 0, frames = 0;
  for (let t = 10; t < 11; t += 1 / 30) {
    b.update(t, eye);
    if (!b.mesh.visible) continue;
    frames++;
    const now = at(b.mesh);
    expect(-now.p.z).toBeGreaterThanOrEqual(was);
    expect(-now.p.z).toBeLessThanOrEqual(100.001);
    expect(now.p.z + now.s.z).toBeLessThan(0.16); // (its tail not out behind the gun)
    expect(now.ahead.z).toBeCloseTo(-1);
    was = -now.p.z;
  }
  expect(frames).toBeGreaterThanOrEqual(Math.floor((100 / BULLET_SPEED) * 30));
  expect(b.mesh.count).toBe(0);
  expect(b.mesh.visible).toBe(false);
});

test("one fired at what's right by you is still seen, and one far off is thick enough to see", () => {
  const b = createBulletFlight(new THREE.Scene());
  b.fire({ x: 0, y: 1.3, z: 0 }, { x: 3, y: 1.3, z: 0 }, 0);
  b.update(1 / 30, eye);
  expect(b.mesh.count).toBe(1);
  const near = at(b.mesh).s.x;
  b.update(5, eye);
  b.fire({ x: 0, y: 1.3, z: 0 }, { x: 200, y: 1.3, z: 0 }, 5);
  b.update(5.6, eye);
  expect(at(b.mesh).s.x).toBeGreaterThan(near * 3);
});

test("a shotgun's pellets all fly, a burst never outgrows its room, and nothing's fired at nowhere", () => {
  const b = createBulletFlight(new THREE.Scene());
  for (let k = 0; k < 8; k++) b.fire({ x: 0, y: 1, z: 0 }, { x: 40, y: 1, z: k }, 0);
  b.update(0.05, eye);
  expect(b.mesh.count).toBe(8);
  for (let k = 0; k < 500; k++) b.fire({ x: 0, y: 1, z: 0 }, { x: 400, y: 1, z: k }, 1);
  b.update(1.05, eye);
  expect(b.mesh.count).toBe(b.mesh.instanceMatrix.count);
  b.update(9, eye);
  b.fire({ x: 1, y: 1, z: 1 }, { x: 1, y: 1, z: 1 }, 9);
  b.update(9.01, eye);
  expect(b.mesh.count).toBe(0);
});
