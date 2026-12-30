import { expect, test } from "vitest";
import { roadAt, roadOf } from "./railway";
import { type RailLine, railRoutes } from "./railRoutes";

const found = (data: unknown, wanted: RailLine[]) => railRoutes(data, wanted).map((r) => r ?? (() => { throw new Error("no way found"); })());

/** Points along z = `at(x)` from x0 to x1, every 50 m. */
const run = (x0: number, x1: number, at: (x: number) => number): number[] => {
  const out: number[] = [];
  const n = Math.round(Math.abs(x1 - x0) / 50);
  for (let k = 0; k <= n; k++) out.push(x0 + ((x1 - x0) * k) / n, at(x0 + ((x1 - x0) * k) / n));
  return out;
};
const stops = (...list: [string, number, number][]) => list.map(([name, x, z]) => ({ name, x, z }));

test("a double line: one road out and the other back, as one long passing loop, and trains keep left on it", () => {
  // two roads 4 m apart that join at each end, with a crossover between them half way, and a branch off
  const up = run(0, 6000, () => 0), down = run(1000, 5000, () => 4);
  const data = { branches: [up, [600, 0, 1000, 4], down, [5000, 4, 5400, 0], [2900, 0, 3000, 4], [3500, 0, 3800, 60, 4200, 300]] };
  const [line] = found(data, [{ name: "Main", stations: stops(["West", 1500, 2], ["Middle", 3000, 2], ["East", 4500, 2]), runOn: 1000 }]);
  const r = line;
  expect(r.stations.map((s) => s.name)).toEqual(["West", "Middle", "East"]);
  expect(r.loops).toHaveLength(1); // (not two, cut at the crossover)
  expect(r.loops[0].to - r.loops[0].from).toBeGreaterThan(3500);
  for (let i = 1; i < r.points.length; i += 2) expect(Math.abs(r.points[i])).toBeLessThan(4.5); // (never off down the branch)
  // each way on its own left: heading east (+x) left is north (-z)
  const along = r.stations[1].along - 800;
  const zOf = (dir: 1 | -1) => roadAt(r, along, roadOf(r, along, dir)).z;
  const east = r.points[r.points.length - 2] > r.points[0] ? 1 : -1;
  expect(zOf(east as 1 | -1)).toBeLessThan(1);
  expect(zOf(-east as 1 | -1)).toBeGreaterThan(3);
});

test("a single line has only the loops it has, and ends at its last platforms if it runs no further", () => {
  const data = { branches: [run(0, 4000, () => 0), [1800, 0, 1850, 4, 2150, 4, 2200, 0]] };
  const [line] = found(data, [{ name: "Heritage", stations: stops(["A", 100, 3], ["B", 2000, 3], ["C", 3900, 3]) }]);
  const r = line;
  expect(r.loops).toHaveLength(1);
  expect(r.length).toBeCloseTo(3800, 0);
  expect(r.stations[0].along).toBeCloseTo(0, 0);
});

test("trains don't turn back on themselves at a junction: a route goes round by the way a train can take", () => {
  // the only short way from A to B is a V at a junction; the long way round has no sharp turn
  const round: number[] = [];
  for (let k = 0; k <= 24; k++) round.push(1000 + 500 * Math.sin((k * Math.PI) / 24), 500 - 500 * Math.cos((k * Math.PI) / 24));
  const data = { branches: [run(0, 1000, () => 0), round, run(1000, 0, () => 1000), [1000, 0, 500, 400, 0, 1000]] };
  const [line] = found(data, [{ name: "Round", stations: stops(["A", 100, 0], ["B", 100, 1000]) }]);
  expect(line.length).toBeGreaterThan(3000);
});

test("two lines through one station have a road each, where there are roads enough", () => {
  const roads = [0, 4, 8, 12].map((z) => run(0, 5000, () => z));
  const at = stops(["West", 500, 6], ["East", 4500, 6]);
  const lines = found({ branches: roads }, [{ name: "Fast", stations: at }, { name: "Slow", stations: at }]);
  const used = lines.flatMap((l) => {
    const r = l;
    return [r.points[1], ...r.loops.map((o) => o.points[1 + 2 * Math.floor(o.points.length / 4)])];
  });
  expect(new Set(used.map(Math.round)).size).toBe(used.length);
});

