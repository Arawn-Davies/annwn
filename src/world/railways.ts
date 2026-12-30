import type * as THREE from "three";
import { type Railway, type Station, nearestAlong, roadAt, roadOf } from "./railway";
import { seatsOf, trainLength } from "./rollingStock";
import type { Seat } from "./carriage";
import { type RunningTrain, besideCar, createTrainService } from "./trainService";

/** Metres from a line that its trains run at all: nobody further off can see one. */
const RUN_NEAR = 4000;

type Service = ReturnType<typeof createTrainService>;
type Line = { rail: Railway; service: Service; box: [number, number, number, number]; near: boolean; known: number; /** Its trains' numbers on the map. */ mine: number[]; /** When its timetable was last looked at. */ asked?: { day: number; minutes: number } };

/** Game minutes between looks at a line's timetable (a fifth of a second): looked at every frame, a train that must wait
 * for the way to clear was placed afresh, stretch by stretch, in each. */
const LOOK_EVERY = 0.1;

/** Metres apart that two lines' stations of the same name are the one station. */
export const SAME_STATION = 400;
const sameStation = (a: Station, b: Station) => a.name === b.name && Math.hypot(a.x - b.x, a.z - b.z) < SAME_STATION;

/** Metres a train keeps behind one of another line's going its way, and short of where one ahead of it joins its road. */
const BEHIND = 60;
/** Metres ahead that it looks for one, and seconds between looks. */
const AHEAD = 900, WATCH_EVERY = 0.25;
/** Metres apart that two roads are the same one. */
const SAME_ROAD = 1.6;

/** How far along its line a train of `a`'s may go for one of `b`'s, on the same road ahead or coming on to it first
 * (undefined: it isn't in the way). */
function heldBy(a: Railway, ta: RunningTrain, b: Railway, tb: RunningTrain): number | undefined {
  const mine = ta.t, other = tb.t, half = trainLength(a) / 2;
  const at = roadAt(b, other.along, roadOf(b, other.along, other.dir)), me = roadAt(a, mine.along, roadOf(a, mine.along, mine.dir));
  if (Math.hypot(at.x - me.x, at.z - me.z) > AHEAD) return undefined;
  // (its tail first, then where it's going: the first of those on my road is where we'd meet)
  for (let on = -trainLength(b) / 2; on <= AHEAD; on += 60) {
    const s = other.along + other.dir * on;
    if (s < 0 || s > b.length) continue;
    const p = roadAt(b, s, roadOf(b, s, other.dir)), k = nearestAlong(a, p.x, p.z), q = roadAt(a, k, roadOf(a, k, mine.dir));
    if (Math.hypot(p.x - q.x, p.z - q.z) > SAME_ROAD) continue;
    const pa = p.heading + (other.dir === 1 ? 0 : Math.PI), qa = q.heading + (mine.dir === 1 ? 0 : Math.PI);
    if (Math.cos(pa - qa) < 0.5) return undefined; // (coming the other way)
    const togo = (k - mine.along) * mine.dir;
    if (togo < 0 || togo > AHEAD) return undefined; // (behind me)
    // (whoever's nearer goes first; as near, the one that left first, or whose name comes first)
    const its = Math.max(0, on);
    if (its > togo + 1 || (Math.abs(its - togo) <= 1 && (ta.order < tb.order || (ta.order === tb.order && (a.name ?? "") < (b.name ?? ""))))) return undefined;
    return k - mine.dir * (half + BEHIND);
  }
  return undefined;
}

/**
 * The railways of a map made of several regions, their trains numbered as one list: each line runs its own timetable,
 * while you're near enough to see it. Come back to one you left and its trains are where the timetable has them.
 */
