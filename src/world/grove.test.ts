import * as THREE from "three";
import { expect, test } from "vitest";
import { grove } from "./grove";

test("ERYRI's near trees: one tree for each point given, on the ground there", () => {
  const points = new Float32Array([0, 0, 0, 20, 0, 10]);
  const g = grove(points, () => 7, "tree");
  g.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(g);
  expect(box.min.y).toBeGreaterThanOrEqual(6.5);
  expect(box.max.x).toBeGreaterThan(18);
  expect(box.max.y).toBeGreaterThan(10); // (trees, not shrubs)
});

test("a tile's trees are sorted by how far each is: leaf and branch beside you, a lump of leaves far off", async () => {
  const points = new Float32Array([0, 0, 10, 80, 0, 10, 200, 0, 10, 700, 0, 10]);
  const g = grove(points, () => 0, "tree");
  await Promise.resolve(); // (the tile's made)
  const camera = new THREE.PerspectiveCamera(), drawn = () => {
    camera.updateMatrixWorld(true);
    g.updateMatrixWorld(true);
    for (const m of g.children) m.onBeforeRender(undefined as never, undefined as never, camera, undefined as never, undefined as never, undefined as never);
    const by = [0, 0, 0, 0];
    g.children.forEach((m, i) => (by[i % 4] += (m as THREE.InstancedMesh).count));
    return by;
  };
  expect(drawn()).toEqual([1, 1, 1, 1]);
  camera.position.set(700, 0, 0);
  expect(drawn()).toEqual([1, 0, 0, 3]);
});
