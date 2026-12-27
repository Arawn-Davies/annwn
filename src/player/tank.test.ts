import { expect, test } from "vitest";
import { createDriveView } from "../camera/followView";
import { newCar, stepCar } from "./car";
import { fitCar } from "./carKinds";
import { tankDrive } from "./tank";

const flat = () => 0;
/** A tank facing north, W held, the turret aimed at `aim`, for `seconds`. */
const drive = (aim: number, seconds: number, keys: { throttle?: number; steer?: number } = {}) => {
  const car = newCar(0, 0, 0);
  fitCar(car, "tank");
  for (let t = 0; t < seconds; t += 1 / 60) stepCar(car, { ...tankDrive(car, aim, keys.throttle ?? 1, keys.steer ?? 0), handbrake: false }, 1 / 60, flat);
  return car;
};

test("W drives the tank forwards, its hull slowly turning to face where the turret's aimed", () => {
  const soon = drive(1, 0.5), late = drive(1, 6);
  expect(soon.heading).toBeGreaterThan(0);
  expect(soon.heading, "slowly").toBeLessThan(0.5);
  expect(late.heading).toBeCloseTo(1, 1);
  expect(late.speed).toBeGreaterThan(5);
  expect(late.x, "and off that way").toBeLessThan(-5);
  expect(drive(-1, 6).heading, "either way round").toBeCloseTo(-1, 1);
  expect(Math.abs(drive(0, 3).heading), "straight on, aimed ahead").toBeLessThan(0.01);
});

test("the short way round, whatever turns it has made", () => {
  expect(drive(1 + Math.PI * 4, 6).heading).toBeCloseTo(1, 1);
});

test("A and D still turn it by hand; standing or reversing, the hull stays as it is, whatever the turret does", () => {
  expect(drive(1, 1, { steer: 1 }).heading).toBeLessThan(0); // (to the right, though the turret's to the left)
  expect(Math.abs(drive(1, 2, { throttle: 0 }).heading)).toBeLessThan(0.001);
  const back = drive(1, 3, { throttle: -1 });
  expect(Math.abs(back.heading)).toBeLessThan(0.001);
  expect(back.z, "back the way it came").toBeGreaterThan(1);
});

test("the camera stays on the turret's aim, not the hull's heading: it neither turns with the tank nor settles behind it", () => {
  const view = createDriveView();
  view.step({ heading: 0, speed: 0, slope: 0 }, 0.1, 1 / 60, false, true);
  view.look(0.8);
  let seen = { yaw: 0, pitch: 0, tilt: 0 };
  for (let i = 0; i < 600; i++) seen = view.step({ heading: -i * 0.01, speed: 9, slope: 0.2 }, 0.1, 1 / 60, false, true);
  expect(Math.sin(seen.yaw - 0.8)).toBeCloseTo(0, 5);
  expect(seen.pitch).toBe(0.1);
  expect(seen.tilt, "nor nod with it over the bumps").toBe(0);
});