export function createRailways(add: (car: THREE.Group) => void) {
  const lines: Line[] = [];
  const trains: RunningTrain[] = [];
  const of: { line: Line; k: number }[] = [];
  let holds = new Map<number, number>(), watched = Infinity;
  /** The trains of different lines near `viewer` that are in each other's way: how far each of those behind may go. */
  const watch = () => {
    holds = new Map();
    const near = trains.flatMap((tr, k) => (!tr.done && tr.near !== false && of[k].line.near ? [k] : []));
    for (const i of near)
      for (const j of near) {
        const a = of[i].line, b = of[j].line;
        if (a === b) continue;
        const l = heldBy(a.rail, trains[i], b.rail, trains[j]), dir = trains[i].t.dir;
        if (l === undefined) continue;
        const was = holds.get(i);
        holds.set(i, was === undefined ? l : dir === 1 ? Math.min(was, l) : Math.max(was, l));
      }
    // (one that's past its place already stands where it is)
    for (const [i, l] of holds) if ((l - trains[i].t.along) * trains[i].t.dir < 0) holds.set(i, trains[i].t.along);
  };
  /** The trains a line's sent out since last asked, given their numbers. */
  const number = (line: Line) => {
    for (; line.known < line.service.trains.length; line.known++) {
      line.mine.push(of.length);
      of.push({ line, k: line.known });
      trains.push(line.service.trains[line.known]);
    }
  };
  /** The lines near `viewer` (all of them, for nobody in particular); those left behind stop. */
  const running = (viewer?: { x: number; z: number }) =>
    lines.filter((l) => {
      const [x0, z0, x1, z1] = l.box;
      const near = !viewer || Math.hypot(Math.max(x0 - viewer.x, 0, viewer.x - x1), Math.max(z0 - viewer.z, 0, viewer.z - z1)) < RUN_NEAR;
      if (l.near && !near) l.service.clear();
      if (!l.near && near) l.asked = undefined;
      return (l.near = near);
    });
  return {
    trains,
    /** Every line's stations, each once. */
    get stations(): Station[] {
      const out: Station[] = [];
      for (const { rail } of lines) for (const s of rail.stations) if (!out.some((o) => sameStation(o, s))) out.push(s);
      return out;
    },
    /** The lines that call at the station nearest (x, z), and its name. */
    at(x: number, z: number): { name: string; lines: Railway[] } | undefined {
      let best: Station | undefined, d = Infinity;
      for (const { rail } of lines) for (const s of rail.stations) if (Math.hypot(s.x - x, s.z - z) < d) (d = Math.hypot(s.x - x, s.z - z)), (best = s);
      return best && { name: best.name, lines: lines.filter((l) => l.rail.stations.some((s) => sameStation(s, best!))).map((l) => l.rail) };
    },
    /** The lines that call at the station `name` at (x, z). */
    linesAt: (name: string, x: number, z: number): Railway[] => lines.filter((l) => l.rail.stations.some((s) => sameStation(s, { name, x, z, along: 0 }))).map((l) => l.rail),
    /** The seats in car `car` of train `k`. */
    seats: (k: number, car: number): Seat[] => seatsOf(of[k].line.service.cars[car]),
    /** The car of train `k` with seats in it that (x, z) is beside, nearest middle first (-1: none). */
    beside(k: number, x: number, z: number): number {
      const { service } = of[k].line;
      let best = -1, d = Infinity;
      service.cars.forEach((c, i) => {
        if (!seatsOf(c).length) return;
        const p = service.pose(of[k].k, i), far = Math.hypot(p.x - x, p.z - z);
        if (far < d && besideCar(p, x, z, c.length)) (best = i), (d = far);
      });
      return best;
    },
    /** Whether (x, z) is under train `k`. */
    over(k: number, x: number, z: number): boolean {
      const { line } = of[k], { service } = line;
      // (nearly all of them are miles off: one look at where the front of it is)
      if (trains[k].near === false) return false;
      const front = service.pose(of[k].k, 0);
      if (Math.hypot(front.x - x, front.z - z) > trainLength(line.rail) + 10) return false;
      return service.cars.some((c, i) => {
        const p = service.pose(of[k].k, i), fx = -Math.sin(p.heading), fz = -Math.cos(p.heading), ax = x - p.x, az = z - p.z;
        return Math.abs(ax * fx + az * fz) < c.length / 2 && Math.abs(-ax * fz + az * fx) < 1.8;
      });
    },
    /** How long car `car` of train `k` is. */
    carLength: (k: number, car: number) => of[k].line.service.cars[car].length,
    /** Another region's line, its rails at `railHeight`. */
    add(rail: Railway, railHeight: (x: number, z: number) => number): void {
      const box: Line["box"] = [Infinity, Infinity, -Infinity, -Infinity];
      for (let i = 0; i < rail.points.length; i += 2) {
        box[0] = Math.min(box[0], rail.points[i]);
        box[1] = Math.min(box[1], rail.points[i + 1]);
        box[2] = Math.max(box[2], rail.points[i]);
        box[3] = Math.max(box[3], rail.points[i + 1]);
      }
      lines.push({ rail, service: createTrainService(rail, railHeight, add), box, near: false, known: 0, mine: [] });
    },
    pose: (k: number, car: number) => of[k].line.service.pose(of[k].k, car),
    /** The next station train `k` calls at, the way it's going (none past the end of the line). */
    next(k: number): Station | undefined {
      const { t } = trains[k];
      const ahead = of[k].line.rail.stations.filter((s) => (s.along - (t.along + t.dir * 2)) * t.dir > 1);
      return t.dir === 1 ? ahead[0] : ahead[ahead.length - 1];
    },
    /** The station of that name on train `k`'s line. */
    station: (k: number, name: string) => of[k].line.rail.stations.find((s) => s.name === name),
    /** Each line's dispatch (trainService.ts), its replaced services with the stations their coach calls at. */
    dispatch(day: number, minutes: number, viewer?: { x: number; z: number }) {
      return running(viewer).flatMap((l) => {
        const since = l.asked?.day === day ? minutes - l.asked.minutes : -1;
        if (since >= 0 && since < LOOK_EVERY) return [];
        l.asked = { day, minutes };
        const replaced = l.service.dispatch(day, minutes, viewer).map((r) => ({ ...r, stations: l.rail.stations }));
        number(l);
        return replaced;
      });
    },
    /** Each line's step, its events by the trains' own numbers here. */
    step(dt: number, lampsOn: boolean, keep: (k: number) => boolean = () => false, viewer?: { x: number; z: number }) {
      const events: ReturnType<Service["step"]> = new Array(trains.length).fill(undefined);
      if ((watched += dt) >= WATCH_EVERY) (watched = 0), watch();
      for (const l of lines) {
        if (!l.near) continue;
        const { mine } = l;
        l.service.step(dt, lampsOn, (k) => keep(mine[k]), viewer, (k) => holds.get(mine[k])).forEach((ev, k) => (events[mine[k]] = ev));
      }
      return events;
    },
  };
}
export type Railways = ReturnType<typeof createRailways>;