test("what the line that's always been there runs on is left to it", () => {
  const data = { line: run(0, 5000, () => 0), branches: [4, 8].map((z) => run(0, 5000, () => z)) };
  const [line] = found(data, [{ name: "Other", stations: stops(["West", 500, 2], ["East", 4500, 2]) }]);
  expect([line.points[1], line.loops[0].points[1]].map(Math.round).sort()).toEqual([4, 8]);
});

test("a line whose stations no track joins is left out, not made up", () => {
  const data = { branches: [run(0, 1000, () => 0), run(3000, 4000, () => 0)] };
  expect(railRoutes(data, [{ name: "Gap", stations: stops(["A", 100, 0], ["B", 3500, 0]) }])).toEqual([undefined]);
});

test("a line runs on just as far as it's asked past its ends, both its roads", () => {
  const data = { branches: [run(0, 20000, () => 0), run(0, 20000, () => 4)] };
  const [line] = found(data, [{ name: "Main", stations: stops(["West", 8000, 2], ["East", 12000, 2]), runOn: 1500 }]);
  const r = line;
  expect(r.length).toBeCloseTo(7000, 0);
  expect(r.stations[0].along).toBeCloseTo(1500, 0);
  expect(r.loops).toHaveLength(1);
  expect(r.loops[0].length).toBeCloseTo(7000, 0);
});

test("a line that has to share another's roads takes both of them, one each way", () => {
  // two lines meeting: only one pair of roads east of 5 km
  const data = { branches: [run(0, 10000, () => 0), run(0, 10000, () => 4), [0, 300, 4000, 300, 4700, 40, 5000, 0], [0, 304, 4000, 304, 4710, 44, 5000, 4]] };
  const [, b] = found(data, [
    { name: "One", stations: stops(["West", 500, 2], ["East", 9000, 2]) },
    { name: "Two", stations: stops(["North", 500, 302], ["East", 9000, 2]) },
  ]);
  const r = b;
  expect(r.loops).toHaveLength(1);
  expect(r.loops[0].length).toBeGreaterThan(8000);
});

test("a line in place of the map's own may take its roads, and what it's run with goes with it", () => {
  const data = { line: run(0, 5000, () => 0), branches: [run(0, 5000, () => 4)] };
  const [line] = found(data, [{ name: "Local", main: true, speed: 30, every: 120, down: 30, stock: "steam", stations: stops(["West", 500, 1], ["East", 4500, 1]) }]);
  const r = line;
  expect([r.points[1], r.loops[0].points[1]].map(Math.round).sort()).toEqual([0, 4]);
  expect(r).toMatchObject({ name: "Local", speed: 30, every: 120, down: 30, stock: "steam" });
});

test("of four roads side by side, a line calls by the ones its platforms are on", () => {
  const data = { branches: [0, 4, 14, 18].map((z) => run(0, 5000, () => z)) };
  const [local, fast] = found(data, [
    { name: "Local", stations: stops(["West", 500, 16], ["Halt", 2500, 16], ["East", 4500, 16]) },
    { name: "Fast", stations: stops(["West", 500, 9], ["East", 4500, 9]) },
  ]);
  const roads = (l: ReturnType<typeof found>[number]) => ((r) => [r.points[1], ...r.loops.map((o) => o.points[1])].map(Math.round).sort((a, b) => a - b))(l);
  expect(roads(local)).toEqual([14, 18]);
  expect(roads(fast)).toEqual([0, 4]);
});

test("a track that ends on another, between its points, joins it there", () => {
  const data = { branches: [[0, 0, 5000, 0], [2000, 0.01, 2300, 40, 2600, 160, 4000, 1200]] };
  const [line] = found(data, [{ name: "Branch", stations: stops(["Main", 500, 0], ["End", 3900, 1125]) }]);
  expect(line.length).toBeGreaterThan(3500);
});

