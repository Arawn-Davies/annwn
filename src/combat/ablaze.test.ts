import { expect, test } from "vitest";
import type { Fire } from "../world/explosions";
import { BURNS, burn, createBlaze, inFire, soaked } from "./ablaze";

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

test("a fire burns whoever stands in it: as wide as it is, on its own floor, and not one that's on somebody or a car that's going", () => {
  const fire: Fire = { x: 10, y: 5, z: 0, until: 100 }, at = (x: number, y = 5, z = 0) => inFire([fire], { x, y, z }, 50);
  expect([at(10), at(10.9), at(12.5), at(10, 9), at(10, 1)]).toEqual([true, true, false, false, false]);
  expect(inFire([{ ...fire, size: 3 }], { x: 12.3, y: 5, z: 0 }, 50)).toBe(true);
  expect(inFire([{ ...fire, car: true }], { x: 10, y: 5, z: 0 }, 50)).toBe(false);
  expect(inFire([fire], { x: 10.9, y: 5, z: 0 }, 99)).toBe(false); // (nearly out)
  expect(inFire(undefined, { x: 10, y: 5, z: 0 }, 50)).toBe(false);
});
