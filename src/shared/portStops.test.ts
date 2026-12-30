import { expect, test } from "vitest";
import { createPlayer, createSky, createTown, createTrains, moversFrame, shopSigns } from "./port";

test("natively a bus stop's drawn: its post and flag, BUS STOP on the road, someone waiting, and the words for the host to write", () => {
  const points = Array.from({ length: 21 }, (_, k) => [k * 30 - 300, -12]).flat();
  createPlayer(0, 0, () => 5, { places: [{ name: "Harlech", kind: "town", x: 0, z: 0 }], areas: [] }, "en");
  const town = createTown([{ id: "1:0", kind: "residential", width: 6, points }] as never, () => 5) as unknown as { step: (...a: unknown[]) => unknown };
  createSky(12 * 60);
  createTrains({ line: [-900, 60, 900, 60], stations: [], platforms: [], crossings: [] }, () => 5);
  type Frame = { added: { id: number; name: string }[]; draws: { id: number; matrices: Float32Array }[] };
  const names = new Map<number, string>();
  let last: Frame | undefined;
  for (let k = 0; k < 40; k++) {
    town.step(0, 0, 1 / 60, 12 * 60, 0, 0, true);
    last = moversFrame(0, 0) as unknown as Frame;
    for (const a of last.added) names.set(a.id, a.name);
  }
  // (by the point of the road nearest the town, 4.5 m from its middle)
  const at = last!.draws.filter((d) => ["bus stop post", "bus stop flag", "bus stop words"].includes(names.get(d.id)!)).map((d) => [names.get(d.id), ...[12, 13, 14].map((i) => d.matrices[i])]);
  expect(at.map((a) => a[0]).sort()).toEqual(["bus stop flag", "bus stop flag", "bus stop flag", "bus stop post", "bus stop words"]);
  for (const [, x, y, z] of at as [string, number, number, number][]) {
    expect(Math.abs(x)).toBeLessThan(0.01);
    expect(y).toBeGreaterThanOrEqual(5);
    expect(Math.abs(Math.abs(z + 12) - 3.2)).toBeLessThan(1.4);
  }
  const words = (JSON.parse(shopSigns(0, 0)) as [number, number, number, number, string][]).map((s) => s[4]);
  expect(words.sort()).toEqual(["BWS · BUS", "BWS · BUS", "Harlech", "Harlech"]);
});
