import * as THREE from "three";
import { expect, test } from "vitest";
import { newAircraft } from "../air/flight";
import { OWN_BODIES } from "../player/vehicleMesh";
import { buildObstacleIndex } from "../world/obstacles";
import type { Deed } from "./deeds";
import { CANNON, HAND_ROUNDS, ROCKETS, armedAircraft, createMounted } from "./mounted";
import { solidAhead } from "./rays";
import { response } from "./response";

type P = { x: number; y: number; z: number };
/** A range: what's on it, and a tank at the origin facing north (-z), the camera behind it looking along `yaw`, `pitch`. */
const range = (o: { cars?: P[]; hostiles?: P[]; people?: P[]; wall?: number[]; high?: number; parked?: (P & { r: number; theirs?: boolean })[]; did?: (d: Deed) => void; water?: number } = {}) => {
  const licks: P[] = [], fires: P[] = [], bursts: P[] = [], blasts: P[] = [], cars = [...(o.cars ?? [])], shown: THREE.Object3D[] = [];
  const index = o.wall ? buildObstacleIndex([o.wall], 32) : undefined;
  const mounted = createMounted({
    add: (m) => shown.push(m),
    ground: () => 0,
    solids: () => (index ? { index, spans: new Map([[o.wall!, { bottom: 0, top: o.high ?? 8 }]]) } : undefined),
    cars: () => cars,
    wreckCar: (i) => void cars.splice(i, 1),
    parked: () => (o.parked ?? []).map((p) => ({ ...p, wreck: () => {} })),
    water: () => o.water,
    combat: { blast: (at) => void blasts.push({ ...at }), scorch: (at) => void licks.push({ ...at }), hostiles: () => o.hostiles ?? [], standing: () => o.people ?? [] },
    explode: (x, y, z) => bursts.push({ x, y, z }),
    burn: (at) => fires.push({ ...at }),
    sound: () => {},
    did: o.did,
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
  return { mounted, licks, bursts, blasts, cars, look, run, tank, camera, shown, fires, wait, send };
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

/** A camera at your shoulder looking at `at`. */
const eyeOn = (camera: THREE.Camera, at: P) => {
  camera.position.set(0, 1.6, 0);
  camera.lookAt(at.x, at.y, at.z);
  camera.updateMatrixWorld();
  return camera;
};

test("a homing missile locks on to what you point it near, says so, and goes after it round the sky", () => {
  const quarry = { x: 30, y: 45, z: -80 }, { mounted, camera, blasts, send, wait } = range({ hostiles: [quarry] });
  mounted.step(1 / 60, 1, undefined, eyeOn(camera, { x: 22, y: 45, z: -80 }));
  expect(mounted.locked()).toMatchObject([{ shape: "lock", at: { x: 30, z: -80 } }]);
  send("missile", camera.getWorldDirection(new THREE.Vector3()));
  for (let i = 0; i < 400 && !blasts.length; i++) {
    quarry.x += 0.5; // (flying across at 30 m/s)
    quarry.z -= 0.2;
    wait(1 / 60);
  }
  expect(Math.hypot(blasts[0].x - quarry.x, blasts[0].y - quarry.y, blasts[0].z - quarry.z)).toBeLessThan(HAND_ROUNDS.missile.radius);
});

test("a homing missile runs down the jets sent after you on the ground, whichever way they're flying", () => {
  const hostiles: P[] = [], r = range({ hostiles }), sent = response(new THREE.Scene(), () => 0);
  let t = 0, hits = 0;
  const SHOTS = 10;
  const fly = () => {
    sent.update(5, { x: 0, y: 0, z: 0 }, false, true, (t += 1 / 30), 1 / 30, () => false, () => {});
    hostiles.splice(0, hostiles.length, sent.aloft()[1]); // (a fighter)
  };
  for (let shot = 0; shot < SHOTS; shot++) {
    for (let i = 0; i < 70; i++) fly();
    r.mounted.step(0, t, undefined, eyeOn(r.camera, hostiles[0]));
    expect(r.mounted.locked().length).toBe(1);
    r.send("missile", r.camera.getWorldDirection(new THREE.Vector3()));
    const before = r.blasts.length;
    for (let i = 0; i < 330 && r.blasts.length === before; i++) (fly(), r.wait(1 / 30));
    const b = r.blasts[before], j = hostiles[0];
    if (b && Math.hypot(b.x - j.x, b.y - j.y, b.z - j.z) < HAND_ROUNDS.missile.radius) hits++;
  }
  expect(hits).toBeGreaterThanOrEqual(8);
});

test("it locks on to cars too, not through a building, nor what's well off your aim; and put away, on to nothing", () => {
  const car = { x: 0, y: 0, z: -60 }, step = (r: ReturnType<typeof range>, at: P) => (r.mounted.step(1 / 60, 1, undefined, eyeOn(r.camera, at)), r.mounted.locked().length);
  expect(step(range({ cars: [car] }), { x: 2, y: 1, z: -60 })).toBe(1);
  expect(step(range({ cars: [car] }), { x: 30, y: 1, z: -60 })).toBe(0);
  expect(step(range({ cars: [car], wall: [-20, -30, 20, -30, 20, -34, -20, -34] }), { x: 0, y: 1, z: -60 })).toBe(0);
  const r = range({ cars: [car] });
  step(r, car);
  r.wait(1 / 60);
  expect(r.mounted.locked()).toEqual([]);
});

test("a homing missile with nothing to go after flies straight", () => {
  const { send, wait, blasts } = range({ wall: [-20, -100, 20, -100, 20, -110, -20, -110] });
  send("missile", new THREE.Vector3(0, 0, -1));
  wait(3);
  expect(blasts[0].z).toBeCloseTo(-100, 0);
});

test("a flamethrower's flame reaches a dozen metres, burns who it meets and what it lands on, with no explosion", () => {
  const { send, wait, licks, blasts, bursts } = range({ people: [{ x: 0, y: 0, z: -8 }] });
  send("flame", new THREE.Vector3(0, 0, -1));
  wait(1.5);
  expect(licks.length).toBe(1);
  expect(licks[0].z).toBeLessThan(-6);
  expect(blasts.length).toBe(0);
  expect(bursts.length).toBe(0);
  const far = range({ people: [{ x: 0, y: 0, z: -25 }] });
  far.send("flame", new THREE.Vector3(0, 0, -1));
  far.wait(1.5);
  expect(far.licks.length).toBe(0);
  const wall = range({ wall: [-20, -5, 20, -5, 20, -9, -20, -9] });
  for (let i = 0; i < 12; i++) wall.send("flame", new THREE.Vector3(0, 0, -1)), wall.wait(0.07);
  wall.wait(1);
  expect(wall.fires.length).toBeGreaterThan(0);
  // (nothing's left burning on water)
  const sea = range({ water: 0.4 });
  for (let i = 0; i < 12; i++) sea.send("flame", new THREE.Vector3(0, -0.4, -1)), sea.wait(0.07);
  sea.wait(1);
  expect(sea.licks.length).toBeGreaterThan(0);
  expect(sea.fires.length).toBe(0);
});

test("a car's on fire after a second or two in the flames, and goes up", () => {
  const { send, wait, cars, bursts } = range({ cars: [{ x: 0, y: 0, z: -7 }] });
  for (let i = 0; i < 6; i++) send("flame", new THREE.Vector3(0, -0.05, -1)), wait(0.07);
  expect(cars.length).toBe(1);
  for (let i = 0; i < 24; i++) send("flame", new THREE.Vector3(0, -0.05, -1)), wait(0.07);
  expect(cars.length).toBe(0);
  expect(bursts.length).toBe(1);
});

test("another player's tank in the flames takes the harm of them, with no explosion each time", () => {
  const told: Deed[] = [], { send, wait, bursts, blasts } = range({ parked: [{ x: 0, y: 1, z: -7, r: 3, theirs: true }], did: (d) => told.push(d) });
  for (let i = 0; i < 60; i++) send("flame", new THREE.Vector3(0, -0.05, -1)), wait(0.07);
  const harm = told.filter((d) => d.is === "burst" && d.harm);
  expect(harm.length).toBeGreaterThan(2);
  expect(harm.every((d) => d.is === "burst" && d.round === "flame")).toBe(true);
  expect(bursts.length).toBe(0);
  expect(blasts.length).toBe(0); // (nor to whoever's stood by it)
  // and in their game: the tank's harm is roadDamage's to do; nobody by it's blown up
  const there = range();
  for (const d of harm) if (d.is === "burst") there.mounted.theirs(d, "Dai", 1, "Killed by Dai");
  expect([there.bursts, there.blasts]).toEqual([[], []]);
});

test("a mine lies where it's dropped till someone comes near it, and isn't set off by what's already there", () => {
  const passer = { x: 40, y: 0, z: -3 }, parked = { x: 2.6, y: 0, z: -4 }, { send, wait, bursts } = range({ people: [passer], cars: [parked] });
  send("mine", new THREE.Vector3(0, 0, -1));
  wait(30);
  expect(bursts.length).toBe(0);
  for (let i = 0; i < 60 * 40 && !bursts.length; i++) (passer.x -= 1.4 / 60), wait(1 / 60);
  expect(bursts.length).toBe(1);
  expect(passer.x).toBeLessThan(6);
  expect(passer.x).toBeGreaterThan(-3);
});

test("explosions do real damage: a car a few metres off goes up too, not only the one that's hit", () => {
  const { send, wait, cars } = range({ cars: [{ x: 0, y: 0, z: -60 }, { x: 7, y: 0, z: -60 }, { x: 30, y: 0, z: -60 }], wall: [-3, -61, 3, -61, 3, -64, -3, -64] });
  send("rocket", new THREE.Vector3(0, -0.01, -1));
  wait(2);
  expect(cars.map((c) => c.x)).toEqual([30]);
  for (const r of [CANNON, ROCKETS, HAND_ROUNDS.rocket, HAND_ROUNDS.missile]) expect(r.harm * (1 - 6 / r.radius), "dead at 6 m").toBeGreaterThan(100);
  expect(HAND_ROUNDS.grenade.harm * (1 - 5 / HAND_ROUNDS.grenade.radius), "a grenade, at 5 m").toBeGreaterThan(100);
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

test("what you fire is told to the others, and another's does here what it did there", () => {
  const told: Deed[] = [], there = range({ cars: [{ x: 0, y: 0, z: -30 }], people: [{ x: 0, y: 0, z: -30 }], wall: [-20, -100, 20, -100, 20, -110, -20, -110] });
  const here = range({ wall: [-20, -100, 20, -100, 20, -110, -20, -110], did: (d) => told.push(d) });
  here.look(0, 0);
  here.run(1);
  here.run(1, true);
  expect(told.map((d) => d.is)).toEqual(["round", "sound", "burst"]);
  const [off, , burst] = told as [Deed & { is: "round" }, Deed, Deed & { is: "burst" }];
  expect(burst.at[2]).toBeCloseTo(-100, 0);
  expect(burst.id).toBe(off.id);
  there.mounted.theirs(off, "Dai", 0);
  there.wait(0.1);
  const shell = there.shown.find((o) => o.name === "shell")!;
  expect(shell.visible && shell.position.z).toBeLessThan(-20);
  there.wait(1);
  expect([shell.visible, there.bursts, there.blasts, there.cars.length]).toEqual([false, [], [], 1]);
  there.mounted.theirs(burst, "Dai", 1);
  expect(there.bursts).toHaveLength(1);
  // a grenade lies where it's come to rest till it goes off
  here.send("grenade", new THREE.Vector3(0, 0, -1));
  there.mounted.theirs(told[3] as typeof off, "Dai", 1.1);
  there.wait(2.5);
  expect(there.shown.find((o) => o.name === "thrown:grenade")!.visible).toBe(true);
  here.wait(3.2);
  there.mounted.theirs(told[told.length - 1] as typeof burst, "Dai", 3.6);
  there.wait(0.1);
  expect(there.shown.find((o) => o.name === "thrown:grenade")!.visible).toBe(false);
  // (whoever and whatever's near where they went off is hurt in this game by them going off, not by where they went)
  expect([there.bursts.length, there.blasts.length]).toEqual([2, 2]);
  // a petrol bomb's fires, and nothing burst
  there.mounted.theirs({ is: "burst", round: "petrol", at: [5, 0, 5] }, "Dai", 4);
  expect([there.fires.length, there.bursts.length]).toEqual([5, 2]);
});
