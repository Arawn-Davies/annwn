import { expect, test } from "vitest";
import type { Building } from "./buildings";
import { trading } from "./businesses";
import { useOf } from "./usage";

const b = (id: number, extra: Partial<Building> = {}): Building => ({ id, kind: "yes", base: 0, top: 4, points: [0, 0, 8, 0, 8, 8, 0, 8], ...extra });
const LIST = { 5: ["car_repair", "Garej y Bont"], 6: ["bar", ""], 7: ["convenience", "Spar"] } as Record<string, [string, string]>;

test("a building with a business in it is that business, by its id; any other's left alone", () => {
  const garage = trading(b(5), [{}, LIST]);
  expect([garage.kind, garage.name, useOf(garage)]).toEqual(["car_repair", "Garej y Bont", "garage"]);
  expect(trading(b(6, { name: "Plas" }), [LIST])).toMatchObject({ kind: "pub", name: "Plas" }); // (no name of its own: the building's)
  expect(trading(b(8), [LIST])).toEqual(b(8));
});
