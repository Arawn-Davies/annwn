import { type ObstacleIndex, type Spans, eachAlong } from "../world/obstacles";
import { heightOn } from "../world/roofs";
import type { Inside } from "../world/underpass";
import * as THREE from "three";
import { type HitShape, type Shootable, hitShape, meets } from "./hitShape";

type V3 = { x: number; y: number; z: number };
/** The ground at (x, z), to something at height `y` there: an underpass's floor, to what's down in it (world/underpass.ts). */
export type ShotGround = (x: number, z: number, y?: number) => number;
/** What a shot from `o` along `dir` does down in an underpass, if it's ever in one (world/underpass.ts insideHit). */
export type ShotInside = (o: V3, dir: V3, range: number) => Inside | undefined;
/** Whether a shot's gone into the ground `d` metres along: while it's down in an underpass that's its floor, right up to the ceiling. */
const groundMet = (origin: V3, dir: V3, ground: ShotGround, inner: Inside | undefined) => (d: number): boolean => {
  const y = origin.y + dir.y * d, down = inner && d >= inner.from && d <= Math.min(inner.to, inner.distance);
  return y < ground(origin.x + dir.x * d, origin.z + dir.z * d, down ? y - 0.4 : y);
};
/** A vehicle to a bullet: `x`, `y`, `z` on the ground under its middle. */
export type HitBox = {
  x: number; y: number; z: number; heading: number; length: number; width: number; height: number;
  /** What it's drawn by: a hole in it goes where this does. */
  mesh?: THREE.Object3D;
  /** Where it's drawn now, if not by a `mesh` of its own; undefined once it's gone. */
  place?(): THREE.Matrix4 | undefined;
  /** What it is, the same each time it's listed (its `mesh`, if not given). */
  key?: object;
  /** Its surface as drawn (else the box itself is what's hit). */
  shape?: () => HitShape;
  /** Whether one of its windows is out (hitShape.ts). */
  open?: Shootable["open"];
  /** A bullet's in it: where and which way (in the world), and its harm. "glass": that's broken, and there's nothing there to have a hole in. */
  shot?(at: V3, dir: V3, harm: number): "tyre" | "glass" | "body" | void;
};
export type Hit = { kind: "person" | "vehicle" | "wall" | "ground" | "nothing"; index?: number; distance: number;
  /** The building's wall or roof hit, or the vehicle's side: which way it faces, towards the shot (nothing for a fence or a trunk). */
  facing?: V3;
  /** The vehicle hit (its `index` in the list), for a hole to go with. */
  vehicle?: Shootable };

const BODY_RADIUS = 0.35;
const BODY_HEIGHT = 1.8; // people are life-size (npc/human.ts FIGURE_SCALE)
const GROUND_STEP = 1; // metres between checks against the terrain

const CUBE = hitShape([{ geometry: new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0) }]);
const UP = new THREE.Vector3(0, 1, 0);
function shootable(b: HitBox): Shootable {
  const { mesh } = b, key = b.key ?? mesh ?? b;
  const drawn = b.place ?? (mesh && (() => {
    if (!mesh.parent) return undefined; // (taken away)
    mesh.updateWorldMatrix(true, false);
    return mesh.matrixWorld;
  }));
  if (b.shape && drawn) return { key, shape: b.shape(), matrix: drawn, open: b.open };
  const box = new THREE.Matrix4().compose(new THREE.Vector3(b.x, b.y, b.z), new THREE.Quaternion().setFromAxisAngle(UP, b.heading), new THREE.Vector3(b.width, b.height, b.length));
  return { key, shape: CUBE, matrix: () => box, rides: drawn ?? (() => undefined) };
}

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

const REACH = 0.3; // metres either way the ground's slope is taken over
/** Which way ground of `height` faces at (x, z). */
export function groundFacing(height: (x: number, z: number) => number, x: number, z: number): V3 {
  const dx = height(x - REACH, z) - height(x + REACH, z), dz = height(x, z - REACH) - height(x, z + REACH), up = 2 * REACH;
  const l = Math.hypot(dx, up, dz);
  return { x: dx / l, y: up / l, z: dz / l };
}

const FENCE_TOP = 3; // metres over the ground: a shot any higher clears what has no height of its own (a fence, a trunk)
/** Fraction along (x0,z0)-(x1,z1) where it first crosses a wall, or undefined; `over`: it passes over (or under) that one there. */
function firstWall(walls: ObstacleIndex, x0: number, z0: number, x1: number, z1: number, over?: (f: number[], t: number) => boolean): number | undefined {
  let best: number | undefined;
  crossings(walls, x0, z0, x1, z1, (f, t) => {
    if ((best === undefined || t < best) && !over?.(f, t)) best = t;
  });
  return best;
}

/**
 * What a shot from `origin` along unit vector `dir` hits first within
 * `range`: a person (a 0.35 m by 1.8 m upright cylinder standing at `y`),
 * a vehicle, a building wall, the ground, or nothing. With the buildings' `tops`, a shot
 * higher than a roof goes over it; without, walls go all the way up.
 */
