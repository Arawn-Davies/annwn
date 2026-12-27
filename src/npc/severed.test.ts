import { expect, test } from "vitest";
import { LIMBS, newRagdoll, stepRagdoll } from "./ragdoll";
import { ARMS, GONE, HEAD, TORSO, blowApart, sever, stepSevered } from "./severed";

const flat = () => 5;
const body = () => {
  const r = newRagdoll(10, 0, 20, { x: 2, y: 1, z: 0 }, 7);
  r.y += 5; // (stood on ground at 5, as pedestrians.ts lifts it)
  r.lifted = true;
  return r;
};

test("a limb comes off where it was, and flies the way it was hit", () => {
  const r = body();
  expect(sever(r, HEAD, { x: 4, y: 2, z: 0 })).toBe(true);
  const head = r.off![HEAD];
  if (!head || head === GONE) throw new Error("no head");
  expect(Math.hypot(head.x - 10, head.z - 20)).toBeLessThan(0.1);
  expect(head.y).toBeCloseTo(5 + 1.65, 1);
  stepSevered(r, 0.2, flat);
  expect(head.x).toBeGreaterThan(10.4);
  expect(sever(r, HEAD, { x: 4, y: 2, z: 0 })).toBe(false); // (it's off already)
});

test("it comes to rest lying on the ground, not in it or over it, and then costs nothing", () => {
  const slope = (x: number) => 5 + x * 0.2;
  for (const limb of [0, 1, ...ARMS, HEAD]) {
    const r = body();
    sever(r, limb, { x: 3, y: 3, z: 1 });
    let steps = 0;
    while (stepSevered(r, 1 / 60, slope) && steps < 1200) steps++;
    expect(steps).toBeLessThan(1200);
    const p = r.off![limb];
    if (!p || p === GONE) throw new Error("gone");
    const over = p.y - slope(p.x);
    expect(over).toBeGreaterThan(0.03);
    expect(over).toBeLessThan(0.16);
    if (limb !== HEAD) {
      // (an arm or a leg along the ground, as it slopes)
      const up = 1 - 2 * (p.turn.x ** 2 + p.turn.z ** 2), run = 2 * (p.turn.x * p.turn.y - p.turn.w * p.turn.z);
      expect(Math.abs(up - run * 0.2)).toBeLessThan(0.12);
    }
    const was = { x: p.x, y: p.y };
    expect(stepSevered(r, 1, slope)).toBe(false);
    expect({ x: p.x, y: p.y }).toEqual(was);
  }
});

test("made before the body's been put on the ground, a limb's lifted with it", () => {
  const r = newRagdoll(0, 0, 0, { x: 0, y: 1, z: 0 }, 3);
  sever(r, 0, { x: 0, y: 1, z: 0 });
  stepSevered(r, 0.01, flat);
  const p = r.off![0];
  if (!p || p === GONE) throw new Error("gone");
  expect(p.y).toBeGreaterThan(5);
});

test("blown apart: every limb thrown its own way, and nothing left of the middle", () => {
  const r = body();
  sever(r, 0, { x: 0, y: 1, z: 0 });
  blowApart(r, { x: 5, y: 4, z: 0 });
  expect(r.off![TORSO]).toBe(GONE);
  const flown = r.off!.filter((p) => p && p !== GONE);
  expect(flown).toHaveLength(LIMBS - 1);
  const ways = new Set(flown.map((p) => (p as { vx: number }).vx.toFixed(2)));
  expect(ways.size).toBe(LIMBS - 1);
  stepRagdoll(r, 0.1, flat); // (what's left goes on as it did)
  expect(Number.isFinite(r.x)).toBe(true);
});
