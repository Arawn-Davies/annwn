import { expect, test } from "vitest";
import { createStatus } from "./status";

const you = { health: 100, sanity: 100, wanted: 0, maxWanted: 5, violent: false, cash: 100, weapon: "Fists" };

test("a bar each for health and sanity, with their numbers, and one for what you're driving", () => {
  const s = createStatus().step({ ...you, health: 86.2, sanity: 40 }, 0.1);
  expect(s.bars.map((b) => [b.label, b.text, Math.round(b.share * 100)])).toEqual([["Health", "87", 86], ["Sanity", "40", 40]]);
  const driving = createStatus().step({ ...you, vehicle: 30 }, 0.1);
  expect(driving.bars.map((b) => [b.label, b.text])).toEqual([["Health", "100"], ["Sanity", "100"], ["Vehicle", "70"]]);
});

test("health is green, then amber, then red, and flashes when there's little left", () => {
  const at = (health: number) => createStatus().step({ ...you, health }, 0.1).bars[0];
  const [full, half, low] = [at(100), at(50), at(10)].map((b) => [b.colour >> 16 & 255, b.colour >> 8 & 255]);
  expect(full[1]).toBeGreaterThan(full[0]);
  expect(half[0]).toBeGreaterThan(200);
  expect(half[1]).toBeGreaterThan(120);
  expect(low[0]).toBeGreaterThan(200);
  expect(low[1]).toBeLessThan(90);
  expect(at(26).alarm).toBe(false);
  expect(at(24).alarm).toBe(true);
  expect(at(0.4).text).toBe("1"); // (not nought while you're alive)
});

test("what a blow's taken shows for a moment, then runs down to what's left; getting better, there's nothing to show", () => {
  const s = createStatus();
  s.step(you, 0.1);
  const hit = s.step({ ...you, health: 60 }, 0.1).bars[0];
  expect(hit.share).toBeCloseTo(0.6);
  expect(hit.trail).toBeGreaterThan(0.95);
  for (let k = 0; k < 30; k++) s.step({ ...you, health: 60 }, 0.1);
  expect(s.step({ ...you, health: 60 }, 0.1).bars[0].trail).toBeCloseTo(0.6);
  expect(s.step({ ...you, health: 90 }, 0.1).bars[0].trail).toBeCloseTo(0.9);
});

test("the weapon's name and its ammunition apart, and the money as it's written", () => {
  const s = (over: object) => createStatus().step({ ...you, ...over }, 0.1);
  expect([s({ weapon: "Flamethrower 119/900" }).held, s({ weapon: "Flamethrower 119/900" }).ammo]).toEqual(["Flamethrower", "119/900"]);
  expect([s({ weapon: "M16 30/90" }).held, s({ weapon: "Fists" }).ammo]).toEqual(["M16", ""]);
  expect([s({ cash: 100 }).cash, s({ cash: 95.8 }).cash]).toEqual(["£100", "£95.80"]);
  expect(s({ wanted: 3, violent: true })).toMatchObject({ wanted: 3, most: 5, violent: true });
});
