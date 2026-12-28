import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Underpasses: a road that goes down a cutting, on under a junction, and comes up out of another. The ground's one height
 * a place, so all there is of the covered part in the survey is what's on top of it. Its floor runs straight from the foot
 * of one cutting to the foot of the other, with walls, a roof and a wall between its two carriageways; and what stands
 * there is on the floor or on the ground above by how high up it is already, as with a bridge and what's under it (bridges.ts).
 */
export type Underpass = {
  /** The middle of each mouth, and the road's height there: x, z, y. */
  from: [number, number, number];
  to: [number, number, number];
  /** From its middle to its side walls, metres. */
  half: number;
  /** From the floor to its ceiling. */
  headroom: number;
  /** Two carriageways, a wall between them. */
  divided?: boolean;
  /** The map's roads that go through it (OpenStreetMap's ids), the middle of each from end to end (x, z, x, z...) and how
   * wide it's drawn: laid on its floor, not on the ground above. */
  ways: { id: number; points: number[]; width: number }[];
};

/** How far in from a mouth the survey's ground still climbs from the cutting to what's on top: a lid's there instead. */
export const LID = 12;
const SLAB = 0.6; // metres thick, the lid
const WALL = 0.4; // metres thick, the wall between
/** How far outside a mouth the survey's ground, already climbing, is brought down to the floor, and how much it may rise
 * a metre over that way (the native ports draw theirs by the same: ports/core/src/underpass.cpp). */
const APPROACH = 8, EASE = 0.03;
const OUT = 2; // metres its walls and floor run on out of each mouth: the ground's points are 2 m apart natively, and cut there
/** How far the ground's kept under the road that's laid on it. */
const UNDER_ROAD = 0.1;
/** How far under the ceiling somebody can be up to and still be on the floor, not on top. */
const UNDER = 0.3;

const lengthOf = (u: Underpass) => Math.hypot(u.to[0] - u.from[0], u.to[1] - u.from[1]);

/** Where (x, z) is in it: metres along from `from`, and across from its middle. */
export function within(u: Underpass, x: number, z: number): { along: number; across: number; length: number } {
  const length = lengthOf(u), ux = (u.to[0] - u.from[0]) / length, uz = (u.to[1] - u.from[1]) / length, dx = x - u.from[0], dz = z - u.from[1];
  return { along: dx * ux + dz * uz, across: dz * ux - dx * uz, length };
}
const floorAlong = (u: Underpass, along: number, length: number) => u.from[2] + (u.to[2] - u.from[2]) * Math.min(1, Math.max(0, along / length));

/** The floor of the underpass under (x, z), or undefined where there's none. */
export function floorUnder(list: readonly Underpass[], x: number, z: number): { floor: number; ceiling: number } | undefined {
  for (const u of list) {
    // (asked of every step anybody takes: most are nowhere near)
    if (x < Math.min(u.from[0], u.to[0]) - u.half || x > Math.max(u.from[0], u.to[0]) + u.half || z < Math.min(u.from[1], u.to[1]) - u.half || z > Math.max(u.from[1], u.to[1]) + u.half) continue;
    const { along, across, length } = within(u, x, z);
    if (along < 0 || along > length || Math.abs(across) > u.half) continue;
    const floor = floorAlong(u, along, length);
    return { floor, ceiling: floor + u.headroom };
  }
  return undefined;
}

/** The floor to stand on at (x, z) for someone at height `y` who's down in an underpass; undefined if they're on top of it,
 * or there's none. */
export function underpassFloor(list: readonly Underpass[], x: number, z: number, y: number): number | undefined {
  const f = floorUnder(list, x, z);
  return f && y < f.ceiling - UNDER ? f.floor : undefined;
}

/** How high the ground may be at (x, z) on the way in to a mouth, or undefined if it isn't on one. */
function wayIn(list: readonly Underpass[], x: number, z: number): number | undefined {
  for (const u of list) {
    const far = u.half + APPROACH;
    if (x < Math.min(u.from[0], u.to[0]) - far || x > Math.max(u.from[0], u.to[0]) + far || z < Math.min(u.from[1], u.to[1]) - far || z > Math.max(u.from[1], u.to[1]) + far) continue;
    const { along, across, length } = within(u, x, z), out = Math.max(-along, along - length);
    if (out > 0 && out < APPROACH && Math.abs(across) <= u.half) return floorAlong(u, along, length) + EASE * out;
  }
  return undefined;
}

