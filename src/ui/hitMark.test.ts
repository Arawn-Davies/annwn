import { expect, test } from "vitest";
import { createHitMark } from "./hitMark";
import { sightStrokes, STROKE } from "./sights";

const marks = () => {
  const heard: string[] = [], m = createHitMark((n) => void heard.push(n));
  return { m, heard, shapes: () => m.sights().map((s) => s.shape) };
};

test("a hit on another player is marked for a moment, with a sound, and then it's gone", () => {
  const { m, heard, shapes } = marks();
  expect(shapes()).toEqual([]);
  m.landed("hit");
  expect(shapes()).toEqual(["hit"]);
  expect(heard).toEqual(["hit"]);
  m.step(0.5);
  expect(shapes()).toEqual([]);
});

test("a stream of hits keeps the mark up, and doesn't sound for every one", () => {
  const { m, heard, shapes } = marks();
  for (let k = 0; k < 60; k++) m.landed("hit"), m.step(1 / 60), expect(shapes()).toEqual(["hit"]);
  expect(heard.length).toBeGreaterThan(5);
  expect(heard.length).toBeLessThan(13);
});

test("a kill's mark is its own, stays longer and isn't covered by another hit; one nothing hurts is marked as that", () => {
  const { m, heard, shapes } = marks();
  m.landed("kill");
  m.step(0.3);
  m.landed("hit");
  expect(shapes()).toEqual(["kill"]);
  m.step(1);
  m.landed("none");
  expect(shapes()).toEqual(["none"]);
  expect(heard).toEqual(["kill", "hit", "click"]);
});

test("the marks are strokes round the crosshair: white, red for a kill, gold where it did nothing", () => {
  const colour = (shape: "hit" | "kill" | "none") => new Set([...sightStrokes([{ shape }])].filter((_, i) => i % STROKE === STROKE - 1));
  expect([...colour("hit")]).toEqual([0]);
  expect([...colour("kill")]).toEqual([2]);
  expect([...colour("none")]).toEqual([1]);
});
