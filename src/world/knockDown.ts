import type { Car } from "../player/car";
import type { streetDamage } from "./breakables";
import type { ObstacleIndex } from "./obstacles";

type Point = { x: number; z: number };

/**
 * What a vehicle runs over, before it's asked what's in its way: lampposts, bins, benches and trees, by the part of it
 * that's at `at`. Its middle, come from `from`; or its nose or tail (drive.ts "end"), which is what meets them first on
 * anything longer than it's wide: only asked about, they stopped it dead.
 */
export function knockDown(street: ReturnType<typeof streetDamage> | undefined, index: ObstacleIndex | undefined, from: Point | undefined, at: Point, radius: number, car: Car): void {
  street?.strike(at.x, at.z, radius, car, index);
  if (index) street?.trees.car(index, from ?? at, at, radius, car);
}
