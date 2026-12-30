import { expect, test } from "vitest";
import { SHELF, channelBed, channelCover, channelFields, cutChannels, landOf, runsOf } from "./channel";

const EDGE = 256;
/** Land north of z = `EDGE`: so a place's z is its depth, along a straight edge. */
const coast = landOf(Array.from({ length: 30 }, (_, k) => [k - 29, -100, 500]).flat(), 256);

test("how far a place is from the nearest tile, by whichever way is shortest, in any shape of land", () => {
  const tiles = [{ tx: 0, tz: 0 }, { tx: 1, tz: 0 }, { tx: 8, tz: 0 }, { tx: 0, tz: 5 }, { tx: -3, tz: -4 }];
  expect(runsOf(tiles)).toEqual([-4, -3, -3, 0, 0, 1, 0, 8, 8, 5, 0, 0]);
  const land = landOf(runsOf(tiles), 256);
  const true_ = (x: number, z: number) => Math.min(...tiles.map((t) => Math.hypot(Math.max(0, t.tx * 256 - x, x - (t.tx + 1) * 256), Math.max(0, t.tz * 256 - z, z - (t.tz + 1) * 256))));
  for (let x = -4000; x < 6000; x += 170)
    for (let z = -4000; z < 5000; z += 190) {
      const d = land.depth(x, z), t = true_(x, z) + EDGE;
      if (d === Infinity) expect(t).toBeGreaterThan(SHELF - 40);
      else expect(Math.abs(d - t), `${x} ${z}`).toBeLessThan(128); // (read between the tiles' corners)
    }
  expect(land.depth(300, 100)).toBe(EDGE);
  expect(landOf([], 256).depth(0, 0)).toBe(Infinity);
});

test("the land goes down to the sea past the last tile, and is as it was on it and by it", () => {
  expect(coast.depth(5000, 1000)).toBeCloseTo(1000, 3);
  expect(channelBed(90, 5000, 0, coast)).toBe(90);
  expect(channelBed(90, 5000, 260, coast)).toBe(90);
  expect(channelBed(90, 5000, 330, coast)).toBeGreaterThan(70); // (no cliff at the tiles' edge)
  for (let x = 5000; x < 15000; x += 250) expect(channelBed(90, x, SHELF, coast)).toBe(-14);
});

const shores = Array.from({ length: 1200 }, (_, k) => { let z = 0; while (channelBed(90, 6000 + k * 50, z, coast) > 0) z += 10; return z; });

test("its shore's no straight line: bays and headlands kilometres across, ragged down to a hundred metres", () => {
  expect(Math.max(...shores) - Math.min(...shores)).toBeGreaterThan(1300);
  // however short a stretch of it's looked at, it bends
  const bend = (n: number, from: number) => {
    const s = shores.slice(from, from + n), a = s[0], b = s[n - 1];
    return Math.max(...s.map((v, i) => Math.abs(v - (a + ((b - a) * i) / (n - 1)))));
  };
  for (let k = 0; k + 60 <= shores.length; k += 60) expect(bend(60, k), `3 km from ${6000 + k * 50}`).toBeGreaterThan(60);
  const short = Array.from({ length: 200 }, (_, k) => bend(6, k * 6)).sort((a, b) => a - b);
  expect(short[100]).toBeGreaterThan(5);
});

test("it reaches neither the ground that's built nor the open sea's far side", () => {
  expect(Math.min(...shores)).toBeGreaterThan(400);
  expect(Math.max(...shores)).toBeLessThan(3000);
});

test("some of it's cliffs and some beaches, with islets standing off it", () => {
  const steep = shores.map((z, k) => channelBed(90, 6000 + k * 50, z - 40, coast));
  expect(steep.filter((h) => h > 12).length).toBeGreaterThan(100);
  expect(steep.filter((h) => h < 5).length).toBeGreaterThan(100);
  let islets = 0;
  shores.forEach((z0, k) => { for (let z = z0 + 60; z < SHELF; z += 20) if (channelBed(90, 6000 + k * 50, z, coast) > 5) { islets++; break; } });
  expect(islets).toBeGreaterThan(10);
});

test("sand by the water, rock where it's steep, and its own grass above", () => {
  expect(channelCover(1, 0.05)).toEqual({ sand: 1, rock: 0 });
  expect(channelCover(20, 1.1)).toEqual({ sand: 0, rock: 1 });
  expect(channelCover(30, 0.1)).toEqual({ sand: 0, rock: 0 });
});

test("the land down to a channel's coast is fields as the tiles by it are, in patches, not one flat green to a ruled line", () => {
  const seen: number[] = [];
  for (let x = 6000; x < 12000; x += 100) for (let z = 260; z < 1500; z += 100) seen.push(channelFields(x, z));
  expect(Math.min(...seen)).toBeGreaterThan(0.3);
  expect(Math.max(...seen)).toBeLessThanOrEqual(1);
  expect(Math.max(...seen) - Math.min(...seen)).toBeGreaterThan(0.3);
});

test("a bed deeper already is left", () => expect(channelBed(-40, 5000, 5000, coast)).toBe(-40));

test("a grid of distant ground: only the part past the land", () => {
  const h = new Float32Array(81).fill(50);
  cutChannels(h, { samples: 9, spacing: 1000, x0: 0, z0: -4000 }, coast);
  const at = (x: number, z: number) => h[((z + 4000) / 1000) * 9 + x / 1000];
  expect(at(3000, -1000)).toBe(50);
  expect(at(3000, 0)).toBe(50);
  expect(at(4000, 4000)).toBe(-14);
});
