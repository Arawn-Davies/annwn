import * as THREE from "three";
import { expect, test } from "vitest";
import type { Unit } from "../combat/pursuit";
import type { Vehicle } from "../npc/traffic";
import { buildCarMesh, setCarKind } from "./carMesh";
import { newCar } from "./car";
import { type CarKind, fitCar } from "./carKinds";
import type { Aboard } from "./loose";
import { plainVehicle } from "./plainVehicle";
import { type Yours, createRoadDamage } from "./roadDamage";

const V = (kind: CarKind, colour = 0x224466): Vehicle => ({ kind, colour, speed: 0, parked: 0, from: 0, to: 1, along: 0, y: 0 }) as unknown as Vehicle;

function street(cars: { v: Vehicle; x: number; z: number; heading: number }[] = [], units: Partial<Unit>[] = []) {
  const carMesh = buildCarMesh(), out: Aboard[] = [], blasts: { x: number; z: number }[] = [], heard: string[] = [];
  const vehicles = cars.map((c) => c.v), poses = cars.map(({ x, z, heading }) => ({ x, z, heading }));
  const list = units.map((u) => ({ y: 0, speed: 0, heading: 0, crew: 2, drawn: plainVehicle(u.kind!), ...u }) as Unit);
  const roads = createRoadDamage({
    add: () => {}, remove: () => {}, ground: () => 0, clear: (x, z) => ({ x, z }), sound: (n) => void heard.push(n), shards: () => {}, explode: (at) => void blasts.push(at), burn: () => {},
    letOut: (_at, _w, who) => void out.push(who), carMesh, rand: () => 0.4,
    traffic: () => ({ vehicles, poses: () => poses, remove: (i) => (vehicles.splice(i, 1), void poses.splice(i, 1)), meshes: [] }),
    units: () => ({ list: () => list, take: (u: Unit) => void list.splice(list.indexOf(u), 1) }),
  });
  const mine = (kind: CarKind = "hatchback", unbreakable = false): Yours => {
    setCarKind(carMesh, kind);
    const car = newCar(0, 0, 0);
    fitCar(car, kind);
    return { car, kind, driven: true, unbreakable };
  };
  const run = (y: Yours, seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      y.car.x += (-Math.sin(y.car.heading) * y.car.speed) / 60;
      y.car.z += (-Math.cos(y.car.heading) * y.car.speed) / 60;
      roads.collide(y);
      roads.look(y);
      roads.step(1 / 60, y.car);
    }
  };
  return { roads, mine, run, vehicles, list, out, blasts, heard, carMesh };
}

test("a car in the traffic you run into is knocked out of it: both dented, you slowed, its driver out once it's stopped", () => {
  const s = street([{ v: V("hatchback"), x: 0, z: -9, heading: 0 }]), y = s.mine();
  y.car.speed = 17;
  run1(s, y, 1);
  expect(s.vehicles).toHaveLength(0);
  const [l] = s.roads.loose.list();
  expect(l.look.battered).toBe(true);
  expect(y.car.damage).toBeGreaterThan(5);
  expect(y.car.speed).toBeLessThan(12);
  expect(y.car.speed).toBeGreaterThan(0);
  expect(s.roads.own.battered).toBe(true);
  expect(y.car.crash).toBeGreaterThan(4);
  expect(s.roads.hitSomeone()).toBe(true);
  expect(s.roads.hitSomeone()).toBe(false);
  y.car.speed = 0;
  run1(s, y, 8);
  expect(s.out).toEqual([{ who: "driver", seats: 1 }]);
});
const run1 = (s: ReturnType<typeof street>, y: Yours, t: number) => s.run(y, t);

test("a touch at walking pace stops it and you, and dents nothing", () => {
  const s = street([{ v: V("suv"), x: 0, z: -5, heading: 0 }]), y = s.mine();
  y.car.speed = 1.6;
  s.run(y, 2);
  expect(s.vehicles).toHaveLength(1);
  expect(s.vehicles[0].parked).toBeGreaterThan(0);
  expect(y.car.z).toBeGreaterThan(-1.4);
  expect(s.roads.own.battered).toBe(false);
});

test("a tank rolls on over the traffic, hardly slowed; a car stops dead against a tank", () => {
  const s = street([{ v: V("hatchback"), x: 0, z: -9, heading: 0.4 }]), y = s.mine("tank");
  y.car.speed = 10;
  s.run(y, 1);
  expect(s.vehicles).toHaveLength(0);
  expect(y.car.speed).toBeGreaterThan(9);
  const t = street(), c = t.mine();
  t.roads.loose.put({ kind: "tank", x: 0, z: -10, heading: 0 });
  c.car.speed = 17;
  t.run(c, 1);
  expect(c.car.speed).toBeLessThan(2);
  expect(c.car.damage).toBeGreaterThan(20);
});

