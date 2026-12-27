import { expect, test } from "vitest";
import { LIMBS, newRagdoll, stepRagdoll } from "./ragdoll";

const flat = () => 0;
const run = (r: ReturnType<typeof newRagdoll>, seconds: number, ground: (x: number, z: number) => number = flat, each?: () => void) => {
  for (let i = 0; i < seconds * 120; i++) {
    stepRagdoll(r, 1 / 120, ground);
    each?.();
  }
};

test("hit by a car at 30 mph, a body is thrown several metres the way the car was going, and comes down", () => {
  const r = newRagdoll(0, 0, 0, { x: 0, y: 3, z: -13 }, 7);
  let highest = 0;
  run(r, 4, flat, () => (highest = Math.max(highest, r.y)));
  expect(r.z).toBeLessThan(-4);
  expect(Math.abs(r.x)).toBeLessThan(2);
  expect(highest).toBeGreaterThan(0.3); // off the ground for a moment
  expect(r.settled).toBe(true);
});

test("it never sinks into the ground, even on a slope", () => {
  const slope = (_x: number, z: number) => z * 0.3;
  const r = newRagdoll(0, 0, 0, { x: 0, y: 2, z: 10 }, 3);
  run(r, 5, slope, () => expect(r.y).toBeGreaterThanOrEqual(slope(r.x, r.z) - 1e-6));
});

test("it ends lying flat, sprawled, not standing", () => {
  for (const seed of [1, 2, 3, 4]) {
    const r = newRagdoll(0, 0, 0, { x: 4, y: 1, z: 2 }, seed);
    run(r, 6);
    expect(Math.abs(Math.abs(r.pitch) - Math.PI / 2)).toBeLessThan(0.25);
    const angles = r.limbs.map((l) => l.angle);
    expect(new Set(angles.map((a) => a.toFixed(2))).size).toBeGreaterThan(2); // arms and legs every which way
    expect(angles.length).toBe(LIMBS);
    // flat on the ground, legs and arms with it: none left stuck up in the air
    expect(r.settled).toBe(true);
    expect(r.lying).toBe(1);
    for (const l of r.limbs) expect(Math.abs(l.angle)).toBeLessThan(0.25);
    expect(r.limbs[0].out + r.limbs[1].out).toBeGreaterThan(0.15); // (its legs apart, its arms flung out)
    expect(r.limbs[3].out + r.limbs[4].out).toBeGreaterThan(0.6);
  }
});

test("a punch knocks someone back a step or two, not across the street", () => {
  const r = newRagdoll(0, 0, 0, { x: 3, y: 0.5, z: 0 }, 5);
  run(r, 4);
  expect(r.x).toBeGreaterThan(0.3);
  expect(r.x).toBeLessThan(3);
});

test("the same hit lands the same way", () => {
  const a = newRagdoll(0, 0, 0, { x: 2, y: 2, z: -8 }, 9);
  const b = newRagdoll(0, 0, 0, { x: 2, y: 2, z: -8 }, 9);
  run(a, 3);
  run(b, 3);
  expect(a.x).toBeCloseTo(b.x);
  expect(a.pitch).toBeCloseTo(b.pitch);
});

test("on a slope a body comes to lie along it, not level with one end in the hill", () => {
  for (const [sx, sz] of [[0.25, 0], [0, 0.25], [-0.15, 0.2]]) for (const seed of [1, 2, 3, 4]) {
    const slope = (x: number, z: number) => x * sx + z * sz;
    const r = newRagdoll(0, 0, 0, { x: 2, y: 1.3, z: 0.7 }, seed);
    for (let k = 0; k < 400; k++) stepRagdoll(r, 1 / 60, slope);
    expect(r.settled).toBe(true);
    // which way the head is from the middle of the body, as it's drawn: tipped by `pitch`, turned by `heading`
    const up = Math.cos(r.pitch), out = Math.sin(r.pitch), over = (end: number) => r.y + end * up - slope(r.x + Math.sin(r.heading) * out * end, r.z + Math.cos(r.heading) * out * end);
    expect(over(0.8), `head ${sx} ${sz} ${seed}`).toBeGreaterThan(0.05);
    expect(over(-0.8), `feet ${sx} ${sz} ${seed}`).toBeGreaterThan(0.05);
    expect(Math.abs(over(0.8) - over(-0.8))).toBeLessThan(0.1);
  }
});
