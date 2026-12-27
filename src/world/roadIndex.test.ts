import { expect, test } from "vitest";
import { buildRoadIndex, onRoad } from "./roadIndex";

const road = (kind: string, width: number, points: number[]) => ({ id: "1:0", kind, width, points });
const street = road("residential", 5, [0, 0, 100, 0]);

test("a point on the carriageway is on the road", () => {
  const idx = buildRoadIndex([street], 256);
  expect(onRoad(50, 0, idx)).toBe(true);
  expect(onRoad(50, 2.4, idx)).toBe(true);
  expect(onRoad(50, -2.4, idx)).toBe(true);
});

test("a point beyond the kerb or past the end is not", () => {
  const idx = buildRoadIndex([street], 256);
  expect(onRoad(50, 3, idx)).toBe(false);
  expect(onRoad(-4, 0, idx)).toBe(false);
  expect(onRoad(500, 500, idx)).toBe(false);
});

test("footpaths and steps do not count as road for a car", () => {
  const idx = buildRoadIndex([road("footway", 1.5, [0, 0, 100, 0]), road("steps", 1.5, [0, 10, 100, 10])], 256);
  expect(onRoad(50, 0, idx)).toBe(false);
  expect(onRoad(50, 10, idx)).toBe(false);
});

test("tracks count", () =>
  expect(onRoad(50, 0, buildRoadIndex([road("track", 2.5, [0, 0, 100, 0])], 256))).toBe(true));

test("a road crossing a chunk edge is found from both sides", () => {
  const idx = buildRoadIndex([road("residential", 5, [200, 10, 300, 10])], 256);
  expect(onRoad(210, 10, idx)).toBe(true);
  expect(onRoad(290, 10, idx)).toBe(true);
  expect(onRoad(256, 11, idx)).toBe(true);
});

test("a diagonal road is measured across, not along the axes", () => {
  const idx = buildRoadIndex([road("residential", 4, [0, 0, 100, 100])], 256);
  expect(onRoad(50, 50, idx)).toBe(true);
  expect(onRoad(51.3, 48.7, idx)).toBe(true); // 1.84 m off the centre line
  expect(onRoad(52, 48, idx)).toBe(false); // 2.83 m off
});

// a town's square of the map: a hundred streets of short pieces, 2 to 7 m wide, all in one chunk
const town = Array.from({ length: 100 }, (_, k) => {
  const points: number[] = [];
  for (let i = 0; i <= 20; i++) points.push(10 + i * 11 + Math.sin(k * 7 + i) * 6, 8 + k * 2.4 + Math.cos(k + i * 1.7) * 9);
  return road("residential", 2 + (k % 6), points);
});

test("asking about a point goes through the few pieces of road near it, not its whole chunk's", () => {
  const idx = buildRoadIndex([...town, road("residential", 5, [0, 250, 250, 250])], 256);
  const list = [...idx.chunks.values()].flat();
  expect(list.length).toBeGreaterThan(2000);
  let looked = 0;
  for (const [key, some] of idx.chunks)
    idx.chunks.set(key, some.map((s) => new Proxy(s, { get: (t, k) => (k === "ax" && looked++, Reflect.get(t, k)) })));
  onRoad(124, 251, idx); // (the first asked in a place may find what's near it)
  looked = 0;
  for (let k = 0; k < 100; k++) onRoad(120 + k / 20, 248 + k / 20, idx);
  expect(looked / 100).toBeLessThan(200);
});

test("the pieces near a point give the answer the whole chunk would", () => {
  const idx = buildRoadIndex(town, 256);
  const all = [...idx.chunks.values()].flat();
  const slow = (x: number, z: number) =>
    all.some((s) => {
      const ex = s.bx - s.ax, ez = s.bz - s.az;
      const t = Math.min(1, Math.max(0, ((x - s.ax) * ex + (z - s.az) * ez) / (ex * ex + ez * ez)));
      return Math.hypot(x - s.ax - ex * t, z - s.az - ez * t) <= s.half;
    });
  let on = 0, wrong = 0;
  for (let k = 0; k < 6000; k++) {
    const x = ((k * 0.7548776662) % 1) * 300 - 20, z = ((k * 0.5698402910) % 1) * 300 - 20;
    const is = onRoad(x, z, idx);
    if (is) on++;
    if (is !== slow(x, z)) wrong++;
  }
  expect(on).toBeGreaterThan(500);
  expect(on).toBeLessThan(5500);
  expect(wrong).toBe(0);
});
