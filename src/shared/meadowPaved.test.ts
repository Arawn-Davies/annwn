import { expect, test } from "vitest";
import { createPlayer, createTown, moversFrame } from "./port";

test("natively no grass comes up through what's drawn underfoot: a pavement on green ground", () => {
  const roads = [{ id: "1:0", kind: "residential", width: 6, points: [0, 300, 300, 300] }];
  const floor = () => 5;
  // a pavement east of nought, 9 cm over the grass
  createPlayer(0, 0, floor, { places: [], areas: [] }, "en", (x: number, _z: number, low: number, high: number) => (x > 0 && low <= 5.09 && high >= 5.09 ? 5.09 : NaN));
  const town = createTown(roads as never, floor, () => false) as unknown as { step: (...a: unknown[]) => unknown };
  type Frame = { added: { id: number; name: string }[]; draws: { id: number; matrices: Float32Array }[] };
  const meadows = new Set<number>();
  let last: Frame | undefined;
  for (let k = 0; k < 90; k++) {
    town.step(0, 0, 1 / 60, 12 * 60, 10, 0, true);
    last = moversFrame(0, 0) as unknown as Frame;
    for (const a of last.added) if (a.name === "meadow") meadows.add(a.id);
  }
  const xs = last!.draws.filter((d) => meadows.has(d.id)).flatMap((d) => Array.from({ length: d.matrices.length / 16 }, (_, i) => d.matrices[i * 16 + 12]));
  expect(xs.filter((x) => x < 0).length).toBeGreaterThan(50);
  expect(xs.filter((x) => x > 0)).toEqual([]);
});
