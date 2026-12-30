import { afterEach, expect, test } from "vitest";
import * as THREE from "three";
import { type UpheavalHost, crackPiece, createUpheaval, toll } from "./upheaval";
import { RUINS_MAX, clearRuins, fallen, heapTop, isRuined, ruin, ruinCount, ruinData, stepRuins } from "./ruins";
import type { Building } from "./buildings";
import { type Spans, SOLID_CHUNK, buildTopIndex, lowerBlock, topUnder } from "./obstacles";
import { setRoof } from "./roofs";
import { quakeLength, rollDisaster } from "./disasters";

const seeded = (s = 7) => () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
const house = (id: number, x: number, z: number): Building => ({ id, base: 0, top: 8, points: [x, z, x + 10, z, x + 10, z + 7, x, z + 7] }) as Building;
const town = Array.from({ length: 100 }, (_, i) => house(i + 1, (i % 10) * 22 - 100, Math.floor(i / 10) * 22 - 100));

function run(magnitude: number, over: Partial<UpheavalHost> = {}, seconds = 90) {
  const seen = { blasts: 0, fires: 0, burnt: 0, dust: 0, harmed: [] as { cause: string; radius: number }[], lowered: [] as [number, number | undefined][], cars: 0, trees: 0, said: [] as string[], meshes: new Set<string>() };
  let cars = [{ x: 30, y: 0, z: 5 }, { x: -40, y: 0, z: 9 }];
  const u = createUpheaval({
    add: (o) => void seen.meshes.add(o.name), remove: () => {}, ground: () => 0, wet: () => false, buildings: () => town, player: () => ({ x: 0, y: 0, z: 0 }), spare: () => false,
    explode: () => seen.blasts++, burn: () => seen.fires++, fires: () => [{ x: 0.5, y: 0, z: 0, until: 99, size: 1 }], scorch: () => seen.burnt++, harm: (_, radius, __, cause) => (seen.harmed.push({ cause, radius }), 1), people: () => [{ x: 25, z: 12 }, { x: -30, z: 40 }], panic: () => void 0, cars: () => cars, wreckCar: (i) => (seen.cars++, (cars = cars.filter((_, k) => k !== i))),
    lower: (b, top) => seen.lowered.push([b.id, top]), trees: () => seen.trees++, dust: () => seen.dust++, sound: () => {}, say: (t) => seen.said.push(t), rand: seeded(), ...over,
  });
  u.start(magnitude, 20);
  for (let t = 0; t < seconds; t += 1 / 30) u.step(1 / 30);
  return { ...seen, u };
}
afterEach(() => void clearRuins());

test("a tremor breaks nothing; the stronger the quake, the more of everything", () => {
  const small = run(4.5);
  expect([small.blasts, small.fires, small.lowered.length, small.u.cracks()]).toEqual([0, 0, 0, 0]);
  let last = toll(5);
  for (const m of [6, 7, 8, 9]) {
    const now = toll(m);
    for (const k of ["cracks", "buildings", "blasts", "falls"] as const) expect(now[k]).toBeGreaterThan(last[k]);
    last = now;
  }
});

test("a big quake splits the ground, brings buildings down, sets off explosions and fires, and kills", () => {
  const q = run(9);
  expect(q.u.cracks()).toBeGreaterThan(5);
  expect(ruinCount()).toBeGreaterThan(5);
  expect(q.blasts).toBeGreaterThan(8);
  expect(q.fires).toBeGreaterThan(10);
  expect(q.cars).toBeGreaterThan(0);
  expect(q.trees).toBeGreaterThan(0);
  expect(q.burnt).toBeGreaterThan(100); // (stood in a fire the whole while)
  // (alight yourself, the fire's on you: that's burning you already, ablaze.ts)
  expect(run(4.5, { fires: () => [{ x: 0, y: 0, z: 0, until: 99, size: 1, car: true }] }).burnt).toBe(0);
  const causes = new Set(q.harmed.map((h) => h.cause));
  expect(causes).toEqual(new Set(["A building came down on you", "The ground opened under you", "Blown up in the earthquake", "Falling masonry"]));
  expect([...q.meshes].sort()).toEqual(["crack", "rubble"]);
  expect(q.dust).toBeGreaterThan(20);
  expect(q.said).toContain("AFTERSHOCK!");
  expect(q.said.some((s) => /casualt.* buildings? down/.test(s))).toBe(true);
  expect(q.u.busy()).toBe(false);
});

