import { expect, test } from "vitest";
import { together } from "./together";

const says = (id: string, more: object = {}) => JSON.stringify({ id, t: 1, s: { at: [1, 2, 3] }, v: 1, after: 0, ...more });

test("a game's told of the others, and of their looks only when it asks", () => {
  const t = together(() => 0);
  expect(JSON.parse(t.hear("Dai", says("a", { look: { hat: "Cap" } }))!)).toEqual({ you: "Dai", me: "Dai/a", came: 1, last: 0, others: [], said: [] });
  const heard = JSON.parse(t.hear("Gwen", says("b"))!);
  expect(heard).toEqual({ you: "Gwen", me: "Gwen/b", came: 2, lookless: true, last: 0, others: [{ id: "Dai/a", name: "Dai", came: 1, t: 1, s: { at: [1, 2, 3] }, v: 1 }], said: [] });
  expect(JSON.parse(t.hear("Gwen", says("b", { want: ["Dai/a"] }))!).others[0].look).toEqual({ hat: "Cap" });
  expect(t.here()).toEqual(["Dai", "Gwen"]);
});

test("someone new isn't told what was said before; the rest are, once", () => {
  const t = together(() => 0);
  t.hear("Dai", says("a"));
  t.hear("Gwen", says("b", { say: ["one", " ", 5, "two\nlines"] }));
  expect(JSON.parse(t.hear("Dai", says("a"))!).said).toEqual([[1, "Gwen", "one"], [2, "Gwen", "two lines"]]);
  expect(JSON.parse(t.hear("Dai", says("a", { after: 2 }))!).said).toEqual([]);
  expect(JSON.parse(t.hear("Mair", says("c", { after: -1 }))!)).not.toHaveProperty("said");
  // (after the server's been started again, its count's behind the games')
  expect(JSON.parse(t.hear("Dai", says("a", { after: 900 }))!).said).toHaveLength(2);
});

test("one that says goodbye is gone straight away", () => {
  const t = together(() => 0);
  t.hear("Dai", says("a"));
  t.hear("Gwen", says("b"));
  expect(t.hear("Dai", JSON.stringify({ id: "a", bye: true }))).toBe("{}");
  expect(JSON.parse(t.hear("Gwen", says("b"))!).others).toEqual([]);
  expect(t.here()).toEqual(["Gwen"]);
});

test("they're called what they say, and no two the same", () => {
  const t = together(() => 0), as = (key: string, id: string, name: unknown) => JSON.parse(t.hear(key, says(id, { name }))!).you;
  expect(as("Dai", "a", " Big\n Dai  ")).toBe("Big Dai");
  expect(as("Gwen", "b", "big dai")).toBe("big dai 2");
  expect(as("Gwen", "c", undefined)).toBe("Gwen");
  expect(as("Gwen", "d", "")).toBe("Gwen 2");
  expect(as("Dai", "a", "x".repeat(50))).toHaveLength(20);
  expect(as("Gwen", "b", "Big Dai")).toBe("Big Dai");
  t.hear("Gwen", says("b", { name: "Big Dai", say: ["shwmae"] }));
  expect(JSON.parse(t.hear("Gwen", says("c"))!).said).toEqual([[1, "Big Dai", "shwmae"]]);
});

test("the time of day and the weather: whoever's alone has their own, then it's everyone's, till someone changes it", () => {
  let now = 0;
  const t = together(() => now), ask = (name: string, id: string, day: object) => JSON.parse(t.hear(name, says(id, { day }))!).day;
  expect(ask("Dai", "a", { time: 5000, sky: ["fog"], n: 0 })).toEqual({ time: 5000, sky: ["fog"], n: 0, first: true });
  now = 4000;
  expect(ask("Dai", "a", { time: 5000.5, sky: ["fog"], n: 0 }).time).toBe(5000.5); // (stood still in a menu: nobody's waiting)
  now = 8000;
  expect(ask("Gwen", "b", { time: 100, sky: ["rain"], n: 0 })).toEqual({ time: 5002.5, sky: ["fog"], n: 0 });
  // (the first's weather goes on being everyone's; the time goes on by itself)
  expect(ask("Dai", "a", { time: 5001, sky: ["clear"], n: 0 })).toEqual({ time: 5002.5, sky: ["clear"], n: 0, first: true });
  expect(ask("Gwen", "b", { time: 6000, sky: ["snow"], n: 0, lead: true })).toEqual({ time: 6000, sky: ["snow"], n: 1 });
  now = 10_000;
  // (it hasn't heard yet)
  expect(ask("Dai", "a", { time: 5003, sky: ["clear"], n: 0 })).toEqual({ time: 6001, sky: ["snow"], n: 1, first: true });
  expect(ask("Dai", "a", { time: "x", lead: true })).toMatchObject({ time: 6001, n: 1 });
  expect(JSON.parse(t.hear("Dai", says("a"))!).day.time).toBe(6001);
});

