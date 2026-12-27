import { expect, test } from "vitest";
import { spawnPlane } from "./airport";

test("a spawned aircraft's message is what it is and how far off", () => {
  const at: { x: number; z: number }[] = [];
  expect(spawnPlane((s) => at.push(s), 0, 0, 0, "vtol")).toMatch(/^Jump jet · \d+ m ahead$/);
  expect(spawnPlane((s) => at.push(s), 0, 0, 0, "plane")).toMatch(/^Light aircraft · \d+ m ahead$/);
  expect(spawnPlane((s) => at.push(s), 0, 0, 0, "hovercraft")).toBeUndefined();
  expect(at.length).toBe(2);
});

test("it's put where it fits: past a house that's in the way, not in it", async () => {
  const { buildObstacleIndex } = await import("../world/obstacles"), { airClear } = await import("./contact"), { newAircraft } = await import("./flight");
  type Spot = Parameters<NonNullable<Parameters<typeof spawnPlane>[5]>>[0];
  const house = [-30, -40, 30, -40, 30, -12, -30, -12], index = buildObstacleIndex([house], 64), spans = new Map([[house, { bottom: -Infinity, top: 9 }]]);
  const fits = (s: Spot) => airClear(newAircraft(s.x, 0, s.z, () => 0, s.heading, s.kind), index, spans);
  const at: { x: number; z: number; heading: number; kind?: string }[] = [];
  spawnPlane((s) => at.push(s), 0, 0, 0, "vtol");
  spawnPlane((s) => at.push(s), 0, 0, 0, "vtol", fits);
  expect(at.map((s) => fits({ ...s, kind: "jumpjet" }))).toEqual([false, true]);
  expect(at[1].z).toBeLessThan(0); // (still ahead of you)
});
