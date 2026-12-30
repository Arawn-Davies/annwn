import * as THREE from "three";
import { expect, test } from "vitest";
import type { Building } from "./buildings";
import { WALKER_RADIUS } from "../player/walker";
import { clearToWalls, holdOffSolids, holdOffWalls } from "./fitout";
import { buildInterior, keepInRoom, stepInside } from "./interiors";
import type { Plan } from "./storeys";
import { useOf } from "./usage";

const HEALTH: Building = { id: 239569791, kind: "yes", name: "Victoria Park Health Centre", base: 77.89, top: 85.78, floor: 77.887, points: [-435.58, 7251.3, -425.51, 7240.19, -399.51, 7259.27, -400.55, 7262.67, -405.58, 7268.22, -410.61, 7273.79], door: [-403.07, 7265.44] };
const box = (name: string, w: number, d: number, top = 4, door: [number, number] = [w / 2, 0]): Building => ({ id: 77, kind: "yes", name, base: 0, top, floor: 0, points: [0, 0, w, 0, w, d, 0, d], door });
const L: Building = { id: 9, kind: "school", base: 0, top: 4, floor: 0, points: [0, 0, 40, 0, 40, 12, 14, 12, 14, 34, 0, 34], door: [30, 0] };

/** The share of the building you can walk to from inside its door. */
function reach(b: Building): { share: number; walls: number } {
  const room = buildInterior(b);
  const plan = room.userData.plan as Plan;
  const R = 0.3, step = 0.2;
  const at = stepInside(b);
  const key = (i: number, j: number) => `${i},${j}`;
  const free = (x: number, z: number) => { const p = keepInRoom(x, z, R, b.points, plan.walls); return Math.hypot(p.x - x, p.z - z) < 0.02; };
  expect(free(at.x, at.z), "where you come in").toBe(true);
  const seen = new Set([key(0, 0)]), queue: [number, number][] = [[0, 0]];
  while (queue.length) {
    const [i, j] = queue.pop()!;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = key(i + di, j + dj);
      if (seen.has(k) || !free(at.x + (i + di) * step, at.z + (j + dj) * step)) continue;
      seen.add(k);
      queue.push([i + di, j + dj]);
    }
  }
  let all = 0;
  const xs = b.points.filter((_, i) => i % 2 === 0), zs = b.points.filter((_, i) => i % 2);
  for (let i = Math.floor((Math.min(...xs) - at.x) / step); at.x + i * step < Math.max(...xs); i++)
    for (let j = Math.floor((Math.min(...zs) - at.z) / step); at.z + j * step < Math.max(...zs); j++) if (free(at.x + i * step, at.z + j * step)) all++;
  return { share: seen.size / all, walls: plan.walls?.length ?? 0 };
}

test("a health centre has rooms off a corridor, and you can walk into every one", () => {
  const r = reach(HEALTH);
  expect(r.walls).toBeGreaterThan(10);
  expect(r.share).toBeGreaterThan(0.95);
});
test.each([
  box("Clinic", 24, 12), box("Clinic", 24, 12, 4, [0, 6]), box("Clinic", 24, 12, 4, [24, 2]), box("Ysgol Fawr", 50, 18, 9), box("Council Offices", 30, 14, 12, [3, 0]),
  box("Hotel Eryri", 30, 13, 12, [15, 13]), box("Hotel Eryri", 14, 30, 12, [0, 28]), L,
])("no wall shuts you out of a room: $name $points", (b) => {
  const r = reach(b);
  expect(r.walls).toBeGreaterThan(3);
  expect(r.share).toBeGreaterThan(0.93);
});
test("a building in the shape of an H: a way through into each of its wings", () => {
  // (a real one's outline: its end wings were walled off, no doorway)
  const h: Building = { id: 63670125, kind: "office", base: 0, top: 6, floor: 0, points: [0, 0, 10.5, 0, 10.5, 5, 30, 5, 30, 0, 40, 0, 40, 19.6, 29, 19.6, 29, 13.9, 9.3, 13.9, 9.3, 19.6, 0, 19.6], door: [34.4, 19.6] };
  expect(reach(h).share).toBeGreaterThan(0.93);
});
test.each(["Spar", "Tesco", "Tafarn y Bont", "Tesco Express", "Caffi Mawr", "Llyfrgell", "Village Hall", "Smith Motors", "St Mary's Church", "Masjid Umar", "The Surgery", "Barn", "Ysgol Fach", "Swyddfa"])("%s is fitted out, all of it between its walls and under its ceiling, its faces outward", (name) => {
  for (const b of [box(name, 16, 9), box(name, 45, 30, 8), box(name, 7, 6)]) {
    const meshes = buildInterior(b).children.filter((o): o is THREE.Mesh => /^(fitout|roomGlow)/.test(o.name));
    expect(meshes.length).toBeGreaterThan(0);
    expect(meshes.length, "a draw for each material").toBeLessThan(12);
    expect(meshes.reduce((n, m) => n + m.geometry.getIndex()!.count / 3, 0), "triangles").toBeLessThan(150000);
    for (const { geometry: g } of meshes) {
    const p = g.getAttribute("position"), n = g.getAttribute("normal"), ix = g.getIndex()!;
    const [w, , , d] = [b.points[2], 0, 0, b.points[5]];
    for (let i = 0; i < p.count; i++) {
      expect(p.getX(i) >= 0 && p.getX(i) <= w && p.getZ(i) >= 0 && p.getZ(i) <= d && p.getY(i) >= 0 && p.getY(i) <= b.top).toBe(true);
    }
    const v = (i: number) => new THREE.Vector3().fromBufferAttribute(p, ix.getX(i));
    for (let i = 0; i < ix.count; i += 3) {
      const a = v(i), face = v(i + 1).sub(a).cross(v(i + 2).sub(a));
      expect(face.dot(new THREE.Vector3().fromBufferAttribute(n, ix.getX(i)))).toBeGreaterThan(0);
    }
    }
  }
});
test("an inner wall holds you off it, and the camera stays on your side", () => {
  const walls = [{ x0: 0, z0: 0, x1: 4, z1: 0 }];
  expect(holdOffWalls(2, 0.1, 0.3, walls).z).toBeCloseTo(0.36);
  expect(clearToWalls({ x: 2, z: 1 }, { x: 2, z: -1 }, walls)).toBeCloseTo(0.4);
  expect(clearToWalls({ x: 2, z: 1 }, { x: 2, z: 3 }, walls)).toBe(1);
  expect(clearToWalls({ x: 6, z: 1 }, { x: 6, z: -1 }, walls)).toBe(1);
});

