import * as THREE from "three";
import { afterEach, expect, test } from "vitest";
import { NUKE_RADIUS, clearDevastation, devastated, devastation, restoreDevastation } from "../world/devastation";
import { clearWrecks, createNuke, razeVehicles } from "./nuke";

afterEach(clearDevastation);

const bomb = (you = { x: 5000, z: 0 }, miles?: () => number) => {
  const said: string[] = [], heard: { name: string; at: number }[] = [], shown: THREE.Object3D[] = [];
  let now = 0, caught = 0, over: unknown, razed = 0, healed = 0;
  const alive = [{ x: 500, z: 0 }, { x: 0, z: 9000 }, { x: 90000, z: 0 }];
  const nuke = createNuke({
    add: (m) => void shown.push(m),
    remove: (m) => void shown.splice(shown.indexOf(m), 1),
    ground: () => 10,
    miles,
    you: () => you,
    raze: () => {
      razed++;
      const gone = alive.filter((p) => devastated(p.x, p.z));
      for (const p of gone) alive.splice(alive.indexOf(p), 1);
      return { people: gone.length, vehicles: 0 };
    },
    caught: () => void caught++,
    healed: () => void healed++,
    after: (toll) => void (over = toll),
    sound: (name) => void heard.push({ name, at: now }),
    say: (text) => void said.push(text),
  });
  const run = (seconds: number) => {
    let most = 0;
    for (let t = 0; t < seconds; t += 0.05) (now += 0.05), (most = Math.max(most, nuke.step(0.05)));
    return most;
  };
  return { nuke, run, alive, said, heard, shown, you, caught: () => caught, over: () => over, razed: () => razed, healed: () => healed };
};

test("it kills what's in its way as the front gets there, and says how many when it's done", () => {
  const b = bomb();
  b.nuke.detonate({ x: 0, y: 0, z: 0 });
  b.run(1);
  expect(b.alive).toHaveLength(2);
  b.run(10);
  expect(b.alive).toHaveLength(1);
  expect(b.said).toEqual([]);
  b.run(35);
  expect(b.alive).toEqual([{ x: 90000, z: 0 }]);
  expect(b.said).toEqual(["25 miles laid waste · 2 dead · 0 vehicles destroyed"]);
  expect(b.over()).toEqual({ people: 2, vehicles: 0 });
  b.run(20);
  expect(b.said).toHaveLength(1);
});

test("as far as the Debug menu says, from the next one on", () => {
  let miles = 1;
  const b = bomb(undefined, () => miles);
  b.nuke.detonate({ x: 0, y: 0, z: 0 });
  b.run(5);
  expect(devastation()[0].r).toBeCloseTo(1609.344);
  expect(b.alive).toHaveLength(2);
  expect(b.caught()).toBe(0);
  expect(b.said).toEqual(["1 mile laid waste · 1 dead · 0 vehicles destroyed"]);
  miles = 10;
  b.nuke.detonate({ x: 0, y: 0, z: 0 });
  b.run(20);
  expect(b.alive).toHaveLength(1);
  expect(b.said.at(-1)).toBe("10 miles laid waste · 1 dead · 0 vehicles destroyed");
});

test("it reaches you when its front does, once, and the ground shakes then", () => {
  const b = bomb();
  b.nuke.detonate({ x: 0, y: 0, z: 0 });
  expect(b.run(4)).toBeLessThan(0.1);
  expect(b.caught()).toBe(0);
  expect(b.run(3)).toBeGreaterThan(0.4);
  expect(b.caught()).toBe(1);
  b.run(60);
  expect(b.caught()).toBe(1);
  expect(b.run(5)).toBe(0);
});

test("outside its circle you're safe, and walking in afterwards doesn't kill you", () => {
  const b = bomb({ x: NUKE_RADIUS + 500, z: 0 });
  b.nuke.detonate({ x: 0, y: 0, z: 0 });
  b.run(60);
  b.you.x = 100;
  b.run(5);
  expect(b.caught()).toBe(0);
});

test("a flash, white and then gone in three seconds", () => {
  const b = bomb();
  expect(b.nuke.flash()).toBe(0);
  b.nuke.detonate({ x: 0, y: 0, z: 0 });
  expect(b.nuke.flash()).toBe(1);
  b.run(1.5);
  expect(b.nuke.flash()).toBeGreaterThan(0);
  expect(b.nuke.flash()).toBeLessThan(0.6);
  b.run(2);
  expect(b.nuke.flash()).toBe(0);
});

test("a cloud climbs over a kilometre up, for a minute or more, and then it's gone", () => {
  const b = bomb();
  b.nuke.detonate({ x: 0, y: 0, z: 0 });
  b.run(60);
  const smoke = b.shown.find((m) => m.name === "smoke") as THREE.InstancedMesh;
  let top = 0;
  for (let i = 0; i < smoke.count; i++) top = Math.max(top, smoke.instanceMatrix.array[i * 16 + 13]);
  expect(smoke.count).toBeGreaterThan(100);
  expect(top).toBeGreaterThan(1500);
  b.run(60);
  expect(smoke.count).toBe(0);
});

