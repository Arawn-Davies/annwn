import type * as THREE from "three";
import type { Body } from "../air/contact";
import { type DriveGraph, laneOffset } from "../npc/traffic";
import { sizeOf } from "../player/carKinds";
import { plainVehicle } from "../player/plainVehicle";
import type { MapMarker } from "../ui/minimap";
import { ARMY, SWAT } from "./wanted";
import type { Levels } from "../world/underpass";

/** Who's sent after you by road. Each brings a crew, who get out where it pulls up. */
export type Force = "police" | "swat" | "jeep" | "apc";
export type Crew = "swat" | "army" | undefined; // (undefined: ordinary police)

/** top speed and pull, m/s; how near it stops; who's in it and how many; whether it has a gun of its own. */
export const FORCE: Record<Force, { top: number; pull: number; stop: number; crew: Crew; seats: number; gun?: boolean }> = {
  police: { top: 34, pull: 6, stop: 13, crew: undefined, seats: 2 },
  swat: { top: 27, pull: 3.6, stop: 11, crew: "swat", seats: 3 },
  jeep: { top: 29, pull: 4.5, stop: 15, crew: "army", seats: 2 },
  apc: { top: 24, pull: 3, stop: 20, crew: "army", seats: 4, gun: true },
};
const SENT: Force[][] = [[], [], ["police"], ["police", "police"], ["police", "police", "swat", "swat"], ["police", "swat", "swat", "jeep", "jeep", "apc"]];
/** What comes after you at `stars` (the road blocks besides). */
export const sentFor = (stars: number): Force[] => SENT[Math.max(0, Math.min(SENT.length - 1, stars))];
const BLOCKS: Force[][] = [["police", "swat"], ["jeep", "apc"]]; // the vehicles across the road: the first at SWAT stars, both at ARMY

const REACH = 520; // metres by road that the ways to you are worked out for
const A_FRAME = 90; // of the roads' points, looked at each frame
const FROM = 120, OUT_OF_SIGHT = 60; // metres: they start no nearer than this; and are gone past this, unseen
const BRAKE = 7;
const TAKEN_AT = 2; // m/s: any faster and you can't get into it
const LET_OUT = 60; // metres within which a crew gets out
const FROM_ROAD = 250; // or, as near as the road comes to you, within this
const GUN = { range: 75, every: 0.4, damage: 5, hits: 0.35 };

export type Unit = {
  kind: Force; x: number; y: number; z: number; heading: number; speed: number;
  /** The road points it's between, and how far along. */
  from: number; to: number; along: number;
  crew: number;
  block?: boolean; leaving?: boolean; stopped: boolean;
  next: number; idle: number;
  /** The clear road ahead of it, and frames till that's looked at again. */
  room: number; look: number;
  drawn: ReturnType<typeof plainVehicle>;
};
type Point = { x: number; y: number; z: number };

