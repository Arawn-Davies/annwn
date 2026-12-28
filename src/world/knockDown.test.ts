import { expect, test } from "vitest";
import { newCar } from "../player/car";
import { CAR_KINDS, type CarKind, MASS, fitCar } from "../player/carKinds";
import { driveStep } from "../player/drive";
import { streetDamage } from "./breakables";
import { knockDown } from "./knockDown";
import { buildObstacleIndex, resolve } from "./obstacles";
import { postSolid } from "./solids";

const flat = () => 0;
/** `kind` driven north at `speed` for `seconds` at a lamppost 15 m on, `off` metres to one side of its middle. */
function drive(kind: CarKind, speed: number, off = 0, way = 1) {
  const lamp = { x: off, z: -15 * way }, index = buildObstacleIndex([postSolid(lamp.x, lamp.z, 0.12)], 64);
  const street = streetDamage(() => {}, flat);
  street.setLamps([lamp]);
  street.update(0, 0, 0.01, index);
  const car = newCar(0, 0, 0);
  fitCar(car, kind);
  car.speed = speed * way;
  let was = { x: car.x, z: car.z };
  for (let t = 0; t < 3; t += 1 / 30) {
    driveStep(car, { throttle: way, steer: 0, handbrake: false }, 1 / 30, flat, (x, z, radius, probe) => {
      if (probe !== true) knockDown(street, index, probe === "end" ? undefined : was, { x, z }, radius, car);
      const clear = resolve(x, z, radius, index);
      if (!probe) was = clear;
      return clear;
    }, car.radius ?? 1.2);
    street.update(car.x, car.z, 1 / 30, index);
  }
  return { car, down: street.brokenLamp(lamp) };
}

test("every kind of vehicle runs a lamppost over and drives on, nose first or backwards", () => {
  for (const kind of Object.keys(CAR_KINDS) as CarKind[]) for (const way of [1, -1]) for (const off of [0, 0.6]) {
    const { car, down } = drive(kind, 9, off, way), what = `${kind}, ${way > 0 ? "forwards" : "backwards"}, ${off} m off`;
    expect(down, what).toBe(true);
    expect(-car.z * way, what).toBeGreaterThan(16);
  }
});

test("one nudged at a walking pace stands", () => {
  const lamp = { x: 0, z: -3 }, index = buildObstacleIndex([postSolid(0, -3, 0.12)], 64), street = streetDamage(() => {}, flat);
  street.setLamps([lamp]);
  street.update(0, 0, 0.01, index);
  const car = newCar(0, 0, 0);
  car.speed = 3;
  knockDown(street, index, undefined, { x: 0, z: -2.2 }, 1, car);
  expect(street.brokenLamp(lamp)).toBe(false);
});

test("the heavy ones flatten a lamppost and a tree at any speed, from standing against it; a car doesn't", () => {
  const heavy = (Object.keys(CAR_KINDS) as CarKind[]).filter((k) => MASS[k] >= 10000);
  expect(heavy.sort()).toEqual(["apc", "bus", "coach", "fireengine", "tank"]);
  for (const kind of [...heavy, "police"] as CarKind[]) for (const what of ["lamp", "tree"]) {
    const car = newCar(0, 0, 0);
    fitCar(car, kind);
    const radius = car.radius ?? 1.2, half = what === "lamp" ? 0.12 : 0.22, z = -(radius + (car.ends ?? 0) + half + 0.01);
    const post = postSolid(0, z, half), index = buildObstacleIndex([post], 64), street = streetDamage(() => {}, flat);
    if (what === "lamp") street.setLamps([{ x: 0, z }]);
    street.update(0, 0, 0.01, index);
    for (let t = 0; t < 1; t += 1 / 30)
      driveStep(car, { throttle: 0.3, steer: 0, handbrake: false }, 1 / 30, flat, (x, pz, r, probe) => {
        if (probe !== true) knockDown(street, index, undefined, { x, z: pz }, r, car);
        return resolve(x, pz, r, index);
      }, radius);
    const down = what === "lamp" ? street.brokenLamp({ x: 0, z }) : !!index.felled?.has(post);
    expect(down, `${kind}, ${what}`).toBe(kind !== "police");
  }
});
