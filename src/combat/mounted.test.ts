import * as THREE from "three";
import { expect, test } from "vitest";
import { newAircraft } from "../air/flight";
import { OWN_BODIES } from "../player/vehicleMesh";
import { buildObstacleIndex } from "../world/obstacles";
import { CANNON, HAND_ROUNDS, ROCKETS, armedAircraft, createMounted } from "./mounted";
import { solidAhead } from "./rays";

type P = { x: number; y: number; z: number };
/** A range: what's on it, and a tank at the origin facing north (-z), the camera behind it looking along `yaw`, `pitch`. */
const range = (o: { cars?: P[]; hostiles?: P[]; wall?: number[]; high?: number } = {}) => {
  const fires: P[] = [], bursts: P[] = [], blasts: P[] = [], cars = [...(o.cars ?? [])], shown: THREE.Object3D[] = [];
  const index = o.wall ? buildObstacleIndex([o.wall], 32) : undefined;
  const mounted = createMounted({
    add: (m) => shown.push(m),
    ground: () => 0,
    solids: () => (index ? { index, spans: new Map([[o.wall!, { bottom: 0, top: o.high ?? 8 }]]) } : undefined),
    cars: () => cars,
    wreckCar: (i) => void cars.splice(i, 1),
    parked: () => [],
    combat: { blast: (at) => void blasts.push({ ...at }), hostiles: () => o.hostiles ?? [], standing: () => [] },
    explode: (x, y, z) => bursts.push({ x, y, z }),
    burn: (at) => fires.push({ ...at }),
    sound: () => {},
  });
  const camera = new THREE.PerspectiveCamera(), tank = new THREE.Group().add(OWN_BODIES.tank!());
  const look = (yaw: number, pitch: number) => {
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    camera.position.set(Math.sin(yaw) * 12, 4.5, Math.cos(yaw) * 12);
    camera.updateMatrixWorld();
  };
  let now = 0;
  const run = (seconds: number, fire = false, plane?: ReturnType<typeof newAircraft>, second = false) => {
    for (let t = 0; t < seconds; t += 1 / 60) mounted.step(1 / 60, (now += 1 / 60), { camera, fire, second, rapid: false, ...(plane ? { plane } : { tank: { mesh: tank } }) });
  };
  /** Nothing driven or flown: only what's been fired by hand. */
  const wait = (seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) mounted.step(1 / 60, (now += 1 / 60));
  };
  const send = (kind: keyof typeof HAND_ROUNDS, dir: THREE.Vector3) => mounted.send(kind, { x: 0, y: 1.4, z: 0 }, { x: 0, y: 1.6, z: 0 }, dir.normalize(), now);
  return { mounted, bursts, blasts, cars, look, run, tank, camera, shown, fires, wait, send };
};
const aimOf = (tank: THREE.Object3D) => {
  tank.updateWorldMatrix(true, true);
  return tank.getObjectByName("gunMount")!.getWorldDirection(new THREE.Vector3()).negate();
};

test("the turret swings round to where you look, no faster than a tank's does, and the gun lifts", () => {
  const { look, run, tank } = range();
  look(1.2, 0.05);
  run(0.5);
  const early = aimOf(tank);
  expect(Math.atan2(-early.x, -early.z)).toBeGreaterThan(0.2);
  expect(Math.atan2(-early.x, -early.z)).toBeLessThan(0.6);
  run(2);
  const d = aimOf(tank);
  expect(Math.atan2(-d.x, -d.z)).toBeCloseTo(1.2, 1);
  expect(d.y).toBeGreaterThan(0.02);
});

test("the gun stays on its mark as the hull turns under it", () => {
  const { look, run, tank } = range();
  look(0.5, 0);
  run(2);
  tank.rotation.y = 0.4;
  run(1);
  const d = aimOf(tank);
  expect(Math.atan2(-d.x, -d.z)).toBeCloseTo(0.5, 1);
});

