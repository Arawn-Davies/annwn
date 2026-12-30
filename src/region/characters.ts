import type { Actor } from "../npc/behaviour";
import { type WalkGraph, nearestNode } from "../npc/pedestrians";
import { region } from "./active";
import type { Character } from "./api";

/**
 * A region's named characters (Gogledd Cymru's Dewi), as both games run them: each one more person on the paths,
 * at their own size and speed, keeping to their haunts in turn, on the maps, and with their own way of taking
 * being talked to (the region's hook). None if the region names none.
 */
export const CHARACTERS: Character[] = region().characters ?? [];

/** `c`, as a person on the paths (`from`, one of the crowd made for them): at their size and speed, starting at
 * their first haunt. */
export function makeCharacter(c: Character, given: Actor | undefined, graph?: WalkGraph): Actor {
  // (no one to make them from: no paths where play starts yet. Stranded on way 0 until the paths come: rehomeStranded)
  const from: Actor = given ?? { from: 0, to: 0, t: 0, speed: c.speed, seed: 4242, health: 100 };
  const first = c.haunts[0];
  const at = graph && first ? nearestNode(graph, first.x, first.z) : undefined;
  const to = at !== undefined ? graph!.neighbours(at)[0] : undefined;
  const placed = at !== undefined && to !== undefined ? { from: at, to, t: 0 } : {};
  return { ...from, ...placed, speed: c.speed, scale: c.scale, seed: (from.seed * 7 + 13) >>> 0, ...(first ? { home: { ...first } } : {}) };
}

/** Which of `c`'s haunts they keep to at `seconds` into the game: each for `c.stay` seconds, in turn. */
export function steerCharacter(c: Character, p: Actor | undefined, seconds: number): void {
  // (none just now: the crowd is made again as the roads change, after a long way fewer of them)
  if (!p || !c.haunts.length) return;
  const n = c.haunts.length, k = Math.floor(seconds / c.stay);
  const h = c.haunts[Number.isFinite(k) ? ((k % n) + n) % n : 0]; // (a clock before nought, or not set: still one of theirs)
  if (p.home?.x !== h.x) p.home = { x: h.x, z: h.z, r: h.r };
}

/** Whichever of the named characters have been killed or knocked down, up again on the paths by where they fell, whole
 * and with nothing against you: how many (/rebuild). */
export function raiseCharacters(named: Iterable<number>, people: Actor[], graph: WalkGraph): number {
  let raised = 0;
  for (const i of named) {
    const p = people[i];
    if (!p?.down) continue;
    const at = nearestNode(graph, p.down.x, p.down.z);
    if (at !== undefined) Object.assign(p, { from: at, to: graph.neighbours(at)[0], t: 0 });
    p.health = 100;
    for (const k of ["down", "free", "mood", "moodLeft", "shown"] as const) delete p[k];
    raised++;
  }
  return raised;
}

/** Set `c` on you: angry, off the path, for as long as their anger lasts. */
export function characterAttacks(c: Character, p: Actor, at: { x: number; z: number; heading: number }): void {
  p.mood = "fight";
  p.moodLeft = c.anger;
  p.free = { x: at.x, z: at.z, heading: at.heading };
}
