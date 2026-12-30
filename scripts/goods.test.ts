import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { GOOD_NAMES, PLAIN, PLAIN_CELL } from "../src/world/goods";
import { ART } from "./goods";

test("every good on the shelves has a print of its own, a cell to be in, and the picture's been drawn", () => {
  expect(GOOD_NAMES.length).toBeLessThanOrEqual(PLAIN_CELL);
  expect(Object.keys(ART).sort()).toEqual([...GOOD_NAMES].sort());
  expect(Object.keys(PLAIN).length).toBeLessThanOrEqual(64);
  expect([...readFileSync("public/goods.jpg").subarray(0, 2)]).toEqual([0xff, 0xd8]);
});
