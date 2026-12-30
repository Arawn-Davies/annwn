import { REACH } from "./walker";
import type { Car } from "./car";

/**
 * Road vehicles. The cars: a small city hatchback (a Micra's size, 3.8 x 1.67 x 1.5 m: modest power, light, short)
 * and a compact SUV (a CR-V's, 4.6 x 1.85 x 1.68 m: more power, bigger all round). `power` multiplies the engine (top speed rises with
 * its cube root: about 84 and 98 mph); `scale` is the body's width, height and length against the
 * hatchback's. The rest have a body of their own (vehicleMesh.ts), life-size, and handle as `drive` says.
 */
export type CarKind = "hatchback" | "suv" | "touring" | "gt" | "police" | "ambulance" | "fireengine" | "bus" | "coach" | "tug" | "tank" | "swat" | "jeep" | "apc";

/** How a vehicle that isn't a car handles: what's unset is as a car. */
type Handling = Partial<Pick<Car, "wheelbase" | "track" | "radius" | "ends" | "tracked" | "downforce" | "armour" | "back" | "topSpeed">>;
export type CarSpec = {
  name: string;
  slots: number;
  power: number;
  scale: [number, number, number];
  drive?: Handling;
  /** The paint it comes in, for one with the car's own body. */
  paint?: number;
  /** A body of its own: its length and width, metres; and where your eyes are in it (you aren't seen in it). */
  own?: { length: number; width: number; eye: [number, number, number] };
};

const MPH = 0.44704;
export const CAR_KINDS: Record<CarKind, CarSpec> = {
  hatchback: { name: "hatchback", slots: 24, power: 0.8, scale: [1, 1, 1] },
  suv: { name: "SUV 4x4", slots: 48, power: 1.3, scale: [1.11, 1.12, 1.21] },
  touring: { name: "Touring racer", slots: 8, power: 2.25, scale: [1.09,0.93,1.14] },
  gt: { name: "GT racer", slots: 4, power: 3.1, scale: [1.17,0.86,1.22], drive: { downforce: 1.3 } },
  police: { name: "police car", slots: 24, power: 2.5, scale: [1.09, 1.03, 1.19], paint: 0xf1f3f4 },
  ambulance: {
    name: "ambulance", slots: 48, power: 1.6, scale: [1, 1, 1],
    own: { length: 6, width: 2.1, eye: [0.45, 1.95, -1.35] },
    drive: { wheelbase: 3.6, track: 1.75, radius: 1.25, ends: 1.75, back: 1.15, topSpeed: 92 * MPH },
  },
  fireengine: {
    name: "fire engine", slots: 48, power: 1.25, scale: [1, 1, 1],
    own: { length: 7.9, width: 2.5, eye: [0.6, 2.3, -3.3] },
    drive: { wheelbase: 4.2, track: 2.05, radius: 1.4, ends: 2.5, back: 1.35, armour: 0.5, topSpeed: 70 * MPH },
  },
  bus: {
    name: "bus", slots: 48, power: 1, scale: [1, 1, 1],
    own: { length: 11.5, width: 2.5, eye: [0.7, 2.25, -5.2] },
    drive: { wheelbase: 6, track: 2.1, radius: 1.35, ends: 4.4, back: 1.7, armour: 0.6, topSpeed: 56 * MPH },
  },
  coach: {
    name: "coach", slots: 48, power: 1.2, scale: [1, 1, 1],
    own: { length: 11.5, width: 2.5, eye: [0.7, 2.25, -5.2] },
    drive: { wheelbase: 6, track: 2.1, radius: 1.35, ends: 4.4, back: 1.7, armour: 0.6, topSpeed: 65 * MPH },
  },
  tug: {
    name: "aircraft tug", slots: 4, power: 1, scale: [1, 1, 1],
    own: { length: 4.2, width: 2.3, eye: [0.35, 1.72, 0.85] },
    drive: { wheelbase: 2.6, track: 1.9, radius: 1.25, ends: 0.8, armour: 0.5, topSpeed: 16 * MPH },
  },
  tank: {
    name: "tank", slots: 24, power: 1.2, scale: [1, 1, 1],
    own: { length: 7.8, width: 3.5, eye: [0.55, 2.85, 0.5] },
    drive: { wheelbase: 4.6, track: 2.7, radius: 1.8, ends: 2.1, back: 1.35, tracked: true, armour: 0.03, topSpeed: 37 * MPH },
  },
  swat: {
    name: "SWAT van", slots: 48, power: 1.7, scale: [1, 1, 1],
    own: { length: 6.1, width: 2.35, eye: [0.45, 2.02, -1.0] },
    drive: { wheelbase: 3.6, track: 1.95, radius: 1.3, ends: 1.75, back: 1.25, armour: 0.12, topSpeed: 80 * MPH },
  },
  jeep: {
    name: "army jeep", slots: 24, power: 1.3, scale: [1, 1, 1],
    own: { length: 4.5, width: 1.7, eye: [0.38, 1.6, 0.1] },
    drive: { wheelbase: 2.8, track: 1.52, radius: 1, ends: 1.2, armour: 0.6, topSpeed: 75 * MPH },
  },
  apc: {
    name: "personnel carrier", slots: 48, power: 1.4, scale: [1, 1, 1],
    own: { length: 7.7, width: 2.95, eye: [0.55, 2.52, -1.6] },
    drive: { wheelbase: 4.6, track: 2.48, radius: 1.55, ends: 2.3, back: 1.4, armour: 0.05, topSpeed: 62 * MPH },
  },
};

