import * as THREE from "three";
import { expect, test } from "vitest";
import { buildDriveGraph } from "../npc/traffic";
import { createLevels, floorOr } from "../world/underpass";
import { type Force, createPursuit, sentFor } from "./pursuit";

// a grid of streets, 100 m apart, a point every 20 m
const streets = Array.from({ length: 11 }, (_, i) => [-500 + i * 100, i] as const).flatMap(([at, i]) => {
  const line = Array.from({ length: 51 }, (_, k) => -500 + k * 20);
  return [
    { id: `a${i}`, kind: "residential", width: 7, points: line.flatMap((p) => [at, p]) },
    { id: `b${i}`, kind: "residential", width: 7, points: line.flatMap((p) => [p, at]) },
  ];
});
const graph = buildDriveGraph(streets);
const nearest = (x: number, z: number) => graph.find(Math.round(x / 100) * 100, Math.round(z / 20) * 20);

const chase = (seen = false) => {
  const scene = new THREE.Scene();
  const units = createPursuit({ scene, ground: () => 5, roads: () => ({ graph, nearest }), canSee: () => seen, rand: seeded() });
  let now = 0;
  const run = (seconds: number, stars: number, me: { x: number; z: number; vx?: number; vz?: number }, each?: () => void) => {
    for (let i = 0; i < seconds * 30; i++) {
      now += 1 / 30;
      me.x += (me.vx ?? 0) / 30;
      me.z += (me.vz ?? 0) / 30;
      units.update({ stars, me: { ...me, y: 5 }, vx: me.vx ?? 0, vz: me.vz ?? 0, now, dt: 1 / 30, shoot: () => {} });
      each?.();
    }
  };
  return { scene, units, run, now: () => now };
};
function seeded(s = 7) {
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}
const far = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

test("the more stars, the more comes for you: police cars, then SWAT vans, then the army", () => {
  const kinds = [0, 1, 2, 3, 4, 5].map((s) => new Set(sentFor(s)));
  expect([...kinds[1]]).toEqual([]);
  expect([...kinds[2]]).toEqual(["police"]);
  expect(sentFor(3).length).toBeGreaterThan(sentFor(2).length);
  expect(kinds[4]).toEqual(new Set(["police", "swat"]));
  expect(kinds[5]).toEqual(new Set(["police", "swat", "jeep", "apc"]));
});

test("they come from out of sight, by road, and pull up by you with their crews", () => {
  const { units, run } = chase();
  const me = { x: 4, z: 30 };
  let first: { x: number; z: number } | undefined, off = 0;
  run(40, 3, me, () => {
    const u = units.list()[0];
    if (!u) return;
    first ??= { x: u.x, z: u.z };
    // (on a street: near a line of the grid)
    const near = (v: number) => Math.abs(v - Math.round(v / 100) * 100);
    off = Math.max(off, Math.min(near(u.x), near(u.z)));
  });
  expect(far(first!, me)).toBeGreaterThan(90);
  expect(off).toBeLessThan(9);
  expect(units.list().length).toBe(2);
  for (const u of units.list()) {
    expect(far(u, me)).toBeLessThan(45);
    expect(u.speed).toBeLessThan(0.5);
  }
  const out = units.letOut(undefined);
  expect(out && far(out, units.list()[0])).toBeLessThan(6);
  let crew = 1;
  while (units.letOut(undefined)) crew++;
  expect(crew).toBe(4); // (two to a car, and no more)
});

test("drive off and they come after you", () => {
  const { units, run } = chase();
  const me = { x: 0, z: 400, vz: 0 };
  run(25, 2, me);
  expect(units.list().length).toBe(1);
  me.vz = -15;
  run(35, 2, me);
  expect(far(units.list()[0], me)).toBeLessThan(120);
});

test("at four stars vehicles stand across the road ahead of you, out of sight till you're near", () => {
  const { units, run } = chase();
  const me = { x: 2, z: 450, vz: -14 };
  let blocks: ReturnType<typeof units.list> = [];
  run(12, 4, me, () => {
    if (!blocks.length) blocks = units.list().filter((u) => u.block).map((u) => ({ ...u }));
  });
  expect(blocks.length).toBe(2);
  for (const b of blocks) {
    expect(far(b, me)).toBeGreaterThan(0);
    expect(b.z).toBeLessThan(450);
    // (across the street, not along it)
    const along = Math.abs(b.x / 100 - Math.round(b.x / 100)) < 0.06 ? Math.abs(Math.cos(b.heading)) : Math.abs(Math.sin(b.heading));
    expect(along).toBeLessThan(0.6);
  }
  expect(chaseBlocks(3)).toBe(0);
});
function chaseBlocks(stars: number) {
  const { units, run } = chase();
  run(12, stars, { x: 2, z: 450, vz: -14 });
  return units.list().filter((u) => u.block).length;
}

