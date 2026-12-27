import * as THREE from "three";
import { afterEach, expect, test } from "vitest";
import type { Building } from "./buildings";
import { clearDevastation, devastate, stepDevastation } from "./devastation";
import { buildInterior } from "./interiors";
import { doorWall, shopFronts, signsNear, tradeMarks } from "./shopFronts";
import { TRADES, calledOf, nameOf, tradeOf, useOf } from "./usage";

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

test("a shop the map says no more about is a shop, and a trade with no name is called what it is", () => {
  const plain = shop(100000);
  expect([useOf(plain), tradeOf(plain), nameOf(plain)]).toEqual(["shop", undefined, undefined]);
  const bank = shop(2, 11, { kind: "bank" });
  expect(nameOf({ ...bank, region: "gogledd-cymru" })).toBe("Banc");
  expect(nameOf({ ...bank, region: "leicestershire" })).toBe("Bank");
  expect(calledOf({ ...bank, region: "leicestershire" })).toBe("Bank");
});
test.each([["car_repair", "garage"], ["car", "showroom"], ["hairdresser", "salon"], ["pharmacy", "chemist"], ["bakery", "baker"], ["butcher", "butcher"], ["florist", "florist"], ["doityourself", "hardware"], ["bookmaker", "bookmaker"], ["bar", "pub"], ["convenience", "shop"]] as const)("OpenStreetMap's %s is a %s", (kind, use) => expect(useOf({ kind, points: sq(12) })).toBe(use));

/** One of every kind of shop. */
const each = (w: number) => ([["bank", "bank"], ["supermarket", "supermarket"], ["alcohol", "offlicence"], ["fuel", "petrol"], ["fast_food", "fastfood"], ["jewelry", "jeweller"], ["pawnbroker", "pawn"], ["pub", "pub"], ["cafe", "cafe"], ["convenience", "shop"],
  ["car_repair", "garage"], ["car", "showroom"], ["hairdresser", "salon"], ["clothes", "clothes"], ["pharmacy", "chemist"], ["bakery", "baker"], ["butcher", "butcher"], ["florist", "florist"], ["hardware", "hardware"], ["furniture", "furniture"], ["bookmaker", "bookmaker"]] as const).map(([kind, use]) => [use, shop(1, w, { kind })] as const);
test.each([...each(8), ...each(16), ...each(36)])("a %s has somebody at its till, and nothing through its walls", (_trade, b) => {
  const room = buildInterior(b);
  expect((room.userData.people as unknown[]).length).toBeGreaterThan(0);
  const w = b.points[2];
  for (const o of room.children as THREE.Mesh[]) if (/^(fitout|roomGlow)/.test(o.name)) for (let i = 0, p = o.geometry.getAttribute("position"); i < p.count; i++) expect(p.getX(i) >= 0 && p.getX(i) <= w && p.getZ(i) >= 0 && p.getZ(i) <= w && p.getY(i) >= 0 && p.getY(i) <= b.top).toBe(true);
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
  const fronts = shopFronts([b, { ...b, id: 3, kind: "house", name: undefined }, { ...b, id: 4, door: undefined }]);
  expect(fronts).toHaveLength(1);
  expect(tradeMarks(fronts)).toHaveLength(1);
  expect(signsNear(fronts, 500, 0, 50, 5, () => 0)).toHaveLength(0);
  devastate(0, 0, 1000);
  stepDevastation(5);
  expect(signsNear(fronts, 0, 0, 50, 5, () => 0)).toHaveLength(0);
});

test("a sign's no wider than its own wall, and stays on it with the door at one end", () => {
  const at = (w: number, door: number, flip = false) => {
    const b = shop(1, w, { name: "Barclays", door: [door, 0] });
    if (flip) b.points = [0, w, w, w, w, 0, 0, 0];
    const [s] = signsNear(shopFronts([b]), 0, 0, 90, 5, () => 0);
    return { ...s, from: s.x - s.width / 2, to: s.x + s.width / 2 };
  };
  for (const flip of [false, true]) {
    for (const [w, door] of [[12, 6], [12, 0.6], [12, 11.5], [5, 0.7], [3, 2.4], [2.2, 1.1]]) {
      const s = at(w, door, flip);
      expect(s.from, `${w} ${door}`).toBeGreaterThanOrEqual(0.05);
      expect(s.to, `${w} ${door}`).toBeLessThanOrEqual(w - 0.05);
      expect(s.width).toBeCloseTo(Math.min(4, w - 0.2));
    }
    expect(at(12, 6, flip).x).toBeCloseTo(6);
    expect(at(12, 0.6, flip).x).toBeCloseTo(2.1);
  }
  // a point part way along a straight wall is no corner
  expect(doorWall(shop(1, 10, { points: [0, 0, 4, 0, 10, 0, 10, 10, 0, 10], door: [2, 0] }))).toMatchObject({ left: expect.closeTo(8), right: expect.closeTo(2) });
});

test.each([[5, 14, 2.5, 0], [4, 9, 2, 0], [14, 5, 1, 0], [4.5, 14, 0, 7], [3.4, 7, 1.7, 0], [6, 14, 5, 0]])("a narrow shop, %d m by %d, has a counter with somebody behind it whatever it sells, stairs and all", (w, d, dx, dz) => {
  for (const [kind, name] of [["bank", "Banc"], ["retail", "Bargain Booze"], ["fuel", "Shell"], ["fast_food", "KFC"], ["retail", "Crown Jewellers"], ["retail", "Cash Converters"], ["shop", "Siop"], ["cafe", "Caffi"]])
    for (const top of [4, 11]) {
      const room = buildInterior(shop(3, w, { kind, name, top, points: sq(w, d), door: [dx, dz] }));
      expect(room.userData.tills, `${name} ${top}`).toBeGreaterThan(0);
    }
});
