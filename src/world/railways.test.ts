import type { Mesh, MeshStandardMaterial } from "three";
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
  r.step(0.1, false, () => false, r.pose(k, 0)); // (stood on the rails where it can be seen)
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

test("on a long line, only the trains near enough to see are stood on the rails and drawn; the rest still run", () => {
  let asked = 0;
  const r = createRailways(() => {});
  r.add(parseRailway({ line: [0, 0, 0, 60000], stations: Array.from({ length: 7 }, (_, k) => ({ name: `Halt ${k}`, x: 0, z: 200 + k * 9900 })) }), () => (asked++, 5));
  const me = { x: 50, z: 30000 };
  for (let m = 6 * 60; m < 14 * 60; m += 0.5) r.dispatch(1, m, me), r.step(1, false, () => false, me);
  const out = r.trains.flatMap((t, k) => (t.done ? [] : [{ t, d: Math.hypot(r.pose(k, 0).x - me.x, r.pose(k, 0).z - me.z) }]));
  const far = out.filter((o) => o.d > 4100), near = out.filter((o) => o.d < 3900);
  expect(far.length).toBeGreaterThan(2);
  expect(far.every((o) => !o.t.cars[0].visible)).toBe(true);
  expect(near.every((o) => o.t.cars[0].visible)).toBe(true);
  // (where they are is still known, for the map and whatever's laid waste)
  for (const o of far) expect(Math.hypot(o.t.cars[0].position.x - me.x, o.t.cars[0].position.z - me.z)).toBeGreaterThan(4000);
  asked = 0;
  const before = far.map((o) => o.t.t.along);
  r.step(1, false, () => false, me);
  expect(asked).toBeLessThanOrEqual(2 * near.length + 2);
  expect(far.some((o, k) => o.t.t.along !== before[k])).toBe(true);
});

test("both cars of every train are lit when the lamps come on, one that comes into sight later too", () => {
  const r = createRailways(() => {});
  r.add(line(0, ["Harlech", "Tygwyn", "Pensarn"]), () => 5);
  untilOne(r, { x: 0, z: 9000 });
  const glow = () => r.trains[0].cars.map((c) => ((c.getObjectByName("trainWindows") as Mesh).material as MeshStandardMaterial).emissive.getHex() > 0);
  const at = () => r.pose(0, 0);
  r.step(0.1, true, () => false, at());
  expect(glow()).toEqual([true, true]);
  r.step(0.1, false, () => false, at());
  expect(glow()).toEqual([false, false]);
});

test("the trains too far off to see are run on a few times a second, no slower for it; those in sight every frame", () => {
  const make = () => {
    const r = createRailways(() => {});
    r.add(parseRailway({ line: [0, 0, 0, 60000], stations: Array.from({ length: 7 }, (_, k) => ({ name: `Halt ${k}`, x: 0, z: 200 + k * 9900 })) }), () => 5);
    for (let m = 6 * 60; m < 9 * 60; m += 0.5) r.dispatch(1, m, me), r.step(1, false, () => false, me);
    return r;
  };
  const me = { x: 50, z: 30000 };
  const often = make(), seldom = make();
  let still = 0, moved = 0;
  for (let k = 0; k < 300; k++) {
    const before = often.trains.map((t) => t.t.along);
    often.step(1 / 30, false, () => false, me);
    often.trains.forEach((t, i) => !t.done && t.t.speed > 5 && (t.t.along === before[i] ? still++ : moved++, t.near && expect(t.t.along).not.toBe(before[i])));
  }
  for (let k = 0; k < 10; k++) seldom.step(1, false, () => false, me);
  expect(still).toBeGreaterThan(moved);
  often.trains.forEach((t, i) => !t.done && expect(Math.abs(t.t.along - seldom.trains[i].t.along)).toBeLessThan(40));
});
