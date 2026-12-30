import * as THREE from "three";
import { skinIndex } from "./skins";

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
const APPROACH = 20, EASE = 0.05;
const OUT = 2; // metres its walls and floor run on out of each mouth: the ground's points are 2 m apart natively, and cut there
/** How far the ground's kept under the road that's laid on it. */
const UNDER_ROAD = 0.1;
/** How far under the ceiling somebody can be up to and still be on the floor, not on top. */
const UNDER = 0.3;
/** The kerb along the foot of each wall, metres wide and high: nobody's feet go on it, nor wheels. */
const KERB = 0.45, KERB_HIGH = 0.12;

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
    const kerb = KERB * Math.min(1, along / 1.5, (length - along) / 1.5); // (eased in from the mouth: nobody's shoved aside there)
    const least = u.divided ? WALL / 2 + kerb + radius : -Infinity, most = u.half - kerb - radius, side = across < 0 ? -1 : 1;
    const to = u.divided ? side * Math.min(most, Math.max(least, Math.abs(across))) : Math.min(most, Math.max(-most, across));
    const by = to - across, ux = (u.to[0] - u.from[0]) / length, uz = (u.to[1] - u.from[1]) / length;
    return { x: x - uz * by, z: z + ux * by };
  }
  return undefined;
}

/** How tall somebody on foot is, and how far the beams hang under the ceiling. */
const TALL = 1.85, BEAM = 0.3;

export type Way3 = { x: number; y: number; z: number };
/** What a straight line does in an underpass: from `from` metres along it to `to` it's down inside, and `distance` is where it
 * meets a wall, the wall between or the ceiling (`facing`: out of it), Infinity if it goes right through. */
export type Inside = { from: number; to: number; distance: number; facing?: Way3 };
/** That, for the line from `o` along `dir` (a unit vector): undefined for one that's never down in one. The floor's the ground's
 * business, and so is the lid to what comes down on it from above. */
export function insideHit(list: readonly Underpass[], o: Way3, dir: Way3, range: number): Inside | undefined {
  for (const u of list) {
    const { along, across, length } = within(u, o.x, o.z), ux = (u.to[0] - u.from[0]) / length, uz = (u.to[1] - u.from[1]) / length;
    if (along < -range || along > length + range || Math.abs(across) > u.half + range) continue;
    const slope = (u.to[2] - u.from[2]) / length, da = dir.x * ux + dir.z * uz, dc = dir.z * ux - dir.x * uz, dh = dir.y - slope * da;
    const up = o.y - u.from[2] - slope * along;
    const open = (t: number) => Math.abs(across + dc * t) <= u.half && up + dh * t > -0.5 && up + dh * t < u.headroom;
    // in it already, or in by the mouth it comes to
    const from = along >= 0 && along <= length ? 0 : (along < 0 ? -along : length - along) / da;
    if (!(from >= 0 && from < range) || !open(from)) continue;
    const to = Math.min(range, da > 1e-9 ? (length - along) / da : da < -1e-9 ? -along / da : Infinity);
    let distance = Infinity, face: [number, number, number] | undefined; // (along, up, across)
    const meets = (t: number, way: [number, number, number]) => {
      if (t >= from - 1e-6 && t <= to && t < distance) (distance = Math.max(0, t)), (face = way);
    };
    const side = Math.sign(dc);
    if (side) meets((side * u.half - across) / dc, [0, 0, -side]);
    if (dh > 0) meets((u.headroom - up) / dh, [0, -1, 0]);
    if (u.divided) {
      if (from > 0 && Math.abs(across + dc * from) <= WALL / 2) meets(from, [-Math.sign(da), 0, 0]); // (its end, at the mouth)
      if (side && (across + dc * from) * side < 0) meets(((-side * WALL) / 2 - across) / dc, [0, 0, -side]);
    }
    return { from, to, distance, facing: face && { x: ux * face[0] - uz * face[2], y: face[1], z: uz * face[0] + ux * face[2] } };
  }
  return undefined;
}

/** The free camera, flown from `was` to `p`: in at a mouth, or down in one already, it's kept between the walls, the floor (by
 * `clearance`) and the beams, and true. False if it isn't in one: the ground's what it keeps over. */