test("they're solid, they can be blown up, and they go when you're no longer wanted", () => {
  const { units, run, scene } = chase();
  const me = { x: 4, z: 30 };
  run(40, 5, me);
  const all = units.list().length, one = units.list()[0];
  expect(units.solids(one.x, one.z).length).toBeGreaterThan(0);
  expect(units.markers().length).toBe(all);
  const wrecks: Force[] = units.strike({ x: one.x, y: 5, z: one.z }, 3).map((w) => w.kind);
  expect(wrecks).toContain(one.kind);
  expect(units.list().length).toBeLessThan(all);
  run(90, 0, me);
  expect(units.list()).toEqual([]);
  expect(scene.children.filter((o) => o.visible)).toEqual([]);
});

test("a carrier's gun fires on you once it's near and can see you; nothing else's does", () => {
  for (const [stars, some] of [[4, false], [5, true]] as const) {
    const scene = new THREE.Scene(), units = createPursuit({ scene, ground: () => 5, roads: () => ({ graph, nearest }), canSee: () => true, rand: seeded(3) });
    let shots = 0;
    for (let i = 0; i < 60 * 30; i++) units.update({ stars, me: { x: 4, y: 5, z: 30 }, vx: 0, vz: 0, now: i / 30, dt: 1 / 30, shoot: () => shots++ });
    expect(shots > 0).toBe(some);
  }
});

test("with no roads about there's nothing to send, and nothing breaks", () => {
  const units = createPursuit({ scene: new THREE.Scene(), ground: () => 0, roads: () => undefined, canSee: () => false });
  units.update({ stars: 5, me: { x: 0, y: 0, z: 0 }, vx: 0, vz: 0, now: 1, dt: 0.1, shoot: () => {} });
  expect(units.list()).toEqual([]);
  expect(units.letOut("swat")).toBeUndefined();
});

test("crews are on their way from the first, till they're out; those of a road block stay by it, unless it's by you", () => {
  const { units, run } = chase();
  const me = { x: 4, z: 30 };
  run(0.1, 4, me);
  expect([units.coming("swat", 4), units.coming(undefined, 4), units.coming("army", 4)]).toEqual([true, true, false]);
  expect([units.coming("swat", 3), units.coming(undefined, 1)]).toEqual([false, false]);
  run(3, 4, me);
  expect(units.list().some((u) => u.block && u.kind === "swat")).toBe(true);
  expect(units.letOut("swat")).toBeUndefined(); // (the block's, streets away)
  run(60, 4, me);
  let out = 0;
  for (let at; (at = units.letOut("swat")); out++) expect(far(at, me)).toBeLessThan(90);
  expect(out).toBe(6);
  expect(units.coming("swat", 4)).toBe(false);
});

test("none is left stuck behind its own side's road block", () => {
  // one long road, blocked: whoever set off from beyond the block would never reach you
  const road = buildDriveGraph([{ id: "r", kind: "residential", width: 7, points: Array.from({ length: 61 }, (_, k) => [0, -600 + k * 20]).flat() }]);
  for (let seed = 1; seed < 9; seed++) {
    const units = createPursuit({ scene: new THREE.Scene(), ground: () => 5, roads: () => ({ graph: road, nearest: (_, z) => road.find(0, Math.round(z / 20) * 20) }), canSee: () => false, rand: seeded(seed) });
    for (let i = 0; i < 90 * 30; i++) units.update({ stars: 4, me: { x: 0, y: 5, z: 0 }, vx: 0, vz: 0, now: i / 30, dt: 1 / 30, shoot: () => {} });
    const sent = units.list().filter((u) => !u.block);
    expect(sent.length).toBe(4);
    for (const u of sent) expect(Math.abs(u.z)).toBeLessThan(60);
  }
});

