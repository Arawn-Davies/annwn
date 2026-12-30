import * as THREE from "three";
import { CAR_LENGTH } from "./carriage";
import { SEA_LEVEL } from "../shared/look";
import { BRAKE, DWELL, LINE_SPEED, type Railway, type Train, endsOf, newTrain, roadAt, roadOf, stepTrain } from "./railway";
import { aheadOf, carsOf, trainLength } from "./rollingStock";
import { FOLLOW_GAP, crowdsSight, limits, meetingInSight, resolve, sightWindow } from "./signalling";
import { alongAfter, servicesAround, type servicesFor, timeAt } from "./timetable";
import { turnWheels } from "./steamEngine";
import { buildTrainCar, fillCar, lightCar } from "./trainCars";

/** Metres: a carriage (defined with its layout). */
export { CAR_LENGTH, buildTrainCar };

/** A train on the line: its state, its cars, its service, and `order`, when that service left (minutes): the later waits. */
export type RunningTrain = {
  t: Train;
  cars: THREE.Group[];
  done?: boolean;
  service?: string;
  order: number;
  /** Seconds it's stood held at a signal out of sight: at JUMP_AFTER it goes on past what you can see. */
  held?: number;
  /** Whether it was near enough to be seen when last stepped, the signal it may run to, and the seconds it's owed since
   * (one too far off is run on a few times a second: LOOK_EVERY). */
  near?: boolean;
  limit?: number;
  owed?: number;
};

/**
 * The trains on the line, sent out by the timetable (a slot reused once its run is done): the web game
 * and the native ports both run them. `add` puts a new train's cars in the scene; `railHeight` is the
 * line's own height (the terrain and its bridges).
 */
/**
 * Whether (x, z) is beside a carriage posed at `p` (its centre and heading): along its 23 m length, give or
 * take 3 m, and within 6 m of its middle line. (Within 9 m of its centre missed most of a carriage, and the
 * station's own spot, where teleports put you, was out of reach of both.)
 */
export function besideCar(p: { x: number; z: number; heading: number }, x: number, z: number, length = CAR_LENGTH): boolean {
  const fx = -Math.sin(p.heading), fz = -Math.cos(p.heading);
  const ax = x - p.x, az = z - p.z;
  return Math.abs(ax * fx + az * fz) <= length / 2 + 3 && Math.abs(-ax * fz + az * fx) <= 6;
}

/** Which car (its index) you're beside, nearest middle first, or -1 if neither: the one you board. */
export function carBeside(cars: { x: number; z: number; heading: number }[], x: number, z: number): number {
  let best = -1, d = Infinity;
  cars.forEach((p, k) => {
    const dk = Math.hypot(p.x - x, p.z - z);
    if (besideCar(p, x, z) && dk < d) (best = k), (d = dk);
  });
  return best;
}

/** Metres a train being sent out is moved back along its run at a time, out of a meeting in sight. */
const BACK_OFF = 200;
/** Real seconds a train stands held out of sight before it goes on past what you can see (two minutes: at one,
 * held trains jumped before the way cleared, and from Harlech you saw one up train a day; trainService.test.ts). */
export const JUMP_AFTER = 120;
/** Metres past the edge of sight a train that's gone on is put. */
const JUMP_CLEAR = 100;

/** Metres from you a train's drawn at all (as railways.ts RUN_NEAR has a line run at all). */
const SEEN = 4000;
/** Metres from you an engine's wheels and rods go round. */
const WHEELS_SEEN = 180;
/** Metres off that a car's height on its rails is looked up every frame; further, when it's gone HEIGHT_EVERY on, or every
 * HEIGHT_FRAMES frames (looking them all up took most of the time that running trains did). */
const HEIGHT_NEAR = 300, HEIGHT_EVERY = 4, HEIGHT_FRAMES = 16;
/** Seconds between looks at the signals and at the trains too far off to see (thirty of them on a long line). */
const LOOK_EVERY = 0.25;
/** Metres you move (a jump, a fast plane) that has them looked at now. */
const LOOK_MOVED = 50;

