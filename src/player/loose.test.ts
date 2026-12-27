import * as THREE from "three";
import { expect, test } from "vitest";
import { firstHit } from "../combat/rays";
import { isWrecked } from "../world/wreck";
import { type Aboard, type Loose, createLoose, leanOf, wheelsOf } from "./loose";

const world = (o: Partial<Parameters<typeof createLoose>[0]> = {}) => {
  const seen: THREE.Object3D[] = [], out: Aboard[] = [], blasts: number[] = [];
  const loose = createLoose({
    add: (m) => void seen.push(m), remove: (m) => void seen.splice(seen.indexOf(m), 1), ground: () => 0, clear: (x, z) => ({ x, z }), rand: () => 0.4,
    letOut: (_, a) => void out.push(a), explode: (at) => void blasts.push(at.x), ...o,
  });
  const run = (seconds: number, me = { x: 0, z: 0 }) => {
    for (let t = 0; t < seconds; t += 1 / 60) loose.step(1 / 60, me);
  };
  return { loose, seen, out, blasts, run };
};
const at = (l: Loose) => [l.x, l.z].map((v) => +v.toFixed(3));

test("a car knocked on slides to a stop on its tyres, sooner sideways than along", () => {
  const { loose, run } = world();
  const along = loose.put({ kind: "hatchback", x: 0, z: 0, heading: 0, vz: -10 }), side = loose.put({ kind: "hatchback", x: 50, z: 0, heading: 0, vx: 10 });
  run(12);
  expect(along.vz).toBe(0);
  expect(-along.z).toBeGreaterThan(20);
  expect(side.x - 50).toBeGreaterThan(5);
  expect(side.x - 50).toBeLessThan(10);
});

test("run into another, that one's knocked on too, both dented where they met", () => {
  const { loose, run } = world();
  const a = loose.put({ kind: "hatchback", x: 0, z: 0, heading: 0, vz: -16 }), b = loose.put({ kind: "hatchback", x: 0, z: -8, heading: 0 });
  run(8);
  expect(b.z).toBeLessThan(-10);
  expect(a.damage).toBeGreaterThan(5);
  expect(b.damage).toBeGreaterThan(5);
  const press = (l: Loose) => l.look.marks().flatMap((m) => ("press" in m ? [m.press.at.z] : []))[0];
  expect(press(a)).toBeLessThan(-1.5); // (its nose)
  expect(press(b)).toBeGreaterThan(1.5); // (its tail)
});

test("a wall stops it, and dents it", () => {
  const { loose, run } = world({ clear: (x, z, r) => ({ x, z: Math.max(z, -20 + r) }) });
  const l = loose.put({ kind: "hatchback", x: 0, z: 0, heading: 0, vz: -18 });
  run(6);
  expect(l.z).toBeGreaterThan(-20 + l.length / 2 - 0.05);
  expect(l.damage).toBeGreaterThan(20);
  expect(l.look.has("bumper:front")).toBe(false);
});

test("stood still, whoever's in it is let out, once", () => {
  const { loose, out, run } = world();
  loose.put({ kind: "suv", x: 0, z: 0, heading: 0, vz: -5, aboard: { who: "driver", seats: 1 } });
  run(1);
  expect(out).toEqual([]);
  run(6);
  expect(out).toEqual([{ who: "driver", seats: 1 }]);
});

test("blown up, it's thrown, burnt out, and comes to rest on its wheels, a side or its roof, on the ground", () => {
  for (const r of [0.05, 0.3, 0.7, 0.95]) {
    const { loose, run } = world({ rand: () => r });
    const l = loose.put({ kind: "hatchback", x: 3, z: 0, heading: 0.4, aboard: { who: "driver", seats: 1 } });
    loose.blast({ x: 0, y: 0, z: 0 }, 9);
    run(0.3);
    expect(l.y).toBeGreaterThan(0.3);
    expect(isWrecked(l.drawn.mesh)).toBe(true);
    run(10);
    expect(l.air).toBe(false);
    expect(Math.abs(Math.sin(l.roll * 2))).toBeLessThan(0.05);
    const box = new THREE.Box3().setFromObject(l.drawn.mesh, true);
    expect(box.min.y).toBeGreaterThan(-0.4);
    expect(box.min.y).toBeLessThan(0.25);
    expect(l.aboard).toBeUndefined();
  }
});

test("a tank's hardly moved by what throws a car; and out past the blast nothing's touched", () => {
  const { loose, run } = world();
  const tank = loose.put({ kind: "tank", x: 5, z: 0, heading: 0 }), off = loose.put({ kind: "police", x: 40, z: 0, heading: 0 });
  loose.blast({ x: 0, y: 0, z: 0 }, 9);
  run(5);
  expect(Math.hypot(tank.x - 5, tank.z)).toBeLessThan(0.5);
  expect(at(off)).toEqual([40, 0]);
  expect(off.burnt).toBe(false);
});

