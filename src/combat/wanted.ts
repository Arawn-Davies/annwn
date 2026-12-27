/** A crime: the stars it's worth if it's witnessed (`missed`: or if it isn't), whether there's violence in it, and how
 * many police officers it killed. `noise`: nobody hurt by it, so any amount of it is the one crime. */
export type Crime = { stars: number; violent: boolean; missed?: boolean; officers?: number; noise?: boolean };
const petty = (stars: number): Crime => ({ stars, violent: false });
const violence = (stars: number): Crime => ({ stars, violent: true });

export const CRIME = {
  possession: petty(1), damage: petty(1), carTheft: petty(1), abuse: petty(1),
  /** Making off when an officer has stopped you. */
  evading: petty(2),
  /** A shop held up; a bank's or a jeweller's. (There's an alarm: it's known, whoever sees.) */
  robbery: { ...violence(1), missed: true } as Crime, bigRobbery: { ...violence(2), missed: true } as Crime,
  assault: violence(1), shooting: { ...violence(1), noise: true } as Crime, killing: violence(2), policeAssault: violence(2),
  /** (one who doesn't answer the radio is soon missed) */
  policeKilling: { ...violence(3), missed: true, officers: 1 } as Crime,
  /** One of the armed police, or of the armed forces, killed. */
  military: { ...violence(5), missed: true } as Crime,
} as const;

/** The two as one: as many stars as the worse, violent if either is, and everyone killed in both. */
export const worse = (a: Crime, b: Crime): Crime => ({ stars: Math.max(a.stars, b.stars), violent: a.violent || b.violent, missed: a.missed || b.missed, noise: a.noise && b.noise, officers: (a.officers ?? 0) + (b.officers ?? 0) });

/** What each star brings (docs/gameplay.md): an officer who'll take a fine; ones who mean to arrest you; from here on
 * they shoot; then armed police with vans across the roads; then the army. */
export const STOPPED = 1, ARREST = 2, SHOOT = 3, SWAT = 4, ARMY = 5;
/** The fine, at one star, pounds. */
export const FINE = 1000;

export const MAX_LEVEL = 5;
const COOL_OFF = 20; // seconds out of sight of the police to drop one level
const PEACE = 30; // seconds without violence, in plain sight of them, to drop one: down to ARREST and no further
const REPEATS = 3; // further crimes at or below the level that raise it by one: to ARREST and no further
const MANY = 5; // police officers killed, and it's SWAT

/** `violent`: there's been violence in it, since you were last not wanted (the stars are red for it, not blue).
 * `officers`: the police you've killed since then. */
export type Wanted = { level: number; unseen: number; calm: number; violent: boolean; heat?: number; officers?: number };

export function newWanted(): Wanted {
  return { level: 0, unseen: 0, calm: 0, violent: false };
}

/**
 * Record a crime. Unwitnessed crimes go unnoticed. A more serious crime
 * raises the level to its stars; every few at or below the level add one,
 * up to ARREST: past that it takes a police officer killed, five of them, or
 * one of the armed police or the army.
 */
export function crime(w: Wanted, c: Crime, witnessed: boolean): void {
  if (!witnessed && !c.missed) return;
  w.unseen = 0;
  if (c.violent) {
    w.violent = true;
    w.calm = 0;
  }
  if (c.officers) w.officers = (w.officers ?? 0) + c.officers;
  const stars = c.officers && w.officers! >= MANY ? Math.max(SWAT, c.stars) : c.stars;
  if (stars > w.level) {
    w.level = Math.min(MAX_LEVEL, stars);
    w.heat = 0;
    return;
  }
  if (c.noise || w.level >= ARREST) return;
  w.heat = (w.heat ?? 0) + 1;
  if (w.heat >= REPEATS) {
    w.level = Math.min(MAX_LEVEL, w.level + 1);
    w.heat = 0;
  }
}

/** Not wanted any more: all of it forgotten. */
export function clearWanted(w: Wanted): void {
  w.level = w.unseen = w.calm = w.heat = w.officers = 0;
  w.violent = false;
}

/** Advance time; `seen` is whether any police officer can see you. Hidden, it comes down to nothing; in plain sight
 * but peaceful, to where they'd arrest you. */
export function stepWanted(w: Wanted, dt: number, seen: boolean): void {
  if (w.level === 0) return clearWanted(w);
  w.calm += dt;
  w.unseen = seen ? 0 : w.unseen + dt;
  if (w.unseen >= COOL_OFF) {
    w.level -= 1;
    w.unseen = 0;
  } else if (w.calm >= PEACE && w.level > ARREST) {
    w.level -= 1;
    w.calm = 0;
  }
  if (w.level === 0) clearWanted(w);
}

const LOTS = 50; // half a car's worth (car.ts crashDamage): one crash at 35 mph, three at 22; your own car's still going
const FORGOTTEN = 0.5; // of it a second

/** The damage you've lately done to what isn't yours: other people's cars, walls, buildings. */
export type Havoc = { done: number };

export function newHavoc(): Havoc {
  return { done: 0 };
}

/**
 * Add `cost` of damage. True once it comes to a lot and someone knows of it (they ring the police), and the count
 * starts again; a lot that nobody knows of waits for somebody to see the next of it.
 */
export function wreak(h: Havoc, cost: number, known: boolean): boolean {
  if (cost <= 0) return false;
  h.done = Math.min(LOTS, h.done + cost);
  if (h.done < LOTS || !known) return false;
  h.done = 0;
  return true;
}

export function stepHavoc(h: Havoc, dt: number): void {
  h.done = Math.max(0, h.done - FORGOTTEN * dt);
}
