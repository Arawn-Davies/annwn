import { expect, test } from "vitest";
import { SUBSTANCES, effects, newHabit, step, take } from "./substances";

test("the substances go by their real names", () => {
  expect(SUBSTANCES.map((s) => s.name)).toEqual([
    "Cannabis",
    "Cocaine",
    "Speed",
    "MDMA",
    "Ketamine",
    "Heroin",
    "LSD",
    "Magic mushrooms",
  ]);
});

test("sober, nothing is changed", () => {
  const e = effects(newHabit());
  expect(e).toMatchObject({ pace: 1, resist: 1, regen: 1, spread: 1, wobble: 0 });
  expect(e.filter).toBe("none");
});

test("you can only take what you have", () => {
  const h = newHabit();
  expect(take(h, "cocaine")).toBe(false);
  h.stash.cocaine = 1;
  expect(take(h, "cocaine")).toBe(true);
  expect(h.stash.cocaine).toBe(0);
});

test("stimulants make you quicker and twitchier, then let you down", () => {
  const h = newHabit();
  h.stash.cocaine = 1;
  take(h, "cocaine");
  const high = effects(h);
  expect(high.pace).toBeGreaterThan(1.3);
  expect(high.spread).toBeGreaterThan(1);
  expect(high.filter).toMatch(/saturate/);
  step(h, 31); // cocaine wears off after 30 s
  expect(effects(h).pace).toBeLessThan(1); // the come-down
  step(h, 21);
  expect(effects(h).pace).toBe(1);
});

test("speed lasts longer than cocaine", () => {
  const s = SUBSTANCES.find((x) => x.id === "speed")!;
  const c = SUBSTANCES.find((x) => x.id === "cocaine")!;
  expect(s.lasts).toBeGreaterThan(c.lasts);
});

test("heroin numbs pain and slows you, and leaves you sick after", () => {
  const h = newHabit();
  h.stash.heroin = 1;
  take(h, "heroin");
  const e = effects(h);
  expect(e.resist).toBeLessThan(0.6);
  expect(e.regen).toBeGreaterThan(2);
  expect(e.pace).toBeLessThan(1);
  expect(e.filter).toMatch(/blur/);
  step(h, 46);
  expect(effects(h).resist).toBeGreaterThan(1); // withdrawal: everything hurts more
});

test("ketamine leaves you slow, numb and swaying", () => {
  const h = newHabit();
  h.stash.ketamine = 1;
  take(h, "ketamine");
  const e = effects(h);
  expect(e.pace).toBeLessThan(0.7);
  expect(e.resist).toBeLessThan(1);
  expect(e.wobble).toBeGreaterThan(0.4);
});

test("cannabis slows you a little and colours the world a little", () => {
  const h = newHabit();
  h.stash.cannabis = 1;
  take(h, "cannabis");
  const e = effects(h);
  expect(e.pace).toBeLessThan(1);
  expect(e.pace).toBeGreaterThan(0.8);
  expect(e.filter).not.toBe("none");
});