type Due = { svc: ReturnType<typeof servicesFor>[number]; leaves: number; ends: number; /** The service whose train it goes on with, back the way it came. */ takes?: string };
/** Where a line's trains turn back: each that leaves from there is given the one that came in last, which stands there
 * till it goes. */
function turnRound(timetable: Due[], rail: Railway): void {
  for (const dir of [1, -1] as const) {
    if (!rail.turns?.[dir === 1 ? 0 : 1]) continue;
    const into = timetable.filter((d) => d.svc.dir !== dir).map((d) => ({ d, at: d.ends - d.svc.delay, gone: false })).sort((a, b) => a.at - b.at);
    for (const out of timetable.filter((d) => d.svc.dir === dir).sort((a, b) => a.leaves - b.leaves)) {
      const last = into.filter((i) => !i.gone && i.at <= out.svc.depart).pop();
      if (!last) continue;
      last.gone = true;
      last.d.ends = out.leaves;
      out.takes = last.d.svc.id;
    }
    for (const i of into) if (!i.gone) i.d.ends = Infinity;
  }
}

export function createTrainService(rail: Railway, railHeight: (x: number, z: number) => number, add: (car: THREE.Group) => void) {
  const trains: RunningTrain[] = [];
  const cars = carsOf(rail), length = trainLength(rail);
  let timetableDay: number | undefined;
  let timetable: Due[] = [];
  const sent = new Set<string>(); // services already under way today
  let frame = 0;
  let since = Infinity; // seconds since the signals were looked at (Infinity: look now, a train's come or gone)
  let window: ReturnType<typeof sightWindow>;
  let from: { x: number; z: number } | undefined; // where you were then
  const pose = (k: number, car: number) => {
    const t = trains[k].t;
    // the front car leads in the direction of travel (the back one's cab faces the other way)
    const along = t.along + t.dir * aheadOf(cars, car);
    // on its own road through a passing loop (keeping left), else the line's
    const p = roadAt(rail, along, roadOf(rail, along, t.dir));
    return { ...p, heading: p.heading + ((t.dir === 1) === !cars[car].turned ? 0 : Math.PI) };
  };
  return {
    trains,
    /** What each of its trains is made up of, front first. */
    cars,
    /** The stations along the line. */
    stations: rail.stations,
    /** Where car `car` (0 the front) of train `k` is. */
    pose,
    /** Everything running taken off, to be sent out again as the timetable has it (you've left the line far behind). */
    clear() {
      for (const tr of trains) {
        tr.done = true;
        if (tr.service) sent.delete(tr.service);
        tr.cars.forEach((c) => (c.visible = false));
      }
    },
    /**
     * Send out what's due on day `day` at `minutes`: trains for the services running, each already on its
     * way if the game began after it left. Returns the services the timetable replaced by coaches, for
     * the caller to run.
     */
    dispatch(day: number, minutes: number, viewer?: { x: number; z: number }) {
      if (day !== timetableDay) {
        timetable = servicesAround(day,rail).map(svc => {
          const terminal = rail.stations[svc.dir === 1 ? rail.stations.length-1 : 0];
          const arrival = terminal ? timeAt(svc,rail,terminal.name) : undefined;
          return {svc, leaves:svc.depart+svc.delay, ends:(arrival ?? svc.depart)+svc.delay} as Due;
        });
        turnRound(timetable, rail);
        timetableDay = day;
      }
      const replaced: { svc: ReturnType<typeof servicesFor>[number]; minutesIn: number }[] = [];
      let window: ReturnType<typeof sightWindow>;
      let checked = false;
      for (const {svc,leaves,ends,takes} of timetable) {
        if (minutes < leaves || minutes > ends || sent.has(svc.id)) continue;
        // (made up of the train that came in last, where it turned back: off it goes, once it's in)
        const stood = takes === undefined ? undefined : trains.find((x) => !x.done && x.service === takes);
        if (stood) {
          if (stood.t.waiting !== Infinity) continue;
          Object.assign(stood.t, { dir: svc.dir, waiting: 1e-3 });
          stood.service = svc.id;
          stood.order = leaves;
          sent.add(svc.id);
          since = Infinity;
          continue;
        }
        if (!checked) {
          window = sightWindow(rail,viewer);
          checked = true;
        }
        const minutesIn = minutes - leaves; // already on its way when the game began
        if (!svc.replaced) {
          // (where the timetable has it: running, and stood at each station it's passed; but further back along
          // its run, out of a meeting in sight with a train coming the other way; back past its start, it
          // hasn't left yet, and goes when it's clear)
          let along = alongAfter(svc, rail, minutesIn * 2);
          const live = trains.filter((x) => !x.done).map((x) => x.t);
          const meets = (a: number) => {
            const c = newTrain(a, svc.dir);
            return crowdsSight(c, live, window) || live.some((o) => meetingInSight(rail, c, o, window));
          };
          while (meets(along) && along >= 0 && along <= rail.length) along -= svc.dir * BACK_OFF;
          if (along < 0 || along > rail.length) continue;
          sent.add(svc.id);
          since = Infinity;
          // stood at a station, as the timetable has it: stopped there (boardable, as the board says), not
          // passing through from rest; between stations, at speed (from rest it fell ten minutes behind)
          const placed = (): Train => {
            const t = newTrain(along, svc.dir);
            const st = rail.stations.find((x) => Math.abs(x.along - along) < 1);
            if (st) {
              t.at = st.name;
              t.waiting = rail.turns?.[svc.dir === 1 ? 1 : 0] && st.along === endsOf(rail)[svc.dir === 1 ? 1 : 0] ? Infinity : DWELL / 2;
            } else {
              // at speed, but no faster than it can still stop at the next station from (placed just short of
              // one at full speed, it ran straight through)
              const ahead = rail.stations.filter((x) => (x.along - along) * svc.dir > 0.5);
              const next = svc.dir === 1 ? ahead[0] : ahead[ahead.length - 1];
              const togo = Math.abs((next ? next.along : svc.dir === 1 ? rail.length : 0) - along);
              t.speed = Math.min((rail.speed ?? LINE_SPEED) * 0.8, Math.sqrt(2 * BRAKE * Math.max(0, togo - 0.5)));
            }
            return t;
          };
          const slot = trains.find((x) => x.done);
          if (slot) {
            Object.assign(slot.t, placed());
            slot.done = false;
            slot.service = svc.id;
            slot.order = leaves;
            slot.near = slot.limit = undefined;
            slot.owed = 0;
            slot.cars.forEach((c) => (c.visible = true));
          } else {
            const made = cars.map(() => new THREE.Group()); // (each made when it's near enough to be seen: below)
            made.forEach(add);
            trains.push({ t: placed(), cars: made, service: svc.id, order: leaves });
          }
        } else {
          sent.add(svc.id);
          replaced.push({ svc, minutesIn });
        }
      }
      return replaced;
    },
    /**
     * Run each train on for `dt` seconds and put its cars on the line, windows lit after dark. A run is
     * over at the end of the line (unless `keep(k)`, someone riding it). Returns each train's event.
     */
    step(dt: number, lampsOn: boolean, keep: (k: number) => boolean = () => false, viewer?: { x: number; z: number }, hold: (k: number) => number | undefined = () => undefined) {
      // the signals (signalling.ts), from where you are: a meeting in sight resolved (the later service moved
      // back out of sight, or its run over), then how far each may go. A few times a second, or as you jump
      since += dt;
      frame++;
      const look = !viewer || !from || since >= LOOK_EVERY || Math.hypot(viewer.x - from.x, viewer.z - from.z) > LOOK_MOVED;
      if (look) {
        since = 0;
        from = viewer && { x: viewer.x, z: viewer.z };
        window = sightWindow(rail, viewer);
        const live = trains.map((tr, k) => ({ tr, k })).filter(({ tr }) => !tr.done);
        for (const g of resolve(rail, live.map(({ tr }) => tr), window)) {
          const { tr, k } = live[g];
          if (keep(k)) continue;
          tr.done = true;
          tr.cars.forEach((c) => (c.visible = false));
        }
        const running = live.filter(({ tr }) => !tr.done);
        limits(rail, running.map(({ tr }) => tr), window).forEach((l, i) => {
          const { tr, k } = running[i], other = hold(k); // (a train of another line's in its way)
          tr.limit = other === undefined ? l : l === undefined ? other : tr.t.dir === 1 ? Math.min(l, other) : Math.max(l, other);
        });
      }
      const step = dt;
      return trains.map((tr, k) => {
        const { t, cars: made } = tr;
        if (tr.done) return undefined;
        const dt = step + (tr.owed ?? 0);
        // (too far off to see: run on at the next look)
        if (!look && tr.near === false && !keep(k)) {
          tr.owed = dt;
          return undefined;
        }
        tr.owed = 0;
        const ev = stepTrain(t, rail, dt, tr.limit);
        // held out of sight a while: it goes on, out of sight the far side of what you can see (the line can't
        // pass a train each way every hour through two loops; what isn't seen can't be seen to skip)
        const l = tr.limit;
        const out = window && (t.along < window[0] || t.along > window[1]);
        const heldHere = l !== undefined && t.speed === 0 && t.waiting <= 0 && !t.at && out && !keep(k);
        tr.held = heldHere ? (tr.held ?? 0) + dt : 0;
        if (heldHere && tr.held >= JUMP_AFTER && window && (t.dir === 1 ? t.along < window[0] : t.along > window[1])) {
          tr.held = 0;
          let to = t.dir === 1 ? window[1] + JUMP_CLEAR : window[0] - JUMP_CLEAR;
          // (clear of any train already there: a following gap from those going its way, ahead or behind, so it
          // isn't bunched at the edge and holding up the ones in sight; a train's length from those coming)
          const crowded = (a: number) => trains.some((o) => o !== tr && !o.done && Math.abs(o.t.along - a) < (o.t.dir === t.dir ? FOLLOW_GAP : length));
          while (crowded(to) && to >= 0 && to <= rail.length) to += t.dir * length;
          if (to < 0 || to > rail.length) {
            tr.done = true;
            made.forEach((c) => (c.visible = false));
            return undefined;
          }
          t.along = to;
        }
        // at the end of the line, its run is over: the slot waits for the next service
        if (!t.at && t.waiting > 0 && (t.along <= 0.5 || t.along >= rail.length - 0.5) && !keep(k) && t.waited > 0) {
          tr.done = true;
          made.forEach((c) => (c.visible = false));
          return undefined;
        }
        made.forEach((g, c) => {
          const p = pose(k, c);
          g.position.x = p.x;
          g.position.z = p.z;
          // (too far off to be seen, on a line forty kilometres long: run on, but not stood on its rails nor drawn)
          g.visible = !viewer || keep(k) || Math.hypot(p.x - viewer.x, p.z - viewer.z) < SEEN;
          tr.near = c === 0 ? g.visible : tr.near || g.visible;
          if (!g.visible) return;
          if (!g.children.length) fillCar(g, cars[c], rail.stock);
          const was = (g.userData.stoodAt ??= { x: Infinity, z: Infinity }) as { x: number; z: number };
          if (!viewer || (frame + k * 5 + c) % HEIGHT_FRAMES === 0 || Math.abs(p.x - was.x) + Math.abs(p.z - was.z) > HEIGHT_EVERY || Math.hypot(p.x - viewer.x, p.z - viewer.z) < HEIGHT_NEAR) {
            was.x = p.x;
            was.z = p.z;
            g.position.y = Math.max(railHeight(p.x, p.z), SEA_LEVEL) + 0.3;
          }
          g.rotation.y = p.heading;
          lightCar(g, lampsOn);
          if (cars[c].kind === "engine") turnWheels(g, t.along * t.dir * (cars[c].turned ? -1 : 1), !!viewer && Math.hypot(p.x - viewer.x, p.z - viewer.z) < WHEELS_SEEN);
        });
        return ev;
      });
    },
  };
}