/** The ground's height at (x, z) for what's on top: the survey's, but the lid's where that's still climbing out of the
 * cutting, and no hump on the way in. */
export function groundOver(list: readonly Underpass[], x: number, z: number, ground: number): number {
  const f = floorUnder(list, x, z);
  return f ? Math.max(ground, f.ceiling + SLAB) : Math.min(ground, wayIn(list, x, z) ?? ground);
}

/** The floor at (x, z), `ground` being the survey's: an underpass's for who's down in it at height `y`, else what's on top. */
export const floorOr = (list: readonly Underpass[], x: number, z: number, y: number | undefined, ground: number): number =>
  list.length ? ((y === undefined ? undefined : underpassFloor(list, x, z, y)) ?? groundOver(list, x, z, ground)) : ground;

/** Somebody or something `radius` across, down in an underpass at height `y`, kept off its side walls and the wall
 * between: where they are instead of (x, z). Undefined if they're not in one (what's built on top is over them, and in
 * nobody's way down there). */
export function keptIn(list: readonly Underpass[], x: number, z: number, y: number, radius: number): { x: number; z: number } | undefined {
  for (const u of list) {
    const { along, across, length } = within(u, x, z);
    // (a body's middle past a wall's face, a step too far at speed, is still brought back in)
    if (along < 0 || along > length || Math.abs(across) > u.half + 1 || y >= floorAlong(u, along, length) + u.headroom - UNDER) continue;
    const least = u.divided ? WALL / 2 + radius : -Infinity, most = u.half - radius, side = across < 0 ? -1 : 1;
    const to = u.divided ? side * Math.min(most, Math.max(least, Math.abs(across))) : Math.min(most, Math.max(-most, across));
    const by = to - across, ux = (u.to[0] - u.from[0]) / length, uz = (u.to[1] - u.from[1]) / length;
    return { x: x - uz * by, z: z + ux * by };
  }
  return undefined;
}

/** The covered way as the camera's room (camera/clearView.ts Probe) for who's down in it at (x, z, y): its walls, the wall
 * between and its ceiling. It goes on past the mouths, open as they are, so it can look in from behind you. */
export function viewIn(list: readonly Underpass[], x: number, z: number, y: number): { points: number[]; ceiling: number } | undefined {
  const PAST = 12;
  for (const u of list) {
    const { along, across, length } = within(u, x, z);
    if (along < 0 || along > length || Math.abs(across) > u.half || y >= floorAlong(u, along, length) + u.headroom - UNDER) continue;
    const ux = (u.to[0] - u.from[0]) / length, uz = (u.to[1] - u.from[1]) / length;
    const near = u.divided ? WALL / 2 : -u.half, [a, b] = u.divided && across < 0 ? [-u.half, -near] : [near, u.half];
    const at = (d: number, c: number) => [u.from[0] + ux * d - uz * c, u.from[1] + uz * d + ux * c];
    return { points: [...at(-PAST, a), ...at(length + PAST, a), ...at(length + PAST, b), ...at(-PAST, b)], ceiling: floorAlong(u, along, length) + u.headroom - 0.15 };
  }
  return undefined;
}

/** It ready to draw, where it stands (its points from its own mouth: a county away from the map's middle they'd shake). */
export function underpassGroup(u: Underpass): THREE.Group {
  const { road, concrete, lights } = underpassParts(u), out = new THREE.Group();
  out.name = "underpass";
  const parts: [string, THREE.BufferGeometry, THREE.Material][] = [
    ["road", road, new THREE.MeshStandardMaterial({ color: 0x4b4a48, roughness: 0.95 })],
    ["concrete", concrete, new THREE.MeshStandardMaterial({ color: 0x8c8a84, roughness: 0.95 })],
    ["lights", lights, new THREE.MeshStandardMaterial({ color: 0xfff2d6, emissive: 0xffe2ae, emissiveIntensity: 2 })],
  ];
  for (const [name, geometry, material] of parts) {
    const mesh = new THREE.Mesh(geometry.translate(-u.from[0], -u.from[2], -u.from[1]), material);
    mesh.name = `underpass:${name}`;
    mesh.castShadow = mesh.receiveShadow = name !== "lights";
    mesh.userData.still = true; // (the ports: sent again only when it's moved)
    out.add(mesh);
  }
  out.position.set(u.from[0], u.from[2], u.from[1]);
  return out;
}

/** `g` (its points (dx, dz) from the world's) without the triangles that close a mouth, and brought down under the road
 * on the way in; itself if there are none. */
