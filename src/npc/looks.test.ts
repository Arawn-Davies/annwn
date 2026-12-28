import { expect, test } from "vitest";
import { choices } from "./appearance";
import { CROWD, SHAGGY, TAILORED, coloursOf, crowdLook, customerLook, dealerLook, lookOf, serviceLook, staffLook, streetLook } from "./looks";

test("staff are dressed for where they work, one of each, and everyone who can be met has clothes made for them", () => {
  const uses = ["pub", "fastfood", "bank", "supermarket", "garage", "chemist", "shop", "a trade nobody's thought of"];
  for (const use of uses) {
    const pair = [0, 1].map((n) => staffLook(use, n));
    for (const id of pair) expect(TAILORED).toContain(id);
    expect(new Set(pair.map((id) => lookOf(id).who.sex)).size).toBe(2);
    expect(staffLook(use, 2)).toBe(pair[0]);
  }
  expect(lookOf(staffLook("pub", 0)).apron).toBeDefined();
  expect(lookOf(staffLook("bank", 0)).who.accessory).toBe("Tie");
  for (let k = 0; k < 40; k++) expect(TAILORED).toContain(customerLook(k * 7 - 90));
});

test("every look is one that can be worn", () => {
  for (const id of TAILORED.filter((k) => k !== SHAGGY)) for (const [k, v] of Object.entries((id < CROWD ? lookOf(id) : crowdLook(id)).who)) if (k in choices) expect(choices[k as keyof typeof choices] as readonly string[], `${id} ${k}`).toContain(v);
  expect(new Set(TAILORED).size).toBe(TAILORED.length);
});

test("whoever you can meet out of doors is made for you, the street's before the rest", () => {
  const street = new Set(Array.from({ length: 40 }, (_, k) => streetLook(k * 3 - 50)));
  expect(street.size).toBe(10);
  for (const id of street) expect(TAILORED.indexOf(id)).toBeLessThan(10);
  for (const s of ["police", "swat", "army", "raf"] as const) for (const n of [0, 1]) expect(TAILORED).toContain(serviceLook(s, n));
  for (const n of [0, 1]) expect(TAILORED).toContain(dealerLook(n));
});

test("the street's people are of all colours, each the same every time", () => {
  const all = Array.from({ length: 400 }, (_, k) => coloursOf(k));
  expect(coloursOf(17)).toEqual(coloursOf(17));
  for (const [k, most] of [[0, 8], [1, 6], [2, 15], [3, 7]]) expect(new Set(all.map((c) => c[k])).size, `${k}`).toBeGreaterThanOrEqual(most);
  // (no two next to each other the same)
  for (let k = 1; k < all.length; k++) expect(all[k].join()).not.toBe(all[k - 1].join());
});