export function flyIn(list: readonly Underpass[], was: Way3, p: Way3, clearance: number): boolean {
  const OFF = 0.35; // (from a wall: nearer, it'd be seen through)
  for (const u of list) {
    const a = within(u, was.x, was.z), b = within(u, p.x, p.z), { length } = a;
    const open = (along: number, across: number, y: number) => {
      const up = y - floorAlong(u, along, length);
      return Math.abs(across) <= u.half && up > -0.5 && up < u.headroom;
    };
    let across = a.across;
    if (!(a.along >= 0 && a.along <= length && open(a.along, a.across, was.y))) {
      // (which mouth it came to on the way, and whether that was through the opening)
      const end = a.along < 0 && b.along >= 0 ? 0 : a.along > length && b.along <= length ? length : undefined;
      if (end === undefined) continue;
      const t = (end - a.along) / (b.along - a.along);
      across = a.across + (b.across - a.across) * t;
      if (!open(end, across, was.y + (p.y - was.y) * t)) continue;
    }
    if (b.along < 0 || b.along > length) return false; // out of the far end
    const side = across < 0 ? -1 : 1, most = u.half - OFF;
    const to = u.divided ? side * Math.min(most, Math.max(WALL / 2 + OFF, b.across * side)) : Math.min(most, Math.max(-most, b.across));
    const by = to - b.across, ux = (u.to[0] - u.from[0]) / length, uz = (u.to[1] - u.from[1]) / length, floor = floorAlong(u, b.along, length);
    p.x -= uz * by;
    p.z += ux * by;
    p.y = Math.min(floor + u.headroom - BEAM - 0.2, Math.max(floor + clearance, p.y));
    return true;
  }
  return false;
}

/** The underpass that (x, z) is over or in, if there's one. */
const coveredBy = (list: readonly Underpass[], x: number, z: number): Underpass | undefined =>
  list.find((u) => {
    const { along, across, length } = within(u, x, z);
    return along >= 0 && along <= length && Math.abs(across) <= u.half;
  });

/**
 * Who's down in an underpass and who's on top of it, of the people who've no height of their own (npc/pedestrians.ts): by
 * how they came. In at a mouth, they're down there till they're out again; from the side, or put there, they're on top.
 */