const KINDS = ["convenience", "supermarket", "pub", "cafe", "fast_food", "library", "car_repair", "car", "hairdresser", "clothes", "chemist", "bakery", "butcher", "florist", "hardware", "furniture", "bookmaker", "alcohol", "fuel", "bank", "jewelry", "pawnbroker", "clinic", "school", "office", "hotel", "church"];
/** How much of the floor you can stand on you can walk to from the door, off what's solid. */
function walked(b: Building) {
  const plan = buildInterior(b, undefined, { real: true }).userData.plan as Plan, step = 0.15, at = stepInside(b);
  const free = (x: number, z: number) => { const p = keepInRoom(x, z, WALKER_RADIUS, b.points, plan.walls, plan.solids, plan.floor0); return Math.hypot(p.x - x, p.z - z) < 0.01; };
  const seen = new Set(["0,0"]), queue: [number, number][] = [[0, 0]];
  while (queue.length) {
    const [i, j] = queue.pop()!;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = `${i + di},${j + dj}`;
      if (seen.has(k) || !free(at.x + (i + di) * step, at.z + (j + dj) * step)) continue;
      seen.add(k);
      queue.push([i + di, j + dj]);
    }
  }
  let all = 0;
  const [w, d] = [b.points[2], b.points[5]];
  for (let i = Math.floor(-at.x / step); at.x + i * step < w; i++) for (let j = Math.floor(-at.z / step); at.z + j * step < d; j++) if (free(at.x + i * step, at.z + j * step)) all++;
  return { share: seen.size / all, shut: (all - seen.size) * step * step, solids: plan.solids!.length, free: free(at.x, at.z), floor: (all * step * step) / (w * d) };
}
test.each(KINDS)("a %s with its shelves and counters solid: you come in clear of them and can walk about", (name) => {
  for (const at of [box(name, 16, 9), box(name, 30, 20, 8), box(name, 7, 6), box(name, 6, 14, 7)]) {
    const b = { ...at, kind: name, name: undefined };
    const r = walked(b), what = `${name} ${b.points[2]} by ${b.points[5]}: ${useOf(b)} ${JSON.stringify(r)}`;
    expect(r.free, what).toBe(true);
    expect(r.share, what).toBeGreaterThan(0.75);
  }
});
test("Classic's rooms have nothing solid in them and none of the printed goods; ERYRI's have both", () => {
  const b = box("Spar", 16, 9), classic = buildInterior(b), real = buildInterior(b, undefined, { real: true });
  expect((classic.userData.plan as Plan).solids).toBeUndefined();
  expect(classic.children.some((o) => o.name === "goods")).toBe(false);
  expect((real.userData.plan as Plan).solids!.length).toBeGreaterThan(8);
  const goods = real.children.find((o): o is THREE.Mesh => o.name === "goods")!;
  expect(goods.geometry.getIndex()!.count / 3).toBeGreaterThan(5000);
});
test("a counter holds you off its near side, at its corner, and out of its middle", () => {
  const counter = { x: 0, z: 0, ux: 0, uz: 1, w: 2, d: 0.6, y: 0, top: 1 };
  expect(holdOffSolids(0.4, 0, 0.25, [counter], 0).x).toBeCloseTo(0.55);
  expect(holdOffSolids(0, 1.1, 0.25, [counter], 0).z).toBeCloseTo(1.25);
  expect(Math.hypot(...((p) => [p.x, p.z])(holdOffSolids(0.05, 0, 0.25, [counter], 0)))).toBeCloseTo(0.55);
  expect(holdOffSolids(0.1, 0, 0.25, [counter], 3.2)).toEqual({ x: 0.1, z: 0 }); // (on the storey over it)
  expect(holdOffSolids(0.1, 0, 0.15, [counter], 0, 1.4)).toEqual({ x: 0.1, z: 0 }); // (a camera over it)
});

test.each(KINDS)("nobody in a %s stands in what's on its floor", (kind) => {
  for (const at of [box(kind, 16, 9), box(kind, 30, 20, 8), box(kind, 6, 14, 7)]) {
    const room = buildInterior({ ...at, kind, name: undefined }, undefined, { real: true }), plan = room.userData.plan as Plan;
    for (const p of room.userData.people as { x: number; z: number; seat?: number; role?: string }[]) {
      if (p.seat !== undefined) continue;
      const q = holdOffSolids(p.x, p.z, 0.25, plan.solids, plan.floor0);
      expect(Math.hypot(q.x - p.x, q.z - p.z), `${p.role} at ${p.x.toFixed(1)}, ${p.z.toFixed(1)}`).toBeLessThan(0.06);
    }
  }
});
