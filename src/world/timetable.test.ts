import { expect, test } from "vitest";
import { parseRailway } from "./railway";
import { DELAY_CHANCE, REPLACE_CHANCE, alongAfter, boardFor, servicesFor, timeAt } from "./timetable";

const rail = {
  points: [0, 0, 10000, 0],
  at: [0, 10000],
  length: 10000,
  stations: [
    { name: "South", x: 0, z: 0, along: 0 },
    { name: "Middle", x: 5000, z: 0, along: 5000 },
    { name: "North", x: 10000, z: 0, along: 10000 },
  ],
  platforms: [], platformWidths: [],
  crossings: [],
  loops: [],
  sidings: [],
};

test("services leave each end of the line through the day, the same every time for a given day", () => {
  const s = servicesFor(3, rail);
  expect(s.some((x) => x.dir === 1)).toBe(true);
  expect(s.some((x) => x.dir === -1)).toBe(true);
  expect(Math.min(...s.map((x) => x.depart))).toBeGreaterThanOrEqual(6 * 60);
  expect(Math.max(...s.map((x) => x.depart))).toBeLessThanOrEqual(22 * 60);
  expect(servicesFor(3, rail)).toEqual(s);
});

test("most trains run to time: a quarter a few minutes late, one in twenty a replacement coach", () => {
  let late = 0, replaced = 0, n = 0, worst = 0;
  for (let day = 0; day < 200; day++)
    for (const s of servicesFor(day, rail)) {
      n++;
      if (s.delay > 0) late++;
      if (s.replaced) replaced++;
      worst = Math.max(worst, s.delay);
    }
  expect(DELAY_CHANCE).toBe(0.25);
  expect(REPLACE_CHANCE).toBe(0.05);
  expect(late / n).toBeGreaterThan(0.21);
  expect(late / n).toBeLessThan(0.29);
  expect(replaced / n).toBeGreaterThan(0.03);
  expect(replaced / n).toBeLessThan(0.07);
  expect(worst).toBeLessThanOrEqual(10);
});

test("a train from each end every hour, 06:00 to 22:00", () => {
  const today = servicesFor(3, rail);
  for (const dir of [1, -1] as const) {
    const times = today.filter((s) => s.dir === dir).map((s) => s.depart);
    expect(times.length).toBeGreaterThanOrEqual(16);
    for (let k = 1; k < times.length; k++) expect(times[k] - times[k - 1]).toBe(60);
  }
});

test("a service calls at each station later the further along it is", () => {
  const s = servicesFor(1, rail).find((x) => x.dir === 1)!;
  expect(timeAt(s, rail, "South")).toBe(s.depart);
  expect(timeAt(s, rail, "Middle")!).toBeGreaterThan(s.depart);
  expect(timeAt(s, rail, "North")!).toBeGreaterThan(timeAt(s, rail, "Middle")!);
});

test("a station's board shows the next departures in order, with their state", () => {
  const board = boardFor("Middle", 7 * 60, 5, rail, 4);
  expect(board.length).toBeGreaterThan(0);
  expect(board.length).toBeLessThanOrEqual(4);
  for (let i = 1; i < board.length; i++) expect(board[i].due).toBeGreaterThanOrEqual(board[i - 1].due);
  for (const row of board) {
    expect(row.due).toBeGreaterThanOrEqual(7 * 60 - 30);
    expect(["South", "North"]).toContain(row.to);
    expect(/On time|Delayed \d+ min|Rail replacement bus/.test(row.status)).toBe(true);
  }
});

test("after midnight the boards still show the evening's trains that haven't called yet", () => {
  const day = 20000;
  // yesterday's 22:00 northbound reaches Middle (5 km on) at about 00:22 tonight
  const late = servicesFor(day - 1, rail).find((s) => s.dir === 1 && s.depart === 22 * 60)!;
  expect(timeAt(late, rail, "Middle")! - 1440).toBeGreaterThan(5);
  const rows = boardFor("Middle", 5, day, rail, 20);
  expect(rows.some((row) => row.service.id === late.id)).toBe(true);
});

test("times wrap round midnight: yesterday's late trains read 23:53, and 1439.6 is 00:00", async () => {
  const { hhmm } = await import("./timetable");
  expect(hhmm(-7)).toBe("23:53");
  expect(hhmm(1439.6)).toBe("00:00");
  expect(hhmm(9 * 60 + 5)).toBe("09:05");
});

test("a line with its own times and trains: every two hours, faster, none of them coaches, and named apart", () => {
  const slow = parseRailway({ line: [0, 0, 0, 40000], stations: [{ name: "A", x: 0, z: 2000 }, { name: "B", x: 0, z: 38000 }] });
  const fast = { ...slow, name: "Main line", speed: 44, every: 120 };
  const of = servicesFor(2, fast);
  expect(of.filter((s) => s.dir === 1).map((s) => s.depart)).toEqual([360, 480, 600, 720, 840, 960, 1080, 1200, 1320]);
  for (let day = 0; day < 40; day++) expect(servicesFor(day, fast).some((s) => s.replaced)).toBe(false);
  expect(of.some((s) => servicesFor(2, slow).some((o) => o.id === s.id))).toBe(false);
  const s = of.find((x) => x.dir === 1)!;
  expect(timeAt(s, fast, "B")! - s.depart).toBeLessThan((timeAt(s, slow, "B")! - s.depart) * 0.6);
});

test("where a line's trains turn back, they leave from the last station, day and night, as many each way", () => {
  const r = { ...parseRailway({ line: [0, 0, 0, 10000], stations: [{ name: "A", x: 0, z: 70 }, { name: "B", x: 0, z: 9930 }] }), name: "Steam", every: 288, down: 134, turns: [true, true] as [boolean, boolean] };
  const of = servicesFor(1, r), up = of.filter((s) => s.dir === 1), down = of.filter((s) => s.dir === -1);
  expect([up.length, down.length]).toEqual([5, 5]);
  expect(down[0].depart - up[0].depart).toBe(134);
  expect(servicesFor(2, r).filter((s) => s.dir === 1)[0].depart + 1440 - up[4].depart).toBe(288); // (no gap at night)
  expect(timeAt(down[0], r, "B")).toBe(down[0].depart);
  expect(alongAfter(up[0], r, 0)).toBeCloseTo(70);
  expect(alongAfter(up[0], r, 1e6)).toBeCloseTo(9930);
});

test("a station's board has the trains of every line that calls there, in order", () => {
  const line = (name: string, to: string) => ({ ...parseRailway({ line: [0, 0, 0, 20000], stations: [{ name: "Here", x: 0, z: 1000 }, { name: to, x: 0, z: 19000 }] }), name, every: 120 });
  const rows = boardFor("Here", 0, 1, [line("One", "There"), { ...line("Two", "Yonder"), speed: 30 }], 40);
  expect(new Set(rows.map((r) => r.to))).toEqual(new Set(["There", "Yonder"]));
  expect(rows.map((r) => r.due)).toEqual(rows.map((r) => r.due).sort((a, b) => a - b));
});
