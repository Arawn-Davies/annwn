import { expect, test } from "vitest";
import { parseRailway } from "./railway";
import { createRailways } from "./railways";

const line = (x: number, names: string[]) =>
  parseRailway({ line: [x, 0, x, 20000], stations: names.map((name, k) => ({ name, x, z: 200 + k * 9000 })) });
/** The timetable's day gone through a minute at a time, at `at`, until a train's running; the minutes it was. */
const untilOne = (r: ReturnType<typeof createRailways>, at: { x: number; z: number }) => {
  for (let m = 6 * 60; m < 23 * 60; m++) {
    r.dispatch(1, m, at);
    if (r.trains.some((t) => !t.done)) return m;
  }
  throw new Error("no train all day");
};

test("a joined region's line runs its own trains when you're near it, and the first's run only near that", () => {
  const cars: { visible: boolean }[] = [];
  const r = createRailways((c) => cars.push(c));
  r.add(line(0, ["Harlech", "Tygwyn", "Pensarn"]), () => 5);
  r.add(line(130000, ["Syston", "Sileby", "Leicester"]), () => 60);
  expect(r.stations.map((s) => s.name)).toEqual(["Harlech", "Tygwyn", "Pensarn", "Syston", "Sileby", "Leicester"]);
  expect(r.nearest(129000, 50)!.stations[0].name).toBe("Syston");
  const leicester = { x: 130050, z: 18000 };
  untilOne(r, leicester);
  r.step(0.1, false, () => false, leicester);
  const k = r.trains.findIndex((t) => !t.done);
  expect(r.pose(k, 0).x).toBeCloseTo(130000, 0);
  expect(r.trains[k].cars[0].position.y).toBeCloseTo(60.3, 1);
  expect(["Syston", "Sileby", "Leicester"]).toContain(r.next(k)?.name);
  expect(r.trains.filter((t) => !t.done).every((_, i) => r.pose(i, 0).x > 100000)).toBe(true);
  // off to the first line: Leicester's trains are taken off, and the first's go out
  const harlech = { x: 0, z: 300 };
  const at = untilOne(r, leicester);
  r.dispatch(1, at, harlech);
  expect(r.trains[k].done).toBe(true);
  untilOne(r, harlech);
  const events = r.step(0.1, false, () => false, harlech);
  expect(events).toHaveLength(r.trains.length);
  const now = r.trains.findIndex((t) => !t.done);
  expect(r.pose(now, 0).x).toBeCloseTo(0, 0);
  // and back: they're out again
  untilOne(r, leicester);
  expect(r.trains.some((t, i) => !t.done && r.pose(i, 0).x > 100000)).toBe(true);
});
