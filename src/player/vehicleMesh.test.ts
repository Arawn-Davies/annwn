import * as THREE from "three";
import { expect, test } from "vitest";
import { type Car, newCar, stepCar } from "./car";
import { CAR_KINDS, type CarKind, ROAD_KINDS, fitCar, reachOf, sizeOf, spawnAhead } from "./carKinds";
import { buildCarMesh, flashBlues, seatOf, setCarKind, turnCarWheels } from "./carMesh";
import { driveStep } from "./drive";
import { OWN_BODIES } from "./vehicleMesh";

const kinds = Object.keys(CAR_KINDS) as CarKind[];
/** What's showing of the car, life-size. */
function shown(root: THREE.Object3D): { size: THREE.Vector3; box: THREE.Box3; triangles: number; meshes: number } {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  let triangles = 0, meshes = 0;
  root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.parent?.name === "nitro" || m.name === "aerial" || m.name === "gun") return;
    m.geometry.computeBoundingBox();
    box.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld));
    triangles += (m.geometry.index?.count ?? m.geometry.getAttribute("position").count) / 3;
    meshes++;
  });
  return { size: box.getSize(new THREE.Vector3()), box, triangles, meshes };
}

test("each kind of road vehicle is its own size, stands on the ground, and changes back to a car", () => {
  const root = buildCarMesh();
  setCarKind(root, "hatchback");
  const car = shown(root);
  // [width, height, length], metres
  const real: Partial<Record<CarKind, [number, number, number]>> = { swat: [2.7, 2.75, 6.1], jeep: [2, 1.95, 4.6], apc: [2.95, 3, 7.7], tank: [3.5, 2.7, 8], bus: [2.9, 3.7, 11.6], coach: [2.9, 3.7, 11.6], fireengine: [2.9, 3.3, 8], ambulance: [2.6, 2.9, 6.2], tug: [2.4, 2.1, 4.3], police: [2, 1.8, 4.6] };
  for (const [kind, [w, h, l]] of Object.entries(real) as [CarKind, [number, number, number]][]) {
    setCarKind(root, kind);
    const s = shown(root);
    expect(Math.abs(s.size.x - w), `${kind}'s width ${s.size.x}`).toBeLessThan(0.45);
    expect(Math.abs(s.size.y - h), `${kind}'s height ${s.size.y}`).toBeLessThan(0.45);
    expect(Math.abs(s.size.z - l), `${kind}'s length ${s.size.z}`).toBeLessThan(0.7);
    expect(Math.abs(s.box.min.y), `${kind} stands on the ground`).toBeLessThan(0.05);
    expect(s.triangles, kind).toBeLessThan(28000);
    expect(s.meshes, kind).toBeLessThan(48);
  }
  setCarKind(root, "hatchback");
  const again = shown(root);
  expect(again.triangles).toBe(car.triangles);
  expect(again.size.toArray()).toEqual(car.size.toArray());
});

test("the tank is no longer a few boxes: tracks round its wheels, a turret and a gun out past its nose", () => {
  const root = buildCarMesh();
  setCarKind(root, "tank");
  const tank = root.getObjectByName("vehicle:tank")!;
  let wheels = 0;
  tank.traverse((o) => o.name === "wheel" && wheels++);
  expect(wheels).toBeGreaterThanOrEqual(12);
  for (const n of ["hull", "tracks", "turret", "gun"]) expect(tank.getObjectByName(n), n).toBeDefined();
  expect(shown(root).triangles).toBeGreaterThan(5000);
  const gun = new THREE.Box3().setFromObject(tank.getObjectByName("gun")!), hull = new THREE.Box3().setFromObject(tank.getObjectByName("hull")!);
  expect(gun.min.z).toBeLessThan(hull.min.z - 1);
});

test("the police car's blue lights flash in turn while it's driven, and are off when it's parked", () => {
  const root = buildCarMesh();
  setCarKind(root, "police");
  // (a bright copy of each side, shown and hidden: the native games draw any glow after dark in a window's warm colour,
  // and never hear of its strength changing)
  const lit = () => ["blueLeftLit", "blueRightLit"].map((n) => (root.getObjectByName(n) as THREE.Mesh).visible);
  const seen = new Set<string>();
  for (let t = 0; t < 2; t += 1 / 60) {
    flashBlues(root, true, t);
    seen.add(lit().join());
  }
  expect(seen.has("true,false") && seen.has("false,true")).toBe(true);
  flashBlues(root, false, 3);
  expect(lit()).toEqual([false, false]);
});

test("the wheels of a big vehicle turn as it moves", () => {
  const root = buildCarMesh();
  setCarKind(root, "bus");
  const wheel = root.getObjectByName("vehicle:bus")!.getObjectByName("wheel")!;
  turnCarWheels(root, 0.25, 0);
  expect(wheel.rotation.x).toBeCloseTo(-0.25 / 0.5, 3);
});

