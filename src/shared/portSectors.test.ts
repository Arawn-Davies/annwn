import { expect, test } from "vitest";
import { mergeSectors } from "./port";

const sq = (x: number) => [x, 0, x + 5, 0, x + 5, 5, x, 5];

test("the held sectors merged: each kind of solid together (buildings, fences, the rest), decks joined, a road once", () => {
  const road = { id: "1:0", kind: "residential", width: 4, points: [0, 0, 5000, 0] };
  const a = { footprints: [sq(0), sq(10), sq(20)], built: 1, fenced: 1, tops: [6], bottoms: [-Infinity], decks: { road: [0, 0, 1, 0, 5, 5, 2] }, roads: [road], buildings: [{ id: 1 }] };
  const b = { footprints: [sq(4100), sq(4110)], built: 1, fenced: 0, tops: [9], bottoms: [2.5], decks: { road: [4100, 0, 4101, 0, 6, 6, 2], level: [1, 1, 2, 2, 0, 0, 1] }, roads: [road, { ...road, id: "2:0" }], buildings: [{ id: 2 }] };
  const m = mergeSectors([a, b]);
  expect(m.solids.footprints).toEqual([sq(0), sq(4100), sq(10), sq(20), sq(4110)]);
  expect([m.solids.built, m.solids.fenced]).toEqual([2, 1]);
  expect(m.solids.tops).toEqual([6, 9]);
  expect(m.solids.bottoms).toEqual([-Infinity, 2.5]);
  expect(m.decks.road).toEqual([0, 0, 1, 0, 5, 5, 2, 4100, 0, 4101, 0, 6, 6, 2]);
  expect(m.decks.level).toEqual([1, 1, 2, 2, 0, 0, 1]);
  expect(m.roads.map((r) => r.id)).toEqual(["1:0", "2:0"]);
  expect(m.buildings).toEqual([{ id: 1 }, { id: 2 }]);
});

test("a sector indexed into the held indices a few footprints at a time, then let go: as built at once, then as before", async () => {
  const { sectorIndexer } = await import("./port");
  const { buildObstacleIndex, buildTopIndex } = await import("../world/obstacles");
  const fp = (x: number, z: number, s: number) => [x, z, x + s, z, x + s, z + s, x, z + s];
  const footprints = Array.from({ length: 23 }, (_, k) => fp((k * 37) % 300, (k * 53) % 260, k % 3 ? 6 : 0.5));
  const built = 9, fenced = 6;
  const tops = Array.from({ length: built }, (_, k) => 5 + k);
  const bottoms = Array.from({ length: built }, (_, k) => (k === 4 ? 3 : -Infinity));
  const h = { footprints, built, fenced, tops, bottoms, decks: {}, roads: [], buildings: [] };
  const held = { all: buildObstacleIndex([], 32), fences: new Set<number[]>(), tops: buildTopIndex([], [], 32), grounded: buildObstacleIndex([], 32), spans: new Map() };
  const job = sectorIndexer(h, held);
  let steps = 0;
  while (!job.step(4)) steps++;
  expect(steps).toBeGreaterThan(3);
  const norm = (m: Map<unknown, unknown[]>) => [...m].map(([k, v]) => [k, v.length]).sort();
  const f = footprints;
  expect(norm(held.all.chunks)).toEqual(norm(buildObstacleIndex(f, 32).chunks));
  expect(norm(held.all.fine)).toEqual(norm(buildObstacleIndex(f, 32).fine));
  expect([...held.fences]).toEqual(f.slice(built, built + fenced));
  expect(norm(held.tops.cells)).toEqual(norm(buildTopIndex(f.slice(0, built), tops, 32).cells));
  expect(norm(held.grounded.chunks)).toEqual(norm(buildObstacleIndex(f.slice(0, built).filter((_, k) => bottoms[k] === -Infinity), 32).chunks));
  expect(held.spans.size).toBe(built);
  // let go a few at a time too: a big square's took a tenth of a second at once
  let back = 0;
  while (!job.undoStep(4)) back++;
  expect(back).toBeGreaterThan(3);
  for (const m of [held.all.chunks, held.all.fine, held.fences, held.tops.cells, held.grounded.chunks, held.spans]) expect(m.size).toBe(0);
});

test("sector decoding can be cancelled before indexing and restarted", async () => {
  const { setSectors, addSector, dropSector, sectorWork } = await import("./port");
  setSectors(JSON.stringify({ size: 4096, list: [[0, 0]] }), 4000);
  const empty = new ArrayBuffer(4);
  addSector("0_0", empty, "{}", "[]", "{}");
  dropSector("0_0");
  expect(sectorWork(0)).toBe(false);
  addSector("0_0", empty, "{}", "[]", "{}");
  expect(sectorWork(0)).toBe(true);
  expect(sectorWork(0)).toBe(false);
  dropSector("0_0");
  expect(sectorWork(0)).toBe(true);
});

test("distant flight terrain does not rebuild traffic until streets come within reach", async () => {
  const { setSectors, sectorUpdate, addSector, dropSector, sectorWork } = await import("./port");
  setSectors(JSON.stringify({size:4096, list:[[1,0]]}), 4000);
  expect(JSON.parse(sectorUpdate(100, 0)).fetch).toEqual(["1_0"]);
  addSector("1_0", new ArrayBuffer(4), "{}", "[]", "{}");
  expect(sectorWork(0)).toBe(false);
  sectorUpdate(2800, 0);
  expect(sectorWork(0)).toBe(true);
  dropSector("1_0");
  expect(sectorWork(0)).toBe(true);
});

