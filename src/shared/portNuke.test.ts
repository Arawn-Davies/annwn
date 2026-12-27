import { afterEach, expect, test, vi } from "vitest";

/** A nuclear bomb in the native game's own town: launched, and what's left (combat/nuke.ts, world/devastation.ts). */
const places = { places: [{ name: "Harlech", kind: "town", x: 0, z: 0 }], areas: [] };
const still = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, run: false, jump: false };
type Step = { x: number; z: number; waste?: Float32Array; camera: { x: number; z: number } };

afterEach(() => {
  vi.doUnmock("../npc/trafficSystem");
  vi.doUnmock("../combat/session");
  vi.unstubAllGlobals();
  vi.resetModules();
});

test("a bomb launched in town: everyone in it dead, the cars gone and none after them, and you with them; it's in the saved game", async () => {
  vi.resetModules();
  let cars!: ReturnType<typeof import("../npc/trafficSystem").createTraffic>, opts!: Parameters<typeof import("../combat/session").createCombat>[0], fight!: ReturnType<typeof import("../combat/session").createCombat>;
  vi.doMock("../npc/trafficSystem", async (real) => {
    const m = await real<typeof import("../npc/trafficSystem")>();
    return { ...m, createTraffic: (...a: Parameters<typeof m.createTraffic>) => (cars = m.createTraffic(...a)) };
  });
  vi.doMock("../combat/session", async (real) => {
    const m = await real<typeof import("../combat/session")>();
    return { ...m, createCombat: (o: Parameters<typeof m.createCombat>[0]) => ((opts = o), (fight = m.createCombat(o))) };
  });
  const files = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => files.get(k) ?? null,
    setItem: (k: string, v: string) => void files.set(k, v),
    removeItem: (k: string) => void files.delete(k),
  });
  const game = await import("./port"), p = game.createPlayer(0, 0, () => 10, places), sky = game.createSky();
  const along = (x: number) => Array.from({ length: 101 }, (_, k) => [x, -1000 + k * 20]).flat();
  const town = game.createTown([{ id: "1:0", kind: "residential", width: 7, points: along(0) }, { id: "2:0", kind: "footway", width: 2, points: along(6) }] as never, () => 10);
  let v!: Step, white = 0;
  const step = (frames: number, dt = 1 / 60) => {
    for (let i = 0; i < frames; i++) {
      v = p.step(still as never, dt) as unknown as Step;
      town.step(v.x, v.z, dt, 720, v.camera.x, v.camera.z, false);
      white = Math.max(white, sky.tick(dt).whiteout);
    }
  };
  step(120);
  expect(v.waste).toBeUndefined();
  expect(white).toBe(0);
  expect(cars.vehicles.length).toBeGreaterThan(0);
  const alive = opts.actors.filter((a) => !a.down).length;
  expect(alive).toBeGreaterThan(5);

  opts.launch!("nuke", { x: v.x + 1, y: 11.5, z: v.z }, { x: v.x + 1, y: 11.7, z: v.z } as never, { x: 0.8, y: -0.6, z: 0 } as never, 0);
  step(120);
  expect(white).toBeGreaterThan(0.9);
  expect(v.waste).toHaveLength(4);
  expect(opts.actors.filter((a) => !a.down)).toHaveLength(0);
  expect(cars.vehicles).toHaveLength(0);
  expect(fight.isDown() || fight.view().health === 100, "down, or come round").toBe(true);
  // the cloud, seen from miles away: smoke by smoke, each hundreds of metres across
  step(200, 1 / 20);
  const smoke = game.moversFrame(v.camera.x + 4000, v.camera.z).draws.flatMap((d) => Array.from({ length: d.matrices.length / 16 }, (_, k) => Math.hypot(...d.matrices.subarray(k * 16, k * 16 + 3)))).filter((size) => size > 60);
  expect(smoke.length).toBeGreaterThan(40);
  step(1000, 1 / 20);
  expect(opts.actors.filter((a) => !a.down), "none of them back").toHaveLength(0);
  expect(cars.vehicles, "nor any traffic").toHaveLength(0);
  game.saveGame();
  const kept = [...files.values()].find((s) => s.includes('"waste"'));
  expect(kept).toBeDefined();
  expect(Object.values(JSON.parse(kept!).waste)).toHaveLength(1);

  // the game opened again: still laid waste, and a new town in it hasn't put it back
  vi.doUnmock("../npc/trafficSystem");
  vi.doUnmock("../combat/session");
  vi.resetModules();
  const again = await import("./port"), q = again.createPlayer(0, 0, () => 10, places);
  again.createSky();
  again.createTown([{ id: "1:0", kind: "residential", width: 7, points: along(0) }] as never, () => 10);
  expect((q.step(still as never, 1 / 60) as unknown as Step).waste, "a new game's town is whole").toBeUndefined();
  again.loadGame();
  expect((q.step(still as never, 1 / 60) as unknown as Step).waste).toHaveLength(4);
}, 60_000);
