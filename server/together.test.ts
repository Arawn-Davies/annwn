import { expect, test } from "vitest";
import { together } from "./together";

const says = (id: string, more: object = {}) => JSON.stringify({ id, t: 1, s: { at: [1, 2, 3] }, v: 1, after: 0, ...more });

test("a game's told of the others, and of their looks only when it asks", () => {
  const t = together(() => 0);
  expect(JSON.parse(t.hear("Dai", says("a", { look: { hat: "Cap" } }))!)).toEqual({ you: "Dai", last: 0, others: [], said: [] });
  const heard = JSON.parse(t.hear("Gwen", says("b"))!);
  expect(heard).toEqual({ you: "Gwen", lookless: true, last: 0, others: [{ id: "Dai/a", name: "Dai", t: 1, s: { at: [1, 2, 3] }, v: 1 }], said: [] });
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

test("whoever's gone quiet is gone, and what isn't a game's isn't answered", () => {
  let now = 0;
  const t = together(() => now);
  t.hear("Dai", says("a"));
  now = 11_000;
  expect(JSON.parse(t.hear("Gwen", says("b"))!).others).toEqual([]);
  for (const bad of ["", "null", "[]", "{}", says("../x"), says("a", { t: "1" }), says("a", { s: 5 })]) expect(t.hear("Dai", bad)).toBeUndefined();
});