test("in God Mode nothing's done to yours, and what's hit fast goes up", () => {
  const s = street([{ v: V("hatchback"), x: 0, z: -9, heading: 0 }]), y = s.mine("hatchback", true);
  y.car.speed = 25;
  s.run(y, 0.8);
  expect(y.car.damage).toBe(0);
  expect(s.roads.own.battered).toBe(false);
  expect(s.blasts).toHaveLength(1);
  expect(s.roads.loose.list()[0].burnt).toBe(true);
  expect(y.car.speed).toBeGreaterThan(23);
});

test("a police car rammed hard is out of the chase, and its crew get out of it", () => {
  const s = street([], [{ kind: "police", x: 0, z: -9 }]), y = s.mine();
  y.car.speed = 20;
  s.run(y, 1);
  expect(s.list).toHaveLength(0);
  y.car.speed = 0;
  s.run(y, 9);
  expect(s.out).toEqual([{ who: "police", seats: 2 }]);
});

test("shot at: its tyres go down, its glass breaks, and enough of it sets it alight and it goes up", () => {
  const s = street([], [{ kind: "police", x: 20, z: 0, heading: 0 }]), y = s.mine();
  s.run(y, 0.02);
  const [box] = s.roads.boxes([], []);
  box.shot!({ x: 19.3, y: 0.3, z: -1.2 }, { x: 1, y: 0, z: 0 }, 34);
  const [l] = s.roads.loose.list();
  expect(s.list).toHaveLength(0); // (a flat tyre, and it's going nowhere)
  expect(l.look.flats).toBe(1);
  const again = s.roads.boxes([], [])[0];
  again.shot!({ x: 19.2, y: 1.2, z: 0 }, { x: 1, y: 0, z: 0 }, 34);
  expect(s.heard).toContain("smash");
  for (let k = 0; k < 60; k++) again.shot!({ x: 19.2, y: 0.8, z: 0.4 }, { x: 1, y: 0, z: 0 }, 34);
  s.run(y, 7);
  expect(s.blasts).toHaveLength(1);
  expect(l.burnt).toBe(true);
});

test("a hole in a car in the traffic stays with it once it's been knocked out of the traffic", () => {
  const s = street([{ v: V("suv"), x: 10, z: 0, heading: 1 }]), y = s.mine();
  s.run(y, 0.02);
  const box = s.roads.boxes([], [])[0];
  box.shot!({ x: 10, y: 0.8, z: 0 }, { x: 1, y: 0, z: 0 }, 34);
  const m = box.place!()!, at = new THREE.Vector3().setFromMatrixPosition(m);
  expect(at.x).toBeCloseTo(10, 0);
  s.roads.loose.gone(s.roads.loose.list()[0]);
  expect(box.place!()).toBeUndefined();
});

test("yours after getting into a battered one looks as it did; mended, it's as new; and one that comes damaged is dented", () => {
  const s = street(), y = s.mine();
  s.run(y, 0.02);
  const l = s.roads.loose.put({ kind: "hatchback", x: 6, z: 0, heading: 0 });
  s.roads.loose.strike(l, 6, -1.9, 0, 1, 15);
  const damage = l.damage;
  s.roads.take(l);
  const next = s.mine();
  s.run(next, 0.02);
  expect(next.car.damage).toBe(damage);
  expect(s.roads.own.has("bumper:front")).toBe(false);
  next.car.damage = 0;
  s.run(next, 0.02);
  expect(s.roads.own.battered).toBe(false);
  const old = s.mine();
  old.car.damage = 60;
  s.run(old, 0.02);
  expect(s.roads.own.battered).toBe(true);
});

test("a wall you hit dents the end that hit it", () => {
  const s = street(), y = s.mine();
  s.run(y, 0.02);
  y.car.struck = { x: 0, z: 1, speed: 14 }; // (pushed back south: its nose)
  s.run(y, 0.02);
  const press = s.roads.own.marks().find((m) => "press" in m) as { press: { at: { z: number } } };
  expect(press.press.at.z).toBeLessThan(-1.5);
  expect(y.car.struck).toBeUndefined();
});

test("stood at the back of a tank it's the tank you'd take, though the middle of your own car's nearer", () => {
  const { roads, mine } = street(), y = mine();
  roads.loose.put({ kind: "tank", x: 0, z: -5, heading: 0 });
  Object.assign(y.car, { x: 3.6, z: 0 });
  const tank = roads.beside({ x: 0, z: -0.6 }, y);
  expect(tank?.l.kind).toBe("tank");
  expect(tank!.d).toBeLessThan(2);
  expect(roads.beside({ x: 2.3, z: 0 }, y)).toBeUndefined(); // at your own car's door
  expect(roads.beside({ x: 0, z: -0.6 })?.l.kind).toBe("tank");
});
