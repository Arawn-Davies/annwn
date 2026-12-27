import { expect, test } from "vitest";
import { TITLE_LAP, titleFlight } from "./titleFlight";

const MIDDLE = { x: 1000, z: -500 };
const hills = (x: number, z: number) => 120 + 90 * Math.sin(x / 170) * Math.cos(z / 140);
const laps = (fly: ReturnType<typeof titleFlight>, step = 0.5) => Array.from({ length: Math.ceil(TITLE_LAP / step) }, (_, k) => fly(k * step));

test("it's round where the game starts, near enough that what's loaded for that is what's seen, and comes back to where it began", () => {
  const fly = titleFlight(MIDDLE, hills);
  for (const v of laps(fly)) expect(Math.hypot(v.x - MIDDLE.x, v.z - MIDDLE.z)).toBeLessThan(560);
  const from = fly(0), back = fly(TITLE_LAP);
  for (const k of ["x", "y", "z", "lookX", "lookY", "lookZ"] as const) expect(back[k]).toBeCloseTo(from[k], 3);
});

test("well over the ground, the hills and the houses, all the way round", () => {
  for (const v of laps(titleFlight(MIDDLE, hills))) expect(v.y - hills(v.x, v.z)).toBeGreaterThan(35);
});

test("smooth: a steady pace, no bumps up or down, and the view turns slowly", () => {
  const step = 1 / 30, way = laps(titleFlight(MIDDLE, hills), step);
  for (let k = 1; k < way.length; k++) {
    const a = way[k - 1], b = way[k], d = Math.hypot(b.x - a.x, b.z - a.z) / step;
    expect(d).toBeGreaterThan(8);
    expect(d).toBeLessThan(24);
    expect(Math.abs(b.y - a.y) / step).toBeLessThan(9);
    const turn = (v: typeof a) => Math.atan2(v.lookX - v.x, v.lookZ - v.z);
    const t = Math.atan2(Math.sin(turn(b) - turn(a)), Math.cos(turn(b) - turn(a)));
    expect(Math.abs(t) / step).toBeLessThan(0.12); // (7 degrees a second)
  }
});

test("it looks a little down, over the place, with the horizon still in sight", () => {
  for (const v of laps(titleFlight(MIDDLE, hills))) {
    const down = Math.atan2(v.y - v.lookY, Math.hypot(v.lookX - v.x, v.lookZ - v.z));
    expect(down).toBeGreaterThan(0.02);
    expect(down).toBeLessThan(0.42);
  }
});

test("off the edge of the map, or over the sea, there's no ground to speak of: it's flown as over the shore", () => {
  for (const v of laps(titleFlight(MIDDLE, () => NaN), 5)) for (const n of Object.values(v)) expect(Number.isFinite(n)).toBe(true);
  for (const v of laps(titleFlight(MIDDLE, () => -40), 5)) expect(v.y).toBeGreaterThan(35);
});
