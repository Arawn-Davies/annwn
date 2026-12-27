import * as THREE from "three";
import { expect, test, vi } from "vitest";
import { createPursuit } from "./pursuit";
import { response } from "./response";
import { plainVehicle } from "../player/plainVehicle";

const built = vi.hoisted(() => [] as string[]);
vi.mock("../air/planeMesh", async (load) => {
  const real = await load<typeof import("../air/planeMesh")>();
  return { ...real, buildPlaneMesh: (kind?: Parameters<typeof real.buildPlaneMesh>[0]) => (built.push(kind ?? "light"), real.buildPlaneMesh(kind)) };
});
vi.mock("../player/carMesh", async (load) => {
  const real = await load<typeof import("../player/carMesh")>();
  return { ...real, buildCarMesh: () => (built.push("car"), real.buildCarMesh()), setCarKind: (...a: Parameters<typeof real.setCarKind>) => (built.push(a[1]), real.setCarKind(...a)) };
});

// (building them as they were sent froze the game for a third of a second as the stars went up)
test("what's sent after you is all made beforehand: none of it built as the stars go up, on the ground or in the air", () => {
  const scene = new THREE.Scene();
  const support = response(scene, () => 0);
  createPursuit({ scene, ground: () => 0, roads: () => undefined, canSee: () => false });
  expect(built.filter((b) => b === "helicopter")).toHaveLength(1);
  expect(built.filter((b) => b === "car")).toHaveLength(1);
  built.length = 0;
  let now = 0;
  const shown: number[] = [];
  for (const airborne of [false, true]) for (const stars of [3, 4, 5, 4, 5]) {
    for (let k = 0; k < 3; k++) support.update(stars, { x: 0, y: airborne ? 200 : 0, z: 0 }, airborne, true, (now += 0.1), 0.1, () => true, () => {});
    shown.push(support.aloft().length);
  }
  for (const kind of ["police", "swat", "jeep", "apc"] as const) expect(plainVehicle(kind).mesh.children.length).toBeGreaterThan(0);
  expect(built).toEqual([]);
  expect(shown).toEqual([1, 1, 3, 1, 3, 1, 2, 3, 2, 3]);
  // two of a kind are two of them, each in its own place
  const [a, b] = support.aloft().filter((_, k, all) => all.length === 3 && k !== 1);
  expect(a).not.toBe(b);
});