test("the sound of it rolls on for a quarter of a minute", () => {
  const b = bomb();
  b.nuke.detonate({ x: 0, y: 0, z: 0 });
  b.run(30);
  expect(b.heard[0].name).toBe("boom");
  expect(b.heard.at(-1)!.at).toBeGreaterThan(12);
});

test("a game taken up again where one's been: nobody's there, and it doesn't kill you again", () => {
  restoreDevastation([{ x: 0, z: 0, r: NUKE_RADIUS, reach: NUKE_RADIUS }]);
  const b = bomb();
  b.run(3);
  expect(b.alive).toHaveLength(1);
  expect(b.caught()).toBe(0);
  expect(b.said).toEqual([]);
  const once = b.razed();
  b.run(5);
  expect(b.razed()).toBe(once);
});

test("a second one is as bad as the first", () => {
  const b = bomb();
  b.nuke.detonate({ x: 0, y: 0, z: 0 });
  b.run(60);
  b.nuke.detonate({ x: 90000, y: 0, z: 0 });
  b.run(60);
  expect(devastation()).toHaveLength(2);
  expect(b.said.at(-1)).toBe("25 miles laid waste · 1 dead · 0 vehicles destroyed");
});

test("cars, planes, trains and buses are wrecked where it's been, but not the train you're on", () => {
  restoreDevastation([{ x: 0, z: 0, r: 1000, reach: 1000 }]);
  const at = (x: number) => { const m = new THREE.Object3D(); m.position.set(x, 0, 0); return m; };
  const cars = [{ x: 10, y: 0, z: 0 }, { x: 5000, y: 0, z: 0 }, { x: 20, y: 0, z: 0 }], wrecked: number[] = [];
  const trains = [{ cars: [at(5), at(6)], done: false }, { cars: [at(7)], done: false }, { cars: [at(3000)], done: false }];
  const coaches = [{ mesh: at(8), done: false }, { mesh: at(9), done: true }];
  let planes = 0;
  const n = razeVehicles({ cars: () => cars, wreckCar: (i) => void wrecked.push(i), parked: () => [{ x: 1, y: 0, z: 1, wreck: () => void planes++ }, { x: 4000, y: 0, z: 1, wreck: () => void planes++ }],
    trains, coaches, aboard: { train: 1 }, explode: () => {} });
  expect(wrecked).toEqual([2, 0]);
  expect(planes).toBe(1);
  expect(trains.map((t) => t.done)).toEqual([true, false, false]);
  expect(trains[0].cars.every((c) => !c.visible)).toBe(true);
  expect(coaches.map((c) => c.done)).toEqual([true, true]);
  expect(n).toBe(5);
});

test("undone: everything put back in a few seconds, nobody else killed, and the cloud's stopped", () => {
  const b = bomb();
  expect(b.nuke.undo()).toBe(false); // (nothing to put back)
  b.nuke.detonate({ x: 0, y: 0, z: 0 });
  b.run(3);
  const razed = b.razed(), alive = b.alive.length;
  expect(b.nuke.undo()).toBe(true);
  expect(b.run(5)).toBe(0); // (the ground's still)
  expect(b.healed()).toBe(0);
  b.run(3);
  expect(b.healed()).toBe(1);
  expect(b.razed()).toBe(razed);
  expect(b.alive).toHaveLength(alive);
  expect(b.caught()).toBe(0);
  expect(b.over()).toBeUndefined(); // (no count of the dead, and nobody after you for it)
  expect(b.said).toEqual([]);
  expect(devastation()).toEqual([]);
  b.run(30);
  expect(b.healed()).toBe(1);
  b.nuke.detonate({ x: 0, y: 0, z: 0 });
  b.run(2);
  expect(devastated(0, 0)).toBe(true);
});

test("with the land put back, the burnt-out wrecks are gone, and the parked ones stood there again", () => {
  const all = [{ burnt: true }, { burnt: false }, { burnt: true }], fleet = [{ craft: { wrecked: true }, wreckedAt: 50 }, { craft: { wrecked: false } }];
  const fires = [{ x: 0 }, { x: 1 }];
  let forces = 0;
  clearWrecks({ loose: { list: () => all, gone: (l) => void all.splice(all.indexOf(l), 1) }, forces: { clear: () => void forces++ }, fleet, fires });
  expect(fires).toEqual([]);
  expect(all).toEqual([{ burnt: false }]);
  expect(forces).toBe(1);
  expect(fleet).toEqual([{ craft: { wrecked: true }, wreckedAt: -Infinity }, { craft: { wrecked: false } }]); // (cleared away straight off, and another's put there)
});