test("whoever's gone quiet is gone, and what isn't a game's isn't answered", () => {
  let now = 0;
  const t = together(() => now);
  t.hear("Dai", says("a"));
  now = 11_000;
  expect(JSON.parse(t.hear("Gwen", says("b"))!).others).toEqual([]);
  for (const bad of ["", "null", "[]", "{}", says("../x"), says("a", { t: "1" }), says("a", { s: 5 })]) expect(t.hear("Dai", bad)).toBeUndefined();
});

test("what's become of the world is kept for whoever comes later, the last thing said of each; and a game's told only what's new to it", () => {
  let now = 0;
  const t = together(() => now), hear = (id: string, world: object) => JSON.parse(t.hear(id, says(id, { world }))!).world;
  const first = hear("a", { id: "", n: 0 });
  expect(first).toMatchObject({ bare: true, c: [] });
  now = 1000;
  // (said to a world it's not heard of yet: not taken)
  expect(hear("a", { id: "", n: 0, tell: [["m|fire:1", [1, 2], 0]] }).c).toEqual([]);
  const tell = [["m|fire:1", [1, 2], 0.5], ["m|bike:2", [3, 4]], ["m|bike:2", [5, 6]], ["bad\n", 1], ["m|big:3", "x".repeat(500)], [4, 5], "no"];
  expect(hear("a", { id: first.id, n: 0, tell }).c.map((c: unknown[]) => c.slice(0, 2))).toEqual([["m|fire:1", [1, 2]], ["m|bike:2", [5, 6]]]);
  now = 3000;
  const late = hear("b", { id: "", n: 0 });
  expect(late).toMatchObject({ id: first.id, n: 3, c: [["m|fire:1", [1, 2], 2.5], ["m|bike:2", [5, 6], 2]] });
  expect(late.bare).toBeUndefined();
  expect(hear("b", { id: late.id, n: late.n })).toBeUndefined();
  // (what a game knew of before the server was started again: only what nobody's said since)
  expect(hear("b", { id: late.id, n: late.n, tell: [["m|bike:2", null]], old: [["m|fire:1", [9, 9], 60], ["m|tree:5", [7, 7], 60]] }).c).toEqual([["m|bike:2", null, 0], ["m|tree:5", [7, 7], 60]]);
  // with nobody there for a good while, it's as it was at first
  now += 300_000;
  expect(hear("c", { id: "", n: 0 }).id).toBe(first.id);
  now += 700_000;
  expect(hear("c", { id: first.id, n: 4 })).toMatchObject({ bare: true, c: [] });
  expect(hear("c", { id: first.id, n: 4 }).id).not.toBe(first.id);
});

test("a long-played world's told a bit at a time, and doesn't grow for ever", () => {
  const t = together(() => 0), hear = (world: object) => JSON.parse(t.hear("a", says("a", { world }))!).world, { id } = hear({ id: "", n: 0 });
  for (let k = 0; k < 7000; k += 50) hear({ id, n: k, tell: Array.from({ length: 50 }, (_, i) => [`m|tree:${k + i}`, [k + i, 0, 1]]) });
  const got = new Set<string>();
  let n = 0, most = 0, times = 0;
  for (let w = hear({ id, n }); w; w = hear({ id, n })) {
    most = Math.max(most, JSON.stringify(w).length), times++;
    for (const [key] of w.c) got.add(key);
    expect(w.n).toBeGreaterThan(n);
    n = w.n;
  }
  expect(got.size).toBe(6000);
  expect(got.has("m|tree:6999")).toBe(true);
  expect(most).toBeLessThan(60_000);
  expect(times).toBeGreaterThan(3);
});

test("what's said to one of them is told to nobody else", () => {
  const t = together(() => 0);
  for (const [who, id] of [["Dai", "a"], ["Gwen", "b"], ["Mair", "c"]]) t.hear(who, says(id));
  t.hear("Dai", says("a", { say: [{ to: "Gwen/b", text: " just\nyou " }, "all of you", { to: 5, text: "x" }, { to: "Nobody/z", text: "x" }] }));
  expect(JSON.parse(t.hear("Gwen", says("b"))!).said).toEqual([[1, "Dai", "just you", true], [2, "Dai", "all of you"]]);
  expect(JSON.parse(t.hear("Mair", says("c"))!).said).toEqual([[2, "Dai", "all of you"]]);
});
