import { afterEach, expect, test } from "vitest";
import { cheersAt, treeFor } from "../npc/dialogue";
import { splitTerraces } from "../world/terraces";
import { stopEncounter } from "../world/busService";
import { PACKS, regionAt, setRegionAt } from "./active";

// a map of the four, a hundred metres of each side by side
const IDS = ["gogledd-cymru", "y-gororau", "leicestershire", "avalon"];
const at = (id: string) => ({ x: IDS.indexOf(id) * 100 + 50, z: 0 });
const joinedMap = () => setRegionAt((x) => IDS[Math.floor(x / 100)]);
afterEach(() => setRegionAt(undefined));

const said = (id: string) =>
  (["local", "resident", "worker", "regular"] as const).flatMap((kind) =>
    Array.from({ length: 60 }, (_, seed) => Object.values(treeFor(kind, seed, { at: at(id) })).flatMap((n) => [n.say, ...n.choices.map((c) => c.text)])).flat());

test("a place's region is the one whose ground it's on; the map's own till that's known", () => {
  expect(regionAt(250, 0).id).toBe("gogledd-cymru");
  joinedMap();
  expect(IDS.map((id) => regionAt(at(id).x, 0).id)).toEqual(IDS);
  expect(regionAt(5000, 0).id).toBe("gogledd-cymru"); // (out at sea: nobody's)
});

test("people talk like the part of the map they're in, and nobody else's", () => {
  joinedMap();
  const words = Object.fromEntries(IDS.map((id) => [id, said(id).join(" ")]));
  expect(words["gogledd-cymru"]).toMatch(/Diolch/);
  expect(words["gogledd-cymru"]).toMatch(/Iechyd da/);
  expect(words.leicestershire).toMatch(/me duck/);
  for (const id of IDS.slice(1)) expect(words[id], id).not.toMatch(/diolch|iechyd|shwmae|harlech|porthmadog/i);
  for (const id of IDS.filter((i) => i !== "leicestershire")) expect(words[id], id).not.toMatch(/me duck/);
  expect(cheersAt(at("gogledd-cymru"))).toBe("Iechyd da!");
  expect(cheersAt(at("avalon"))).toBe("Cheers!");
});

test("every region has something of its own to say in each part of a conversation", () => {
  const sets = Object.keys(PACKS["gogledd-cymru"].dialogue!).filter((k) => !["thanks", "cheers", "sport"].includes(k));
  for (const id of IDS.slice(1)) for (const k of sets) expect((PACKS[id].dialogue as Record<string, string[]>)[k]?.length, `${id} ${k}`).toBeGreaterThan(2);
});

test("whoever's at a bus stop is from round there", () => {
  joinedMap();
  for (const id of IDS) {
    const all = PACKS[id].busEncounters!.map((e) => e.say);
    for (let h = 0; h < 12; h++) {
      const s = stopEncounter({ ...at(id), name: "", waiting: [], spokeHour: -1 }, 0, h * 60, { cash: 10 }, { sanity: 50 })!;
      expect(all.some((a) => s.includes(a)), s).toBe(true);
    }
  }
  // (a stop far to the west, by a large negative x, too)
  expect(stopEncounter({ x: -40000, z: 0, name: "", waiting: [], spokeHour: -1 }, 0, 0, { cash: 10 }, { sanity: 50 })).toBeDefined();
});

test("a row is split into houses as wide as its own region's", () => {
  const row = { id: 7, kind: "terrace", base: 0, top: 6, points: [0, 0, 33, 0, 33, 7, 0, 7] } as Parameters<typeof splitTerraces>[0][number];
  const look = PACKS.leicestershire.look!;
  const was = look.terraceHouse;
  try {
    look.terraceHouse = { width: 11, depth: [5, 12] };
    expect(splitTerraces([{ ...row, region: "leicestershire" }]).length).toBe(3);
    expect(splitTerraces([row]).length).toBeGreaterThan(4);
  } finally {
    if (was) look.terraceHouse = was;
    else delete look.terraceHouse;
  }
});