test("MDMA lifts the colours and you, and lets you down after", () => {
  const h = newHabit();
  h.stash.mdma = 1;
  take(h, "mdma");
  expect(effects(h).filter).toMatch(/saturate/);
  expect(effects(h).pace).toBeGreaterThan(1);
  step(h, 61);
  expect(effects(h).filter).toMatch(/saturate\(0/);
});

test.each(["lsd", "mushrooms"] as const)("%s turns the colours and sways the view, nothing else", (id) => {
  const h = newHabit();
  h.stash[id] = 1;
  take(h, id);
  step(h, 1);
  const a = effects(h);
  expect(a.filter).toMatch(/hue-rotate/);
  expect(a.wobble).toBeGreaterThan(0.5);
  expect([a.pace, a.resist, a.regen]).toEqual([1, 1, 1]);
  step(h, 2);
  expect(effects(h).filter).not.toBe(a.filter);
});

test("taking more while it lasts adds time and costs health", () => {
  const h = newHabit();
  h.stash.speed = 3;
  take(h, "speed");
  expect(h.harm).toBe(0);
  take(h, "speed");
  expect(h.harm).toBe(15);
  expect(h.active.find((a) => a.id === "speed")!.left).toBeGreaterThan(90);
});

test("mixing two adds both effects and costs health", () => {
  const h = newHabit();
  h.stash.cocaine = 1;
  h.stash.heroin = 1;
  take(h, "cocaine");
  take(h, "heroin");
  const e = effects(h);
  expect(e.filter).toMatch(/saturate/);
  expect(e.filter).toMatch(/blur/);
  expect(h.harm).toBeGreaterThan(0);
});

// --- sanity: a dose lifts it, coming down and craving more run it down, and clean it comes back ---
import { SUBSTANCE_IDS, blackOut, sanityLift } from "./substances";

test("you start with full sanity", () => expect(newHabit().sanity).toBe(100));

const dose = (h: ReturnType<typeof newHabit>, id: Parameters<typeof take>[1]) => ((h.stash[id] = 1), take(h, id));
const pass = (h: ReturnType<typeof newHabit>, seconds: number) => { for (let k = 0; k < seconds; k++) step(h, 1); };

test("never having taken anything, you never lose any, however long you play", () => {
  const h = newHabit();
  pass(h, 4 * 3600);
  expect(h).toMatchObject({ sanity: 100, breakdown: false });
});

test("once what you took wears off it runs down, and the stronger it was the further", () => {
  const after = (id: Parameters<typeof take>[1]) => {
    const h = newHabit();
    let least = 100;
    dose(h, id);
    pass(h, 29);
    expect(h.sanity).toBe(100); // (still working)
    for (let k = 0; k < 900; k++) step(h, 1), (least = Math.min(least, h.sanity));
    return least;
  };
  expect(after("cannabis")).toBeLessThan(90);
  expect(after("cocaine")).toBeLessThan(after("cannabis") - 10);
  expect(after("heroin")).toBeLessThan(after("cocaine") - 10);
  expect(after("heroin")).toBeGreaterThan(20); // (one of anything doesn't black you out)
});

test("every one of them takes more than it gave", () => {
  for (const id of SUBSTANCE_IDS) {
    const h = newHabit();
    h.sanity = 60;
    dose(h, id);
    let least = 100;
    for (let k = 0; k < 900; k++) step(h, 1), (least = Math.min(least, h.sanity));
    expect(least, id).toBeLessThan(60);
  }
});

test("clean again for a while, it climbs back to full", () => {
  const h = newHabit();
  dose(h, "cocaine");
  pass(h, 30 + 20 + 200);
  const low = h.sanity;
  pass(h, 60);
  expect(h.sanity).toBeGreaterThan(low);
  pass(h, 1200);
  expect(h.sanity).toBe(100);
});

test("one after another, you black out; and come round clean, not to black out again", () => {
  const h = newHabit();
  for (let k = 0; k < 4; k++) dose(h, "heroin"), pass(h, 46);
  pass(h, 900);
  expect(h.breakdown).toBe(true);
  blackOut(h);
  expect(h).toMatchObject({ breakdown: false, sanity: 40, active: [] });
  pass(h, 60);
  expect(h.sanity).toBeGreaterThan(40);
});

test("frightened out of your wits by something else, you still black out", () => {
  const h = newHabit();
  h.sanity = 0; // (an earthquake)
  step(h, 1 / 60);
  expect(h.sanity).toBe(0);
});

test("taking something lifts it, the stronger the more, up to full", () => {
  expect(sanityLift("lsd")).toBeGreaterThan(sanityLift("cannabis"));
  const h = newHabit();
  h.sanity = 50;
  h.stash.cocaine = 1;
  take(h, "cocaine");
  expect(h.sanity).toBe(50 + sanityLift("cocaine"));
  h.sanity = 95;
  h.stash.lsd = 1;
  take(h, "lsd");
  expect(h.sanity).toBe(100);
});

test("it does not run down while something is working, whatever you took before", () => {
  const h = newHabit();
  dose(h, "cannabis");
  pass(h, 100); // (craving more)
  dose(h, "lsd");
  const lifted = h.sanity;
  pass(h, 60);
  expect(h.sanity).toBe(lifted);
});

test("the come-down knocks a little off and keeps it slipping", () => {
  const h = newHabit();
  h.sanity = 80;
  h.stash.speed = 1;
  take(h, "speed");
  const high = h.sanity;
  step(h, 61); // speed wears off after 60 s
  expect(h.sanity).toBeLessThan(high);
  expect(h.sanity).toBeGreaterThan(high - 10); // only slightly
  const start = h.sanity;
  step(h, 10);
  expect(h.sanity).toBeLessThan(start);
});

test("low sanity sways and greys the view and spoils your aim", () => {
  const h = newHabit();
  h.sanity = 10;
  const e = effects(h);
  expect(e.wobble).toBeGreaterThan(0.3);
  expect(e.filter).toMatch(/grayscale/);
  expect(e.spread).toBeGreaterThan(1);
  h.sanity = 80;
  expect(effects(h).filter).toBe("none");
});

test("at no sanity you break down", () => {
  const h = newHabit();
  dose(h, "cannabis");
  h.sanity = 0.5;
  pass(h, 90);
  expect(h.sanity).toBe(0);
  expect(h.breakdown).toBe(true);
});

import { findSubstance } from "./substances";

test("a substance found by its id, its name, a start of either, or what people call it", () => {
  expect(findSubstance("cocaine")).toBe("cocaine");
  expect(findSubstance("Magic mushrooms")).toBe("mushrooms");
  expect(findSubstance("mush")).toBe("mushrooms");
  expect(findSubstance("LSD")).toBe("lsd");
  expect(findSubstance("weed")).toBe("cannabis");
  expect(findSubstance("coke")).toBe("cocaine");
  expect(findSubstance("acid")).toBe("lsd");
  expect(findSubstance("shrooms")).toBe("mushrooms");
  expect(findSubstance("ket")).toBe("ketamine");
  expect(findSubstance("pistol")).toBeUndefined();
  expect(findSubstance("")).toBeUndefined();
});

test("too much and you overdose: warned first, then down", async () => {
  const { newHabit, take, loadOf, OD_LIMIT } = await import("./substances");
  const h = newHabit();
  h.stash.heroin = 5;
  take(h, "heroin"); // 1.5
  expect(h.warning).toBeUndefined();
  take(h, "heroin"); // 3: the warning
  expect(h.warning).toMatch(/overdose/);
  expect(h.harm).toBeLessThan(100);
  h.warning = undefined;
  take(h, "heroin"); // 4.5: over
  expect(h.harm).toBeGreaterThanOrEqual(1000);
  expect(h.active).toEqual([]); // you come round clean
  expect(loadOf(h)).toBeLessThan(OD_LIMIT);
});

test("a joint or two is nowhere near an overdose", async () => {
  const { newHabit, take } = await import("./substances");
  const h = newHabit();
  h.stash.cannabis = 3;
  take(h, "cannabis");
  take(h, "cannabis");
  expect(h.warning).toBeUndefined();
  expect(h.harm).toBeLessThan(100);
});

test("flying, you never lose your grip: your sanity holds as it is, whatever you took before", () => {
  const h = newHabit();
  h.stash.cocaine = 1;
  h.sanity = 12;
  take(h, "cocaine");
  for (let k = 0; k < 3600; k++) step(h, 1, true);
  expect(h.sanity).toBe(12 + sanityLift("cocaine"));
  expect(h.breakdown).toBe(false);
  h.sanity = 0; // (an earthquake, the console)
  step(h, 1 / 60, true);
  expect(h).toMatchObject({ sanity: 1, breakdown: false });
  for (let k = 0; k < 60; k++) step(h, 1); // down again, it runs out as ever
  expect(h.breakdown).toBe(true);
});