test("done for, it burns a few seconds and goes up", () => {
  const { loose, blasts, run } = world();
  const l = loose.put({ kind: "hatchback", x: 0, z: 0, heading: 0 });
  loose.strike(l, 0, -1.9, 0, 1, 40);
  expect(l.damage).toBe(100);
  run(3);
  expect(blasts).toEqual([]);
  run(3);
  expect(blasts).toHaveLength(1);
  expect(l.burnt).toBe(true);
});

test("you can get into one that's stopped, on its wheels and not burnt out; taken, it's gone, and says how it looked", () => {
  const { loose, seen, run } = world();
  const l = loose.put({ kind: "police", x: 0, z: 0, heading: 0, vz: -4 });
  expect(loose.beside({ x: 1.6, z: 0 }, 2.6)).toBeUndefined();
  run(5);
  loose.strike(l, l.x, l.z - 1.9, 0, 1, 9);
  const by = loose.beside({ x: l.x + 1.6, z: l.z }, 2.6)!;
  expect(by.l).toBe(l);
  const { marks, damage } = loose.take(l);
  expect(marks.length).toBeGreaterThan(0);
  expect(damage).toBeGreaterThan(0);
  expect(loose.list()).toEqual([]);
  expect(seen.filter((o) => o.name !== "come off")).toEqual([]);
});

test("what comes off bounces and lies on the ground, and is cleared away in the end", () => {
  const { loose, seen, run } = world();
  const l = loose.put({ kind: "hatchback", x: 0, z: 0, heading: 0 });
  loose.strike(l, 0, -1.9, 0, 1, 14);
  expect(loose.pieces()).toBe(1);
  run(8);
  const piece = seen.find((o) => o.name === "come off")!, box = new THREE.Box3().setFromObject(piece, true);
  expect(box.min.y).toBeGreaterThan(-0.05);
  expect(box.min.y).toBeLessThan(0.12);
  run(40);
  expect(loose.pieces()).toBe(0);
});

test("no more than so many are kept, but the parked ones always are; and those left far behind go", () => {
  const { loose, run } = world();
  const parked = loose.put({ kind: "police", x: 5, z: 0, heading: 0, place: "a" });
  for (let k = 0; k < 20; k++) loose.put({ kind: "hatchback", x: 10 * k, z: 30, heading: 0 });
  expect(loose.list().length).toBeLessThanOrEqual(16);
  expect(loose.list()).toContain(parked);
  run(0.1, { x: 5000, z: 0 });
  expect(loose.list()).toEqual([parked]);
});

test("flat tyres let their corner down: both on the left, it leans left; both at the front, its nose is down", () => {
  expect(leanOf(1 | 4, 1.5, 2.4).roll).toBeLessThan(0);
  expect(leanOf(1 | 2, 1.5, 2.4).pitch).toBeLessThan(0);
  expect(leanOf(15, 1.5, 2.4)).toMatchObject({ pitch: 0, roll: 0 });
  expect(leanOf(15, 1.5, 2.4).drop).toBeGreaterThan(0.04);
  expect(wheelsOf("tank")).toEqual([]);
  expect(wheelsOf("suv")[1].x).toBeGreaterThan(wheelsOf("hatchback")[1].x);
});

test("a parked car's tyre shot out lets that corner down there and then, and a second does more", () => {
  const { loose, run } = world();
  const l = loose.put({ kind: "police", x: 0, z: 0, heading: 0, parked: true } as Parameters<typeof loose.put>[0]);
  run(1);
  const up = l.drawn.mesh.position.y;
  loose.shot(l, { x: -0.8, y: 0.3, z: -1.2 }, { x: 1, y: 0, z: 0 }, 30);
  run(0.1);
  const one = l.drawn.mesh.position.y;
  expect(up - one).toBeGreaterThan(0.015);
  expect(l.drawn.mesh.rotation.z).not.toBe(0);
  loose.shot(l, { x: -0.8, y: 0.3, z: 1.2 }, { x: 1, y: 0, z: 0 }, 30);
  expect(l.drawn.mesh.position.y).toBeLessThan(one);
});

test("a bullet breaks a car's window and goes on through where it was, to whatever's behind", () => {
  const scene = new THREE.Group(), { loose } = world({ add: (m) => void scene.add(m) });
  const l = loose.put({ kind: "police", x: 0, z: 0, heading: 0 });
  const fire = () => {
    const [box] = loose.boxes(), hit = firstHit({ x: -10, y: 1.2, z: 0.1 }, { x: 1, y: 0, z: 0 }, 60, [], () => 0, undefined, undefined, [box]);
    return { x: hit.kind === "vehicle" ? hit.distance - 10 : Infinity, met: hit.kind === "vehicle" ? box.shot!({ x: hit.distance - 10, y: 1.2, z: 0.1 }, { x: 1, y: 0, z: 0 }, 30) : undefined };
  };
  const first = fire();
  expect(first.met).toBe("glass");
  expect(l.look.has("glass:left")).toBe(false);
  expect(fire().x).toBeGreaterThan(first.x + 0.2);
});
