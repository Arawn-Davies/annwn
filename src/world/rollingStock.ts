/**
 * What runs on a line: each kind of train, as its cars from the front (as many of them, and as long, as the real ones),
 * and how they're painted. Every train's the same both ways round, so one that turns back at the end of its line has only
 * to set off the other way.
 */
import { CAR_LENGTH, type Seat, seatsIn } from "./carriage";

export type Stock = "unit" | "express" | "intercity" | "steam";
/** One car: with a cab at its front (`turned`: its back), a coach between, or a steam engine. */
export type Car = { kind: "cab" | "coach" | "engine"; length: number; turned?: true };
/** A train's colours (sRGB), and how long the slope of its nose is (m). */
export type Paint = { body: number; roof: number; stripe: number; doors: number; nose: number; noseLen: number; seats: number; /** The stripe's height (m), and its middle's above the rail. */ line?: [number, number] };

/** A tank engine's length, buffer to buffer (m). */
export const ENGINE_LENGTH = 11;
const cab: Car = { kind: "cab", length: CAR_LENGTH }, back: Car = { ...cab, turned: true }, coach: Car = { kind: "coach", length: CAR_LENGTH };
const engine: Car = { kind: "engine", length: ENGINE_LENGTH };
export const TRAINS: Record<Stock, Car[]> = {
  unit: [cab, back],
  express: [cab, coach, back],
  intercity: [cab, coach, coach, coach, back],
  steam: [engine, coach, coach, coach, { ...engine, turned: true }], // (an engine at each end: there's nowhere to run one round)
};
export const PAINT: Record<Stock, Paint> = {
  unit: { body: 0x3a3f46, roof: 0x3a3f46, stripe: 0xb8202a, doors: 0x2c3036, nose: 0xf2c21a, noseLen: 1.6, seats: 0x2e4a7a },
  express: { body: 0xb4b8bd, roof: 0x6b7076, stripe: 0x7a1f4a, doors: 0x8f2c5a, nose: 0xf2c21a, noseLen: 1.6, seats: 0x6a2444 },
  intercity: { body: 0x44285c, roof: 0x3a3a42, stripe: 0xe9e6ee, doors: 0xd8d2e0, nose: 0x44285c, noseLen: 3.2, seats: 0x3c2a58 },
  steam: { body: 0x5e1822, roof: 0x4a4a4c, stripe: 0xc9a44a, doors: 0x4c131b, nose: 0x5e1822, noseLen: 0, seats: 0x7a3020, line: [0.06, 1.98] },
};

/** The cars of a line's trains, front first. */
export const carsOf = (r: { stock?: Stock }): Car[] => TRAINS[r.stock ?? "unit"];
const LENGTHS = Object.fromEntries(Object.entries(TRAINS).map(([k, cars]) => [k, cars.reduce((s, c) => s + c.length, 0)])) as Record<Stock, number>;
/** How long one of a line's trains is (m), coupling to coupling. */
export const trainLength = (r: { stock?: Stock }): number => LENGTHS[r.stock ?? "unit"];
/** How far ahead of its train's middle car `k` of `cars` has its own (m). */
export function aheadOf(cars: Car[], k: number): number {
  let at = 0, whole = 0;
  cars.forEach((c, i) => (i < k && (at += c.length), (whole += c.length)));
  return whole / 2 - at - cars[k].length / 2;
}
const seats: Record<Car["kind"], Seat[]> = { cab: seatsIn(true), coach: seatsIn(false), engine: [] };
/** A car's seats (none on an engine). */
export const seatsOf = (c: Car): Seat[] => seats[c.kind];