test("the map's own line, joined up back and forth past a station, is each of its roads there", () => {
  // in from the west by the road at 20, past the station, and back by the one at 0 to a dead end: only the first goes on east
  const line = [0, 20, 3000, 20, 3600, 10, 4000, 0, 3500, 0, 2000, 0];
  const data = { line, branches: [[4000, 0, 9000, 0]] };
  const [through] = found(data, [{ name: "Main", main: true, stations: stops(["West", 500, 20], ["Middle", 2500, 2], ["East", 8500, 0]) }]);
  expect(through.length).toBeCloseTo(8000, -1);
  expect(through.stations.map((s) => Math.round(s.along / 100))).toEqual([0, 20, 80]);
});

test("where there's only one track it comes back by it, not round by another line far off", () => {
  const far: number[] = [];
  for (let k = 0; k <= 40; k++) far.push(3000 + (6000 * k) / 40, 3000 * Math.sin((k * Math.PI) / 40));
  const data = { branches: [run(0, 3000, () => 0), run(3000, 9000, () => 0), far, run(9000, 12000, () => 0)] };
  const [line] = found(data, [{ name: "Single", stations: stops(["West", 500, 0], ["East", 11500, 0]) }]);
  expect(line.loops).toEqual([]);
});

test("lines that share a road run the same way on it", () => {
  // three roads; the second line's platforms are nearest the middle one, which the first line's trains come west by
  const data = { branches: [0, 4, 8].map((z) => run(0, 6000, () => z)) };
  const lines = found(data, [
    { name: "One", stations: stops(["West", 500, 2], ["East", 5500, 2]) },
    { name: "Two", stations: stops(["East", 5500, 5], ["West", 500, 5]) },
  ]);
  const way = new Map<number, number>();
  for (const r of lines) for (const dir of [1, -1] as const) {
    const at = roadAt(r, 2500, roadOf(r, 2500, dir)), east = -Math.sin(at.heading) * dir > 0 ? 1 : -1, road = Math.round(at.z);
    expect(way.get(road) ?? east).toBe(east);
    way.set(road, east);
  }
  expect(way.size).toBe(3);
});

test("trains keep left all along: never a pair of roads that change sides", () => {
  // four roads west of 5 km, two east; the ones nearest the first station are 8 and 12, and only 0 leads to 4, 8 to 0
  const data = { branches: [run(0, 5000, () => 0), run(0, 5000, () => 4), run(0, 5000, () => 8), run(5100, 12000, () => 0), run(5100, 12000, () => 4), [5000, 0, 5100, 4], [5000, 4, 5100, 4], [5000, 8, 5100, 0], [5000, 0, 5100, 0]] };
  const [r] = found(data, [{ name: "Main", stations: stops(["West", 500, 6], ["East", 11500, 2]) }]);
  for (const a of [500, 2000, 4000, 7000, 9000]) {
    const [there, back] = ([1, -1] as const).map((dir) => roadAt(r, a, roadOf(r, a, dir)));
    if (Math.abs(there.z - back.z) > 0.5) expect((there.z < back.z) === r.points[r.points.length - 2] > r.points[0]).toBe(true); // (going east, left is north)
  }
  expect(r.loops.every((l) => l.left === -1)).toBe(true);
});

test("where its trains turn back they leave by the road they came in on, and cross over to their own further on", () => {
  // two roads side by side from the end of the line, with a crossover each way 600 m out
  const data = { line: run(-3000, -2000, () => 60), branches: [run(0, 6000, () => 0), run(0, 6000, () => 4), [600, 0, 660, 4], [600, 4, 660, 0]] };
  const at = stops(["Terminus", 100, 2], ["Far", 5500, 2]);
  const [open] = found(data, [{ name: "Through", stations: at }]), [line] = found(data, [{ name: "Shuttle", stations: at, turns: [true, false], runOn: [70, 0] }]);
  const apart = (r: typeof line, a: number) => {
    const [p, q] = ([1, -1] as const).map((dir) => roadAt(r, a, roadOf(r, a, dir)));
    return Math.hypot(p.x - q.x, p.z - q.z);
  };
  expect(line.turns).toEqual([true, false]);
  expect(apart(open, open.stations[0].along + 1)).toBeGreaterThan(3);
  for (const a of [0, line.stations[0].along, line.stations[0].along + 60, line.stations[0].along + 400]) expect(apart(line, a)).toBeLessThan(0.1);
  expect(apart(line, line.stations[0].along + 2000)).toBeGreaterThan(3);
});
