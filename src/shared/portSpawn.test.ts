import { beforeEach, expect, test, vi } from "vitest";
import { SPAWNS } from "../game/spawnKinds";

const places = { places: [{ name: "Harlech", kind: "town", x: 0, z: 0 }], areas: [] };
const still = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, run: false, jump: false };
type Step = { x: number; z: number; mode: string; hint: string; yaw: number; vehicle?: string; sight?: Float32Array; camera: { x: number; y: number; z: number }; target: { x: number; y: number; z: number } };
let game: typeof import("./port"), p: ReturnType<typeof game.createPlayer>, town: ReturnType<typeof game.createTown>;
const command = (line: string) => game.command(line);
const step = (o: object = {}, frames = 1) => {
  let v!: Step;
  for (let i = 0; i < frames; i++) {
    v = p.step({ ...still, ...o } as never, 1 / 60) as unknown as Step;
    town.step(v.x, v.z, 1 / 60, 720, v.camera.x, v.camera.z, false);
  }
  return v;
};
/** A new game each time: nothing left about from the last. */
const start = async () => {
  vi.resetModules();
  game = await import("./port");
  p = game.createPlayer(0, 0, () => 10, places);
  game.createSky();
  town = game.createTown([], () => 10);
  step({}, 3);
};
beforeEach(start);

test("/spawn answers for every vehicle: ready, how far off it is, or that there's no water", () => {
  for (const s of SPAWNS) {
    const said = command(`/spawn ${s}`);
    if (["rowing", "dinghy", "motorboat", "yacht", "jetski"].includes(s)) expect(said, s).toContain("No water near here");
    else if (["plane", "jet", "widebody", "fighter", "jumpjet", "vtol", "helicopter", "helibike"].includes(s)) expect(said, s).toMatch(/ahead|No airfield/);
    else expect(said, s).toMatch(/ready|etpack/);
    step();
  }
  expect(command("/spawn hovercraft")).toContain("tank");
});

test("a tank's got into, turned where it stands and driven off; the hatchback after it is a car again", () => {
  expect(command("/spawn tank")).toBe("Tank ready");
  step({}, 2);
  step({ use: true });
  const at = step({}, 2);
  expect(at.vehicle).toContain("tank");
  const turned = step({ moveX: 1 }, 120);
  expect(Math.hypot(turned.x - at.x, turned.z - at.z)).toBeLessThan(0.3);
  const off = step({ throttle: 1 }, 180);
  expect(at.z - off.z, "off the way its turret's aimed").toBeGreaterThan(5);
  command("/spawn hatchback");
  step({}, 2);
  expect(step().vehicle ?? "").not.toContain("tank");
});

test("every road vehicle's driven, its name on screen", async () => {
  for (const [s, name] of [["police", "police car"], ["bus", "bus"], ["fireengine", "fire engine"], ["ambulance", "ambulance"], ["coach", "coach"], ["tug", "aircraft tug"], ["gt", "GT racer"]]) {
    await start();
    command(`/spawn ${s}`);
    step({}, 2);
    step({ use: true }); // (from where you stand)
    const from = step({}, 2), to = step({ throttle: 1 }, 120);
    expect(from.vehicle, s).toContain(name);
    expect(Math.hypot(to.x - from.x, to.z - from.z), s).toBeGreaterThan(3);
  }
}, 60_000); // (the game's started afresh for each: seconds, and more on a busy machine)

test("a tank on the keyboard: E swings its turret (the camera with it, and the hull after it on W), a click fires, X gets out", () => {
  command("/spawn tank");
  step({}, 2);
  step({ use: true });
  const at = step({ keyboard: true, keysHeld: [], keysPressed: [] }, 2);
  // (E is Y's key too: the shell sends both)
  step({ keyboard: true, use: true, keysHeld: ["turretRight"], keysPressed: ["turretRight"] });
  const swung = step({ keyboard: true, keysHeld: ["turretRight"], keysPressed: [] }, 60);
  expect(swung.mode).toBe("drive");
  expect(swung.yaw).toBeLessThan(at.yaw - 0.7);
  const off = step({ keyboard: true, keysHeld: ["forward"], keysPressed: [] }, 240);
  expect(off.x - at.x, "to the right, where it's aimed").toBeGreaterThan(5);
  expect(off.yaw).toBeCloseTo(swung.yaw, 3);
  const GOLD = 1, loading = (s: Step) => [...s.sight!].some((n, i) => i % 9 === 8 && n === GOLD);
  expect(loading(off)).toBe(false);
  expect(loading(step({ keyboard: true, keysHeld: ["fire"], keysPressed: ["fire"] }, 10)), "the next round being loaded").toBe(true);
  expect(step({ keyboard: true, keysHeld: ["rudderRight"], keysPressed: ["rudderRight"] }, 2).mode).not.toBe("drive");
});