export function createPursuit(o: {
  scene: Pick<THREE.Object3D, "add" | "remove">;
  /** The ground at (x, z), to what's at height `y` there: an underpass's floor, to one down in it. */
  ground: (x: number, z: number, y?: number) => number;
  under?: Pick<Levels, "road" | "holds">;
  /** The roads, and the point of them nearest a place. */
  roads: () => { graph: DriveGraph; nearest: (x: number, z: number) => number | undefined } | undefined;
  /** (with heights, not through an underpass's lid or walls either) */
  canSee: (x0: number, z0: number, x1: number, z1: number, y0?: number, y1?: number) => boolean;
  rand?: () => number;
}) {
  const rand = o.rand ?? Math.random;
  const units: Unit[] = [];
  let graph: DriveGraph | undefined;
  /** How far each road point is from you by road; and the next lot, a few points a frame. */
  let ways = new Map<number, number>(), waysAt: { x: number; z: number } | undefined;
  let working: { dist: Map<number, number>; queue: number[]; head: number; at: { x: number; z: number }; pair?: [number, number] } | undefined;
  /** You're down in an underpass, between these two points of the road through it: they come in from either. */
  let pair: [number, number] | undefined;
  let sendAt = 0, blockAt = 0;
  let you: { x: number; z: number } = { x: 0, z: 0 };
  for (const kind of Object.keys(FORCE) as Force[]) plainVehicle(kind); // (each kind's shape made as the game starts, not as it's sent)
  /** Pulled up near enough you for its crew to get out. */
  const here = (u: Unit) => u.stopped && !u.leaving && (!u.block || Math.hypot(you.x - u.x, you.z - u.z) < LET_OUT);

  const gone = (u: Unit) => {
    o.scene.remove(u.drawn.mesh);
    units.splice(units.indexOf(u), 1);
  };
  const lengthOf = (g: DriveGraph, a: number, b: number) => Math.hypot(g.x(b) - g.x(a), g.z(b) - g.z(a)) || 0.01;
  /** On from `n`: nearer you by road (or, `away`, further off). */
  const onward = (g: DriveGraph, n: number, came: number | undefined, away = false): number | undefined => {
    if (!away && pair?.includes(n)) return pair[0] === n ? pair[1] : pair[0]; // (in, to you)
    let best: number | undefined, score = Infinity;
    for (const m of g.neighbours(n)) {
      const d = ways.get(m) ?? REACH * 2;
      const s = (away ? -d : d + lengthOf(g, n, m)) + (m === came ? (away ? 1e6 : 0.1) : 0);
      if (s < score) (score = s), (best = m);
    }
    return best;
  };
  const place = (kind: Force, x: number, z: number, heading: number, from: number, to: number): Unit => {
    const drawn = plainVehicle(kind);
    const u: Unit = { kind, x, y: o.ground(x, z), z, heading, speed: 0, from, to, along: 0, crew: FORCE[kind].seats, stopped: false, next: 0, idle: 0, room: 1e3, look: 0, drawn };
    o.scene.add(drawn.mesh);
    units.push(u);
    return u;
  };
  /** The two points of the road through the underpass you're in that you're between; undefined if you're not in one. */
  const between = (g: DriveGraph, me: Point, nearest: (x: number, z: number) => number | undefined): [number, number] | undefined => {
    const road = o.under?.road(me.x, me.z, me.y);
    if (!road) return undefined;
    const b = nearest(road.to.x, road.to.z), ex = road.to.x - road.from.x, ez = road.to.z - road.from.z, l = Math.hypot(ex, ez) || 1;
    const along = (x: number, z: number) => ((x - road.from.x) * ex + (z - road.from.z) * ez) / l, mine = along(me.x, me.z);
    // (along it from its first end, a point at a time, till you're passed)
    for (let k = 0, n = nearest(road.from.x, road.from.z); k < 60 && n !== undefined && b !== undefined && n !== b; k++) {
      const at = along(g.x(n), g.z(n));
      const next: number | undefined = g.neighbours(n).find((m) => along(g.x(m), g.z(m)) > at && Math.abs((g.x(m) - road.from.x) * ez - (g.z(m) - road.from.z) * ex) / l < 2.5);
      if (next === undefined) return undefined;
      if (along(g.x(next), g.z(next)) >= mine) return [n, next];
      n = next;
    }
    return undefined;
  };
  /** The ways to you by road, worked out again once you've moved, a little at a time. */
  const work = (g: DriveGraph, me: Point, nearest: (x: number, z: number) => number | undefined) => {
    if (!working && (!waysAt || Math.hypot(me.x - waysAt.x, me.z - waysAt.z) > 25)) {
      const ends = between(g, me, nearest), n = ends ? ends[0] : nearest(me.x, me.z);
      if (n === undefined) {
        ways.clear();
        pair = undefined;
        return;
      }
      const from = ends ?? [n];
      working = { dist: new Map(from.map((m) => [m, ends ? Math.hypot(g.x(m) - me.x, g.z(m) - me.z) : 0])), queue: [...from], head: 0, at: { x: me.x, z: me.z }, pair: ends };
    }
    if (!working) return;
    const { dist, queue } = working;
    for (let k = 0; k < A_FRAME && working.head < queue.length; k++) {
      const n = queue[working.head++], d = dist.get(n)!;
      for (const m of g.neighbours(n)) {
        const there = d + lengthOf(g, n, m);
        if (there < REACH && there < (dist.get(m) ?? Infinity) - 0.01) {
          dist.set(m, there);
          queue.push(m);
        }
      }
    }
    if (working.head >= queue.length) {
      ways = dist;
      waysAt = working.at;
      pair = working.pair;
      working = undefined;
    }
  };
  /** A road point out of your sight that `ok` likes, or undefined. */
  const spot = (g: DriveGraph, me: Point, ok: (n: number, by: number, d: number) => boolean): number | undefined => {
    const all: number[] = [];
    for (const [n, by] of ways) if (g.neighbours(n).length && ok(n, by, Math.hypot(g.x(n) - me.x, g.z(n) - me.z))) all.push(n);
    for (let k = 0; k < 6 && all.length; k++) {
      const n = all[Math.floor(rand() * all.length)];
      if (Math.hypot(g.x(n) - me.x, g.z(n) - me.z) > 200 || !o.canSee(g.x(n), g.z(n), me.x, me.z)) return n;
    }
    return undefined;
  };
  /** Whether there's a road block of theirs on the way from `n` to you. */
  const shut = (g: DriveGraph, n: number): boolean => {
    const blocks = units.filter((u) => u.block);
    for (let k = 0, at: number | undefined = n, came: number | undefined; blocks.length && k < 200 && at !== undefined && (ways.get(at) ?? 0) > 20; k++) {
      const x = g.x(at), z = g.z(at);
      if (blocks.some((b) => Math.hypot(b.x - x, b.z - z) < 14)) return true;
      const next: number | undefined = onward(g, at, came);
      came = at;
      at = next;
    }
    return false;
  };
  const send = (g: DriveGraph, kind: Force, me: Point) => {
    let n: number | undefined;
    const free = (n: number) => !units.some((u) => Math.hypot(u.x - g.x(n), u.z - g.z(n)) < 25);
    for (let k = 0; k < 4; k++) if ((n = spot(g, me, (n, by, d) => by > 160 && by < 430 && d > FROM && free(n))) === undefined || !shut(g, n)) break;
      else n = undefined;
    const to = n === undefined ? undefined : onward(g, n, undefined);
    if (n === undefined || to === undefined) return;
    const u = place(kind, g.x(n), g.z(n), Math.atan2(g.x(n) - g.x(to), g.z(n) - g.z(to)), n, to);
    u.speed = FORCE[kind].top * 0.5;
  };
  /** Two vehicles slewed across the road ahead of you (or any way out, if you're standing). */
  const blockRoad = (g: DriveGraph, kinds: Force[], me: Point, vx: number, vz: number) => {
    const v = Math.hypot(vx, vz);
    const taken = units.filter((u) => u.block);
    const n = spot(g, me, (n, by, d) => {
      if (by < 110 || by > 340 || d < 90 || g.neighbours(n).length !== 2) return false;
      if (v > 4 && ((g.x(n) - me.x) * vx + (g.z(n) - me.z) * vz) / (d * v) < 0.5) return false;
      return g.edge(n, g.neighbours(n)[0]).width >= 5 && !taken.some((u) => Math.hypot(u.x - g.x(n), u.z - g.z(n)) < 80);
    });
    if (n === undefined) return;
    const m = g.neighbours(n)[0], l = lengthOf(g, n, m), dx = (g.x(m) - g.x(n)) / l, dz = (g.z(m) - g.z(n)) / l, side = laneOffset(g.edge(n, m).width);
    kinds.forEach((kind, k) => {
      const s = k ? -1 : 1, x = g.x(n) + dz * side * s + dx * 2.6 * s, z = g.z(n) - dx * side * s + dz * 2.6 * s;
      const u = place(kind, x, z, Math.atan2(-dx, -dz) + s * 1.25, n, m);
      u.block = u.stopped = true;
    });
  };

  /** How far `u` can go on its way before its nose is in another of them (looked at a few frames apart). Of two on the
   * move, the one nearer you goes first, or each would wait for the other. */
  const roomAhead = (g: DriveGraph, u: Unit): number => {
    const mine = sizeOf(u.kind), left = (w: Unit) => (ways.get(w.to) ?? 1e9) + lengthOf(g, w.from, w.to) - w.along, rank = left(u);
    const others = units.filter((w) => w !== u && !w.leaving && Math.abs(w.x - u.x) < 70 && Math.abs(w.z - u.z) < 70 && (w.speed < 0.6 || left(w) <= rank || Math.cos(w.heading - u.heading) < -0.5));
    if (!others.length) return 1e3;
    let from = u.from, to = u.to, along = u.along;
    for (let s = 0; s < 60; s += 1.5, along += 1.5) {
      let l = lengthOf(g, from, to);
      while (along > l) {
        const next = onward(g, to, from);
        if (next === undefined) return 1e3;
        (along -= l), (from = to), (to = next), (l = lengthOf(g, from, to));
      }
      const dx = (g.x(to) - g.x(from)) / l, dz = (g.z(to) - g.z(from)) / l, out = along + (mine.length - mine.width) / 2;
      const x = g.x(from) + dx * out, z = g.z(from) + dz * out;
      for (const w of others) {
        const size = sizeOf(w.kind), hx = -Math.sin(w.heading), hz = -Math.cos(w.heading), half = (size.length - size.width) / 2;
        const t = Math.max(-half, Math.min(half, (x - w.x) * hx + (z - w.z) * hz));
        if (Math.hypot(x - w.x - hx * t, z - w.z - hz * t) < (mine.width + size.width) / 2 + 0.5 && (x - w.x) * dx + (z - w.z) * dz < size.width) {
          // (behind one on the move, as far as it'll have gone; at one coming the other way, half each)
          const theirs = -(Math.sin(w.heading) * dx + Math.cos(w.heading) * dz) * w.speed;
          return theirs > 0.6 ? s + (theirs * theirs) / (2 * BRAKE) : theirs < -0.6 ? s / 2 : s;
        }
      }
    }
    return 1e3;
  };

  const drive = (g: DriveGraph, u: Unit, me: Point, vx: number, vz: number, dt: number) => {
    const f = FORCE[u.kind], d = Math.hypot(me.x - u.x, me.z - u.z), l = lengthOf(g, u.from, u.to);
    let want = f.top;
    if (!u.leaving) {
      // up behind you, and stopped by you: at your own pace while you're getting away
      const away = d > 1 ? Math.max(0, ((me.x - u.x) * vx + (me.z - u.z) * vz) / d) : 0;
      want = Math.min(want, (away > 4 ? away : 0) + Math.sqrt(2 * BRAKE * 0.7 * Math.max(0, d - f.stop)));
      // as near as the road comes to you
      if (!(pair?.includes(u.from) && pair.includes(u.to)) && (ways.get(u.to) ?? 1e9) >= (ways.get(u.from) ?? 1e9) && d < FROM_ROAD && away <= 4) want = Math.min(want, Math.sqrt(2 * BRAKE * 0.7 * Math.max(0, l * 0.5 - u.along)));
    }
    // round the next bend at a speed it'll take
    const on = onward(g, u.to, u.from, u.leaving);
    if (on !== undefined) {
      const lb = lengthOf(g, u.to, on), turn = ((g.x(u.to) - g.x(u.from)) * (g.x(on) - g.x(u.to)) + (g.z(u.to) - g.z(u.from)) * (g.z(on) - g.z(u.to))) / (l * lb);
      const bend = turn > 0.95 ? f.top : 5 + 14 * Math.max(0, turn);
      want = Math.min(want, Math.sqrt(bend * bend + 2 * BRAKE * 0.7 * Math.max(0, l - u.along)));
    }
    // not into another
    if (u.look-- <= 0 || u.room < 8) (u.look = 3), (u.room = roomAhead(g, u));
    want = Math.min(want, Math.sqrt(2 * BRAKE * 0.6 * Math.max(0, u.room - 1.5)));
    u.speed = want > u.speed ? Math.min(want, u.speed + f.pull * dt) : Math.max(want, u.speed - BRAKE * dt);
    if (u.room <= 0.5) u.speed = 0;
    const step = Math.min(u.speed * dt, Math.max(0, u.room));
    u.along += step;
    u.room -= step;
    for (let k = 0; k < 8; k++) {
      const len = lengthOf(g, u.from, u.to);
      if (u.along < len) break;
      const next = onward(g, u.to, u.from, u.leaving);
      if (next === undefined) {
        u.along = len;
        u.speed = 0;
        break;
      }
      u.along -= len;
      u.from = u.to;
      u.to = next;
    }
    // nearly down the middle of the road, past the traffic; eased round the bends
    const len = lengthOf(g, u.from, u.to), dx = (g.x(u.to) - g.x(u.from)) / len, dz = (g.z(u.to) - g.z(u.from)) / len, off = laneOffset(g.edge(u.from, u.to).width) * 0.3;
    const e = Math.min(1, dt * 7);
    u.x += (g.x(u.from) + dx * u.along + dz * off - u.x) * e;
    u.z += (g.z(u.from) + dz * u.along - dx * off - u.z) * e;
    const turn = Math.atan2(-dx, -dz) - u.heading;
    if (u.speed > 0.3) u.heading += Math.max(-3.2 * dt, Math.min(3.2 * dt, Math.atan2(Math.sin(turn), Math.cos(turn))));
    u.stopped = u.speed < 0.6 && !u.leaving && (d < LET_OUT || (d < FROM_ROAD && Math.min(ways.get(u.from) ?? 1e9, ways.get(u.to) ?? 1e9) < 40));
  };

  return {
    list: (): readonly Unit[] => units,
    /** Solid to you, your car and your aircraft: those near (x, z). */
    solids: (x: number, z: number, y?: number): Body[] =>
      // (at height `y`: not one on the road over your head)
      units.filter((u) => Math.hypot(u.x - x, u.z - z) < 60 && (y === undefined || u.y - y < 3)).map((u) => {
        const { length, width } = sizeOf(u.kind), l = length / 2 - width / 2;
        return { x: u.x, z: u.z, dx: -Math.sin(u.heading) * l, dz: -Math.cos(u.heading) * l, r: width / 2, top: u.y + (u.kind === "police" ? 1.5 : 2.3) };
      }),
    /** The one stood within `reach` metres of (x, z), measured from its side, to be got into: none on the move. */
    beside(at: { x: number; z: number }, reach: number): Unit | undefined {
      let best: Unit | undefined, bestD = reach;
      for (const u of units) {
        if (Math.abs(u.speed) > TAKEN_AT) continue;
        const { length, width } = sizeOf(u.kind), s = Math.sin(u.heading), c = Math.cos(u.heading), dx = at.x - u.x, dz = at.z - u.z;
        const d = Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - width / 2), Math.max(0, Math.abs(dx * s + dz * c) - length / 2));
        if (d < bestD) (bestD = d), (best = u);
      }
      return best;
    },
    /** It's yours: no longer one of theirs. What and where it was, and how many were still in it. */
    take(u: Unit): Pick<Unit, "kind" | "x" | "y" | "z" | "heading" | "crew" | "drawn"> {
      const { kind, x, y, z, heading, crew, drawn } = u;
      gone(u);
      return { kind, x, y, z, heading, crew, drawn };
    },
    /** What a shell or a rocket of yours meets: the blast wrecks them (strike). */
    targets: () => units.map((u) => ({ x: u.x, y: u.y + 1, z: u.z, r: sizeOf(u.kind).length / 2, wreck: () => {} })),
    markers: (): MapMarker[] => units.map((u) => ({ x: u.x, z: u.z, shape: "dot", size: 4, colour: u.kind === "police" || u.kind === "swat" ? "#4d8dff" : "#8fae4a", label: u.kind }) as MapMarker),
    /** Whether any of `crew` are on their way by road at `stars`: in what's after you, or still to be sent. */
    coming(crew: Crew, stars: number): boolean {
      if (!o.roads()) return false;
      const sent = units.filter((u) => !u.block && !u.leaving && FORCE[u.kind].crew === crew);
      return sent.some((u) => u.crew > 0) || sent.length < sentFor(stars).filter((k) => FORCE[k].crew === crew).length;
    },
    /** One of `crew` gets out of a vehicle that's pulled up: where, or undefined if there's none to. */
    letOut(crew: Crew): { x: number; z: number; /** (down in an underpass) */ below: boolean } | undefined {
      const u = units.find((u) => here(u) && u.crew > 0 && FORCE[u.kind].crew === crew);
      if (!u) return undefined;
      const { length, width } = sizeOf(u.kind), side = u.crew % 2 ? 1 : -1, back = length * (0.1 + 0.12 * u.crew);
      u.crew--;
      const c = Math.cos(u.heading), s = Math.sin(u.heading), out = side * (width / 2 + 0.6);
      return { x: u.x + c * out + s * back, z: u.z - s * out + c * back, below: !!o.under?.holds(u.x, u.z, u.y) };
    },
    /** A blast at `at`: those within `radius` are wrecked. Which, and where. */
    strike(at: Point, radius: number): Unit[] {
      const hit = units.filter((u) => Math.hypot(u.x - at.x, u.y + 1 - at.y, u.z - at.z) <= radius + 1.5);
      for (const u of hit) gone(u);
      return hit;
    },
    clear() {
      while (units.length) gone(units[0]);
      sendAt = blockAt = 0;
    },
    /** `vx`, `vz`: how you're moving. `shoot`: a gun of theirs fired at you, and hit or not. */
    update(p: { stars: number; me: Point; vx: number; vz: number; now: number; dt: number; aloft?: boolean; shoot(from: Point, damage: number, hit: boolean): void }) {
      if (!p.stars && !units.length) return;
      const roads = o.roads();
      if (!roads) return this.clear();
      const { me, vx, vz, now, dt } = p, g = roads.graph;
      you = me;
      if (g !== graph) {
        // (the roads given anew, a sector of the map come or gone: each put on the nearest of them)
        graph = g;
        ways = new Map();
        waysAt = working = pair = undefined;
        for (const u of [...units]) {
          const n = roads.nearest(u.x, u.z), to = n === undefined ? undefined : g.neighbours(n)[0];
          if (n === undefined || to === undefined) gone(u);
          else (u.from = n), (u.to = to), (u.along = 0);
        }
      }
      work(g, me, roads.nearest);
      const moving = Math.hypot(vx, vz);
      // sent for, one at a time; more than the stars ask for go home
      const need = p.aloft ? [] : [...sentFor(p.stars)];
      for (const u of units) {
        if (u.block || u.leaving) continue;
        const k = need.indexOf(u.kind);
        if (k >= 0) need.splice(k, 1);
        else if (!p.aloft) u.leaving = true;
      }
      if (need.length && ways.size && now >= sendAt) {
        sendAt = now + 1.2;
        send(g, need[0], me);
      }
      // the roads blocked ahead of you, again further on once you're past
      const blocks = p.aloft || p.stars < SWAT ? 0 : p.stars < ARMY ? 1 : 2;
      if (units.filter((u) => u.block).length < blocks * 2 && ways.size && now >= blockAt) {
        blockAt = now + 2.5;
        blockRoad(g, BLOCKS[units.some((u) => u.block && (u.kind === "police" || u.kind === "swat")) ? 1 : 0], me, vx, vz);
      }
      for (const u of [...units]) {
        const d = Math.hypot(me.x - u.x, me.z - u.z), seen = d < 250 && o.canSee(u.x, u.z, me.x, me.z, u.y, me.y);
        if (u.block) {
          const behind = moving > 4 && ((u.x - me.x) * vx + (u.z - me.z) * vz) / (d * moving) < -0.3;
          if (!blocks || d > 380 || (behind && d > 90)) {
            if (d > OUT_OF_SIGHT && !seen) gone(u);
            if (!units.includes(u)) continue;
          }
        } else {
          drive(g, u, me, vx, vz, dt);
          // (its crew out and lost, or nothing left for it to do: gone once you can't see it, and another sent)
          // (or it's held up behind something, a road block of theirs: gone sooner)
          const held = !u.leaving && u.speed < 0.6 && !here(u);
          u.idle = u.leaving || held || (u.crew === 0 && d > 40) ? u.idle + dt : 0;
          if (d > REACH + 80 || (d > OUT_OF_SIGHT && !seen && u.idle > (u.leaving ? 1 : held ? 5 : 25)) || (u.leaving && u.idle > 60)) {
            gone(u);
            continue;
          }
        }
        const { length } = sizeOf(u.kind), fx = -Math.sin(u.heading) * length * 0.3, fz = -Math.cos(u.heading) * length * 0.3;
        const front = o.ground(u.x + fx, u.z + fz, u.y), back = o.ground(u.x - fx, u.z - fz, u.y);
        u.y = (front + back) / 2;
        const { mesh, flash } = u.drawn;
        mesh.position.set(u.x, u.y, u.z);
        mesh.rotation.set(Math.max(-0.5, Math.min(0.5, Math.atan2(front - back, length * 0.6))), u.heading, 0, "YXZ");
        flash(u.leaving ? undefined : now + u.from * 0.13);
        if (FORCE[u.kind].gun && !u.leaving && p.stars >= ARMY && d < GUN.range && seen && now >= u.next) {
          u.next = now + GUN.every;
          p.shoot({ x: u.x, y: u.y + 2.75, z: u.z }, GUN.damage, rand() < GUN.hits);
        }
      }
    },
  };
}
