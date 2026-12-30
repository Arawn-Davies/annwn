import { describe, expect, test } from "vitest";
import * as THREE from "three";
import { type Building, buildBuildingGeometries, roofOf } from "./buildings";
import { styleOf } from "./houseStyle";
import { type Spans, SOLID_CHUNK, buildObstacleIndex, buildTopIndex, moveBody, topUnder } from "./obstacles";
import { heightOn, matchRoofs, roofHeight, setRoof } from "./roofs";
import { HEALS, clearDevastation, devastate, devastated, healDevastation, rubbleTop, setWasteGround, stepDevastation } from "./devastation";
import { WALKER_RADIUS, stepWalker } from "../player/walker";
import { clearView, holdClear } from "../camera/clearView";

/** A footprint turned by `by` and put at (x, z). */
const placed = (corners: number[], x = 400, z = -300, by = 0.4) => {
  const c = Math.cos(by), s = Math.sin(by), out: number[] = [];
  for (let i = 0; i < corners.length; i += 2) out.push(x + corners[i] * c - corners[i + 1] * s, z + corners[i] * s + corners[i + 1] * c);
  return out;
};
const house = [0, 0, 12, 0, 12, 8, 0, 8];
const ell = [0, 0, 14, 0, 14, 7, 7, 7, 7, 15, 0, 15];
const made = (corners: number[], more: Partial<Building> = {}): Building => ({ id: 7, base: 10, top: 18, points: placed(corners), kind: "house", ...more });
/** One of these whose roof is as asked (its style goes by its number). */
const find = (corners: number[], more: Partial<Building>, ok: (b: Building) => boolean) => {
  for (let id = 1; id < 4000; id++) {
    const b = made(corners, { ...more, id });
    if (ok(b)) return b;
  }
  throw new Error("none found");
};
const kinds: [string, () => Building][] = [
  ["gabled", () => find(house, {}, (b) => roofOf(b).gabled && !roofOf(b).wings[0].hip)],
  ["hipped", () => find(house, {}, (b) => roofOf(b).wings[0]?.hip > 0)],
  ["L-shaped", () => find(ell, {}, (b) => !roofOf(b).gabled && roofOf(b).wings.length > 1)],
  ["flat, with a parapet", () => find([0, 0, 40, 0, 40, 30, 0, 30], { kind: "apartments", top: 30 }, (b) => !!styleOf(b).flat)],
];
const inside = (b: Building, x: number, z: number) => {
  let hit = false;
  const p = b.points;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1] > z !== p[j + 1] > z && x < p[i] + ((z - p[i + 1]) * (p[j] - p[i])) / (p[j + 1] - p[i + 1])) hit = !hit;
  return hit;
};

