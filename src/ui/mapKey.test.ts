import { expect, test } from "vitest";
import { shopList } from "../world/shopList";
import { LISTED } from "../world/usage";
import { LOOKED_FOR, createMapKey, keyRows } from "./mapKey";
import { mapMarkers } from "./mapMarkers";

const SHOPS = [
  { x: 1000, z: 0, trade: "bank" as const, name: "Far Bank" },
  { x: 100, z: 0, trade: "bank" as const, name: "Near Bank" },
  { x: 50, z: 0, trade: "jeweller" as const, name: "Glint" },
];
const make = (was: string | null = null) => {
  const saved = { text: was };
  return { saved, key: createMapKey([], () => saved.text, (s) => (saved.text = s), () => SHOPS) };
};
const row = (key: ReturnType<typeof make>["key"], id: string) => key.rows().findIndex((r) => r.id === id);
const marks = mapMarkers({ police: [{ x: 1, z: 1 }], shops: [{ x: 2, z: 2, colour: "#fff", kind: "bank" }], busStops: [{ x: 3, z: 3 }], car: { x: 4, z: 4 }, radar: [{ x: 5, z: 5, colour: "#f00", size: 50, shape: "search" }] });

test("one kind and nothing else, all over the map and drawn however far it's zoomed out; pressed again, everything", () => {
  const { key } = make();
  expect(key.shown(marks)).toHaveLength(5);
  key.command("toggle");
  key.command("only", row(key, "bank"));
  expect(key.shops().map((s) => s.label)).toEqual(["Far Bank", "Near Bank"]);
  for (const s of key.shops()) expect(s.size).toBe(LOOKED_FOR); // (large, and drawn over the places' names)
  expect(key.shown(marks).map((m) => m.kind)).toEqual([undefined, "bank"]); // (the police's search always shows)
  key.command("only", row(key, "jeweller"));
  expect(key.shops().map((s) => s.label)).toEqual(["Glint"]);
  key.command("only", row(key, "jeweller"));
  expect(key.shown(marks)).toHaveLength(5);
  expect(key.shops()).toHaveLength(3);
});

test("every shop at once: seen zoomed right out, but not so large that they bury the towns' names", () => {
  const { key } = make();
  key.command("toggle");
  key.command("only", row(key, "shops"));
  expect(key.shops()).toHaveLength(3);
  for (const s of key.shops()) {
    expect(s.size).toBeGreaterThanOrEqual(3.5); // (what the maps still draw zoomed right out)
    expect(s.size).toBeLessThan(LOOKED_FOR);
  }
  expect(Math.max(...mapMarkers({ named: [{ at: { x: 0, z: 0 }, name: "Dewi", colour: "#000" }] }).map((m) => m.size))).toBeLessThan(LOOKED_FOR);
});

test("from one to the next, the nearest first, round to the start, and back", () => {
  const { key } = make();
  key.command("toggle");
  key.command("only", row(key, "bank"));
  const you = { x: 0, z: 0 };
  expect(key.next(1, you, [])).toEqual({ x: 100, z: 0 });
  expect(key.found()).toContain("Near Bank");
  expect(key.found()).toContain("1 / 2");
  expect(key.next(1, you, [])).toEqual({ x: 1000, z: 0 });
  expect(key.next(1, you, [])).toEqual({ x: 100, z: 0 });
  expect(key.next(-1, you, [])).toEqual({ x: 1000, z: 0 });
  key.command("down"); // another kind: from its own nearest
  expect(key.found()).toBe("");
});

test("going from one to the next leaves them showing, whatever else is pressed that means nothing to the key", () => {
  const { key } = make();
  key.command("toggle");
  key.command("only", row(key, "bank"));
  key.next(1, { x: 0, z: 0 }, []);
  key.command("" as never);
  expect(key.shops().map((s) => s.label)).toEqual(["Far Bank", "Near Bank"]);
  expect(key.found()).toContain("Near Bank");
});

test("something about you, not a shop: those on the map now", () => {
  const { key } = make();
  key.command("toggle");
  key.command("only", row(key, "busStop"));
  expect(key.next(1, { x: 0, z: 0 }, marks)).toEqual({ x: 3, z: 3 });
  key.command("only", row(key, "train"));
  expect(key.next(1, { x: 0, z: 0 }, marks)).toBeUndefined();
});

test("each kind on or off by itself, kept for next time", () => {
  const { key, saved } = make();
  key.command("toggle");
  key.command("tick", row(key, "police"));
  expect(key.shown(marks).some((m) => m.kind === "police")).toBe(false);
  expect(make(saved.text).key.shown(marks).some((m) => m.kind === "police")).toBe(false);
  expect(make("{nonsense").key.shown(marks)).toHaveLength(5);
});

test("opened, moved about, put away", () => {
  const { key } = make();
  key.command("down");
  expect([key.open(), key.at()]).toEqual([true, 0]);
  key.command("up");
  expect(key.at()).toBe(key.rows().length - 1);
  key.command("toggle");
  expect([key.open(), key.at()]).toEqual([false, -1]);
});

test("every marker's of a kind the key has", () => {
  const ids = new Set(keyRows([]).map((r) => r.id));
  for (const m of marks) if (m.shape !== "search") expect(ids.has(m.kind!), JSON.stringify(m)).toBe(true);
});

test("an island with shops has them on the map's key too", () => {
  const list = shopList("avalon", []), n = (t: string) => list.filter((s) => s.trade === t).length;
  for (const t of ["bank", "petrol", "jeweller", "pub"]) expect(n(t), t).toBeGreaterThan(3);
});

test("the whole map's shops: every trade in each region on it, those joined on where they stand", () => {
  const joins = [{ region: "y-gororau", x: 0, z: 0 }, { region: "leicestershire", x: 131072, z: 8192 }];
  const alone = ["gogledd-cymru", "y-gororau", "leicestershire"].map((r) => shopList(r, []));
  for (const list of alone) for (const trade of LISTED) expect(list.filter((s) => s.trade === trade).length).toBeGreaterThan(5);
  const all = shopList("gogledd-cymru", joins);
  expect(all.length).toBeGreaterThan(15000);
  const { x, z, name } = alone[2][0];
  expect(all.some((s) => s.name === name && s.x === x + 131072 && s.z === z + 8192)).toBe(true);
});