test("the building you're in is left standing, and so's one that's already down", () => {
  const mine = town.filter((b) => Math.abs(b.points[0]) < 60);
  run(10, { spare: (b) => mine.includes(b) });
  expect(mine.some((b) => isRuined(b))).toBe(false);
  expect(ruinCount()).toBeGreaterThan(3);
});

test("no crack runs into water", () => {
  let wetted = 0;
  const q = run(9, { wet: (x) => x > -200, burn: (at) => void (wetted += at.x > -200 ? 1 : 0), buildings: () => [] });
  expect(q.u.cracks()).toBe(0);
  expect(wetted).toBe(q.cars); // (only the cars that went up)
});

test("what's solid of a building comes down with it, and stands again if there are too many down", () => {
  const q = run(8);
  const [id, top] = q.lowered[0], b = town.find((t) => t.id === id)!;
  expect(top).toBe(heapTop(b));
  clearRuins();
  for (let i = 0; i < RUINS_MAX; i++) expect(ruin(town[i])).toBeUndefined();
  expect(ruin(town[50])).toBe(town[0]);
  expect(isRuined(town[0])).toBe(false);
  expect(ruinCount()).toBe(RUINS_MAX);
});

test("a ruin's told to the shaders as its middle, its size, its way, its foot and how far it's come down", () => {
  ruin(house(900, 20, 40));
  expect(Array.from(ruinData()!).map((v) => Math.round(v * 100) / 100)).toEqual([25, 43.5, 5, 3.5, 1, 0, 0, 0]);
  stepRuins(1);
  const part = ruinData()![7];
  expect(part).toBeGreaterThan(1);
  stepRuins(5);
  expect(ruinData()![7]).toBeCloseTo(9); // (all the way, and no further)
});

test("a piece of crack has lips standing out of the ground and dark between them", () => {
  const s = (z: number) => ({ x: 0, y: 0, z, half: 1, nx: 1, nz: 0, lift: [0.3, 0.2] as [number, number], lip: [1, 1] as [number, number], edge: [0, 0] as [number, number], back: [0, 0] as [number, number] });
  const g = crackPiece([s(0), s(2), s(4)]);
  g.computeBoundingBox();
  expect(g.boundingBox!.max.y).toBeCloseTo(0.3);
  expect(g.boundingBox!.max.x - g.boundingBox!.min.x).toBeCloseTo(4);
  const p = g.getAttribute("position"), n = g.getAttribute("normal");
  for (let i = 0; i < p.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(p, i + k));
    expect(b.sub(a).cross(c.sub(a)).dot(new THREE.Vector3().fromBufferAttribute(n, i))).toBeGreaterThan(0);
  }
});

test("the ground's open where it split, and nowhere else", () => {
  const from: { x: number; z: number }[] = [];
  const { u } = run(9, { burn: (at) => void from.push(at) });
  expect(u.version()).toBeGreaterThan(3);
  expect(from.filter((p) => u.split(p.x, p.z)).length).toBeGreaterThan(20);
  expect(u.split(500, 500)).toBe(false);
});

test("a building that's come down is stood on as a heap; its square of the map come again, it still is", () => {
  const b = house(901, 20, 40), tops = buildTopIndex([b.points], [b.top], SOLID_CHUNK), spans: Spans = new Map([[b.points, { bottom: -Infinity, top: b.top }]]);
  setRoof(b.points, b);
  expect(topUnder(25, 43, 20, tops)).toBeGreaterThan(5);
  ruin(b);
  lowerBlock(tops, spans, b, heapTop(b));
  expect(topUnder(25, 43, 20, tops)).toBe(heapTop(b));
  expect(spans.get(b.points)!.top).toBe(heapTop(b));
  // read again: a new building and a new footprint, as high as it was baked
  const again = house(901, 20, 40), tops2 = buildTopIndex([again.points], [again.top], SOLID_CHUNK), spans2: Spans = new Map([[again.points, { bottom: -Infinity, top: again.top }]]);
  setRoof(again.points, again);
  for (const f of fallen()) lowerBlock(tops2, spans2, f, heapTop(f));
  expect(topUnder(25, 43, 20, tops2)).toBe(heapTop(b));
  clearRuins();
  lowerBlock(tops2, spans2, again, undefined);
  expect(topUnder(25, 43, 20, tops2)).toBeGreaterThan(5);
});

test("a stronger quake's a longer one, and one that comes of itself has a magnitude", () => {
  expect(quakeLength(9)).toBeGreaterThan(quakeLength(6));
  const seq = [0.001, 0.5, 0.9], d = rollDisaster(() => seq.shift() ?? 0, 0)!;
  expect(d.magnitude).toBeGreaterThan(7);
  expect(d.length).toBe(quakeLength(d.magnitude!));
});
