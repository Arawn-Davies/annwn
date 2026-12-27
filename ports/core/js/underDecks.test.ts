import { expect, test } from "vitest";
import { buildBridges } from "../../../src/world/bridges";
import { pointsUnder, underBin } from "./underDecks";

test("the ground under a bridge is kept for each of the floor's points the deck's over, and no others", () => {
  // tiles of 8 m, the floor every 2 m; a deck 4 m wide at 20 along z 4, from the first tile into the second
  const rail = buildBridges([{ points: [4, 4, 12, 4], width: 4 }], () => 20, -100);
  const under = pointsUnder({ rail }, { per: 5, step: 2, tileSize: 8 });
  expect([...under.keys()].sort()).toEqual(["0_0", "1_0"]);
  // (from x 2, its end round, to the tile's edge: 2 m either side of the middle)
  expect([...under.get("0_0")!].sort((a, b) => a - b)).toEqual([7, 8, 9, 11, 12, 13, 14, 17, 18, 19]);
  const floor = new Uint16Array(2 * 25).fill(5000);
  for (const [key, k] of [["0_0", 0], ["1_0", 1]] as const) for (const p of under.get(key)!) floor[k * 25 + p] = 6000;
  const bin = underBin([[0, 0], [1, 0]], floor, under, 5, () => new Uint16Array(25).fill(5000), [6.5, 4]);
  const n = new DataView(bin.buffer).getUint32(0, true);
  expect(n).toBe(under.get("0_0")!.size + under.get("1_0")!.size);
  // put back into the floor, there's no deck left in it
  const at = new Uint32Array(bin.buffer.slice(4, 4 + n * 4)), to = new Uint16Array(bin.buffer.slice(4 + n * 4, 4 + n * 6));
  expect([...new Uint32Array(bin.buffer.slice(4 + n * 6, 8 + n * 6)), ...new Float32Array(bin.buffer.slice(8 + n * 6))]).toEqual([1, 6.5, 4]);
  at.forEach((p, i) => (floor[p] = to[i]));
  expect([...floor]).toEqual(new Array(50).fill(5000));
});