/** The cars the garage offers. */
export const ROAD_KINDS: CarKind[] = ["hatchback", "suv", "touring", "gt"];

/** The kinds there are in the traffic. */
export const TRAFFIC_KINDS: CarKind[] = ["suv", "hatchback"];
/** A kind for a new car: a little under half are SUVs. */
export const carKindFor = (r: number): CarKind => (r < 0.45 ? "suv" : "hatchback");

/** One you'd only call a car: a lorry, a tank or a police car has a name of its own. */
export const justACar = (kind: CarKind): boolean => !CAR_KINDS[kind].own && CAR_KINDS[kind].paint === undefined;

/** A vehicle's length and width, metres. */
export function sizeOf(kind: CarKind): { length: number; width: number } {
  const { own, scale } = CAR_KINDS[kind];
  return own ?? { length: 3.8 * scale[2], width: 1.67 * scale[0] };
}

/** What each weighs, kilograms: how far it's thrown by a hit, and how far it throws what it hits. */
export const MASS: Record<CarKind, number> = {
  hatchback: 1050, suv: 1650, touring: 1250, gt: 1350, police: 1700, ambulance: 4200, fireengine: 13000, bus: 11000, coach: 13000,
  tug: 6000, tank: 55000, swat: 6500, jeep: 1900, apc: 14000,
};

/** Kilograms: from here up, nothing on the street stops it. */
const HEAVY = 10000;

/** `car` handling as its kind does (undefined: a bicycle or a motorbike, which set their own top speed). */
export function fitCar(car: Car, kind: CarKind | undefined): void {
  const d = kind && CAR_KINDS[kind].drive;
  car.wheelbase = d?.wheelbase;
  car.track = d?.track;
  // (a car's as long as it looks: its nose stops at a wall, not its middle)
  const size = kind && !CAR_KINDS[kind].own ? sizeOf(kind) : undefined;
  car.radius = size ? size.width / 2 + 0.1 : d?.radius;
  car.ends = size ? size.length / 2 - size.width / 2 - 0.1 : d?.ends;
  car.tracked = d?.tracked;
  car.downforce = d?.downforce;
  car.heavy = !!kind && MASS[kind] >= HEAVY;
  car.armour = d?.armour;
  car.back = d?.back;
  if (kind) car.topSpeed = d?.topSpeed;
}

/** How far from the middle of it you can get in: further for a long vehicle. */
export const reachOf = (car: Car): number => REACH + (car.ends ?? 0);
/** How far ahead of you /spawn puts one: room to see it, and near enough to get straight in. */
export const spawnAhead = (kind: CarKind): number => 2.4 + sizeOf(kind).length / 2;
