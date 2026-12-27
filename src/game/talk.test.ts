import { expect, test } from "vitest";
import { newHabit } from "../items/substances";
import type { Actor } from "../npc/behaviour";
import type { WalkGraph } from "../npc/pedestrians";
import { type StreetTalk, stopTalk, streetAct, talkOver } from "./talk";

const officer = (): Actor => ({ from: 0, to: 0, t: 0, speed: 1.4, seed: 1, health: 100, police: true, mood: "chase", free: { x: 0, z: 0, heading: 0 } }) as Actor;
const talkWith = (cash: number) => {
  const done: string[] = [];
  const d = {
    people: [officer()], graph: {} as WalkGraph, dealers: new Set(), corners: new Map(), books: new Map(),
    wallet: { cash }, habit: newHabit(), say: () => {}, now: () => 0, mind: () => ({ drunk: 0, on: [] }),
    combat: { offend: () => done.push("offended"), letOff: () => done.push("let off"), arrest: () => done.push("arrested"), view: () => ({ wanted: 1 }) },
  } as unknown as StreetTalk;
  return { d, done };
};

test("stopped by an officer: a £1000 fine if you've got it, else the station; or you make a run for it", () => {
  const rich = talkWith(1500);
  expect(stopTalk(rich.d, 0).tree.start.choices.map((c) => c.action)).toEqual(["fine", "nicked", "run"]);
  streetAct(rich.d, 0, "fine");
  expect(rich.d.wallet.cash).toBe(500);
  expect(rich.done).toEqual(["let off"]);
  const poor = talkWith(999);
  expect(stopTalk(poor.d, 0).tree.start.choices.map((c) => c.action)).toEqual(["nicked", "run"]);
  streetAct(poor.d, 0, "fine");
  expect(poor.d.wallet.cash).toBe(999);
  streetAct(poor.d, 0, "nicked");
  streetAct(poor.d, 0, "run");
  expect(poor.done).toEqual(["arrested", "offended"]);
});

test("a talk's over once you've walked off or got in a car; an officer talks to you at the wheel too", () => {
  const { d } = talkWith(0);
  expect(talkOver(d, { who: 0 }, "walk", { x: 3, z: 0 })).toBe(false);
  expect(talkOver(d, { who: 0 }, "walk", { x: 5, z: 0 })).toBe(true);
  expect(talkOver(d, { who: 0 }, "drive", { x: 1, z: 0 })).toBe(true);
  expect(talkOver(d, { who: 0, stop: true }, "drive", { x: 1, z: 0 })).toBe(false);
  expect(talkOver(d, { who: 0, stop: true }, "walk", { x: 8, z: 0 })).toBe(true);
  expect(talkOver(d, { who: 3 }, "walk", { x: 0, z: 0 })).toBe(true); // (gone)
  // wanted for more than a fine by now, or not at all: his offer's gone
  for (const wanted of [0, 2, 5]) {
    d.combat.view = () => ({ wanted });
    expect(talkOver(d, { who: 0, stop: true }, "walk", { x: 1, z: 0 })).toBe(true);
    expect(talkOver(d, { who: 0 }, "walk", { x: 1, z: 0 })).toBe(false);
  }
});
