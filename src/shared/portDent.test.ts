import * as THREE from "three";
import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  vi.doUnmock("../combat/session");
  vi.resetModules();
});

// a vehicle's bodywork sent afresh once it's dented is sent in the paint it has now: not tinted by it again
test("a car dented after it's been given other paint is still that colour", async () => {
  vi.resetModules();
  let opts!: Parameters<typeof import("../combat/session").createCombat>[0];
  vi.doMock("../combat/session", async (real) => {
    const m = await real<typeof import("../combat/session")>();
    return { ...m, createCombat: (o: Parameters<typeof m.createCombat>[0]) => ((opts = o), m.createCombat(o)) };
  });
  const game = await import("./port"), places = { places: [{ name: "Harlech", kind: "town", x: 0, z: 0 }], areas: [] };
  const p = game.createPlayer(0, 0, () => 10, places);
  game.createSky();
  const town = game.createTown([{ id: "far", kind: "residential", width: 6, points: [300, 0, 300, 400] }] as never, () => 10);
  const shapes = new Map<number, { name: string; hex: number }>();
  const step = () => {
    const v = p.step({ moveX: 0, moveY: 0, lookX: 0, lookY: 0, run: false, jump: false } as never, 1 / 60);
    town.step(v.x, v.z, 1 / 60, 720, v.camera.x, v.camera.z, false);
    const f = game.moversFrame(0, 0);
    for (const a of f.added) shapes.set(a.id, a);
    // each thing's colour on the screen: the one it was sent in, times its tint
    return f.draws.filter((d) => shapes.get(d.id)?.name === "body" && d.matrices.length === 16).map((d) => {
      const c = new THREE.Color(shapes.get(d.id)!.hex);
      return [c.r * d.colours[0], c.g * d.colours[1], c.b * d.colours[2]].map((n) => +n.toFixed(2));
    });
  };
  step();
  game.command("/god on");
  game.command("/spawn police");
  step();
  const [whole] = step();
  expect(whole).toBeDefined();
  const [box] = opts.vehicles!(), side = box.width / 2;
  const at = new THREE.Vector3(side, 0.7, 0.2).applyAxisAngle(new THREE.Vector3(0, 1, 0), box.heading).add(new THREE.Vector3(box.x, box.y, box.z));
  const into = new THREE.Vector3(-1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), box.heading);
  box.shot!(at, into, 30);
  expect(step()[0]).toEqual(whole);
  expect(step()[0]).toEqual(whole);
}, 30_000);