test.each(kinds)("you stand on a roof as it's drawn: %s", (_, make) => {
  const b = make(), roofs = new THREE.Mesh(buildBuildingGeometries([b], 1, () => []).roofs, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const down = new THREE.Raycaster();
  const xs = b.points.filter((_, i) => i % 2 === 0), zs = b.points.filter((_, i) => i % 2);
  let looked = 0, lowest = Infinity, highest = -Infinity;
  for (let i = 1; i < 30; i++) for (let j = 1; j < 30; j++) {
    const x = Math.min(...xs) + ((Math.max(...xs) - Math.min(...xs)) * i) / 30, z = Math.min(...zs) + ((Math.max(...zs) - Math.min(...zs)) * j) / 30;
    if (!inside(b, x, z)) continue;
    down.set(new THREE.Vector3(x, 100, z), new THREE.Vector3(0, -1, 0));
    const drawn = down.intersectObject(roofs)[0].point.y, stood = roofHeight(b, x, z);
    expect(Math.abs(stood - drawn), `${x}, ${z}: stood at ${stood}, drawn at ${drawn}`).toBeLessThan(0.03);
    looked++;
    lowest = Math.min(lowest, stood);
    highest = Math.max(highest, stood);
  }
  expect(looked).toBeGreaterThan(200);
  if (roofOf(b).wings.length) expect(highest - lowest).toBeGreaterThan(1);
});

describe("on foot on a pitched roof", () => {
  const b = kinds[0][1](), { rect, eaves, rise } = roofOf(b);
  setRoof(b.points, b);
  const index = buildObstacleIndex([b.points], SOLID_CHUNK), tops = buildTopIndex([b.points], [b.top], SOLID_CHUNK);
  const spans: Spans = new Map([[b.points, { bottom: -Infinity, top: b.top }]]);
  const mid = (rect.a0 + rect.a1) / 2, across = rect.b1 - rect.b0;
  const at = (c: number) => { const [x, , z] = rect.at(mid, rect.b0 + c, 0); return { x, z }; };

  test("walked from the eaves over the ridge and down the far side, on your feet all the way", () => {
    const from = at(0.3), to = at(across - 0.3);
    const w = { pos: new THREE.Vector3(from.x, roofHeight(b, from.x, from.z), from.z), vy: 0, grounded: true };
    const yaw = Math.atan2(-(to.x - from.x), -(to.z - from.z)), floor = (x: number, z: number) => Math.max(b.base, topUnder(x, z, w.pos.y, tops));
    let highest = -Infinity;
    for (let i = 0; i < 1000 && Math.hypot(w.pos.x - to.x, w.pos.z - to.z) > 0.15; i++) {
      const was = { x: w.pos.x, z: w.pos.z };
      stepWalker(w, { forward: 1, right: 0, run: false, jump: false }, yaw, 1 / 60, floor);
      const p = moveBody(was, w.pos, WALKER_RADIUS, index, spans, w.pos.y);
      expect(Math.hypot(p.x - w.pos.x, p.z - w.pos.z)).toBeLessThan(1e-6);
      expect(w.grounded).toBe(true);
      expect(w.pos.y).toBeCloseTo(roofHeight(b, w.pos.x, w.pos.z), 6);
      highest = Math.max(highest, w.pos.y);
    }
    expect(Math.hypot(w.pos.x - to.x, w.pos.z - to.z)).toBeLessThan(0.16);
    expect(highest).toBeGreaterThan(eaves + rise - 0.1);
    expect(w.pos.y).toBeLessThan(eaves + 0.4);
  });

  test("its walls still stop you on the ground", () => {
    const out = at(-0.6), p = moveBody(out, at(0.5), WALKER_RADIUS, index, spans, b.base);
    expect(inside(b, p.x, p.z)).toBe(false);
    expect(topUnder(at(1).x, at(1).z, b.base, tops)).toBe(-Infinity);
  });

  test("the camera behind you over the slope is left where it is, and one under the tiles is drawn in", () => {
    // stood near the eaves looking out over them: the camera's behind and above, lower than the ridge
    const you = at(0.8), back = at(2.3), head = { ...you, y: roofHeight(b, you.x, you.z) + 1.6 };
    const above = { ...back, y: roofHeight(b, back.x, back.z) + 0.8 }, under = { ...back, y: roofHeight(b, back.x, back.z) - 0.6 };
    expect(above.y).toBeLessThan(b.top);
    const probe = { solids: { index, spans }, ground: () => b.base };
    expect(clearView(head, above, probe)).toBe(1);
    const held = holdClear(head, above, 1, probe, 1 / 60);
    expect(Math.hypot(held.x - above.x, held.y - above.y, held.z - above.z)).toBeLessThan(0.01);
    const reach = clearView(head, under, probe);
    expect(reach).toBeLessThan(1);
    const x = head.x + (under.x - head.x) * reach, z = head.z + (under.z - head.z) * reach;
    expect(head.y + (under.y - head.y) * reach).toBeGreaterThan(roofHeight(b, x, z));
  });
});

test("a map's footprints find their buildings by their corners, as they're written in 32 bits", () => {
  const a = made(house, { id: 1 }), b = made(ell, { id: 2, points: placed(ell, 900.123, 77.7) });
  const step = Float32Array.from(placed([0, 0, 1, 0, 1, 1, 0, 1], 400, -300)) as unknown as number[]; // (its first corner is a's)
  const prints = [Float32Array.from(a.points), step, Float32Array.from(b.points)] as unknown as number[][];
  expect(matchRoofs(prints, [a, b].map((o) => o.points))).toEqual([0, 2]);
  expect(matchRoofs(prints, [placed(house, 5, 5)])).toEqual([-1]);
  // (two on the very same corners: one each, or the second stayed a flat block over the first's roof)
  expect(matchRoofs([prints[0], prints[2], prints[0].slice()], [a.points, a.points])).toEqual([0, 2]);
});

test("a building read where a bomb's been has its own roof once everything's put back", () => {
  const b = made(house, { id: 91 }), { rect } = roofOf(b), tops = buildTopIndex([b.points], [b.top], SOLID_CHUNK);
  devastate(b.points[0], b.points[1], 500);
  stepDevastation(10);
  setRoof(b.points, b); // (its square of the map comes in now)
  const [x, , z] = rect.at((rect.a0 + rect.a1) / 2, rect.b0 + 0.5, 0);
  expect(topUnder(x, z, b.top + 1, tops)).toBeLessThan(b.top - 0.5); // rubble
  healDevastation();
  stepDevastation(HEALS + 1);
  expect(topUnder(x, z, b.top + 1, tops)).toBeCloseTo(roofHeight(b, x, z), 6);
  expect(roofHeight(b, x, z)).toBeLessThan(b.top - 0.5);
});

test("a building the edge of a bomb's stopped halfway along: up the slope of it from the rubble, on your feet, as it's drawn", () => {
  const b = find([0, 0, 24, 0, 24, 8, 0, 8], {}, (h) => roofOf(h).gabled && !roofOf(h).wings[0].hip), { rect } = roofOf(b);
  setRoof(b.points, b);
  setWasteGround(() => b.base);
  const mid = (rect.b0 + rect.b1) / 2, at = (a: number) => { const [x, , z] = rect.at(a, mid, 0); return { x, z }; };
  const low = at(rect.a0), from = at(rect.a0 + 1), to = at(rect.a1 - 1);
  devastate(low.x, low.z, 12);
  stepDevastation(10);
  try {
    expect(b.points.filter((_, i) => i % 2 === 0).map((x, i) => devastated(x, b.points[i * 2 + 1])).filter(Boolean).length).toBe(2);
    const roofs = buildBuildingGeometries([b], 1, () => []).roofs, p = roofs.getAttribute("position");
    for (let i = 0; i < p.count; i++) if (devastated(p.getX(i), p.getZ(i))) p.setY(i, Math.min(p.getY(i), rubbleTop(p.getX(i), p.getZ(i))));
    const drawn = new THREE.Mesh(roofs, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), down = new THREE.Raycaster();
    const index = buildObstacleIndex([b.points], SOLID_CHUNK), tops = buildTopIndex([b.points], [b.top], SOLID_CHUNK), spans: Spans = new Map([[b.points, { bottom: -Infinity, top: b.top }]]);
    const w = { pos: new THREE.Vector3(from.x, topUnder(from.x, from.z, b.base + 2, tops), from.z), vy: 0, grounded: true }, start = w.pos.y;
    const yaw = Math.atan2(-(to.x - from.x), -(to.z - from.z)), floor = (x: number, z: number) => Math.max(b.base, topUnder(x, z, w.pos.y, tops));
    for (let i = 0; i < 3000 && Math.hypot(w.pos.x - to.x, w.pos.z - to.z) > 0.15; i++) {
      const was = { x: w.pos.x, z: w.pos.z };
      stepWalker(w, { forward: 1, right: 0, run: false, jump: false }, yaw, 1 / 60, floor);
      const q = moveBody(was, w.pos, WALKER_RADIUS, index, spans, w.pos.y);
      expect(Math.hypot(q.x - w.pos.x, q.z - w.pos.z)).toBeLessThan(1e-6);
      expect(w.grounded).toBe(true);
      down.set(new THREE.Vector3(w.pos.x, 100, w.pos.z), new THREE.Vector3(0, -1, 0));
      expect(Math.abs(w.pos.y - down.intersectObject(drawn)[0].point.y)).toBeLessThan(0.03);
    }
    expect(Math.hypot(w.pos.x - to.x, w.pos.z - to.z)).toBeLessThan(0.16);
    expect(start).toBeLessThan(b.base + 2);
    expect(w.pos.y).toBeGreaterThan(b.top - 1);
  } finally {
    clearDevastation();
    setWasteGround(() => -Infinity);
  }
});

test("a slope too steep to walk up stops you: you're never let down through it, at a run or on a slow frame", () => {
  // 20 m high, and down to nothing across its eight metres
  const b = made([0, 0, 8, 0, 8, 24, 0, 24], { id: 93, top: 30, kind: "apartments" }), p = b.points, [mx, mz] = placed([-100, 12]);
  setRoof(p, b);
  setWasteGround(() => b.base);
  devastate(mx, mz, 104);
  stepDevastation(10);
  try {
    const index = buildObstacleIndex([p], SOLID_CHUNK), tops = buildTopIndex([p], [b.top], SOLID_CHUNK), spans: Spans = new Map([[p, { bottom: -Infinity, top: b.top }]]);
    for (const jump of [false, true]) for (const dt of [1 / 60, 1 / 30, 0.1]) for (let turn = 0; turn < 8; turn++) {
      const [x, z] = placed([1, 12]);
      const w = { pos: new THREE.Vector3(x, heightOn(p, x, z, b.top), z), vy: 0, grounded: true };
      for (let i = 0; i < 90; i++) {
        const was = { x: w.pos.x, z: w.pos.z };
        stepWalker(w, { forward: 1, right: 0, run: true, jump: jump && i % 20 === 5 }, (turn * Math.PI) / 4, dt, (px, pz) => Math.max(b.base, topUnder(px, pz, w.pos.y, tops)));
        const q = moveBody(was, w.pos, WALKER_RADIUS, index, spans, w.pos.y);
        w.pos.x = q.x;
        w.pos.z = q.z;
        // (nor thrown out sideways through it)
        if (inside(b, was.x, was.z)) expect(Math.hypot(w.pos.x - was.x, w.pos.z - was.z), `${turn} ${dt} ${jump} step ${i}`).toBeLessThan(6 * dt + 0.3);
        if (inside(b, w.pos.x, w.pos.z)) expect(heightOn(p, w.pos.x, w.pos.z, b.top) - w.pos.y, `${turn} ${dt} ${jump} step ${i}`).toBeLessThan(1.2);
      }
    }
  } finally {
    clearDevastation();
    setWasteGround(() => -Infinity);
  }
});