test("pulled up by you, none is parked in another", () => {
  for (let seed = 1; seed < 13; seed++) {
    const units = createPursuit({ scene: new THREE.Scene(), ground: () => 5, roads: () => ({ graph, nearest }), canSee: () => true, rand: seeded(seed) });
    const me = { x: seed % 2 ? 4 : 40, y: 5, z: seed % 3 ? 30 : -96 };
    for (let i = 0; i < 60 * 30; i++) units.update({ stars: 5, me, vx: 0, vz: 0, now: i / 30, dt: 1 / 30, shoot: () => {} });
    const by = units.list().filter((u) => !u.block && far(u, me) < 60);
    expect(by.length).toBeGreaterThan(3);
    for (const a of by)
      for (const b of by) {
        if (a === b) continue;
        // (each a capsule, as solids gives them: how near their middles' lines come)
        const [p, q] = [a, b].map((u) => units.solids(u.x, u.z).find((s) => s.x === u.x && s.z === u.z)!);
        let gap = Infinity;
        for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) gap = Math.min(gap, Math.hypot(p.x + (p.dx! * i) / 5 - q.x - (q.dx! * j) / 5, p.z + (p.dz! * i) / 5 - q.z - (q.dz! * j) / 5));
        expect(gap - p.r - q.r, `${a.kind} and ${b.kind}, seed ${seed}`).toBeGreaterThan(-0.4);
      }
  }
});

test("one that's stopped by you can be taken: it's off the road, its crew with it, and another's sent", () => {
  const { scene, units, run } = chase();
  const me = { x: 4, z: 30 };
  run(40, 3, me);
  const u = units.list()[0], side = { x: u.x + Math.cos(u.heading) * 1.8, z: u.z - Math.sin(u.heading) * 1.8 };
  expect(units.beside(side, 1.6)).toBe(u);
  expect(units.beside({ x: u.x + 30, z: u.z + 30 }, 1.6)).toBeUndefined();
  const drawn = scene.children.length, had = { x: u.x, z: u.z, heading: u.heading };
  expect(units.take(u)).toMatchObject({ kind: "police", crew: 2, ...had });
  expect(units.list()).not.toContain(u);
  expect(scene.children.length).toBe(drawn - 1);
  run(20, 3, me);
  expect(units.list().length).toBe(2);
});

test("one on the move isn't to be had", () => {
  const { units, run } = chase();
  let met = 0;
  run(12, 3, { x: 4, z: 30 }, () => {
    const u = units.list().find((u) => u.speed > 5);
    if (!u) return;
    met++;
    expect(units.beside({ x: u.x + 1.5, z: u.z }, 1.6)).toBeUndefined();
  });
  expect(met).toBeGreaterThan(10);
});

test("down in an underpass they come in after you, on its floor, not over the top of it; and get out down there", () => {
  // a road 150 m long under a street that crosses over its middle, and a way round joining its two ends
  const under = [{ from: [0, 75, 0] as [number, number, number], to: [0, -75, 0] as [number, number, number], half: 5, headroom: 4.6, ways: [{ id: 1, points: [0, 75, 0, -75], width: 7 }] }];
  const line = (n: number, at: (k: number) => [number, number]) => Array.from({ length: n }, (_, k) => at(k)).flat();
  const g = buildDriveGraph([
    { id: "1:0", kind: "primary", width: 7, points: [0, 75, 0, -75] },
    { id: "2:0", kind: "primary", width: 7, points: line(21, (k) => [0, 75 + k * 20]) },
    { id: "3:0", kind: "primary", width: 7, points: line(21, (k) => [0, -75 - k * 20]) },
    { id: "4:0", kind: "residential", width: 7, points: line(41, (k) => [-400 + k * 20, 0]) },
  ]);
  const near = (x: number, z: number) => {
    let best = 0;
    for (let n = 1; n < g.count; n++) if (Math.hypot(g.x(n) - x, g.z(n) - z) < Math.hypot(g.x(best) - x, g.z(best) - z)) best = n;
    return best;
  };
  const levels = createLevels(() => under);
  const units = createPursuit({ scene: new THREE.Scene(), ground: (x, z, y) => floorOr(under, x, z, y, 0), under: levels, roads: () => ({ graph: g, nearest: near }), canSee: () => false, rand: seeded() });
  const me = { x: 1, y: 0, z: 5 };
  let highest = 0;
  for (let i = 0, now = 0; i < 40 * 30; i++) {
    units.update({ stars: 3, me, vx: 0, vz: 0, now: (now += 1 / 30), dt: 1 / 30, shoot: () => {} });
    for (const u of units.list()) if (Math.abs(u.z) < 74) highest = Math.max(highest, u.y);
  }
  expect(units.list().length).toBeGreaterThan(0);
  expect(highest).toBeLessThan(0.5);
  const inside = units.list().filter((u) => Math.abs(u.z) < 74);
  expect(inside.length).toBeGreaterThan(0);
  for (const u of inside) expect(far(u, me)).toBeLessThan(35);
  expect(units.letOut(undefined)?.below).toBe(true);
  // (and one on the street over your head isn't in your way)
  expect(units.solids(inside[0].x, inside[0].z, 0).length).toBeGreaterThan(0);
  expect(units.solids(inside[0].x, inside[0].z, -6).length).toBe(0);
});