test("on foot and at the wheel you can aim up at a helicopter overhead, and down at your feet", () => {
  const look = (s: Step) => Math.asin((s.target.y - s.camera.y) / Math.hypot(s.target.x - s.camera.x, s.target.y - s.camera.y, s.target.z - s.camera.z));
  expect(look(step({ lookY: -1 }, 180))).toBeGreaterThan(1.1);
  expect(look(step({ lookY: 1 }, 240))).toBeLessThan(-1);
  command("/spawn hatchback");
  step({}, 2);
  step({ use: true });
  expect(step({}, 2).mode).toBe("drive");
  expect(look(step({ lookY: -1 }, 180))).toBeGreaterThan(1);
});

test("every weapon has its crosshair, on foot and at the wheel; none flying the free camera", () => {
  command("/spawn police");
  expect(step({}, 2).sight!.length).toBeGreaterThan(0);
  step({ use: true });
  expect(step({ digit: 2 }, 3).mode).toBe("drive");
  const before = step({}, 2).sight!.length;
  expect(before).toBeGreaterThan(2 * 9);
  step({ use: true });
  step({ fly: true });
  expect(step({}, 2).sight!.length).toBe(0);
});

/** On a long road with a pavement, at noon: the cars on it, and everyone about. */
const inTown = async () => {
  let cars!: ReturnType<typeof import("../npc/trafficSystem").createTraffic>, fight!: ReturnType<typeof import("../combat/session").createCombat>, people!: import("../npc/behaviour").Actor[];
  vi.doMock("../npc/trafficSystem", async (real) => {
    const m = await real<typeof import("../npc/trafficSystem")>();
    return { ...m, createTraffic: (...a: Parameters<typeof m.createTraffic>) => (cars = m.createTraffic(...a)) };
  });
  vi.doMock("../combat/session", async (real) => {
    const m = await real<typeof import("../combat/session")>();
    return { ...m, createCombat: (o: Parameters<typeof m.createCombat>[0]) => ((people = o.actors), (fight = m.createCombat(o))) };
  });
  await start();
  const along = (x: number) => Array.from({ length: 101 }, (_, k) => [x, -1000 + k * 20]).flat();
  town = game.createTown([{ id: "1:0", kind: "residential", width: 7, points: along(0) }, { id: "2:0", kind: "footway", width: 2, points: along(6) }] as never, () => 10);
  vi.doUnmock("../npc/trafficSystem");
  vi.doUnmock("../combat/session");
  step({}, 120);
  return { cars, fight, people };
};
const downBy = (people: { down?: { x: number; z: number } }[], at: { x: number; z: number }) => people.filter((p) => p.down && Math.hypot(p.down.x - at.x, p.down.z - at.z) < 5).length;

test("a car taken from the traffic: its driver's out on the road before you're in it", async () => {
  const { cars, people } = await inTown();
  // (the one with most room round it, chance putting two side by side now and then, that the key would take: not one
  // with a dealer stood by it, who you'd buy from)
  const all = [...cars.poses()], who = [...cars.vehicles], room = all.map((a, k) => Math.min(...all.map((b, j) => (j === k ? Infinity : Math.hypot(a.x - b.x, a.z - b.z)))));
  let theirs = who[0];
  for (const k of all.map((_, k) => k).sort((a, b) => room[b] - room[a])) {
    const c = cars.poses()[cars.vehicles.indexOf((theirs = who[k]))];
    if (!c) continue;
    command(`/tp ${c.x + 1.9} ${c.z}`);
    if (/steal/.test(step().hint)) break;
  }
  expect(step({ use: true }).mode).toBe("walk");
  expect(cars.vehicles).not.toContain(theirs);
  const watching = step({}, 20);
  expect(watching.mode).toBe("walk");
  expect(downBy(people, watching)).toBe(1);
  const in_ = step({}, 40);
  expect(in_.mode).toBe("drive");
  expect(downBy(people, in_)).toBe(1);
  expect(Math.abs(step({ throttle: 1 }, 120).z - in_.z)).toBeGreaterThan(5);
}, 30_000);

test("the police car that's come for you is yours to take, and it's the police's own you drive off in", async () => {
  const { fight } = await inTown();
  command("/god on");
  let u: ReturnType<typeof fight.pursuers.list>[number] | undefined, v = step();
  for (let s = 0; s < 60 && !u; s++) {
    command("/wanted 3");
    v = step({}, 60);
    u = fight.pursuers.list().find((u) => u.kind === "police" && u.stopped && Math.hypot(u.x - v.x, u.z - v.z) < 60);
  }
  expect(u).toBeDefined();
  command(`/tp ${u!.x + 2} ${u!.z}`);
  step({ use: true });
  expect(fight.pursuers.list()).not.toContain(u);
  v = step({}, 60);
  expect(v.mode).toBe("drive");
  expect(v.vehicle).toContain("police car");
}, 30_000); // (it may be most of a minute of the game before one gets to you)
