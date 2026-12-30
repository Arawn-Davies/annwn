import { expect, test } from "vitest";
import { newCar } from "../player/car";
import { DIAL_LABEL, DIAL_RADIUS, DIAL_STROKE, MPH_WORD, REVERSE_WORD, dialTop, speedo } from "./speedo";

const at = (mph: number, more = {}) => Object.assign(newCar(0, 0, 0), { speed: mph / 2.23694 }, more);
const numbers = (d: ReturnType<typeof speedo>) => Array.from({ length: d.labels.length / DIAL_LABEL }, (_, i) => d.labels[i * DIAL_LABEL]);
/** Which way the needle (the last stroke) points, radians clockwise from up. */
const needle = (d: ReturnType<typeof speedo>) => {
  const [x0, y0, x1, y1] = d.strokes.slice(-DIAL_STROKE);
  return Math.atan2(x1 - x0, -(y1 - y0));
};

test("the dial reads as far as what you're driving goes", () => {
  expect(dialTop({})).toBe(140);
  expect(dialTop({ tune: 3.1 })).toBeGreaterThan(dialTop({}));
  expect(dialTop({ topSpeed: 37 / 2.23694 })).toBe(60);
  expect(dialTop({ topSpeed: 4 })).toBe(20);
  for (const tune of [1, 3.1, 20, 1000]) {
    const n = numbers(speedo(at(0, { tune }))).filter((v) => v > 0);
    expect(n.length, String(tune)).toBeGreaterThan(3);
    expect(n.length, String(tune)).toBeLessThan(13);
  }
});

test("the needle goes round clockwise with the speed, straight up at half way, and stops at the end", () => {
  expect(needle(speedo(at(0)))).toBeCloseTo((-135 * Math.PI) / 180);
  expect(needle(speedo(at(70)))).toBeCloseTo(0);
  expect(needle(speedo(at(140)))).toBeCloseTo((135 * Math.PI) / 180);
  expect(needle(speedo(at(300)))).toBeCloseTo((135 * Math.PI) / 180);
});

test("the speed's written in the middle, in mph, and an R when you're going backwards", () => {
  const n = numbers(speedo(at(63.4)));
  expect(n).toContain(63);
  expect(n).toContain(MPH_WORD);
  expect(n).not.toContain(REVERSE_WORD);
  const back = numbers(speedo(at(-10)));
  expect(back).toContain(10);
  expect(back).toContain(REVERSE_WORD);
});

test("nothing's drawn off the dial, and a bicycle has no fuel on it", () => {
  const d = speedo(at(50));
  for (let i = 0; i < d.strokes.length; i += DIAL_STROKE) for (const k of [0, 2]) expect(Math.hypot(d.strokes[i + k], d.strokes[i + k + 1])).toBeLessThan(DIAL_RADIUS);
  expect(speedo(at(10, { pedal: true })).strokes.length).toBeLessThan(speedo(at(10)).strokes.length);
});

test("sliding sideways in a handbrake turn, the needle stays at how fast it's going", () => {
  expect(needle(speedo(at(0, { slip: -70 / 2.23694 })))).toBeCloseTo(0);
  expect(needle(speedo(at(42, { slip: 56 / 2.23694 })))).toBeCloseTo(0);
});
