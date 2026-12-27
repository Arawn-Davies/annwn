import * as THREE from "three";
import { expect, test } from "vitest";
import { fallenTrees } from "./fallenTrees";
import { grove } from "./grove";

test("a tree that's down stays down, and is the same tree, as you walk past and the grove's sorted again", async () => {
  const points = new Float32Array(Array.from({ length: 40 }, (_, i) => [i * 12, 40, 9]).flat());
  const tile = grove(points, () => 0, "tree"), veg = new THREE.Group();
  tile.name = "vegetation:trees:0";
  veg.add(tile);
  await Promise.resolve();
  const tilt = fallenTrees(), data = new Float32Array(8);
  data.set([120, 40, 0.5, 1.3]);
  /** Which trees lean, wherever they're filed. */
  const down = () => {
    const at: number[] = [], m = new THREE.Matrix4();
    tile.traverse((o) => {
      const mesh = o as THREE.InstancedMesh;
      if (!mesh.isInstancedMesh) return;
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        if (Math.abs(m.elements[4]) + Math.abs(m.elements[6]) > 0.3 * Math.hypot(m.elements[4], m.elements[5], m.elements[6])) at.push(m.elements[12]);
      }
    });
    return at;
  };
  const camera = new THREE.PerspectiveCamera();
  const walk = (x: number) => {
    camera.position.set(x, 2, 40);
    camera.updateMatrixWorld();
    tile.updateMatrixWorld();
    for (const m of tile.children) m.onBeforeRender(undefined as never, undefined as never, camera, undefined as never, undefined as never, undefined as never);
  };
  walk(0);
  expect(down()).toEqual([]);
  tilt(veg, data);
  expect(down()).toEqual([120]);
  for (const x of [60, 118, 400]) {
    walk(x);
    expect(down()).toEqual([120]);
    tilt(veg, data);
    expect(down()).toEqual([120]);
  }
});
