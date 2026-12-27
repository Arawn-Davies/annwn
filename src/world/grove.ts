/**
 * ERYRI's trees and bushes (foliage.ts): a tile's, each in leaf and branch near you and simpler by the distance, down
 * to a lump of leaves across the valley. The native ports' are the same shapes, sorted the same way (plants.cpp).
 */
import * as THREE from "three";
import { PLANT_REACH, type Plant, PLANTS, plantAt, plantShape } from "./foliage";
import { leafMaterial } from "./leaves";
import { plantTransforms, type PlantKind } from "./vegetation";

export { windTime } from "./leaves";
export function seeded(seed: number) {
  return () => ((seed = Math.imul(seed, 1664525) + 1013904223 | 0) >>> 0) / 4294967296;
}

const shapes = new Map<string, THREE.BufferGeometry>();
/** A plant's shape at a strength, made once: its corners' colours and codes as one attribute, `leaf`. */
function shape(plant: Plant, strength: number): THREE.BufferGeometry {
  const key = plant + strength, had = shapes.get(key);
  if (had) return had;
  const s = plantShape(plant, strength), g = new THREE.BufferGeometry(), leaf = new Float32Array(s.code.length * 4);
  s.code.forEach((code, i) => leaf.set([s.colour[i * 3], s.colour[i * 3 + 1], s.colour[i * 3 + 2], code], i * 4));
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(s.position), 3));
  g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(s.normal), 3));
  g.setAttribute("leaf", new THREE.BufferAttribute(leaf, 4));
  g.setIndex(s.index);
  // (every tile's are these same ones: what clears a tile away frees its geometries, and must leave these)
  g.dispose = () => {};
  shapes.set(key, g);
  return g;
}

/** The nearest strength for a plant so far off, squared metres, among `count` of them. */
const strengthAt = (d2: number, count: number): number => {
  let s = 0;
  while (s < count - 1 && d2 > PLANT_REACH[s] ** 2) s++;
  return s;
};

const MOVED = 6; // metres you go before a tile's plants are sorted again
let material: THREE.MeshStandardMaterial | undefined; // (made on first use, as its leaves are)

/** A tile's trees or bushes. `near`: sorted by how far each is from you, as you go; else all the simplest. */
export function grove(points: Float32Array, ground: (x: number, z: number) => number, kind: PlantKind, near = true): THREE.Group {
  material ??= leafMaterial();
  const { matrices, colours } = plantTransforms(points, ground, kind);
  const group = new THREE.Group(), count = points.length / 3;
  const of = PLANTS.map(() => [] as number[]);
  for (let i = 0; i < count; i++) of[PLANTS.indexOf(kind === "bush" ? "bush" : plantAt(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]))].push(i);
  PLANTS.forEach((plant, p) => {
    const mine = of[p], n = mine.length;
    if (!n) return;
    const strengths = near ? [0, 1, 2, 3] : [3];
    const all = strengths.map((s) => {
      const m = new THREE.InstancedMesh(shape(plant, s), material!, n);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      mine.forEach((i, k) => {
        (m.instanceMatrix.array as Float32Array).set(matrices.subarray(i * 16, i * 16 + 16), k * 16);
        (m.instanceColor!.array as Float32Array).set(colours.subarray(i * 3, i * 3 + 3), k * 3);
      });
      m.computeBoundingSphere();
      group.add(m);
      return m;
    });
    if (!near) return;
    let from: Float32Array | undefined, green: Float32Array | undefined, x = Infinity, z = Infinity;
    // (until it's first sorted, all as from a way off; once whoever's making the tile is done with it: recentre.ts, which
    // moves its plants to be about its middle; and none has been knocked down yet)
    queueMicrotask(() => {
      from = (all[0].instanceMatrix.array as Float32Array).slice();
      if (x === Infinity) all.forEach((m, s) => (m.count = s === 2 ? n : 0));
    });
    all[0].onBeforeRender = (_r, _s, camera) => {
      const e = camera.matrixWorld.elements, o = group.matrixWorld.elements, cx = e[12] - o[12], cz = e[14] - o[14];
      if (Math.hypot(cx - x, cz - z) < MOVED) return;
      if (!from) return;
      green ??= (all[0].instanceColor!.array as Float32Array).slice();
      (x = cx), (z = cz);
      for (const m of all) m.count = 0;
      for (let k = 0; k < n; k++) {
        const m = all[strengthAt((from[k * 16 + 12] - cx) ** 2 + (from[k * 16 + 14] - cz) ** 2, all.length)], at = m.count++;
        for (let j = 0; j < 16; j++) m.instanceMatrix.array[at * 16 + j] = from[k * 16 + j];
        for (let j = 0; j < 3; j++) m.instanceColor!.array[at * 3 + j] = green[k * 3 + j];
      }
      for (const m of all) {
        m.instanceMatrix.needsUpdate = m.instanceColor!.needsUpdate = true;
        (m.userData.replanted as (() => void) | undefined)?.(); // (those lying down: fallenTrees.ts)
      }
    };
  });
  return group;
}
