import { beforeEach, expect, test } from "vitest";
import type { Actor } from "../npc/behaviour";
import { newRagdoll } from "../npc/ragdoll";
import { ARMS, GONE, HEAD, LEGS, TORSO } from "../npc/severed";
import { weapon } from "./weapons";
import { createWounds, limbAt } from "./wounds";

let done: { what: string; at: { x: number; y: number; z: number }; size?: number; key?: unknown }[] = [], limbs = true;
const make = () => createWounds({
  ground: () => 2,
  rand: () => 0.4,
  gore: {
    hit: (at, _way, hurt) => void done.push({ what: "hit", at: { ...at }, size: hurt }),
    pool: (at, size, key) => void done.push({ what: "pool", at: { ...at }, size, key }),
    burst: (at) => void done.push({ what: "burst", at: { ...at } }),
    smear: (_from, to) => void done.push({ what: "smear", at: { ...to } }),
    limbs: () => limbs,
  },
});
const count = (what: string) => done.filter((d) => d.what === what).length;
/** Someone at (0, 0) facing north, killed (or only hurt). */
const someone = (dead = true): Actor =>
  ({ health: dead ? 0 : 50, ...(dead ? { down: { x: 0, z: 0, heading: 0, elapsed: 0, lasts: Infinity, rag: newRagdoll(0, 0, 0, { x: 0, y: 1, z: -2 }, 5) } } : {}) }) as unknown as Actor;
const stood = { x: 0, z: 0, heading: 0 }, north = { x: 0, y: 0, z: -1 };
beforeEach(() => ((done = []), (limbs = true)));

test("what's hit is by where: head, arms, legs, or the middle", () => {
  expect(limbAt(1.65, 0)).toBe(HEAD);
  expect(limbAt(1.2, 0.05)).toBe(TORSO);
  expect(limbAt(1.2, -0.27)).toBe(ARMS[0]);
  expect(limbAt(1.2, 0.27)).toBe(ARMS[1]);
  expect(limbAt(0.5, -0.1)).toBe(LEGS[0]);
  expect(limbAt(0.5, 0.1)).toBe(LEGS[1]);
});

test("a pistol makes a hole; a shotgun close to takes off what it hits, and further off doesn't", () => {
  const w = make(), at = { x: 0.1, y: 2.5, z: 0 };
  const a = someone(), b = someone(), c = someone();
  w.shot(a, stood, 34, { w: weapon("pistol")!, at, way: north, d: 5 });
  expect(a.down!.rag!.off).toBeUndefined();
  w.shot(b, stood, 14, { w: weapon("shotgun")!, at, way: north, d: 5 });
  expect(b.down!.rag!.off![LEGS[1]]).toBeTruthy();
  w.shot(c, stood, 14, { w: weapon("shotgun")!, at, way: north, d: 25 });
  expect(c.down!.rag!.off).toBeUndefined();
  expect(count("hit")).toBeGreaterThanOrEqual(3);
});

test("only hurt, they bleed but keep their limbs; and with the setting down, so do the dead", () => {
  const w = make(), how = { w: weapon("shotgun")!, at: { x: 0, y: 3.6, z: 0 }, way: north, d: 3 };
  const a = someone(false);
  w.shot(a, stood, 14, how);
  expect(count("hit")).toBe(1);
  limbs = false;
  const b = someone();
  w.shot(b, stood, 14, how);
  expect(b.down!.rag!.off).toBeUndefined();
});

test("a stun gun, a wet fish or a blow-up daffodil draws no blood", () => {
  const w = make();
  for (const id of ["stun_gun", "wet_fish", "daffodil"]) w.shot(someone(), stood, 100, { w: weapon(id)!, way: north, d: 1 });
  expect(done).toEqual([]);
});

test("an axe takes off an arm or a head; a bat doesn't", () => {
  const w = make(), a = someone(), b = someone();
  w.shot(a, stood, 60, { w: weapon("axe")!, way: north, d: 1 });
  expect(a.down!.rag!.off!.some((p, k) => p && (k === HEAD || ARMS.includes(k)))).toBe(true);
  w.shot(b, stood, 30, { w: weapon("cricket_bat")!, way: north, d: 1 });
  expect(b.down!.rag!.off).toBeUndefined();
});

test("right by a rocket there are only pieces; at its edge they're thrown; and someone dead already can be blown up again", () => {
  const w = make(), a = someone(), b = someone();
  w.blown(a, stood, { x: 1, y: 2, z: 0 }, 380);
  expect(a.down!.rag!.off![TORSO]).toBe(GONE);
  expect(count("burst")).toBe(1);
  expect((a.down!.rag!.off![HEAD] as { vx: number }).vx).toBeLessThan(0); // (away from it)
  w.blown(b, stood, { x: 9, y: 2, z: 0 }, 40);
  expect(b.down!.rag!.off).toBeUndefined();
  b.down!.rag!.settled = true;
  w.blown(b, stood, { x: 1, y: 2, z: 0 }, 380);
  expect(b.down!.rag!.off![TORSO]).toBe(GONE);
  w.blown(b, stood, { x: 1, y: 2, z: 0 }, 380);
  expect(count("burst")).toBe(2); // (not a third time)
});

test("lying still, blood spreads from under them, once; and dragged along, it's smeared", () => {
  const w = make(), a = someone(), rag = a.down!.rag!;
  w.shot(a, stood, 34, { w: weapon("pistol")!, at: { x: 0, y: 3, z: 0 }, way: north, d: 5 });
  w.step([a], undefined, 0.1);
  expect(count("pool")).toBe(0);
  rag.lying = 1;
  rag.vx = 4;
  for (let k = 0; k < 10; k++) (rag.x += 0.4), w.step([a], undefined, 0.1);
  expect(count("smear")).toBeGreaterThan(3);
  rag.vx = 0;
  rag.settled = true;
  for (let k = 0; k < 5; k++) w.step([a], undefined, 0.1);
  const pools = done.filter((d) => d.what === "pool");
  expect(pools).toHaveLength(1);
  expect(pools[0].at.x).toBeCloseTo(4);
  expect(pools[0].key).toBe(rag);
});

test("run down fast they come apart, and a car over one lying there tracks blood up the road for a way", () => {
  const w = make(), a = someone(), b = someone(), car = { x: 0, y: 2, z: 0, heading: 0, speed: 40 };
  w.runDown(a, car, 100);
  expect(a.down!.rag!.off![TORSO]).toBe(GONE);
  w.runDown(b, { ...car, speed: 9 }, 27);
  expect(b.down!.rag!.off).toBeUndefined();
  done = [];
  Object.assign(b.down!.rag!, { settled: true, lying: 1 });
  for (let k = 0; k < 200; k++) w.step([b], { ...car, z: 3 - k * 0.3, speed: 9 }, 1 / 30);
  const tracks = done.filter((d) => d.what === "smear");
  expect(tracks.length).toBeGreaterThan(10);
  expect(Math.min(...tracks.map((d) => d.at.z))).toBeGreaterThan(-20); // (and then they're clean)
  expect(count("hit")).toBeLessThan(4);
});
