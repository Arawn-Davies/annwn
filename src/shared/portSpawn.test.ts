import { beforeEach, expect, test, vi } from "vitest";
import { SPAWNS } from "../game/spawnKinds";

const places = { places: [{ name: "Harlech", kind: "town", x: 0, z: 0 }], areas: [] };
const still = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, run: false, jump: false };
type Step = { x: number; z: number; vehicle?: string; camera: { x: number; y: number; z: number } };
let game: typeof import("./port"), p: ReturnType<typeof game.createPlayer>;
const command = (line: string) => game.command(line);
const step = (o: object = {}, frames = 1) => {
  let v!: Step;
  for (let i = 0; i < frames; i++) v = p.step({ ...still, ...o } as never, 1 / 60) as unknown as Step;
  return v;
};
/** A new game each time: nothing left about from the last. */
const start = async () => {
  vi.resetModules();
  game = await import("./port");
  p = game.createPlayer(0, 0, () => 10, places);
  game.createSky();
  game.createTown([], () => 10);
  step({}, 3);
};
beforeEach(start);

test("/spawn answers for every vehicle: ready, how far off it is, or that there's no water", () => {
  for (const s of SPAWNS) {
    const said = command(`/spawn ${s}`);
    if (["rowing", "dinghy", "motorboat", "yacht", "jetski"].includes(s)) expect(said, s).toContain("No water near here");
    else if (["plane", "jet", "widebody", "fighter", "jumpjet", "vtol", "helicopter"].includes(s)) expect(said, s).toMatch(/ahead|No airfield/);
    else expect(said, s).toMatch(/ready|etpack/);
    step();
  }
  expect(command("/spawn hovercraft")).toContain("tank");
});

test("a tank's got into, turned where it stands and driven off; the hatchback after it is a car again", () => {
  expect(command("/spawn tank")).toBe("Tank ready");
  step({}, 2);
  step({ moveY: -1 }, 60); // (up to it)
  step({ use: true });
  const at = step({}, 2);
  expect(at.vehicle).toContain("tank");
  const turned = step({ moveX: 1 }, 120);
  expect(Math.hypot(turned.x - at.x, turned.z - at.z)).toBeLessThan(0.3);
  const off = step({ throttle: 1 }, 180);
  expect(Math.abs(off.x - at.x), "off to the side it turned to").toBeGreaterThan(5);
  command("/spawn hatchback");
  step({}, 2);
  expect(step().vehicle ?? "").not.toContain("tank");
});

test("every road vehicle's driven, its name on screen", async () => {
  for (const [s, name] of [["police", "police car"], ["bus", "bus"], ["fireengine", "fire engine"], ["ambulance", "ambulance"], ["coach", "coach"], ["tug", "aircraft tug"], ["gt", "GT racer"]]) {
    await start();
    command(`/spawn ${s}`);
    step({ moveY: -1 }, 60);
    step({ use: true });
    const from = step({}, 2), to = step({ throttle: 1 }, 120);
    expect(from.vehicle, s).toContain(name);
    expect(Math.hypot(to.x - from.x, to.z - from.z), s).toBeGreaterThan(3);
  }
});
