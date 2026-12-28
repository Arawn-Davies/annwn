import { expect, test } from "vitest";
import { SHELF, channelBed, cutChannels } from "./channel";

const box = { x0: 0, z0: 0, x1: 20000, z1: 20000 };

test("the land goes down to the sea inside a channel, and is as it was at its edge and outside", () => {
  expect(channelBed(90, 5000, 0, box)).toBe(90);
  expect(channelBed(90, 5000, -100, box)).toBe(90);
  expect(channelBed(90, 5000, 100, box)).toBeGreaterThan(80); // (no cliff at the edge)
  for (let x = 3000; x < 17000; x += 250) expect(channelBed(90, x, SHELF * 1.4, box)).toBeCloseTo(-14, 5);
});

test("its shore wanders, and it goes down all the way", () => {
  const shore = (x: number) => { let z = 0; while (channelBed(90, x, z, box) > 0) z += 10; return z; };
  const shores = Array.from({ length: 40 }, (_, k) => shore(3000 + k * 300));
  expect(Math.max(...shores) - Math.min(...shores)).toBeGreaterThan(250);
  for (let z = 0; z < 3000; z += 50) expect(channelBed(90, 5000, z + 50, box)).toBeLessThanOrEqual(channelBed(90, 5000, z, box));
});

test("a bed deeper already is left", () => expect(channelBed(-40, 5000, 5000, box)).toBe(-40));

test("a grid of distant ground: only the part in the channel", () => {
  const h = new Float32Array(81).fill(50);
  cutChannels(h, { samples: 9, spacing: 1000, x0: -4000, z0: -4000 }, [box]);
  const at = (x: number, z: number) => h[((z + 4000) / 1000) * 9 + (x + 4000) / 1000];
  expect(at(-1000, 3000)).toBe(50);
  expect(at(3000, 0)).toBe(50);
  expect(at(3000, 3000)).toBeCloseTo(-14, 5);
});