test("a square shared by two joined worlds waits for both parts, and lets both go", async () => {
  const { setSectors, sectorUpdate, addSector, sectorWork, groundIn } = await import("./port");
  setSectors(JSON.stringify({ size: 4096, list: [[0, 0], [0, 0, 1]] }), 1000);
  expect(JSON.parse(sectorUpdate(100, 100)).fetch).toEqual(["0_0", "0_0_1"]);
  addSector("0_0", new ArrayBuffer(4), "{}", "[]", "{}");
  expect(groundIn(100, 100)).toBe(false);
  addSector("0_0_1", new ArrayBuffer(4), "{}", "[]", "{}");
  expect(groundIn(100, 100)).toBe(true);
  expect(sectorWork(0)).toBe(true);
  expect(JSON.parse(sectorUpdate(90000, 100)).drop).toEqual(["0_0", "0_0_1"]);
});

test("on a joined map you stand on a house's roof as it slopes, moved to where its region stands", async () => {
  const { setSectors, addSector, sectorWork, createPlayer } = await import("./port");
  const { encodeSolids } = await import("../../ports/core/js/solidsFile");
  const { roofHeight, roofOf } = await import("../world/buildings");
  const at = (points: number[], dx: number) => points.map((v, i) => (i % 2 ? v : v + dx));
  const base = { id: 7, kind: "house", base: 10, top: 18 }, corners = [100, 100, 112, 100, 112, 108, 100, 108];
  setSectors(JSON.stringify({ size: 4096, list: [[2, 0]] }), 4000);
  addSector("2_0", encodeSolids([corners], 1, 0, [18], [-Infinity]), "{}", "[]", JSON.stringify({ buildings: [{ ...base, points: corners }] }), 8192, 0);
  sectorWork(0);
  const house = { ...base, points: at(corners, 8192) }, { rect } = roofOf(house);
  const [x, , z] = rect.at((rect.a0 + rect.a1) / 2, rect.b0 + 1, 0), roof = roofHeight(house, x, z);
  expect(roof).toBeLessThan(17);
  const p = createPlayer(x, z, () => roof - 0.2, { places: [], areas: [] });
  const still = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, run: false, jump: false };
  let v = p.step(still, 1 / 60);
  for (let k = 0; k < 30; k++) v = p.step(still, 1 / 60);
  expect(v.y).toBeCloseTo(roof, 2);
});

test("on a joined map you stand up on another region's Clock Tower, not down in its steps, where the map's block is smaller", async () => {
  const { setJoins, setSectors, addSector, sectorWork, createPlayer } = await import("./port");
  const { encodeSolids } = await import("../../ports/core/js/solidsFile");
  const { PACKS, region } = await import("../region/active");
  const joined = Object.values(PACKS).find((p) => p.id !== region().id && p.landmarks?.some((l) => l.model === "clockTower"))!;
  const tower = joined.landmarks!.find((l) => l.model === "clockTower")!, x = 8192 + tower.x, z = 4096 + tower.z;
  const i = Math.floor(x / 4096), j = Math.floor(z / 4096);
  setJoins(JSON.stringify([{ region: joined.id, x: 8192, z: 4096 }]));
  try {
    setSectors(JSON.stringify({ size: 4096, list: [[i, j]] }), 4000);
    addSector(`${i}_${j}`, encodeSolids([[x - 1, z - 1, x + 1, z - 1, x + 1, z + 1, x - 1, z + 1]], 1, 0, [30], [-Infinity]), "{}", "[]", '{"buildings":[]}', 0, 0);
    sectorWork(0);
    const p = createPlayer(x + 2.45, z, () => 10, { places: [], areas: [] });
    const still = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, run: false, jump: false };
    let v = p.step(still, 1 / 60);
    for (let k = 0; k < 30; k++) v = p.step(still, 1 / 60);
    expect(v.y).toBeCloseTo(10.5, 2);
  } finally {
    setJoins("[]");
  }
});


test("put down among houses, they're solid at once: their sector isn't left to a few milliseconds a frame", async () => {
  const { setSectors, sectorUpdate, addSector, sectorWork, createPlayer } = await import("./port");
  const { encodeSolids } = await import("../../ports/core/js/solidsFile");
  // (a real sector's tens of thousands of footprints, the house you run at the last of them)
  const many = Array.from({ length: 60000 }, (_, k) => [4200 + (k % 300) * 12, 1500 + Math.floor(k / 300) * 12, 4206 + (k % 300) * 12, 1500 + Math.floor(k / 300) * 12, 4206 + (k % 300) * 12, 1506 + Math.floor(k / 300) * 12, 4200 + (k % 300) * 12, 1506 + Math.floor(k / 300) * 12]);
  many.push([5000, 100, 5010, 100, 5010, 106, 5000, 106]);
  const solids = encodeSolids(many, many.length, 0, many.map(() => 8), many.map(() => -Infinity));
  setSectors(JSON.stringify({ size: 4096, list: [[1, 0]] }), 4000);
  sectorUpdate(5005, 112);
  addSector("1_0", solids, "{}", "[]", "{}");
  sectorWork(0.001);
  const p = createPlayer(5005, 112, () => 0, { places: [], areas: [] });
  let v = p.step({ moveX: 0, moveY: 0, lookX: 0, lookY: 0, run: false, jump: false }, 1 / 60);
  for (let k = 0; k < 240; k++) v = p.step({ moveX: 0, moveY: -1, lookX: 0, lookY: 0, run: true, jump: false }, 1 / 60);
  expect(v.z).toBeGreaterThan(106); // (the camera, behind you: you ran 24 m otherwise)
  expect(v.z).toBeLessThan(112);
});