test("a shell lands where it's aimed and bursts there; the next has to be loaded", () => {
  const { look, run, bursts, blasts } = range({ wall: [-20, -100, 20, -100, 20, -110, -20, -110] });
  look(0, 0);
  run(0.5);
  run(1, true);
  expect(bursts.length).toBe(1);
  expect(bursts[0].z).toBeCloseTo(-100, 0);
  expect(Math.abs(bursts[0].x)).toBeLessThan(1);
  expect(blasts.length).toBe(1);
  run(CANNON.wait, true);
  run(0.5);
  expect(bursts.length).toBe(2);
});

test("a shell clears a low wall it's aimed over, and wrecks a car it hits", () => {
  const over = range({ wall: [-20, -60, 20, -60, 20, -61, -20, -61], high: 1 });
  over.look(0, 0);
  over.run(0.5);
  over.run(1, true);
  expect(over.bursts.every((b) => b.z < -62)).toBe(true);
  const hit = range({ cars: [{ x: 0, y: 0, z: -80 }, { x: 60, y: 0, z: -80 }] });
  hit.look(0, -0.045);
  hit.run(0.5);
  hit.run(1, true);
  expect(hit.cars).toEqual([{ x: 60, y: 0, z: -80 }]);
});

test("the military aircraft carry rockets, the airliners don't", () => {
  expect((["fighter", "jumpjet", "helicopter", "light", "twinjet", "trijet"] as const).map(armedAircraft)).toEqual([true, true, true, false, false, false]);
});

test("a rocket goes where the aircraft's nose points, and only so far off it as you look about", () => {
  const { look, camera, run, bursts } = range({ wall: [-300, -400, 300, -400, 300, -410, -300, -410], high: 400 });
  const plane = newAircraft(0, 100, 0, () => 0, 0, "fighter");
  Object.assign(plane, { y: 100, grounded: false, speed: 100 });
  look(0, 0);
  camera.position.set(0, 104, 24);
  camera.updateMatrixWorld();
  run(0.1, true, plane);
  run(3, false, plane);
  expect(bursts.length).toBe(1);
  expect(Math.abs(bursts[0].x)).toBeLessThan(6);
  camera.rotation.set(0, 1.4, 0, "YXZ");
  camera.updateMatrixWorld();
  run(0.1, true, plane);
  run(4, false, plane);
  expect(Math.abs(bursts[1].x) / 400).toBeLessThan(0.5); // (looked 80 degrees round: nothing like that far off the nose)
});

test("rockets fly at the aircraft hunting you, and turn after them", () => {
  const quarry = { x: 60, y: 130, z: -500 };
  const { look, camera, run, blasts } = range({ hostiles: [quarry] });
  const plane = newAircraft(0, 100, 0, () => 0, 0, "jumpjet");
  Object.assign(plane, { y: 100, grounded: false, speed: 80 });
  look(0, 0);
  camera.position.set(0, 104, 24);
  camera.updateMatrixWorld();
  run(0.1, true, plane);
  for (let i = 0; i < 180 && !blasts.length; i++) {
    quarry.x += 1; // (flying across you at 60 m/s)
    run(1 / 60, false, plane);
  }
  expect(Math.hypot(blasts[0].x - quarry.x, blasts[0].y - quarry.y, blasts[0].z - quarry.z)).toBeLessThan(ROCKETS.radius);
});

test("solid ahead: the side of a building, over its roof, or the ground", () => {
  const f = [-5, -20, 5, -20, 5, -30, -5, -30], solids = { index: buildObstacleIndex([f], 32), spans: new Map([[f, { bottom: 0, top: 6 }]]) };
  const at = (y: number, dy: number) => solidAhead({ x: 0, y, z: 0 }, new THREE.Vector3(0, dy, -1).normalize(), 300, solids, () => 0);
  expect(at(2, 0)).toBeCloseTo(20, 1);
  expect(at(8, 0)).toBeUndefined();
  expect(at(8, -0.1)!, "down onto its roof").toBeGreaterThan(19.9);
  expect(at(8, -0.1)!).toBeLessThan(30.5);
  expect(at(20, -0.1)!, "the ground past it").toBeCloseTo(201, -1);
});

