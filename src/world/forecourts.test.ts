import * as THREE from "three";
import { afterEach, expect, test } from "vitest";
import { GOD_DEFAULTS, type GodState } from "../game/god";
import type { Building } from "./buildings";
import { clearDevastation, devastate, stepDevastation } from "./devastation";
import { type Tanked, createForecourts, layForecourt } from "./forecourts";
import { type ObstacleIndex, buildObstacleIndex, insideAny } from "./obstacles";
import { shopFronts } from "./shopFronts";

afterEach(clearDevastation);
const rect = (x: number, z: number, w: number, d: number) => [x, z, x + w, z, x + w, z + d, x, z + d];
/** A petrol station's shop, its door in the wall that faces -z. */
const SHOP: Building = { id: 5, kind: "fuel", name: "Longmile Fuels", base: 0, top: 4, floor: 0, points: rect(0, 0, 14, 10), door: [7, 0] };
const [FRONT] = shopFronts([SHOP]);
const inShop = (x: number, z: number) => x >= 0 && x <= 14 && z >= 0 && z <= 10;
const GOD = { ...GOD_DEFAULTS, on: false } as GodState;

function game(wallet = { cash: 200 }, others: Building[] = [], road: (x: number, z: number) => boolean = () => false) {
  const scene = new THREE.Group(), said: string[] = [];
  let solids: ObstacleIndex = buildObstacleIndex([SHOP.points], 32);
  const f = createForecourts({ add: (m) => scene.add(m), remove: (m) => scene.remove(m), ground: () => 0, taken: road, inside: (x, z) => insideAny(x, z, solids), solids: () => solids, say: (t) => said.push(t) });
  f.set([FRONT], [SHOP, ...others]);
  const run = (seconds: number, car?: Tanked, god = GOD) => { for (let k = 0; k < seconds * 30; k++) f.step(1 / 30, car ?? { x: 7, z: -30 }, car, wallet, god); };
  return { ...f, scene, said, wallet, run, solids: () => solids, afresh: () => (solids = buildObstacleIndex([SHOP.points], 32)) };
}

test("it's out in front of the door, clear of the shop and of the road", () => {
  const f = layForecourt(FRONT, [], (x, z) => !inShop(x, z) && z > -22, () => 0)!;
  expect(f.own).toBe(true);
  expect(f.pumps).toHaveLength(2);
  expect(f.z).toBeLessThan(-5);
  expect(f.z).toBeGreaterThan(-18);
  expect(Math.abs(f.ax)).toBeCloseTo(1); // (its long side along the shop's front)
});
test("no room, no forecourt: a road at the door, or a hillside", () => {
  expect(layForecourt(FRONT, [], (_x, z) => z > -6, () => 0)).toBeUndefined();
  expect(layForecourt(FRONT, [], (x, z) => !inShop(x, z), (_x, z) => z * 0.4)).toBeUndefined();
});
test("under the map's own canopy there are only pumps to add", () => {
  const roof: Building = { id: 6, kind: "roof", base: 0, top: 5, points: rect(-3, -20, 20, 9) };
  const f = layForecourt(FRONT, [roof], () => true, () => 0)!;
  expect(f.own).toBe(false);
  for (const p of f.pumps) expect(p.x > -3 && p.x < 17 && p.z > -20 && p.z < -11).toBe(true);
  expect(Math.hypot(f.pumps[0].x - f.pumps[1].x, f.pumps[0].z - f.pumps[1].z)).toBeGreaterThan(6);
});

test("the pumps are solid, in whatever index there is; gone with the shop, or with the town", () => {
  const g = game();
  g.run(0.1);
  expect(g.scene.children).toHaveLength(1);
  const [p] = g.placed()[0].pumps;
  expect(insideAny(p.x, p.z, g.solids())).toBe(true);
  g.afresh();
  expect(insideAny(p.x, p.z, g.solids())).toBe(false);
  g.run(0.1);
  expect(insideAny(p.x, p.z, g.solids())).toBe(true);
  devastate(7, -500, 5000);
  stepDevastation(3);
  g.run(0.1);
  expect(g.scene.children).toHaveLength(0);
  expect(insideAny(p.x, p.z, g.solids())).toBe(false);
});

const beside = (g: ReturnType<typeof game>, fuel: number, speed = 0): Tanked => {
  g.run(0.1);
  const [p] = g.placed()[0].pumps;
  return { x: p.x, z: p.z - 2.2, fuel, speed };
};
test("stop at a pump and it fills, and you've paid; going past, nothing", () => {
  const g = game(), car = beside(g, 0.4, 5);
  g.run(5, car);
  expect(car.fuel).toBe(0.4);
  car.speed = 0;
  g.run(9, car);
  expect(car.fuel).toBe(1);
  expect(g.wallet.cash).toBeCloseTo(200 - 42);
  expect(g.said).toEqual(["Filling up · drive off when you've had enough", "Filled up: £42.00"]);
  g.run(5, car);
  expect(g.said).toHaveLength(2);
});
test("drive off early and you pay for what you've had", () => {
  const g = game(), car = beside(g, 0);
  g.run(5.5, car);
  car.speed = 3;
  g.run(0.1, car);
  expect(car.fuel).toBeCloseTo(0.5, 1);
  expect(g.wallet.cash).toBeCloseTo(200 - car.fuel! * 70, 1);
  expect(g.said.at(-1)).toMatch(/^Filled up: £3\d\.\d\d$/);
});
test("only as far as your money goes; with none, none; and free with God Mode's money", () => {
  const poor = game({ cash: 7 }), car = beside(poor, 0);
  poor.run(12, car);
  expect(car.fuel).toBeCloseTo(0.1, 2);
  expect(poor.wallet.cash).toBeCloseTo(0, 1);
  const broke = game({ cash: 0 }), empty = beside(broke, 0);
  broke.run(12, empty);
  expect(empty.fuel).toBe(0);
  expect(broke.said).toEqual(["! Not enough cash for fuel."]);
  const rich = game({ cash: 50 }), tank = beside(rich, 0);
  rich.run(12, tank, { ...GOD, on: true, infiniteMoney: true, infiniteFuel: false } as GodState);
  expect(tank.fuel).toBe(1);
  expect(rich.wallet.cash).toBe(50);
});
