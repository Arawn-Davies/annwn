import * as THREE from "three";
import { expect, test } from "vitest";
import { type CarInput, newCar } from "../player/car";
import { driveStep } from "../player/drive";
import { BMX_COLOURS, BMX_TOP, bikePaintKey, newBmx, poseBmx, trickName } from "./bmx";
import { BIKE_COLOURS } from "./bikes";
import { MOTORBIKE_COLOURS } from "./motorbikes";

const DT = 1 / 60;
const still: CarInput = { throttle: 0, steer: 0, handbrake: false };
const open = (x: number, z: number) => ({ x, z });
const riding = (speed = 6) => {
  const car = newCar(0, 0, 0);
  Object.assign(car, { speed, pedal: true, tune: 0.6, topSpeed: BMX_TOP, bmx: newBmx() });
  return car;
};
type Bike = ReturnType<typeof riding>;
const step = (car: Bike, input: Partial<CarInput>, ground = (_x: number, _z: number) => 0) => driveStep(car, { ...still, ...input }, DT, ground, open, 1);
/** Space held for `secs` and let go, then `air` (by seconds since) till it's down: how high it went, and for how long. */
const hop = (car: Bike, secs: number, air: (t: number) => Partial<CarInput> = () => ({}), held: Partial<CarInput> = {}) => {
  for (let t = 0; t < secs; t += DT) step(car, { handbrake: true, ...held });
  let top = 0, t = 0;
  do {
    step(car, { ...held, ...air(t) });
    top = Math.max(top, car.y);
    t += DT;
  } while (car.airborne && t < 5);
  return { top, t };
};

test("held and let go it hops, higher the longer it's held", () => {
  const tap = hop(riding(), DT), long = hop(riding(), 0.8), longer = hop(riding(), 3);
  expect(tap.top).toBeGreaterThan(0.3);
  expect(long.top).toBeGreaterThan(tap.top * 2);
  expect(longer.top).toBeCloseTo(long.top, 1); // (there's a most)
  expect(long.top).toBeLessThan(2.2);
});

test("Space doesn't brake it, and a straight landing costs no speed and no damage", () => {
  const car = riding(6);
  hop(car, 0.7);
  expect(car.speed).toBeGreaterThan(5);
  expect(car.damage).toBe(0);
  expect(car.bmx!.trick).toBe("Bunny hop");
  expect(car.bmx!.bailed).toBeUndefined();
});

test("a shoulder button hops it too", () => {
  const car = riding();
  step(car, { hop: true });
  step(car, {});
  expect(car.airborne).toBe(true);
});

test("a full spin and a full flip each way land, and are named", () => {
  const full = (Math.PI * 2) / 7, flip = (Math.PI * 2) / 7.2;
  const does = (input: Partial<CarInput>, secs: number) => {
    const car = riding();
    hop(car, 0.8, (t) => (t > 0.05 && t < 0.05 + secs ? input : {}));
    return car.bmx!;
  };
  expect(does({ steer: 1 }, full).trick).toBe("360");
  expect(does({ steer: -1 }, full / 2).trick).toBe("180");
  expect(does({ throttle: -1 }, flip).trick).toBe("Backflip");
  expect(does({ throttle: 1 }, flip).trick).toBe("Front flip");
  expect(does({ tilt: 1 }, flip).trick).toBe("Backflip"); // (the stick back)
  expect(does({ throttle: -1, steer: 1 }, flip).trick).toBe("360 backflip");
});

test("landed half over, you come off", () => {
  const car = riding();
  hop(car, 0.8, (t) => (t > 0.05 && t < 0.5 ? { throttle: -1 } : {}));
  expect(car.bmx!.bailed).toBe(true);
  expect(car.bmx!.trick).toBeUndefined();
});

test("pedalling and steering as you leave the ground turn nothing till they're let go", () => {
  const car = riding();
  hop(car, 0.8, () => ({}), { throttle: 1, steer: 1 });
  expect(car.bmx!.bailed).toBeUndefined();
  expect(car.bmx!.trick).toBe("Bunny hop");
});

test("off a drop with no hop, nothing's said; a flip off it counts", () => {
  const edge = (_x: number, z: number) => (z > -3 ? 6 : 0);
  const off = (air: (t: number) => Partial<CarInput>) => {
    const car = riding(8);
    let t = 0;
    for (let i = 0; i < 300 && !(t && !car.airborne); i++) {
      if (car.airborne) t += DT;
      step(car, t ? air(t) : {}, edge);
    }
    expect(t).toBeGreaterThan(0.5);
    return car.bmx!;
  };
  expect(off(() => ({})).trick).toBeUndefined();
  expect(off((t) => (t > 0.05 && t < 0.05 + (Math.PI * 2) / 7.2 ? { throttle: -1 } : {})).trick).toBe("Backflip");
});

test("after landing it comes straight again", () => {
  const car = riding();
  hop(car, 0.8, (t) => (t > 0.05 && t < 0.5 ? { steer: 1 } : {}));
  for (let i = 0; i < 60; i++) step(car, {});
  expect(Math.abs(car.bmx!.spin)).toBeLessThan(0.01);
});

test("names", () => {
  expect(trickName(0, Math.PI * 4, true)).toBe("Double backflip");
  expect(trickName(Math.PI * 3, -Math.PI * 4, true)).toBe("540 double front flip");
  expect(trickName(0.2, 0.2, false)).toBeUndefined();
});

test("it turns over about its middle, which stays where it was", () => {
  const mesh = new THREE.Group();
  mesh.rotation.set(0, 0.7, 0, "YXZ");
  const middle = () => (mesh.updateMatrixWorld(true), mesh.localToWorld(new THREE.Vector3(0, 0.75, 0)));
  const was = middle();
  poseBmx(mesh, { ...newBmx(), flip: 2, spin: 1 });
  expect(middle().distanceTo(was)).toBeLessThan(1e-6);
});

test("no two kinds of bike share a ridden mesh's key", () => {
  const keys = [...BIKE_COLOURS.map((c) => bikePaintKey({}, c)), ...MOTORBIKE_COLOURS.map((c) => bikePaintKey({ motor: true }, c)), ...BMX_COLOURS.map((c) => bikePaintKey({ bmx: true }, c))];
  expect(new Set(keys).size).toBe(keys.length);
});
