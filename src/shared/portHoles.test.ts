import { expect, test, vi } from "vitest";

// a shot into the ground leaves its hole, drawn with the movers and still there after (combat/bulletHoles.ts)
test("shooting the ground at your feet marks it", async () => {
  vi.resetModules();
  const game = await import("./port");
  const places = { places: [{ name: "Harlech", kind: "town", x: 0, z: 0 }], areas: [] };
  const p = game.createPlayer(0, 0, () => 10, places);
  game.createSky();
  const town = game.createTown([{ id: "far", kind: "residential", width: 6, points: [300, 0, 300, 400] }] as never, () => 10);
  // (a road well off, for the town to put its people on)
  const step = (o: object = {}, frames = 1) => {
    for (let i = 0; i < frames; i++) {
      const v = p.step({ moveX: 0, moveY: 0, lookX: 0, lookY: 0, run: false, jump: false, ...o } as never, 1 / 60);
      town.step(v.x, v.z, 1 / 60, 720, v.camera.x, v.camera.z, false);
    }
  };
  const drawn = () => new Map(game.moversFrame(0, 0).draws.map((d) => [d.id, d.matrices]));
  step({}, 3);
  game.command("/give pistol");
  step({ digit: 2 }, 2);
  step({ lookY: 1 }, 200);
  const before = drawn();
  step({ throttle: 1 }, 2);
  step({}, 60);
  const marks = [...drawn()].filter(([id, m]) => before.get(id)?.length === 0 && m.length >= 16).map(([, m]) => m);
  expect(marks.some((m) => Math.abs(m[13] - 10) < 0.2 && Math.hypot(m[12], m[14]) < 12)).toBe(true);
}, 30_000);
