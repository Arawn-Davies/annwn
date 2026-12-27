import { expect, test } from "vitest";
import { newCar, stepCar } from "../player/car";
import { newAircraft, stepAircraft } from "../air/flight";
import { newBoat, stepBoat, windAt } from "../boats/boat";
import { GOD_DEFAULTS, parseGod } from "./god";
import { fuelRules, refuel } from "./fuel";

const flat = () => 0;
const drive = { throttle: 1, steer: 0, handbrake: false, nitro: true };

test("petrol runs down under power, empty vehicles coast and can still brake", () => {
  const c = newCar(0, 0, 0);
  stepCar(c, drive, 0.1, flat);
  expect(c.fuel).toBeLessThan(1);
  c.speed = 0;
  c.fuel = 0;
  stepCar(c, drive, 0.1, flat);
  stepCar(c, { ...drive, throttle: -1 }, 0.1, flat);
  expect(c.speed).toBe(0);
  expect(c.boosting).toBe(false);
  c.speed = 15;
  stepCar(c, { ...drive, throttle: -1 }, 0.1, flat);
  expect(c.speed).toBeLessThan(14.5);
  expect(c.speed).toBeGreaterThan(0);
});

test("unlimited fuel requires both switches, pedal power never consumes it", () => {
  const god = parseGod('{"on":true,"infiniteFuel":true}');
  const c = newCar(0, 0, 0);
  c.fuel = 0;
  fuelRules(c, { ...god, on: false });
  stepCar(c, drive, 0.1, flat);
  expect(c.speed).toBe(0);
  fuelRules(c, god);
  stepCar(c, drive, 0.1, flat);
  expect(c.speed).toBeGreaterThan(0);
  expect(c.fuel).toBe(0);
  c.pedal = true;
  c.speed = 0;
  fuelRules(c, GOD_DEFAULTS);
  stepCar(c, drive, 0.1, flat);
  expect(c.speed).toBeGreaterThan(0);
});

test("a partial fill charges only available cash and moving vehicles cannot refill", () => {
  const c = newCar(0, 0, 0),
    wallet = { cash: 35 };
  c.fuel = 0;
  c.speed = 3;
  expect(refuel(c, wallet, GOD_DEFAULTS)).toMatch(/^!/);
  c.speed = 0;
  refuel(c, wallet, GOD_DEFAULTS);
  expect(c.fuel).toBe(0.5);
  expect(wallet.cash).toBe(0);
});

test("no aircraft thrust or motorboat propulsion on empty, oars still work", () => {
  const a = newAircraft(0, 0, 0, flat);
  a.fuel = 0;
  stepAircraft(a, { throttle: 1, pitch: 0, roll: 0, yaw: 0, nitro: true }, 0.1, flat);
  expect(a.throttle).toBe(0);
  for (const kind of ["motor", "rowing"] as const) {
    const b = newBoat(kind, 0, 0, 0);
    b.fuel = 0;
    stepBoat(b, drive, 0.1, flat, windAt(0), 1);
    expect(b.speed > 0).toBe(kind === "rowing");
  }
});

test("nitrous drinks fuel: a tank of it takes a twentieth of the fuel, ten times what the engine does flat out", () => {
  const used = (nitro: boolean) => {
    const c = newCar(0, 0, 0);
    for (let k = 0; k < 360; k++) stepCar(c, { ...drive, nitro }, 1 / 60, flat); // (6 s: the nitrous burnt right through)
    return 1 - c.fuel!;
  };
  expect(used(true)).toBeGreaterThan(9 * used(false));
  expect(used(true)).toBeCloseTo(0.05, 2);
  const a = newAircraft(0, 0, 0, flat), b = newAircraft(0, 0, 0, flat);
  for (let k = 0; k < 300; k++) for (const [v, nitro] of [[a, true], [b, false]] as const) stepAircraft(v, { throttle: 1, pitch: 0, roll: 0, yaw: 0, nitro }, 1 / 60, flat);
  expect(1 - a.fuel!).toBeGreaterThan(5 * (1 - b.fuel!));
});
