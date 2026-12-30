import { CRIME, type Crime } from "../combat/wanted";
import type { Use } from "../world/usage";

/**
 * Robbing a shop: point a gun at whoever's behind the counter (or go at them with something heavy) and they put their
 * hands up and empty the till, a bit at a time while you stand over them. The alarm goes as soon as it starts. Walk
 * off and you keep what you've got so far; the till's empty for half a day after. Shared by the web game and the
 * native ports.
 */
type Take = { least: number; most: number; /** seconds to hand it all over */ takes: number; crime: Crime };
/** What each place has in it: pounds. */
export const TILLS: Partial<Record<Use, Take>> = {
  cafe: { least: 60, most: 180, takes: 4, crime: CRIME.robbery },
  shop: { least: 80, most: 250, takes: 4, crime: CRIME.robbery },
  offlicence: { least: 90, most: 280, takes: 4, crime: CRIME.robbery },
  fastfood: { least: 100, most: 320, takes: 4, crime: CRIME.robbery },
  petrol: { least: 150, most: 450, takes: 5, crime: CRIME.robbery },
  supermarket: { least: 400, most: 1200, takes: 8, crime: CRIME.robbery },
  pawn: { least: 500, most: 1500, takes: 7, crime: CRIME.robbery },
  jeweller: { least: 1500, most: 4500, takes: 9, crime: CRIME.bigRobbery },
  bank: { least: 4000, most: 12000, takes: 12, crime: CRIME.bigRobbery },
};
export const REFILL = 720; // minutes on the game's clock till there's money in it again
const GUN_REACH = 7; // metres off, with a gun on them
const HAND_REACH = 2.2; // and with something to hit them with
const LEFT = 9; // metres off, and they've got away from you
const FACING = 0.75; // the cosine of how far off them you may be pointing

/** The tills emptied: when, in minutes on the game's clock, by building. */
export type Robbed = Record<string, number>;
/** What you're threatening people with, if you are. */
export type Threat = "gun" | "hand" | undefined;
type Staff = { speaker: string; figure: { group: { position: { x: number; y: number; z: number } }; cheer(up: boolean): void } };

export function createRobberies(o: {
  pay: (pounds: number) => void;
  say: (text: string) => void;
  /** The alarm: it's known at once, whoever's about. */
  alarm: (crime: Crime, at: { x: number; z: number }) => void;
  rand?: () => number;
}) {
  const rand = o.rand ?? Math.random;
  let robbed: Robbed = {};
  const news: [id: string, minutes: number][] = [];
  let job: { id: number; staff: Staff[]; total: number; paid: number; gone: number; takes: number } | undefined;
  let told: number | undefined; // the till you've been told is empty, this visit
  const stop = () => {
    for (const s of job?.staff ?? []) s.figure.cheer(false);
    job = undefined;
  };
  return {
    /** The tills emptied here since it was last asked; and one emptied by another player. */
    news: () => news.splice(0),
    emptied: (id: string, minutes: number) => void (robbed[id] = minutes),
    /** Each frame. `place`: where you are, if it's inside somewhere; `minutes`: the game's clock, days and all. */
    step(dt: number, minutes: number, place: { id: number; use: Use; people: Staff[]; door?: [number, number] } | undefined, me: { x: number; y: number; z: number; heading: number }, threat: Threat) {
      if (!place || (job && job.id !== place.id)) {
        if (job) o.say(`You got away with £${job.paid}`);
        stop();
        told = undefined;
        if (!place) return;
      }
      const away = (s: Staff) => Math.hypot(s.figure.group.position.x - me.x, s.figure.group.position.z - me.z);
      if (job) {
        if (Math.min(...job.staff.map(away)) > LEFT) {
          o.say(`You got away with £${job.paid}`);
          return stop();
        }
        job.gone += dt;
        // (in notes, not a pound at a time)
        const due = job.gone >= job.takes ? job.total : Math.floor((job.total * job.gone) / job.takes / 10) * 10;
        if (due > job.paid) o.pay(due - job.paid), (job.paid = due);
        if (job.gone < job.takes) return;
        o.say(`Robbed: £${job.total}`);
        told = place.id; // (you know it's empty: you emptied it)
        return stop();
      }
      const till = TILLS[place.use];
      if (!till || !threat) return;
      const reach = threat === "gun" ? GUN_REACH : HAND_REACH;
      const fx = -Math.sin(me.heading), fz = -Math.cos(me.heading);
      const staff = place.people.filter((s) => s.speaker === "worker" && Math.abs(s.figure.group.position.y - me.y) < 1.5);
      const faced = staff.some((s) => {
        const p = s.figure.group.position, d = away(s);
        return d < reach && ((p.x - me.x) * fx + (p.z - me.z) * fz) / Math.max(d, 0.01) > FACING;
      });
      if (!faced) return;
      const last = robbed[place.id];
      if (last !== undefined && minutes - last < REFILL && minutes >= last) {
        if (told !== place.id) o.say(`"There's nothing left in it!"`);
        told = place.id;
        return;
      }
      robbed[place.id] = minutes;
      news.push([String(place.id), minutes]);
      job = { id: place.id, staff, total: Math.round((till.least + rand() * (till.most - till.least)) / 10) * 10, paid: 0, gone: 0, takes: till.takes };
      for (const s of staff) s.figure.cheer(true); // (hands up)
      o.say(`"Don't shoot! Take it!" · The alarm's going off`);
      o.alarm(till.crime, place.door ? { x: place.door[0], z: place.door[1] } : me);
    },
    /** Whether one's going on. */
    busy: () => !!job,
    /** For the saved game: only those still empty. */
    snapshot(minutes: number): Robbed | undefined {
      const still = Object.entries(robbed).filter(([, at]) => minutes >= at && minutes - at < REFILL);
      return still.length ? Object.fromEntries(still) : undefined;
    },
    restore(saved: Robbed | undefined) {
      stop();
      told = undefined;
      robbed = { ...saved };
    },
  };
}

/** The tills emptied as a saved game has them: whatever isn't a building and a time is left out. */
export function parseRobbed(o: unknown): Robbed | undefined {
  if (typeof o !== "object" || o === null || Array.isArray(o)) return undefined;
  const kept = Object.entries(o).filter(([id, at]) => /^\d+$/.test(id) && typeof at === "number" && Number.isFinite(at)).slice(0, 500);
  return kept.length ? (Object.fromEntries(kept) as Robbed) : undefined;
}
