import { type ObstacleIndex, type Spans, eachAlong } from "../world/obstacles";
import { heightOn } from "../world/roofs";

type V3 = { x: number; y: number; z: number };
export type Hit = { kind: "person" | "wall" | "ground" | "nothing"; index?: number; distance: number };

const BODY_RADIUS = 0.35;
const BODY_HEIGHT = 1.8; // people are life-size (npc/human.ts FIGURE_SCALE)
const GROUND_STEP = 1; // metres between checks against the terrain

/** Each place (x0,z0)-(x1,z1) crosses a footprint's edge, as the fraction along it; until `each` says stop (true). */
function crossings(walls: ObstacleIndex, x0: number, z0: number, x1: number, z1: number, each: (f: number[], t: number) => boolean | void): void {
  const rx = x1 - x0;
  const rz = z1 - z0;
  eachAlong(walls, x0, z0, x1, z1, (f) => {
    for (let i = 0; i < f.length; i += 2) {
      const j = (i + 2) % f.length, ax = f[i], az = f[i + 1];
      const sx = f[j] - ax;
      const sz = f[j + 1] - az;
      const den = rx * sz - rz * sx;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((ax - x0) * sz - (az - z0) * sx) / den;
      const u = ((ax - x0) * rz - (az - z0) * rx) / den;
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1 && each(f, t)) return true;
    }
  });
}

/** Fraction along (x0,z0)-(x1,z1) where it first crosses a building wall, or undefined. */
function firstWall(walls: ObstacleIndex, x0: number, z0: number, x1: number, z1: number): number | undefined {
  let best: number | undefined;
  crossings(walls, x0, z0, x1, z1, (_f, t) => {
    if (best === undefined || t < best) best = t;
  });
  return best;
}

/**
 * What a shot from `origin` along unit vector `dir` hits first within
 * `range`: a person (a 0.35 m by 1.8 m upright cylinder standing at `y`),
 * a building wall, the ground, or nothing.
 */
export function firstHit(
  origin: V3,
  dir: V3,
  range: number,
  people: { x: number; z: number; y: number }[],
  groundHeight: (x: number, z: number) => number,
  walls: ObstacleIndex | undefined,
): Hit {
  let best: Hit = { kind: "nothing", distance: range };

  const hl2 = dir.x * dir.x + dir.z * dir.z;
  if (hl2 > 1e-12) {
    people.forEach((p, index) => {
      const ox = origin.x - p.x;
      const oz = origin.z - p.z;
      const b = 2 * (dir.x * ox + dir.z * oz);
      const c = ox * ox + oz * oz - BODY_RADIUS * BODY_RADIUS;
      const disc = b * b - 4 * hl2 * c;
      if (disc < 0) return;
      const root = Math.sqrt(disc);
      const t0 = (-b - root) / (2 * hl2);
      const t1 = (-b + root) / (2 * hl2);
      if (t1 < 0) return;
      const tIn = Math.max(t0, 0);
      if (tIn >= best.distance) return;
      const yIn = origin.y + dir.y * tIn;
      const yOut = origin.y + dir.y * t1;
      if (Math.max(yIn, yOut) < p.y || Math.min(yIn, yOut) > p.y + BODY_HEIGHT) return;
      best = { kind: "person", index, distance: tIn };
    });
  }

  if (walls) {
    const f = firstWall(walls, origin.x, origin.z, origin.x + dir.x * range, origin.z + dir.z * range);
    if (f !== undefined && f * range < best.distance) best = { kind: "wall", distance: f * range };
  }

  for (let t = GROUND_STEP; t < best.distance; t += GROUND_STEP) {
    if (origin.y + dir.y * t < groundHeight(origin.x + dir.x * t, origin.z + dir.z * t)) {
      best = { kind: "ground", distance: t };
      break;
    }
  }
  return best;
}

/** Whether nothing solid stands between two points on the ground. */
export function lineOfSight(x0: number, z0: number, x1: number, z1: number, walls: ObstacleIndex | undefined): boolean {
  let clear = true;
  if (walls) crossings(walls, x0, z0, x1, z1, () => !(clear = false));
  return clear;
}

const HILL_STEP = 10; // metres along the line between checks against the ground
/** Whether an aircraft at `from` can see you at `to`: over the roofs (`tops`), not through a building or a hill. Hedges,
 * trees and lampposts hide nobody from up there. */
export function clearAbove(from: V3, to: V3, walls: ObstacleIndex | undefined, tops: Spans | undefined, ground: (x: number, z: number) => number): boolean {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z, steps = Math.ceil(Math.hypot(dx, dz) / HILL_STEP);
  for (let i = 1; i < steps; i++) if (from.y + (dy * i) / steps < ground(from.x + (dx * i) / steps, from.z + (dz * i) / steps)) return false;
  if (!walls || !tops) return true;
  let clear = true;
  crossings(walls, from.x, from.z, to.x, to.z, (f, t) => {
    const s = tops.get(f), y = from.y + dy * t;
    if (s && y > s.bottom && y < heightOn(f, from.x + dx * t, from.z + dz * t, s.top)) clear = false;
    return !clear;
  });
  return clear;
}
