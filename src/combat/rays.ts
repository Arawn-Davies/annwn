import { type ObstacleIndex, type Spans, eachAlong } from "../world/obstacles";
import { heightOn } from "../world/roofs";

type V3 = { x: number; y: number; z: number };
export type Hit = { kind: "person" | "wall" | "ground" | "nothing"; index?: number; distance: number;
  /** The building wall hit: which way it faces, towards the shot (nothing for a fence or a trunk). */
  facing?: { x: number; z: number } };

const BODY_RADIUS = 0.35;
const BODY_HEIGHT = 1.8; // people are life-size (npc/human.ts FIGURE_SCALE)
const GROUND_STEP = 1; // metres between checks against the terrain

/** Each place (x0,z0)-(x1,z1) crosses a footprint's edge, as the fraction along it; until `each` says stop (true). */
function crossings(walls: ObstacleIndex, x0: number, z0: number, x1: number, z1: number, each: (f: number[], t: number, edge: number) => boolean | void): void {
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
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1 && each(f, t, i)) return true;
    }
  });
}

const FENCE_TOP = 3; // metres over the ground: a shot any higher clears what has no height of its own (a fence, a trunk)
/** Which building wall (x0,z0)-(x1,z1) first crosses, by which edge, and the fraction along it, or undefined; `over`: it passes over (or under) that one there. */
function firstWall(walls: ObstacleIndex, x0: number, z0: number, x1: number, z1: number, over?: (f: number[], t: number) => boolean): { t: number; f: number[]; edge: number } | undefined {
  let best: { t: number; f: number[]; edge: number } | undefined;
  crossings(walls, x0, z0, x1, z1, (f, t, edge) => {
    if ((best === undefined || t < best.t) && !over?.(f, t)) best = { t, f, edge };
  });
  return best;
}

/**
 * What a shot from `origin` along unit vector `dir` hits first within
 * `range`: a person (a 0.35 m by 1.8 m upright cylinder standing at `y`),
 * a building wall, the ground, or nothing. With the buildings' `tops`, a shot
 * higher than a roof goes over it; without, walls go all the way up.
 */
export function firstHit(
  origin: V3,
  dir: V3,
  range: number,
  people: { x: number; z: number; y: number }[],
  groundHeight: (x: number, z: number) => number,
  walls: ObstacleIndex | undefined,
  tops?: Spans,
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
    const met = firstWall(walls, origin.x, origin.z, origin.x + dir.x * range, origin.z + dir.z * range, tops && ((f, t) => {
      const x = origin.x + dir.x * range * t, y = origin.y + dir.y * range * t, z = origin.z + dir.z * range * t, s = tops.get(f);
      return s ? y < s.bottom || y > heightOn(f, x, z, s.top) : y > groundHeight(x, z) + FENCE_TOP;
    }));
    if (met && met.t * range < best.distance) {
      best = { kind: "wall", distance: met.t * range };
      if (tops?.has(met.f)) {
        const { f, edge } = met, j = (edge + 2) % f.length, nx = f[edge + 1] - f[j + 1], nz = f[j] - f[edge], l = Math.hypot(nx, nz);
        const to = (nx * dir.x + nz * dir.z > 0 ? -1 : 1) / l;
        best.facing = { x: nx * to, z: nz * to };
      }
    }
  }

  for (let t = GROUND_STEP; t < best.distance; t += GROUND_STEP) {
    if (origin.y + dir.y * t < groundHeight(origin.x + dir.x * t, origin.z + dir.z * t)) {
      // (somewhere in that last step: where)
      let near = t - GROUND_STEP, far = t;
      while (far - near > 0.02) {
        const mid = (near + far) / 2;
        if (origin.y + dir.y * mid < groundHeight(origin.x + dir.x * mid, origin.z + dir.z * mid)) far = mid;
        else near = mid;
      }
      best = { kind: "ground", distance: far };
      break;
    }
  }
  return best;
}

/**
 * How far along `dir` (a unit vector) from `origin` a shell meets a building (its walls between their foot and its roof, or
 * the roof itself, come down on) or the ground, within `range`; undefined if it meets neither. Fences, hedges and trunks
 * (no height of their own) don't stop one.
 */
export function solidAhead(origin: V3, dir: V3, range: number, solids: { index: ObstacleIndex; spans: Spans } | undefined, ground: (x: number, z: number) => number): number | undefined {
  let best = Infinity;
  if (solids) {
    const met = new Map<number[], number[]>();
    crossings(solids.index, origin.x, origin.z, origin.x + dir.x * range, origin.z + dir.z * range, (f, t) => {
      const list = met.get(f);
      if (list) list.push(t * range);
      else met.set(f, [t * range]);
    });
    for (const [f, at] of met) {
      const span = solids.spans.get(f);
      if (!span) continue;
      const over = (d: number) => origin.y + dir.y * d - heightOn(f, origin.x + dir.x * d, origin.z + dir.z * d, span.top);
      at.sort((a, b) => a - b);
      for (let i = 0; i < at.length; i++) {
        const d = at[i];
        if (d >= best) break;
        if (over(d) > 0 || origin.y + dir.y * d < span.bottom) continue;
        // (in over its eaves and below them by the far side: it's the roof that was hit, between the two)
        let near = i > 0 && over(at[i - 1]) > 0 ? at[i - 1] : d, far = d;
        while (far - near > 0.05) {
          const mid = (near + far) / 2;
          if (over(mid) > 0) near = mid;
          else far = mid;
        }
        best = Math.min(best, far);
        break;
      }
    }
  }
  const under = (d: number) => origin.y + dir.y * d < ground(origin.x + dir.x * d, origin.z + dir.z * d);
  // (in steps that lengthen with the distance: a look right across the valley is a hundred or so heights, not thousands)
  const end = Math.min(range, best);
  for (let was = 0, d = Math.min(1, end); ; was = d, d = Math.min(end, d + Math.max(1, d * 0.03))) {
    if (under(d)) {
      let near = was, far = d;
      while (far - near > 0.05) {
        const mid = (near + far) / 2;
        if (under(mid)) far = mid;
        else near = mid;
      }
      return far;
    }
    if (d >= end) break;
  }
  return best <= range ? best : undefined;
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