export function firstHit(
  origin: V3,
  dir: V3,
  range: number,
  people: { x: number; z: number; y: number }[],
  groundHeight: ShotGround,
  walls: ObstacleIndex | undefined,
  tops?: Spans,
  vehicles?: readonly HitBox[],
  inside?: ShotInside,
): Hit {
  let best: Hit = { kind: "nothing", distance: range };
  const inner = inside?.(origin, dir, range);
  if (inner && inner.distance < range) best = { kind: "wall", distance: inner.distance, facing: inner.facing };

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
      if (tops.has(f)) return true;
      const x = origin.x + dir.x * range * t, z = origin.z + dir.z * range * t, y = origin.y + dir.y * range * t, floor = groundHeight(x, z, y);
      return y > floor + FENCE_TOP || floor < groundHeight(x, z) - 1; // (or it goes under it, in an underpass)
    }));
    if (met !== undefined && met * range < best.distance) best = { kind: "wall", distance: met * range };
    const built = tops && buildingAhead(origin, dir, range, walls, tops);
    if (built && built.distance < best.distance) {
      const { f, edge, distance } = built;
      best = { kind: "wall", distance };
      if (edge === undefined) best.facing = groundFacing((x, z) => heightOn(f, x, z, tops.get(f)!.top), origin.x + dir.x * distance, origin.z + dir.z * distance);
      else {
        const j = (edge + 2) % f.length, nx = f[edge + 1] - f[j + 1], nz = f[j] - f[edge], l = Math.hypot(nx, nz);
        const to = (nx * dir.x + nz * dir.z > 0 ? -1 : 1) / l;
        best.facing = { x: nx * to, y: 0, z: nz * to };
      }
    }
  }

  vehicles?.forEach((b, index) => {
    // (nowhere near it: most of them)
    const dx = b.x - origin.x, dy = b.y + b.height / 2 - origin.y, dz = b.z - origin.z, r = Math.hypot(b.length, b.width, b.height) / 2 + 1;
    const along = Math.max(0, Math.min(best.distance, dx * dir.x + dy * dir.y + dz * dir.z));
    if ((dx - dir.x * along) ** 2 + (dy - dir.y * along) ** 2 + (dz - dir.z * along) ** 2 > r * r) return;
    const vehicle = shootable(b), met = meets(vehicle, origin, dir, best.distance);
    if (met && met.distance < best.distance) best = { kind: "vehicle", index, vehicle, ...met };
  });

  const under = groundMet(origin, dir, groundHeight, inner);
  for (let t = GROUND_STEP; t < best.distance; t += GROUND_STEP) {
    if (under(t)) {
      // (somewhere in that last step: where)
      let near = t - GROUND_STEP, far = t;
      while (far - near > 0.02) {
        const mid = (near + far) / 2;
        if (under(mid)) far = mid;
        else near = mid;
      }
      best = { kind: "ground", distance: far };
      break;
    }
  }
  return best;
}

/** Whether (x, z) is within footprint `f`. */
function within(f: number[], x: number, z: number): boolean {
  let is = false;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2)
    if (f[i + 1] > z !== f[j + 1] > z && x < ((f[j] - f[i]) * (z - f[i + 1])) / (f[j + 1] - f[i + 1]) + f[i]) is = !is;
  return is;
}

/** The first building met along `dir` (a unit vector) within `range`: how far off, its footprint, and which edge of it
 * (undefined: it's the roof, come down on). */
function buildingAhead(origin: V3, dir: V3, range: number, index: ObstacleIndex, spans: Spans): { distance: number; f: number[]; edge?: number } | undefined {
  let best: { distance: number; f: number[]; edge?: number } | undefined;
  const met = new Map<number[], { d: number; edge: number }[]>();
  crossings(index, origin.x, origin.z, origin.x + dir.x * range, origin.z + dir.z * range, (f, t, edge) => {
    if (!spans.has(f)) return;
    const list = met.get(f);
    if (list) list.push({ d: t * range, edge });
    else met.set(f, [{ d: t * range, edge }]);
  });
  for (const [f, at] of met) {
    const span = spans.get(f)!;
    const over = (d: number) => origin.y + dir.y * d - heightOn(f, origin.x + dir.x * d, origin.z + dir.z * d, span.top);
    at.sort((a, b) => a.d - b.d);
    for (let i = 0; i < at.length; i++) {
      const { d, edge } = at[i];
      if (best && d >= best.distance && !(i > 0 && at[i - 1].d < best.distance)) break;
      if (over(d) > 0 || origin.y + dir.y * d < span.bottom) continue;
      const was = i > 0 ? at[i - 1].d : d, mid = (was + d) / 2;
      // (in over its eaves and below them by the far side: it's the roof that was hit, between the two)
      const roof = i > 0 && over(was) > 0 && within(f, origin.x + dir.x * mid, origin.z + dir.z * mid);
      let near = roof ? was : d, far = d;
      while (far - near > 0.02) {
        const mid = (near + far) / 2;
        if (over(mid) > 0) near = mid;
        else far = mid;
      }
      if (!best || far < best.distance) best = { distance: far, f, edge: roof ? undefined : edge };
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
export function solidAhead(origin: V3, dir: V3, range: number, solids: { index: ObstacleIndex; spans: Spans } | undefined, ground: ShotGround, inside?: ShotInside): number | undefined {
  const inner = inside?.(origin, dir, range);
  const best = Math.min((solids && buildingAhead(origin, dir, range, solids.index, solids.spans)?.distance) ?? Infinity, inner?.distance ?? Infinity);
  const under = groundMet(origin, dir, ground, inner);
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