test("you sit in each of them, not under the ground or over the roof", () => {
  const root = buildCarMesh();
  for (const k of kinds) {
    setCarKind(root, k);
    const eye = seatOf(k)[1] + 1.69, top = shown(root).box.max.y;
    expect(eye, k).toBeGreaterThan(0.9);
    expect(eye, k).toBeLessThan(top + 0.4);
  }
});

const flat = () => 0;
const drive = (kind: CarKind, input: Partial<{ throttle: number; steer: number }>, seconds: number, car: Car = newCar(0, 0, 0)) => {
  fitCar(car, kind);
  car.tune = CAR_KINDS[kind].power;
  car.unlimitedFuel = true;
  for (let i = 0; i < seconds * 60; i++) stepCar(car, { throttle: 0, steer: 0, handbrake: false, ...input }, 1 / 60, flat);
  return car;
};

test("a tank turns on the spot; a car doesn't", () => {
  const tank = drive("tank", { steer: 1 }, 2), car = drive("hatchback", { steer: 1 }, 2);
  expect(tank.heading).toBeLessThan(-0.8); // (to the right)
  expect(Math.hypot(tank.x, tank.z)).toBeLessThan(0.1);
  expect(car.heading).toBe(0);
});

test("each goes as fast as it should flat out, in mph", () => {
  const top = (k: CarKind) => drive(k, { throttle: 1 }, 90).speed * 2.237;
  for (const [k, lo, hi] of [["tank", 32, 40], ["tug", 12, 22], ["bus", 50, 65], ["coach", 58, 72], ["fireengine", 60, 78], ["ambulance", 80, 100], ["police", 115, 140]] as const) {
    expect(top(k), k).toBeGreaterThan(lo);
    expect(top(k), k).toBeLessThan(hi);
  }
});

test("a bus turns wider than a car, and its nose stops at a wall, not its middle", () => {
  const round = (k: CarKind) => {
    const c = drive(k, { throttle: 0.25, steer: 1 }, 6);
    return c.speed / Math.abs(drive(k, { throttle: 0.25, steer: 1 }, 1 / 60, { ...c }).heading - c.heading) / 60;
  };
  expect(round("bus")).toBeGreaterThan(round("hatchback") * 1.6);
  // a wall across the road at z = -30 (you're driving towards -z)
  const wall = (x: number, z: number, r: number) => ({ x, z: Math.max(z, -30 + r) });
  const bus = newCar(0, 0, 0);
  fitCar(bus, "bus");
  bus.unlimitedFuel = true;
  for (let i = 0; i < 60 * 12; i++) driveStep(bus, { throttle: 0.4, steer: 0, handbrake: false }, 1 / 60, flat, wall, bus.radius!);
  expect(bus.z - 11.5 / 2).toBeGreaterThan(-30.3);
  expect(bus.z).toBeLessThan(-20);
});

test("a tank hardly notices a wall that wrecks a car, and a car you get into next is a car again", () => {
  const hit = (k: CarKind) => {
    const c = newCar(0, 0, 0);
    fitCar(c, k);
    c.speed = 15;
    driveStep(c, { throttle: 0, steer: 0, handbrake: false }, 1 / 60, flat, (x, z, r) => ({ x, z: Math.max(z, r) }), c.radius ?? 1.15);
    return c.damage;
  };
  expect(hit("hatchback")).toBeGreaterThan(30);
  expect(hit("tank")).toBeLessThan(5);
  const c = newCar(0, 0, 0);
  fitCar(c, "tank");
  fitCar(c, "hatchback");
  expect([c.wheelbase, c.tracked, c.armour, c.topSpeed]).toEqual([undefined, undefined, undefined, undefined]);
  expect(c.radius).toBeLessThan(1.1);
  expect(c.radius! + c.ends!).toBeCloseTo(sizeOf("hatchback").length / 2, 1); // (as long as it looks: its nose stops at the wall)
});

test("the garage still offers the four road cars", () => expect(ROAD_KINDS).toEqual(["hatchback", "suv", "touring", "gt"]));

test("only headlamps glow by their material, which the native games light after dark in a window's warm white", () => {
  for (const [kind, build] of Object.entries(OWN_BODIES))
    build().traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m?.emissive?.getHex()) expect(o.name, kind).toBe("headlamps");
    });
});

test("what /spawn puts in front of you, you can get straight into: E reaches it from where you stand", () => {
  for (const kind of Object.keys(CAR_KINDS) as CarKind[]) {
    const car = newCar(0, 0, 0);
    fitCar(car, kind);
    expect(spawnAhead(kind), kind).toBeLessThan(reachOf(car));
    expect(spawnAhead(kind) - CAR_KINDS[kind].scale[2] * (CAR_KINDS[kind].own?.length ?? 4.1) / 2, `${kind}: clear of you`).toBeGreaterThan(1.5);
  }
});
