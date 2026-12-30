import { expect, test } from "vitest";
import { placeSheep } from "../world/sheep";
import { createPlayer, createTown, moversFrame } from "./port";

test("natively the fields have the web game's sheep: the same flocks on the same ground, once it's known, and none on a road", () => {
  const roads = [{ id: "1:0", kind: "residential", width: 6, points: [300, 508, 900, 508] }];
  let known = false;
  createPlayer(600, 600, () => 5, { places: [], areas: [] }, "en");
  const town = createTown(roads as never, () => 5, undefined, (x: number) => (known ? x < 650 : undefined)) as unknown as { step: (...a: unknown[]) => unknown };
  type Frame = { added: { id: number; name: string }[]; draws: { id: number; matrices: Float32Array }[] };
  const ids = new Set<number>();
  /** Where every one of the sheep's parts is drawn, over so many frames of looking on from (600, 600). */
  const drawn = (frames: number) => {
    let last: Frame | undefined;
    for (let k = 0; k < frames; k++) {
      town.step(600, 600, 1 / 60, 12 * 60, 600, 600, true);
      last = moversFrame(600, 600) as unknown as Frame;
      for (const a of last.added) if (a.name === "sheep") ids.add(a.id);
    }
    return last!.draws.filter((d) => ids.has(d.id)).flatMap((d) => Array.from({ length: d.matrices.length / 16 }, (_, i) => ({ x: d.matrices[i * 16 + 12], z: d.matrices[i * 16 + 14] })));
  };
  expect(drawn(3)).toEqual([]);
  known = true;
  const at = drawn(75); // (who's near is looked at once a second)
  const tiles = [0, 1, 2, 3, 4].flatMap((tx) => [0, 1, 2, 3, 4].map((tz) => ({ tx, tz })));
  const web = placeSheep(tiles, 256, (x) => (x < 650 ? "field" : "grass"), (_x, z) => Math.abs(z - 508) < 3).filter((s) => Math.hypot(s.x - 600, s.z - 600) < 230);
  expect(web.length).toBeGreaterThan(20);
  for (const s of web) expect(at.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < 2), `${s.x}, ${s.z}`).toBe(true);
  expect(at.every((p) => p.x < 650 + 2)).toBe(true);
});