export function createLevels(list: () => readonly Underpass[]) {
  const down = new WeakMap<object, boolean>();
  const below = (who: object, x: number, z: number): boolean => {
    const all = list();
    if (!all.length) return false;
    const u = coveredBy(all, x, z);
    if (!u) return down.delete(who), false;
    let is = down.get(who);
    if (is === undefined) {
      const { along, across, length } = within(u, x, z), end = Math.min(along, length - along);
      down.set(who, (is = end < 2 && end < u.half - Math.abs(across)));
    }
    return is;
  };
  return {
    below,
    /** The floor under `who` at (x, z), `top` being what's on top there. */
    floor: (who: object, x: number, z: number, top: number): number => (below(who, x, z) ? floorUnder(list(), x, z)!.floor : top),
    /** Whether what's at (x, z, y) is down in one. */
    holds: (x: number, z: number, y: number): boolean => underpassFloor(list(), x, z, y) !== undefined,
    /** What a shot does down in one (insideHit). */
    inside: (o: Way3, dir: Way3, range: number) => (list().length ? insideHit(list(), o, dir, range) : undefined),
    /** `who`, down in one, kept off its walls at (x, z); undefined if they're not down there. */
    kept(who: object, x: number, z: number, radius: number): { x: number; z: number } | undefined {
      if (!below(who, x, z)) return undefined;
      return keptIn(list(), x, z, floorUnder(list(), x, z)!.floor, radius);
    },
    /** `who` is down in one (or on top) from now on: for one put there, not come in by a mouth. */
    put(who: object, is: boolean): void {
      down.set(who, is);
    },
    /** The road that goes through one, end to end, whose carriageway (x, z, y) is down in: undefined if it's not in one. */
    road(x: number, z: number, y: number): { from: { x: number; z: number }; to: { x: number; z: number } } | undefined {
      if (underpassFloor(list(), x, z, y) === undefined) return undefined;
      const u = coveredBy(list(), x, z);
      let best: number[] | undefined, least = Infinity;
      for (const { points: p } of u?.ways ?? []) {
        const n = p.length, ex = p[n - 2] - p[0], ez = p[n - 1] - p[1], off = Math.abs((x - p[0]) * ez - (z - p[1]) * ex) / (Math.hypot(ex, ez) || 1);
        if (off < least) (least = off), (best = p);
      }
      return best && { from: { x: best[0], z: best[1] }, to: { x: best[best.length - 2], z: best[best.length - 1] } };
    },
    /** Where `who`, at (x, z), should make for to get to `to`, which is down in one or not (`toBelow`): there, or a mouth first. */
    way(who: object, x: number, z: number, to: { x: number; z: number }, toBelow: boolean): { x: number; z: number } {
      const all = list();
      if (!all.length) return to;
      const here = below(who, x, z), u = here ? coveredBy(all, x, z) : coveredBy(all, to.x, to.z) ?? all.find((o) => { const q = within(o, x, z); return Math.abs(q.along - q.length / 2) < q.length / 2 + 9 && Math.abs(q.across) < o.half + 1; });
      if (!u) return to;
      const me = within(u, x, z), you = within(u, to.x, to.z), { length } = me, ux = (u.to[0] - u.from[0]) / length, uz = (u.to[1] - u.from[1]) / length;
      const at = (d: number, c: number) => ({ x: u.from[0] + ux * d - uz * c, z: u.from[1] + uz * d + ux * c });
      const lane = (c: number) => (u.divided ? (c < 0 ? -1 : 1) * (u.half / 2) : Math.max(-u.half + 1.5, Math.min(u.half - 1.5, c)));
      // (whichever mouth's the shorter way round)
      const first = Math.abs(me.along) + Math.abs(you.along) <= Math.abs(length - me.along) + Math.abs(length - you.along);
      const outside = (d: number) => (first ? -d : length + d), out = first ? -me.along : me.along - length;
      if (here) return toBelow && (!u.divided || me.across < 0 === you.across < 0) ? to : at(outside(5), lane(me.across));
      if (toBelow) return out > 0 && out < 9 && Math.abs(me.across - lane(you.across)) < 1.5 ? at(outside(-3), lane(you.across)) : at(outside(5), lane(you.across));
      // (up on top or out past the bank, from in front of a mouth: round the end of its wall, where going straight there is in)
      const mouth = me.along < 0 ? 0 : length, beyond = me.along < 0 ? you.along > 0 : me.along > length && you.along < length;
      if (!beyond) return to;
      const across = me.across + ((mouth - me.along) / (you.along - me.along)) * (you.across - me.across);
      return Math.abs(across) < u.half + 1 ? at(me.along, (me.across < 0 ? -1 : 1) * (u.half + 3)) : to;
    },
  };
}
export type Levels = ReturnType<typeof createLevels>;

/** The covered way as the camera's room (camera/clearView.ts Probe) for who's down in it at (x, z, y): its walls, the wall
 * between and the underside of its beams. It goes on past the mouths, open as they are, so it can look in from behind you. */
export function viewIn(list: readonly Underpass[], x: number, z: number, y: number): { points: number[]; ceiling: number } | undefined {
  const PAST = 12;
  for (const u of list) {
    const { along, across, length } = within(u, x, z);
    if (along < 0 || along > length || Math.abs(across) > u.half || y >= floorAlong(u, along, length) + u.headroom - UNDER) continue;
    const ux = (u.to[0] - u.from[0]) / length, uz = (u.to[1] - u.from[1]) / length;
    const near = u.divided ? WALL / 2 : -u.half, [a, b] = u.divided && across < 0 ? [-u.half, -near] : [near, u.half];
    const at = (d: number, c: number) => [u.from[0] + ux * d - uz * c, u.from[1] + uz * d + ux * c];
    return { points: [...at(-PAST, a), ...at(length + PAST, a), ...at(length + PAST, b), ...at(-PAST, b)], ceiling: floorAlong(u, along, length) + u.headroom - BEAM - 0.15 };
  }
  return undefined;
}

/** Somebody on foot who was at `was` and has now moved (`w`), down in an underpass: their head stops at its ceiling, and
 * they come down again. (Nothing to who's on top of it.) */
export function underCeiling(list: readonly Underpass[], was: { x: number; y: number; z: number }, w: { pos: { x: number; y: number; z: number }; vy: number }): void {
  if (!list.length) return;
  const here = floorUnder(list, w.pos.x, w.pos.z);
  if (!here || was.y >= here.ceiling - UNDER) return;
  const most = here.ceiling - BEAM - TALL;
  if (w.pos.y <= most) return;
  w.pos.y = most;
  w.vy = Math.min(w.vy, 0);
}