test("a rocket from the shoulder goes straight to what's in the middle of the screen, and wrecks a car there", () => {
  const { send, wait, bursts, cars } = range({ cars: [{ x: 0, y: 0, z: -80 }] });
  send("rocket", new THREE.Vector3(0, -0.01, -1));
  wait(2);
  expect(bursts.length).toBe(1);
  expect(bursts[0].z).toBeCloseTo(-78, -1);
  expect(cars.length).toBe(0);
});

test("a grenade's thrown in an arc, rolls to a stop and goes off when its fuse is up, not when it lands", () => {
  const { send, wait, bursts, blasts } = range();
  send("grenade", new THREE.Vector3(0, 0.3, -1));
  wait(HAND_ROUNDS.grenade.life - 0.3);
  expect(bursts.length).toBe(0);
  wait(0.6);
  expect(bursts.length).toBe(1);
  expect(blasts.length).toBe(1);
  expect(bursts[0].y).toBeLessThan(0.5);
  expect(bursts[0].z).toBeLessThan(-12);
  expect(bursts[0].z).toBeGreaterThan(-45);
});

test("a grenade bounces back off a wall", () => {
  const { send, wait, bursts } = range({ wall: [-20, -10, 20, -10, 20, -20, -20, -20] });
  send("grenade", new THREE.Vector3(0, 0.1, -1));
  wait(HAND_ROUNDS.grenade.life + 0.3);
  expect(bursts.length).toBe(1);
  expect(bursts[0].z).toBeGreaterThan(-10.1);
});

test("a petrol bomb breaks where it lands and leaves it burning, with no explosion", () => {
  const { send, wait, bursts, blasts, fires } = range();
  send("petrol", new THREE.Vector3(0, 0.2, -1));
  wait(3);
  expect(bursts.length).toBe(0);
  expect(blasts.length).toBe(1);
  expect(fires.length).toBeGreaterThan(2);
  expect(Math.hypot(fires[0].x - blasts[0].x, fires[0].z - blasts[0].z)).toBeLessThan(HAND_ROUNDS.petrol.radius);
});

test("a launched grenade drops as it goes, and goes off where it hits", () => {
  const { send, wait, bursts } = range();
  send("shell40", new THREE.Vector3(0, 0.2, -1));
  wait(4);
  expect(bursts.length).toBe(1);
  expect(bursts[0].z).toBeLessThan(-60);
  expect(bursts[0].z).toBeGreaterThan(-200);
});

test("a helibike has a minigun on the trigger and rockets on the other", () => {
  expect(armedAircraft("helibike")).toBe(true);
  const { mounted, run, look, shown, bursts } = range(), bike = newAircraft(0, 20, 0, () => 0, 0, "helibike");
  expect(mounted.named("helibike")).toBe("Minigun, rockets");
  bike.grounded = false;
  look(0, 0);
  run(0.1, true, bike);
  expect(bike.spin).toBeGreaterThan(0); // (the barrels turning, before the first shot)
  expect(shown.filter((o) => o.name === "bullet")).toHaveLength(0);
  run(1, true, bike);
  expect(shown.filter((o) => o.name === "bullet").length).toBeGreaterThan(10);
  expect(shown.filter((o) => o.name === "rocket")).toHaveLength(0);
  run(0.2, false, bike, true);
  expect(shown.filter((o) => o.name === "rocket").length).toBeGreaterThan(0);
  expect(bursts).toHaveLength(0);
});

test("its bullets fell people, but a car takes a second or so of them before it goes up", () => {
  const car = { x: 0, y: 0, z: -60 }, { run, look, cars, bursts, camera } = range({ cars: [car] }), bike = newAircraft(0, 1.2, 0, () => 0, 0, "helibike");
  bike.grounded = false;
  look(0, 0);
  camera.rotation.set(0, 0, 0);
  camera.updateMatrixWorld();
  run(0.45, true, bike);
  expect(cars).toHaveLength(1);
  run(2, true, bike);
  expect(cars).toHaveLength(0);
  expect(bursts.length).toBeGreaterThan(0);
});
