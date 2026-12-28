import { expect, test } from "vitest";
import * as THREE from "three";
import { leicestershire } from "../../regions/leicestershire";
import { buildCathedral, SPIRE_TOP } from "./cathedral";
import { landmarkBlocks } from "./landmarks";
import { buildTopIndex, topUnder } from "./obstacles";
import { inPoly } from "./publicLand";

const at = leicestershire.landmarks!.find((l) => l.model === "cathedral")!;
const placed = (x = at.x, y = 0, z = at.z) => {
  const o = buildCathedral();
  o.position.set(x, y, z);
  o.rotation.y = at.heading!;
  o.updateMatrixWorld(true);
  return o;
};
const meshes = (o: THREE.Object3D) => {
  const out: THREE.Mesh[] = [];
  o.traverse((m) => void ((m as THREE.Mesh).isMesh && out.push(m as THREE.Mesh)));
  return out;
};

test("Leicester's cathedral is as high as it is, spire and all, and a few draws", () => {
  const o = placed(), box = new THREE.Box3().setFromObject(o);
  expect(SPIRE_TOP).toBeCloseTo(67.1, 1);
  expect(box.max.y).toBeCloseTo(SPIRE_TOP, 1);
  expect(meshes(o).length).toBeLessThanOrEqual(5);
  const triangles = meshes(o).reduce((n, m) => n + (m.geometry.index?.count ?? m.geometry.getAttribute("position").count) / 3, 0);
  expect(triangles).toBeLessThan(32000);
  for (const m of meshes(o)) for (const v of m.geometry.getAttribute("position").array) if (!Number.isFinite(v)) throw new Error(`${m.name} has a point that's no number`);
});

test("it stands on the map's own plot: nothing of it is out past the outline but its buttresses and mouldings", () => {
  const site = at.site![0], v = new THREE.Vector3();
  let furthest = 0;
  for (const m of meshes(placed())) {
    const p = m.geometry.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
      if (inPoly(site, v.x, v.z)) continue;
      let near = Infinity;
      for (let a = 0, b = site.length - 2; a < site.length; b = a, a += 2) {
        const line = new THREE.Line3(new THREE.Vector3(site[b], 0, site[b + 1]), new THREE.Vector3(site[a], 0, site[a + 1]));
        near = Math.min(near, line.closestPointToPoint(new THREE.Vector3(v.x, 0, v.z), true, new THREE.Vector3()).distanceTo(new THREE.Vector3(v.x, 0, v.z)));
      }
      furthest = Math.max(furthest, near);
    }
  }
  expect(furthest).toBeLessThan(1.3);
});

test("up on it, your feet are on the roof that's drawn, the pitched ones too", () => {
  const base = 5, o = placed(at.x, base), blocks = landmarkBlocks(at, base), feet = blocks.map((b) => b.points);
  const tops = buildTopIndex(feet, blocks.map((b) => b.top), 32), down = new THREE.Raycaster(), all = meshes(o);
  const box = new THREE.Box3().setFromObject(o);
  let roofs = 0, off = 0, worst = 0;
  for (let x = box.min.x; x < box.max.x; x += 0.83) for (let z = box.min.z; z < box.max.z; z += 0.79) {
    if (!inPoly(at.site![0], x, z)) continue;
    down.set(new THREE.Vector3(x, 200, z), new THREE.Vector3(0, -1, 0));
    const drawn = down.intersectObjects(all, false)[0]?.point.y;
    if (drawn === undefined) continue;
    roofs++;
    const gap = Math.abs(topUnder(x, z, 200, tops) - drawn);
    if (gap > 0.15) off++, (worst = Math.max(worst, gap));
  }
  expect(roofs).toBeGreaterThan(2000);
  // (what's left: the spire's little windows, the copings and the edges of the buttresses)
  expect(off / roofs, `worst ${worst.toFixed(2)} m`).toBeLessThan(0.03);
});
