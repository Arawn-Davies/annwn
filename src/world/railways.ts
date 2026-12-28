import type * as THREE from "three";
import type { Railway, Station } from "./railway";
import { type RunningTrain, createTrainService } from "./trainService";

/** Metres from a line that its trains run at all: nobody further off can see one. */
const RUN_NEAR = 4000;

type Service = ReturnType<typeof createTrainService>;
type Line = { rail: Railway; service: Service; box: [number, number, number, number]; near: boolean; known: number; /** Its trains' numbers on the map. */ mine: number[]; /** When its timetable was last looked at. */ asked?: { day: number; minutes: number } };

/** Game minutes between looks at a line's timetable (a fifth of a second): looked at every frame, a train that must wait
 * for the way to clear was placed afresh, stretch by stretch, in each. */
const LOOK_EVERY = 0.1;

/**
 * The railways of a map made of several regions, their trains numbered as one list: each line runs its own timetable,
 * while you're near enough to see it. Come back to one you left and its trains are where the timetable has them.
 */
export function createRailways(add: (car: THREE.Group) => void) {
  const lines: Line[] = [];
  const trains: RunningTrain[] = [];
  const of: { line: Line; k: number }[] = [];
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
    /** Every line's stations. */
    get stations(): Station[] {
      return lines.flatMap((l) => l.rail.stations);
    },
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
    /** The line whose station's nearest (x, z). */
    nearest(x: number, z: number): Railway | undefined {
      let best: Railway | undefined, d = Infinity;
      for (const { rail } of lines) for (const s of rail.stations) if (Math.hypot(s.x - x, s.z - z) < d) (d = Math.hypot(s.x - x, s.z - z)), (best = rail);
      return best;
    },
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
      for (const l of lines) {
        if (!l.near) continue;
        const { mine } = l;
        l.service.step(dt, lampsOn, (k) => keep(mine[k]), viewer).forEach((ev, k) => (events[mine[k]] = ev));
      }
      return events;
    },
  };
}
export type Railways = ReturnType<typeof createRailways>;
