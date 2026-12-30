import { expect, test } from "vitest";
import type { Fire } from "../world/explosions";
import { BURNS, burn, createBlaze, soaked } from "./ablaze";

test("burning takes so much a second, and no more once it's burnt out", () => {
  const a = { left: 1 };
  expect(burn(a, 0.5)).toBeCloseTo(BURNS.harm / 2);
  expect(burn(a, 2)).toBeCloseTo(BURNS.harm / 2);
  expect(burn(a, 1)).toBe(0);
  expect(BURNS.lasts * BURNS.harm).toBeLessThan(70); // (a touch of it's no death on its own)
});

test("in the water, wading or swimming; not over it", () => {
  expect([soaked(-1.2, 0), soaked(0, 0), soaked(3, 0), soaked(0, undefined)]).toEqual([true, true, false, false]);
});

test("the fire goes where they do, dies down at the end, and is gone when they're out", () => {
  const fires: Fire[] = [], blaze = createBlaze(() => fires, () => 100);
  const f = blaze({ x: 1, y: 0, z: 2 }, 6)!;
  expect(fires).toEqual([f]);
  expect(f.car).toBe(true); // (it goes about: not one that's kept for whoever joins later)
  expect(blaze({ x: 5, y: 1, z: 2 }, 5, f)).toBe(f);
  expect([fires.length, f.x, f.until]).toEqual([1, 5, 106]);
  blaze({ x: 5, y: 1, z: 2 }, 0.5, f);
  expect(f.until).toBeLessThan(103);
  fires.length = 0; // (all the fires cleared away, and they're still alight)
  blaze({ x: 5, y: 1, z: 2 }, 5, f);
  expect(fires).toEqual([f]);
  expect(blaze({ x: 5, y: 1, z: 2 }, 0, f)).toBeUndefined();
  expect(f.until).toBe(0);
});
