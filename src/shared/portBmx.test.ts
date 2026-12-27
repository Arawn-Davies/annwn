import { beforeEach, expect, test, vi } from "vitest";

// the BMX as the native games play it: spawned, ridden, hopped, flipped and fallen off (items/bmx.ts)
const places = { places: [{ name: "Harlech", kind: "town", x: 0, z: 0 }], areas: [] };
const still = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, run: false, jump: false };
type Step = { x: number; y: number; z: number; mode: string; vehicle?: string; hint?: string };
let game: typeof import("./port"), p: ReturnType<typeof game.createPlayer>, town: ReturnType<typeof game.createTown>;
const step = (o: object = {}, frames = 1, each?: (v: Step) => void) => {
  let v!: Step;
  for (let i = 0; i < frames; i++) {
    const s = p.step({ ...still, ...o } as never, 1 / 60);
    v = s as unknown as Step;
    town.step(s.x, s.z, 1 / 60, 720, s.camera.x, s.camera.z, false);
    each?.(v);
  }
  return v;
};
beforeEach(async () => {
  vi.resetModules();
  game = await import("./port");
  p = game.createPlayer(0, 0, () => 10, places);
  game.createSky();
  town = game.createTown([], () => 10);
  step({}, 3);
  expect(game.command("/spawn bmx")).toBe("BMX ready");
  step({}, 2);
  step({ use: true });
  expect(step({}, 2).vehicle).toContain("BMX");
  step({ throttle: 1 }, 180);
});
/** Everything the step's answer says, however it's laid out. */
const said = (v: Step) => JSON.stringify(v, (_, x) => (ArrayBuffer.isView(x) ? undefined : x));

test("Space held and let go hops it, and it rides on", () => {
  const before = step({ throttle: 1 });
  step({ jump: true, throttle: 1 }, 45);
  let heard = "";
  const after = step({ throttle: 1 }, 100, (v) => (heard += said(v)));
  expect(heard).toContain("Bunny hop");
  expect(after.mode).toBe("drive");
  expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThan(10);
});

test("a controller's shoulder button hops it", () => {
  step({ rb: true });
  let heard = "";
  step({}, 60, (v) => (heard += said(v)));
  expect(heard).toContain("Bunny hop");
});

test("a back flip all the way over is named; half of one and you come off it, on foot", () => {
  const flip = (frames: number) => {
    let heard = "";
    step({ jump: true }, 45);
    step({}, 3);
    step({ brake: 1 }, frames, (v) => (heard += said(v)));
    const v = step({}, 60, (s) => (heard += said(s)));
    return { heard, v };
  };
  const whole = flip(52);
  expect(whole.heard).toContain("Backflip");
  expect(whole.v.mode).toBe("drive");
  const half = flip(26);
  expect(half.heard).toContain("Came off");
  expect(half.v.mode).toBe("walk");
});
