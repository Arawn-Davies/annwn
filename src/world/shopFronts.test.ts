import * as THREE from "three";
import { afterEach, expect, test } from "vitest";
import type { Building } from "./buildings";
import { clearDevastation, devastate, stepDevastation } from "./devastation";
import { buildInterior } from "./interiors";
import { shopFronts, signsNear, tradeMarks } from "./shopFronts";
import { TRADES, type Trade, calledOf, nameOf, tradeOf, useOf } from "./usage";

afterEach(clearDevastation);
const sq = (w: number, d = w, x = 0, z = 0) => [x, z, x + w, z, x + w, z + d, x, z + d];
const shop = (id: number, w = 11, extra: Partial<Building> = {}): Building => ({ id, kind: "retail", base: 0, top: 4, floor: 0, points: sq(w), door: [w / 2, 0], ...extra });

test.each([
  ["Barclays", "bank"], ["Lloyds Bank", "bank"], ["Leek United Building Society", "bank"], ["Bank Farm", "home"], ["The Old Bank Cafe", "cafe"], ["Barclays House", undefined],
  ["Derby Road Off Licence", "offlicence"], ["Bargain Booze", "offlicence"], ["Superior Wines & Spirits", "offlicence"], ["The Wine Bar", "pub"],
  ["Cotgrave Service Station", "petrol"], ["Morrison's Petrol Station", "petrol"], ["Shell", "petrol"], ["Shell Cottage", "home"], ["Petrolheads", undefined],
  ["McDonald's", "fastfood"], ["Star Kebab House", "fastfood"], ["Valley Fish and Chips", "fastfood"], ["Crown Jewellers", "jeweller"], ["Kareena Jewellery", "jeweller"],
  ["Cash Converters", "pawn"], ["Fast Cash", "pawn"], ["Bestway Cash & Carry", undefined], ["Co-operative Funeral Care", "shop"], ["Tesco Express", "shop"],
] as const)("%s is a %s by its name", (name, use) => {
  const got = useOf({ kind: "yes", name, points: sq(12) });
  if (use) expect(got).toBe(use);
  else expect(TRADES as readonly string[]).not.toContain(got);
});
test("a big Tesco's a supermarket", () => expect(useOf({ kind: "retail", name: "Tesco", points: sq(40) })).toBe("supermarket"));

test("the unnamed shops: a steady share of each trade, each the same whenever it's asked, with a made-up name", () => {
  const all = Array.from({ length: 3000 }, (_, i) => shop(100000 + i * 7919));
  const n = new Map<Trade | undefined, number>();
  for (const b of all) n.set(tradeOf(b), (n.get(tradeOf(b)) ?? 0) + 1);
  for (const [trade, least, most] of [["fastfood", 13, 19], ["offlicence", 10, 16], ["bank", 6, 10], ["jeweller", 6, 10], ["pawn", 6, 10], ["petrol", 2.5, 5.5], [undefined, 38, 48]] as const) {
    expect((n.get(trade) ?? 0) / 30, String(trade)).toBeGreaterThan(least);
    expect((n.get(trade) ?? 0) / 30, String(trade)).toBeLessThan(most);
  }
  const bank = all.find((b) => tradeOf(b) === "bank")!;
  expect(nameOf(bank)).toMatch(/^Banc /);
  expect(calledOf(bank)).toBe(nameOf(bank));
  expect(nameOf({ ...bank, region: "leicestershire" })).toMatch(/Bank|Building Society/);
  expect(bank.name, "the building's own is left alone").toBeUndefined();
  expect(Array.from({ length: 300 }, (_, i) => tradeOf(shop(500 + i, 30))).filter((t) => t === "supermarket").length).toBeGreaterThan(140);
});

/** One of each trade. */
const each = (w: number) => TRADES.map((trade) => {
  for (let id = 1; id < 20000; id++) if (tradeOf(shop(id, w)) === trade) return [trade, shop(id, w)] as const;
  return [trade, shop(1, w, { kind: trade === "supermarket" ? "supermarket" : "retail", name: { bank: "Barclays", petrol: "Shell", offlicence: "Bargain Booze", fastfood: "KFC", jeweller: "Crown Jewellers", pawn: "Cash Converters", supermarket: "Tesco" }[trade] })] as const;
});
test.each([...each(8), ...each(16), ...each(36)])("a %s has somebody at its till, and nothing through its walls", (_trade, b) => {
  const room = buildInterior(b);
  expect((room.userData.people as unknown[]).length).toBeGreaterThan(0);
  const p = (room.getObjectByName("fitout") as THREE.Mesh).geometry.getAttribute("position"), w = b.points[2];
  for (let i = 0; i < p.count; i++) expect(p.getX(i) >= 0 && p.getX(i) <= w && p.getZ(i) >= 0 && p.getZ(i) <= w && p.getY(i) >= 0 && p.getY(i) <= b.top).toBe(true);
});

test("a sign over its door, out of the wall whichever way round the building's drawn, gone with the building", () => {
  const b = shop(1, 12, { name: "Barclays" }), back = { ...b, id: 2, points: [0, 12, 12, 12, 12, 0, 0, 0] };
  for (const one of [b, back]) {
    const [s] = signsNear(shopFronts([one]), 0, 0, 50, 5, () => 0);
    expect(s.name).toBe("Barclays");
    expect([s.x, s.y]).toEqual([expect.closeTo(6), 2.5]);
    expect(s.z, "outside").toBeCloseTo(-0.08);
    expect(Math.cos(s.facing)).toBeCloseTo(-1);
  }
  const fronts = shopFronts([b, { ...b, id: 3, kind: "pub" }, { ...b, id: 4, door: undefined }]);
  expect(fronts).toHaveLength(1);
  expect(tradeMarks(fronts)).toHaveLength(1);
  expect(signsNear(fronts, 500, 0, 50, 5, () => 0)).toHaveLength(0);
  devastate(0, 0, 1000);
  stepDevastation(5);
  expect(signsNear(fronts, 0, 0, 50, 5, () => 0)).toHaveLength(0);
});