export function openMouths<G extends THREE.BufferGeometry>(list: readonly Underpass[], g: G, dx: number, dz: number): G {
  const index = g.getIndex(), p = g.getAttribute("position");
  if (!list.length || !index) return g;
  if (!g.boundingBox) g.computeBoundingBox();
  const b = g.boundingBox!;
  const near = list.filter((u) => Math.min(u.from[0], u.to[0]) - u.half <= b.max.x + dx && Math.max(u.from[0], u.to[0]) + u.half >= b.min.x + dx && Math.min(u.from[1], u.to[1]) - u.half <= b.max.z + dz && Math.max(u.from[1], u.to[1]) + u.half >= b.min.z + dz);
  if (!near.length) return g;
  for (let i = 0; i < p.count; i++) {
    const most = wayIn(near, p.getX(i) + dx, p.getZ(i) + dz);
    if (most !== undefined && p.getY(i) > most - UNDER_ROAD) p.setY(i, most - UNDER_ROAD);
  }
  const kept: number[] = [], t = new Array<number>(9);
  for (let i = 0; i < index.count; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = index.getX(i + k);
      t[k * 3] = p.getX(v) + dx;
      t[k * 3 + 1] = p.getY(v);
      t[k * 3 + 2] = p.getZ(v) + dz;
    }
    if (!closesMouth(near, t)) kept.push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  }
  if (kept.length !== index.count) g.setIndex(kept);
  return g;
}

/** Whether a triangle of the ground closes a mouth (three points, x y z each): it's in the way through, near an end, and
 * some of it's lower than the lid. Left out of what's drawn. */
export function closesMouth(list: readonly Underpass[], t: ArrayLike<number>): boolean {
  const x = (t[0] + t[3] + t[6]) / 3, z = (t[2] + t[5] + t[8]) / 3, least = Math.min(t[1], t[4], t[7]);
  for (const u of list) {
    const { along, across, length } = within(u, x, z);
    if (along < 0 || along > length || Math.abs(across) > u.half || Math.min(along, length - along) > LID) continue;
    if (least < floorAlong(u, along, length) + u.headroom + SLAB) return true;
  }
  return false;
}

/** Whether one of the map's roads (`id`: OpenStreetMap's, and which piece of it, "24497438:0") goes through one. */
export const goesUnder = (list: readonly Underpass[], id: string): boolean => {
  const way = Number(id.split(":")[0]);
  return list.some((u) => u.ways.some((w) => w.id === way));
};

/** What's drawn of it: the road, the concrete (walls, ceiling, the lids at each end) and the lights along the ceiling. */
export function underpassParts(u: Underpass): { road: THREE.BufferGeometry; concrete: THREE.BufferGeometry; lights: THREE.BufferGeometry } {
  const length = lengthOf(u), rise = u.to[2] - u.from[2], angle = Math.atan2(-(u.to[1] - u.from[1]), u.to[0] - u.from[0]);
  /** A box from `a` to `b` metres along, `low` to `high` over the floor, `left` to `right` across: sloping as the floor does. */
  const box = (a: number, b: number, low: number, high: number, left: number, right: number) => {
    const g = new THREE.BoxGeometry(b - a, high - low, right - left).toNonIndexed(), p = g.getAttribute("position");
    g.translate((a + b) / 2, (low + high) / 2, (left + right) / 2);
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + (rise * p.getX(i)) / length);
    g.computeVertexNormals();
    return g.rotateY(angle).translate(u.from[0], u.from[2], u.from[1]);
  };
  const { half, headroom } = u, top = headroom + SLAB, thick = 0.5;
  const concrete = [
    box(-OUT, length + OUT, -0.3, top, -half - thick, -half),
    box(-OUT, length + OUT, -0.3, top, half, half + thick),
    box(0, length, headroom, top, -half, half),
    ...(u.divided ? [box(0, length, 0, headroom, -WALL / 2, WALL / 2)] : []),
  ];
  const lights: THREE.BufferGeometry[] = [], lanes = u.divided ? [-half / 2, half / 2] : [0];
  for (let d = 4; d < length - 2; d += 8) for (const at of lanes) lights.push(box(d, d + 1.6, headroom - 0.08, headroom, at - 0.12, at + 0.12));
  const merged = (parts: THREE.BufferGeometry[]) => { const out = mergeGeometries(parts); parts.forEach((p) => p.dispose()); return out; };
  return { road: box(-OUT, length + OUT, -0.3, 0.02, -half, half), concrete: merged(concrete), lights: merged(lights) };
}
