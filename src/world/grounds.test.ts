import { describe, expect, test } from "vitest";
import * as THREE from "three";
import type { Block } from "./mason";
import { buildBowl, buildFourStands, buildMarket, onGrounds } from "./grounds";

const inside = (p: number[], x: number, z: number) => {
  let c = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2)
    if (p[i + 1] > z !== p[j + 1] > z && x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) c = !c;
  return c;
};
/** What you'd stand on at (x, z) coming from `feet`: undefined where something's in the way at your height. */
const stand = (blocks: Block[], x: number, z: number, feet: number): number | undefined => {
  let on = 0;
  for (const b of blocks) {
    if (!inside(b.points, x, z)) continue;
    const top = b.height?.(x, z) ?? b.top;
    if (top <= feet + 0.55) on = Math.max(on, top);
    else if (b.bottom < feet + 1.8) return undefined;
  }
  return on;
};
const walk = (blocks: Block[], from: [number, number], to: [number, number], feet = 0) => {
  for (let k = 0; k <= 400; k++) {
    const at = stand(blocks, from[0] + ((to[0] - from[0]) * k) / 400, from[1] + ((to[1] - from[1]) * k) / 400, feet);
    if (at === undefined) return { stopped: k / 400, feet };
    feet = at;
  }
  return { stopped: undefined, feet };
};

describe.each([["the bowl", buildBowl, 42, 60], ["the four stands", buildFourStands, 40, 61]] as const)("%s", (_, build, x, z) => {
  const g = build(), blocks = g.userData.blocks as Block[];

  test("is a few draws, of a size a landmark can be, all of it with somewhere to be", () => {
    expect(g.children.length).toBeLessThan(6);
    let triangles = 0;
    for (const m of g.children as THREE.Mesh[]) {
      const at = m.geometry.getAttribute("position");
      triangles += at.count / 3;
      for (const v of at.array) if (!Number.isFinite(v)) throw new Error(m.name);
    }
    expect(triangles).toBeLessThan(90000);
  });

  test("its walls outside are brick and sheeting with doors and glass, standing out from the plain wall behind", () => {
    g.updateMatrixWorld(true);
    expect(g.children.map((m) => m.name.split(":")[2]).filter(Boolean).sort()).toEqual(["glass", "lamps", "plain", "stone"]);
    const ray = new THREE.Raycaster(), seen = new Set<string>();
    for (let along = -30; along <= 30; along += 0.7)
      for (const y of [1.2, 3, 8]) for (const [px, pz, dx, dz] of [[150, along, -1, 0], [-150, along, 1, 0], [along, 150, 0, -1], [along, -150, 0, 1]]) {
        if (Math.abs(along) < 3) continue; // (the way in)
        ray.set(new THREE.Vector3(px, y, pz), new THREE.Vector3(dx, 0, dz));
        const hit = ray.intersectObject(g)[0];
        expect(hit.object.name.split(":").length, `${px},${y},${pz}: ${hit.object.name}`).toBe(3);
        seen.add(hit.object.name.split(":")[2]);
      }
    expect([...seen].sort()).toEqual(["glass", "plain", "stone"]);
  });

  test("you can walk in under the middle of each stand to the pitch, and nowhere else through its back", () => {
    for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const out: [number, number] = [ax * 95, az * 105];
      expect(walk(blocks, out, [0, 0]).stopped, `${ax},${az}`).toBeUndefined();
      expect(walk(blocks, [out[0] + az * 12, out[1] + ax * 12], [ax * 20 + az * 12, az * 20 + ax * 12]).stopped).toBeGreaterThan(0);
    }
  });

  test("you can climb from the pitch to the top row, on what's drawn, and no further", () => {
    for (const [ax, az] of [[1, 0], [0, 1]]) {
      const off = 9, from: [number, number] = [ax * (x - 3) + az * off, az * (z - 3) + ax * off], up = walk(blocks, from, [ax * 110 + az * off, az * 110 + ax * off]);
      expect(up.feet).toBeGreaterThan(6);
      expect(up.stopped).toBeLessThan(1);
    }
    g.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    let looked = 0;
    for (let d = 1.05; d < 13; d += 0.8) {
      const at: [number, number] = [x + d, 9.3], feet = stand(blocks, ...at, d * 0.6);
      if (feet === undefined) continue;
      ray.set(new THREE.Vector3(at[0], feet + 1.6, at[1]), new THREE.Vector3(0, -1, 0));
      const seen = ray.intersectObject(g)[0]?.point.y ?? 0;
      expect(seen - feet).toBeGreaterThan(-0.05); // (the step, or the seat on it: never in the air)
      expect(seen - feet).toBeLessThan(0.85);
      looked++;
    }
    expect(looked).toBeGreaterThan(8);
  });

  test("its faces are seen from outside: nothing's drawn inside out", () => {
    const ray = new THREE.Raycaster();
    for (const [px, pz, dx, dz] of [[150, 9, -1, 0], [-150, 9, 1, 0], [9, 150, 0, -1], [9, -150, 0, 1]]) {
      ray.set(new THREE.Vector3(px, 5, pz), new THREE.Vector3(dx, 0, dz));
      const hit = ray.intersectObject(g)[0]; // (a mesh drawn on one side is hit on that side alone)
      expect(Math.hypot(hit.point.x - px, hit.point.z - pz)).toBeLessThan(110);
      expect(hit.face!.normal.dot(new THREE.Vector3(dx, 0, dz))).toBeLessThan(-0.5);
    }
  });
});

test("the market has some seventy stalls with ways between them", () => {
  const g = buildMarket(), blocks = g.userData.blocks as Block[];
  expect(blocks.length).toBeGreaterThan(65);
  expect(blocks.length).toBeLessThan(90);
  for (const z of [-38, -29.5, -20.5, -11.5, 0, 20, 40]) expect(walk(blocks, [-14, z], [14, z]).stopped, `along ${z}`).toBeUndefined();
});


test("nothing grows on a ground, turned as it stands, and it does beside it", () => {
  const at = [{ model: "bowl", x: 1000, z: 500, heading: -0.456 }];
  const mesh = buildBowl();
  mesh.position.set(1000, 0, 500);
  mesh.rotation.y = -0.456;
  mesh.updateMatrixWorld(true);
  for (const [u, v] of [[0, 0], [60, 0], [-74, 0], [0, 92], [30, -80]]) {
    const p = new THREE.Vector3(u, 0, v).applyMatrix4(mesh.matrixWorld);
    expect(onGrounds(at, p.x, p.z), `${u}, ${v}`).toBe(true);
  }
  for (const [u, v] of [[80, 0], [0, -100], [120, 120]]) {
    const p = new THREE.Vector3(u, 0, v).applyMatrix4(mesh.matrixWorld);
    expect(onGrounds(at, p.x, p.z), `${u}, ${v}`).toBe(false);
  }
  expect(onGrounds([{ model: "clockTower", x: 0, z: 0 }], 0, 0)).toBe(false);
});
