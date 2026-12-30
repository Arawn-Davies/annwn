import { expect, test } from "vitest";
import * as game from "./port";

// a game begun, or a save loaded, far out at sea: no roads or paths anywhere near
test("with no paths about, nobody without a place is on the map (the native games stopped on a mark at nowhere)", () => {
  const p = game.createPlayer(0, 0, () => 0, { places: [{ name: "Harlech", kind: "town", x: 0, z: 0 }], areas: [] });
  game.createSky();
  const town = game.createTown([], () => 0);
  for (let i = 0; i < 5; i++) {
    const s = p.step({ moveX: 0, moveY: 0, lookX: 0, lookY: 0, run: false, jump: false } as never, 1 / 60);
    town.step(s.x, s.z, 1 / 60, 720, s.camera.x, s.camera.z, false);
  }
  const marks = JSON.parse(game.mapMarks()) as [number | null, number | null, number, number, string, string][];
  expect(marks.filter(([x, z]) => x === null || z === null)).toEqual([]);
});
