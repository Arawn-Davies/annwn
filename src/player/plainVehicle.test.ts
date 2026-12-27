import * as THREE from "three";
import { expect, test, vi } from "vitest";
import type { CarKind } from "./carKinds";

const kinds: CarKind[] = ["police", "swat", "jeep", "apc"];
const shape = (mesh: THREE.Object3D) => {
  const g = (mesh.children[0] as THREE.Mesh).geometry;
  g.computeBoundingBox();
  return { points: g.getAttribute("position").count, box: [...g.boundingBox!.min.toArray(), ...g.boundingBox!.max.toArray()].map((v) => v.toFixed(3)), colour: Array.from((g.getAttribute("color").array as Float32Array).slice(0, 300)), lamps: mesh.children.length };
};

test("a vehicle's the same whichever was made before it: nothing of the last one left on", async () => {
  const { plainVehicle } = await import("./plainVehicle");
  const inTurn = kinds.map((k) => shape(plainVehicle(k).mesh));
  for (const [i, kind] of kinds.entries()) {
    vi.resetModules();
    const fresh = await import("./plainVehicle");
    expect(shape(fresh.plainVehicle(kind).mesh), kind).toEqual(inTurn[i]);
  }
});
