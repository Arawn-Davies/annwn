import { expect, test } from "vitest";
import { choices } from "./appearance";
import { LIGHT, SHAGGY, TAILORED, customerLook, lookOf, staffLook } from "./looks";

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
  for (const id of TAILORED.filter((k) => k !== SHAGGY)) for (const [k, v] of Object.entries(lookOf(id).who)) expect(choices[k as keyof typeof choices] as readonly string[], `${id} ${k}`).toContain(v);
  expect(TAILORED.filter((id) => id < LIGHT)).toHaveLength(10);
  expect(new Set(TAILORED).size).toBe(TAILORED.length);
});