/** It ready to draw, where it stands. `dress` lays the scans its points name on its material (skins.ts), where there are any. */
export function underpassGroup(u: Underpass, dress?: (m: THREE.MeshStandardMaterial) => void): THREE.Group {
  const { road, concrete, lights } = underpassParts(u), out = new THREE.Group();
  out.name = "underpass";
  const faced = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  dress?.(faced);
  // (the lights are on day and night: it's dark down there)
  for (const [name, geometry, material] of [["road", road, faced], ["concrete", concrete, faced], ["lights", lights, new THREE.MeshBasicMaterial({ color: 0xfff3da })]] as [string, THREE.BufferGeometry, THREE.Material][]) {
    const mesh = new THREE.Mesh(geometry, material);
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

const paint = (hex: number) => new THREE.Color(hex);
const TARMAC = paint(0x7d7b78), WHITE = paint(0xdedcd3), KERBSTONE = paint(0xa3a099), DADO = paint(0x666c6d), PANEL = paint(0xb4b0a3), RIB = paint(0x9a978c), SOFFIT = paint(0x918e85), STEEL = paint(0x767c80), IRON = paint(0x2c2c2b);
/** Metres: between one light and the next, and from a mouth to where the daylight's gone. */
const LIGHTS = 8, DAYLIGHT = 22;

/** Its lamps, along the ceiling over the middle of each carriageway: x, z, y each. */
export function underpassLamps(u: Underpass): [number, number, number][] {
  const length = lengthOf(u), ux = (u.to[0] - u.from[0]) / length, uz = (u.to[1] - u.from[1]) / length, out: [number, number, number][] = [];
  const mid = (u.half + WALL / 2) / 2;
  for (const c of u.divided ? [-mid, mid] : [0])
    for (let d = LIGHTS / 2; d < length - 1; d += LIGHTS) out.push([u.from[0] + ux * d - uz * c, u.from[1] + uz * d + ux * c, floorAlong(u, d, length) + u.headroom - 0.17]);
  return out;
}

/**
 * What's drawn of it, its points from its own first mouth (a county away from the map's middle they'd shake): the road with
 * its lines, kerbs and gullies; the concrete, panelled between piers, with beams over, a painted foot and a cable tray; and
 * the lights along the ceiling. Coloured by vertex, with skins (skins.ts), and each point as light as the lamps leave it.
 */
export function underpassParts(u: Underpass): { road: THREE.BufferGeometry; concrete: THREE.BufferGeometry; lights: THREE.BufferGeometry } {
  type P = [number, number, number]; // metres along, over the floor, across
  const length = lengthOf(u), rise = (u.to[2] - u.from[2]) / length, ux = (u.to[0] - u.from[0]) / length, uz = (u.to[1] - u.from[1]) / length;
  const { half, headroom } = u, top = headroom + SLAB, thick = 0.5;
  const stone = skinIndex("concrete"), kerb = skinIndex("kerb"), asphalt = skinIndex("asphalt");
  /** How light it is `d` metres along: daylight at the mouths, further in a pool under each lamp. */
  const light = (d: number) => {
    const deep = Math.min(1, Math.max(0, Math.min(d, length - d) / DAYLIGHT)), off = Math.abs((((d - LIGHTS / 2) % LIGHTS) + LIGHTS) % LIGHTS - LIGHTS / 2) / (LIGHTS / 2);
    // (off: 1 under a lamp, 0 half way to the next)
    return 1 - deep * (0.5 - 0.42 * off);
  };
  const made = () => ({ pos: [] as number[], nor: [] as number[], col: [] as number[], skin: [] as number[] });
  type Made = ReturnType<typeof made>;
  /** A flat face, its corners in order round it, seen from the side `toward` points to. */
  const face = (m: Made, corners: [P, P, P, P], toward: P, colour: THREE.Color, k: number, shade = 1) => {
    const at = corners.map(([d, h, c]) => new THREE.Vector3(ux * d - uz * c, h + rise * d, uz * d + ux * c));
    const n = at[2].clone().sub(at[0]).cross(at[3].clone().sub(at[1])).normalize();
    const way = n.dot(new THREE.Vector3(ux * toward[0] - uz * toward[2], toward[1], uz * toward[0] + ux * toward[2]));
    if (way < 0) n.negate();
    for (const i of way < 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]) {
      const l = light(corners[i][0]) * shade;
      m.pos.push(at[i].x, at[i].y, at[i].z);
      m.nor.push(n.x, n.y, n.z);
      m.col.push(colour.r * l, colour.g * l, colour.b * l);
      m.skin.push(k, k === asphalt ? 0 : Math.max(0, corners[i][1]));
    }
  };
  /** A strip from `a` to `b` along, between two lines (height, across), in steps the light can change over. */
  const strip = (m: Made, a: number, b: number, [h0, c0]: [number, number], [h1, c1]: [number, number], toward: P, colour: THREE.Color | ((d: number) => THREE.Color), k: number, shade = 1, step = 2) => {
    for (let n = Math.floor(a / step); n * step < b - 1e-6; n++) {
      const d0 = Math.max(a, n * step), d1 = Math.min(b, (n + 1) * step);
      if (d1 - d0 > 1e-6) face(m, [[d0, h0, c0], [d1, h0, c0], [d1, h1, c1], [d0, h1, c1]], toward, typeof colour === "function" ? colour((d0 + d1) / 2) : colour, k, shade);
    }
  };
  /** A box, all six faces. */
  const box = (m: Made, a: number, b: number, low: number, high: number, left: number, right: number, colour: THREE.Color, k: number, shade = 1) => {
    strip(m, a, b, [low, left], [low, right], [0, -1, 0], colour, k, shade);
    strip(m, a, b, [high, left], [high, right], [0, 1, 0], colour, k, shade);
    strip(m, a, b, [low, left], [high, left], [0, 0, -1], colour, k, shade);
    strip(m, a, b, [low, right], [high, right], [0, 0, 1], colour, k, shade);
    for (const [d, s] of [[a, -1], [b, 1]]) face(m, [[d, low, left], [d, high, left], [d, high, right], [d, low, right]], [s, 0, 0], colour, k, shade);
  };
  const road = made(), solid = made(), lamps = made();
  const from = -OUT, to = length + OUT, FOOT = 1.25, BAND = 0.1, LINE = 0.12;

  // the side walls' tops, backs and ends, the lid's top and the two edges of it you see coming
  for (const s of [-1, 1]) {
    strip(solid, from, to, [-0.3, s * (half + thick)], [top, s * (half + thick)], [0, 0, s], PANEL, stone);
    strip(solid, from, to, [top, s * half], [top, s * (half + thick)], [0, 1, 0], RIB, stone);
    for (const [d, way] of [[from, -1], [to, 1]]) face(solid, [[d, -0.3, s * half], [d, top, s * half], [d, top, s * (half + thick)], [d, -0.3, s * (half + thick)]], [way, 0, 0], PANEL, stone);
  }
  strip(solid, 0, length, [top, -half], [top, half], [0, 1, 0], RIB, stone);
  for (const [d, way] of [[0, -1], [length, 1]]) {
    face(solid, [[d, headroom, -half], [d, top, -half], [d, top, half], [d, headroom, half]], [way, 0, 0], PANEL, stone);
    // (its coping, a hand's breadth proud, with the dark of the drip under it)
    box(solid, Math.min(d, d + way * 0.1), Math.max(d, d + way * 0.1), top - 0.2, top + 0.02, -half, half, KERBSTONE, stone);
    if (u.divided) face(solid, [[d, 0, -WALL / 2], [d, headroom, -WALL / 2], [d, headroom, WALL / 2], [d, 0, WALL / 2]], [way, 0, 0], RIB, stone);
  }

  // (the bit of road in front of the wall between, where the two carriageways meet)
  if (u.divided) for (const [a, b] of [[from, 0], [length, to]]) strip(road, a, b, [0.02, -WALL / 2], [0.02, WALL / 2], [0, 1, 0], TARMAC, asphalt);
  const bays: [number, number][] = u.divided ? [[-half, -WALL / 2], [WALL / 2, half]] : [[-half, half]];
  for (const [left, right] of bays) {
    const l = left + KERB, r = right - KERB, mid = (l + r) / 2;
    // the road between its kerbs: its lines are part of it, not laid over it, so they never flicker
    const across: [number, number, THREE.Color | ((d: number) => THREE.Color), number][] = [
      [l, l + 0.25, TARMAC, 2], [l + 0.25, l + 0.25 + LINE, WHITE, 2], [l + 0.25 + LINE, mid - LINE / 2, TARMAC, 2],
      [mid - LINE / 2, mid + LINE / 2, (d) => (((d % 9) + 9) % 9 < 2 ? WHITE : TARMAC), 1],
      [mid + LINE / 2, r - 0.25 - LINE, TARMAC, 2], [r - 0.25 - LINE, r - 0.25, WHITE, 2], [r - 0.25, r, TARMAC, 2],
    ];
    for (const [a, b, colour, step] of across) strip(road, from, to, [0.02, a], [0.02, b], [0, 1, 0], colour, asphalt, 1, step);
    for (const [wall, edge, s] of [[left, l, 1], [right, r, -1]]) {
      // outside a mouth there's no kerb: the road goes to the wall
      strip(road, from, 0, [0.02, wall], [0.02, edge], [0, 1, 0], TARMAC, asphalt);
      strip(road, length, to, [0.02, wall], [0.02, edge], [0, 1, 0], TARMAC, asphalt);
      strip(road, 0, length, [KERB_HIGH, wall], [KERB_HIGH, edge], [0, 1, 0], KERBSTONE, kerb);
      strip(road, 0, length, [0, edge], [KERB_HIGH, edge], [0, 0, s], KERBSTONE, kerb, 0.8);
      for (const [d, way] of [[0, -1], [length, 1]]) face(road, [[d, 0, wall], [d, KERB_HIGH, wall], [d, KERB_HIGH, edge], [d, 0, edge]], [way, 0, 0], KERBSTONE, kerb);
      for (let d = 10; d < length - 2; d += 16) box(road, d, d + 0.45, 0, 0.032, Math.min(edge, edge + s * 0.24), Math.max(edge, edge + s * 0.24), IRON, stone); // a gully

      // the wall: a painted foot, a pale band, then concrete, dirtier up where the fumes hang
      const own = Math.abs(wall) === half, a = own ? from : 0, b = own ? to : length;
      strip(solid, a, b, [0, wall], [FOOT, wall], [0, 0, s], DADO, stone);
      strip(solid, a, b, [FOOT, wall], [FOOT + BAND, wall], [0, 0, s], WHITE, stone, 0.9);
      strip(solid, a, b, [FOOT + BAND, wall], [headroom - 1, wall], [0, 0, s], PANEL, stone);
      strip(solid, a, b, [headroom - 1, wall], [headroom, wall], [0, 0, s], PANEL, stone, 0.78);
      if (own) for (const [p, q] of [[from, 0], [length, to]]) strip(solid, p, q, [headroom, wall], [top, wall], [0, 0, s], PANEL, stone);
      const proud = (out: number): [number, number] => [Math.min(wall, wall + s * out), Math.max(wall, wall + s * out)];
      for (let d = LIGHTS; d < length - 1; d += LIGHTS) box(solid, d - 0.25, d + 0.25, KERB_HIGH, headroom, ...proud(0.12), RIB, stone); // a pier under each beam
      for (let d = LIGHTS / 2; d < length - 1; d += LIGHTS) box(solid, d - 0.03, d + 0.03, FOOT + BAND, headroom, ...proud(0.015), IRON, stone); // the joint between two panels
      if (own) box(solid, 0.5, length - 0.5, headroom - 0.62, headroom - 0.54, ...proud(0.26), STEEL, stone, 0.8); // the cable tray
    }
    strip(solid, 0, length, [headroom, left], [headroom, right], [0, -1, 0], SOFFIT, stone, 0.72);
    for (let d = LIGHTS; d < length - 1; d += LIGHTS) box(solid, d - 0.25, d + 0.25, headroom - BEAM, headroom, left, right, RIB, stone, 0.85);
    for (let d = LIGHTS / 2; d < length - 1; d += LIGHTS) {
      box(solid, d - 0.85, d + 0.85, headroom - 0.12, headroom, mid - 0.2, mid + 0.2, STEEL, stone);
      box(lamps, d - 0.78, d + 0.78, headroom - 0.17, headroom - 0.12, mid - 0.14, mid + 0.14, WHITE, 0);
    }
  }
  const geometry = (m: Made, dressed: boolean) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(m.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(m.nor, 3));
    if (dressed) {
      g.setAttribute("color", new THREE.Float32BufferAttribute(m.col, 3));
      g.setAttribute("skin", new THREE.Float32BufferAttribute(m.skin, 2));
    }
    return g;
  };
  return { road: geometry(road, true), concrete: geometry(solid, true), lights: geometry(lamps, false) };
}
