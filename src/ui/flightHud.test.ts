import { expect, test } from "vitest";
import type { Aircraft } from "../air/flight";
import { FLIGHT_BOX, FLIGHT_MARK, KIND, flightHud } from "./flightHud";

const plane = (o: Partial<Aircraft> = {}): Aircraft => ({ kind: "light", x: 0, y: 300, z: 0, heading: 0, pitch: 0, roll: 0, speed: 50, throttle: 0.6, grounded: false, wrecked: false, climb: 0, ...o });
type Seen = Parameters<typeof flightHud>[1];
const show = (o: Partial<Aircraft> = {}, seen: Partial<Seen> = {}) => {
  const { marks, words } = flightHud(plane(o), { ground: 0, now: 0, ...seen });
  const list = [];
  for (let i = 0; i < marks.length; i += FLIGHT_MARK) list.push([...marks.subarray(i, i + FLIGHT_MARK)]);
  return { list, words };
};
/** The big number in each box: its words are drawn the largest of any on that side. */
const boxed = (s: ReturnType<typeof show>, side: (x: number) => boolean) =>
  s.words[s.list.filter((m) => m[0] === KIND.text && side(m[1])).sort((a, b) => b[3] - a[3])[0][4]];

test("the speed in knots, the height in feet and the heading are each read off their own scale", () => {
  const s = show({ speed: 100, y: 1000, heading: -Math.PI / 2 });
  expect(boxed(s, (x) => x < -55)).toBe("194");
  expect(boxed(s, (x) => x > 55)).toBe("3281");
  expect(s.words).toContain("090");
  expect(show({ heading: 0.001 }).words).toContain("000"); // (never 360)
});

test("whatever it's doing, it's all numbers, and all of it is in its own box", () => {
  for (const pitch of [-1.5, -0.4, 0, 0.7, 1.55]) for (const roll of [-3.1, -1, 0, 0.5, 2]) for (const [speed, y, climb] of [[0, 0, 0], [12, 4, -30], [250, 9000, 120], [-3, -2, 0]]) {
    const { list } = show({ kind: "fighter", pitch, roll, speed, y, climb, heading: roll * 4 }, { ground: y - 3, waypoint: { x: 500, z: -900 } });
    for (const m of list) {
      expect(m.every(Number.isFinite)).toBe(true);
      expect(Math.abs(m[1])).toBeLessThanOrEqual(FLIGHT_BOX.x);
      expect(Math.abs(m[2])).toBeLessThanOrEqual(FLIGHT_BOX.y);
      if (m[0] === KIND.line) expect(Math.max(Math.abs(m[3]) / FLIGHT_BOX.x, Math.abs(m[4]) / FLIGHT_BOX.y)).toBeLessThanOrEqual(1);
      if (m[0] === KIND.box) expect(Math.max((m[1] + m[3]) / FLIGHT_BOX.x, (m[2] + m[4]) / FLIGHT_BOX.y)).toBeLessThanOrEqual(1);
    }
  }
});

test("banked right, the horizon's right end goes up; nose up, it goes down", () => {
  const horizon = (o: Partial<Aircraft>) => show(o).list.filter((m) => m[0] === KIND.line && m[6] === 0xfffffe)[0];
  const [, x0, y0, x1, y1] = horizon({ roll: 0.4 });
  expect((y1 - y0) / (x1 - x0)).toBeLessThan(-0.3);
  const level = horizon({}), up = horizon({ pitch: 0.2 });
  expect(level[2]).toBeCloseTo(0);
  expect(up[2]).toBeGreaterThan(5);
});

test("it warns of a stall, of the ground coming up, of the wheels being up to land, and of an engine gone", () => {
  const says = (o: Partial<Aircraft>, seen?: Partial<Seen>) => show(o, seen).words;
  expect(says({})).not.toEqual(expect.arrayContaining([expect.stringMatching(/STALL|PULL UP|GEAR IS UP|ENGINE|SNAGGED/)]));
  expect(says({ stalled: true })).toContain("STALL");
  expect(says({ y: 90, climb: -30, speed: 90 })).toContain("PULL UP");
  expect(says({ y: 390, climb: -30, speed: 90 })).not.toContain("PULL UP");
  expect(says({ y: 390, climb: -30, speed: 90 }, { ground: 300 })).toContain("PULL UP"); // (a hill's as hard as the sea)
  expect(says({ kind: "fighter", y: 40, climb: -3, speed: 80, gearUp: true })).toContain("GEAR IS UP");
  expect(says({ kind: "light", y: 40, climb: -3, speed: 40 })).not.toContain("GEAR IS UP");
  expect(says({ kind: "fighter", failed: 1 }).join()).toMatch(/ENGINE/);
  expect(says({ caught: true })).toContain("SNAGGED");
  expect(says({ y: 1, climb: 0, speed: 0, grounded: true, stalled: true })).not.toContain("STALL");
});

test("which way a jump jet's nozzles are, and what turns them, is said; no other aircraft says it", () => {
  expect(show({ kind: "jumpjet", vtol: "jet" }).words).toContain("JET");
  expect(show({ kind: "jumpjet" }).words).toContain("HOVER");
  expect(show({ kind: "light" }).words).not.toContain("HOVER");
  expect(show({ kind: "light" }).words).toContain("FIXED GEAR");
});

test("the way to your waypoint is on the heading, held at its end when it's behind you", () => {
  const PINK = 0xff7ad9, at = (waypoint?: { x: number; z: number }) => show({}, { waypoint }).list.filter((m) => m[6] === PINK).map((m) => m[1]);
  expect(at()).toEqual([]);
  expect(Math.abs(at({ x: 0, z: -900 })[0])).toBeLessThan(6);
  expect(at({ x: 900, z: -900 })[0]).toBeGreaterThan(30);
  expect(at({ x: -900, z: 900 })[0]).toBeLessThan(-80);
});

test("the mark for where it's really going is on the nose when that's where it's going, however steep", () => {
  const GREEN = 0x7fe3a6;
  // (its circle: the eight short strokes of its colour about one place)
  const mark = (pitch: number, climb: number) => {
    const ring = show({ pitch, speed: 100, climb }).list.filter((m) => m[0] === KIND.line && m[6] === GREEN && Math.abs(m[1]) < 6).slice(0, 8);
    return ring.reduce((n, m) => n + m[2], 0) / 8;
  };
  for (const pitch of [-1.2, 0, 0.6, 1.3]) expect(Math.abs(mark(pitch, 100 * Math.sin(pitch)))).toBeLessThan(1);
  expect(mark(0.2, 0)).toBeGreaterThan(10); // (nose up, getting no higher: it's below the nose)
});
