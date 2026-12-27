import { afterEach, expect, test } from "vitest";
import { clearDevastation, restoreDevastation } from "../world/devastation";
import { mapMarkers } from "./mapMarkers";
import { MAP_STYLE } from "./mapStyle";
import { burnMap, wasteOver } from "./wastedMap";

afterEach(clearDevastation);

const rgb = (hex: string) => [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
const light = (c: ArrayLike<number>, at = 0) => c[at] * 0.3 + c[at + 1] * 0.59 + c[at + 2] * 0.11;
/** A map `n` pixels square of one colour, burnt: the box is 100 m square about (0, 0). */
const box = { x0: -50, z0: -50, x1: 50, z1: 50 };
const burnt = (hex: string, n = 10) => {
  const px = new Uint8ClampedArray(n * n * 4);
  for (let k = 0; k < n * n; k++) px.set([...rgb(hex), 255], k * 4);
  burnMap(px, n, n, box);
  return px;
};

test("nowhere bombed, the map's as it was", () => {
  expect(wasteOver(box)).toBe("");
  expect([...burnt(MAP_STYLE.land).slice(0, 3)]).toEqual(rgb(MAP_STYLE.land));
});

test("the land's charred, its roads still to be made out on it, and the water's still water", () => {
  restoreDevastation([{ x: 0, z: 0, r: 500, reach: 500 }]);
  expect(wasteOver(box)).toBe("all");
  const land = burnt(MAP_STYLE.land), road = burnt(MAP_STYLE.road), small = burnt(MAP_STYLE.smallRoad), house = burnt(MAP_STYLE.building);
  expect(light(land)).toBeLessThan(40);
  expect(land[1]).toBeLessThanOrEqual(land[0]); // (no green left in it)
  expect(light(road)).toBeGreaterThan(light(land) + 60);
  expect(light(small)).toBeGreaterThan(light(land) + 35);
  expect(light(house)).toBeLessThan(80); // (rubble)
  expect([...burnt(MAP_STYLE.water).slice(0, 4)]).toEqual([...rgb(MAP_STYLE.water), 255]);
  expect(light(burnt(MAP_STYLE.airfield))).toBeLessThan(80);
});

test("only as far as its front has got, and drawn again as it goes over", () => {
  restoreDevastation([{ x: -50, z: 0, r: 500, reach: 50 }]);
  const half = burnt(MAP_STYLE.land), at = (col: number, row: number) => light(half, (row * 10 + col) * 4);
  expect(at(1, 5)).toBeLessThan(40);
  expect(at(8, 5)).toBeCloseTo(light(rgb(MAP_STYLE.land)), 0);
  const before = wasteOver(box);
  restoreDevastation([{ x: -50, z: 0, r: 500, reach: 60 }]);
  expect(wasteOver(box)).not.toBe(before);
  restoreDevastation([{ x: -5000, z: 0, r: 500, reach: 60 }]);
  expect(wasteOver(box)).toBe("");
});

test("two that overlap don't burn the same ground twice", () => {
  restoreDevastation([{ x: 0, z: 0, r: 500, reach: 500 }]);
  const once = [...burnt(MAP_STYLE.road)];
  restoreDevastation([{ x: -20, z: 0, r: 500, reach: 60 }, { x: 0, z: 0, r: 500, reach: 500 }, { x: 20, z: 0, r: 500, reach: 60 }]);
  expect([...burnt(MAP_STYLE.road)]).toEqual(once);
});

test("the pubs and bus stops there are gone from the map", () => {
  const s = { pubs: [{ name: "Y Llew", door: [10, 10] as [number, number] }, { name: "Yr Afr", door: [900, 0] as [number, number] }], busStops: [{ x: 5, z: 5 }, { x: 900, z: 5 }] };
  expect(mapMarkers(s)).toHaveLength(4);
  restoreDevastation([{ x: 0, z: 0, r: 500, reach: 500 }]);
  expect(mapMarkers(s).map((m) => m.x)).toEqual([900, 900]);
});

test("put back, the map's colours come back with the land", () => {
  const land = light(rgb(MAP_STYLE.land)), all = { x: 0, z: 0, r: 500, reach: 500 };
  restoreDevastation([all]);
  const gone = light(burnt(MAP_STYLE.land)), key = wasteOver(box);
  restoreDevastation([{ ...all, left: 0.5 }]);
  expect(wasteOver(box)).not.toBe(key);
  expect(light(burnt(MAP_STYLE.land))).toBeGreaterThan(gone + 10);
  expect(light(burnt(MAP_STYLE.land))).toBeLessThan(land - 10);
});
