import type { WalkGraph } from "../npc/pedestrians";
import type { Places } from "../world/districts";

export type WakePlace = { name: string; x: number; z: number };

/** The point people walk to nearest (x, z), under `most` metres from it: by the network's own grid if it has one, else a look at them all. */
function pathNear(graph: WalkGraph, x: number, z: number, most: number): number | undefined {
  if (graph.within) return graph.within(x, z, most);
  let best: number | undefined, bestD = most;
  for (let k = 0; k < graph.count; k++) {
    if (graph.neighbours(k).length === 0) continue; // (a dropped sector's point, kept with no way on)
    const d = Math.hypot(graph.x(k) - x, graph.z(k) - z);
    if (d < bestD) (best = k), (bestD = d);
  }
  return best;
}

/**
 * Where you come round after going down: the hospitals and health centres (Ysbyty Alltwen in Tremadog,
 * the health centre on Ffordd Morfa in Harlech), each on the path nearest the middle of its grounds.
 */
export function hospitalsOf(places: Places, graph: WalkGraph): WakePlace[] {
  return places.areas
    .filter((a) => a.kind === "hospital" || a.kind === "health_centre")
    .map((a) => {
      let x = 0, z = 0;
      const n = a.points.length / 2;
      for (let i = 0; i < n; i++) {
        x += a.points[i * 2];
        z += a.points[i * 2 + 1];
      }
      x /= n;
      z /= n;
      // the nearest point people walk to, so you're not put inside a ward
      const best = pathNear(graph, x, z, 300);
      // (no path near it, its sector not held: not one to wake at; its middle was inside its ward)
      return best !== undefined ? { name: a.name, x: graph.x(best), z: graph.z(best) } : undefined;
    })
    .filter((w): w is WakePlace => w !== undefined);
}

/** The hospitals to wake at, worked out when first wanted and again after `reset` (call it when the roads change). */
export function wakeHospitals(places: Places, graph: WalkGraph): { list(): WakePlace[]; reset(): void } {
  let held: WakePlace[] | undefined;
  return {
    list: () => (held ??= hospitalsOf(places, graph)),
    reset: () => {
      held = undefined;
    },
  };
}

/** The nearest of `list` to `me`, if there are any. */
export function nearestOf(list: WakePlace[], me: { x: number; z: number }): WakePlace | undefined {
  if (!list.length) return undefined;
  return list.reduce((a, b) => (Math.hypot(a.x - me.x, a.z - me.z) <= Math.hypot(b.x - me.x, b.z - me.z) ? a : b));
}

/** Somewhere on a street within 1.5 km of `me` (anywhere, if none is), named by `nameAt`. */
export function nearbyStreet(graph: WalkGraph, me: { x: number; z: number }, nameAt: (x: number, z: number) => string, random = Math.random): WakePlace {
  const near = graph.streets.filter((s) => Math.hypot(graph.x(s) - me.x, graph.z(s) - me.z) < 1500);
  const pool = near.length ? near : graph.streets;
  const n = pool[Math.floor(random() * pool.length)];
  const x = graph.x(n);
  const z = graph.z(n);
  return { x, z, name: nameAt(x, z) };
}

/** Where you're let out after an arrest: the nearest town (its police station isn't on the map), on the path nearest its middle. */
export function releasedAt(places: Places, graph: WalkGraph, me: { x: number; z: number }): WakePlace | undefined {
  const towns = places.places.filter((p) => p.kind === "town" || p.kind === "city").sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z));
  for (const { name, x, z } of towns) {
    const best = pathNear(graph, x, z, 400);
    if (best !== undefined) return { name, x: graph.x(best), z: graph.z(best) };
    if (Math.hypot(x - me.x, z - me.z) > 6000) return undefined; // (none with its streets here)
  }
  return undefined;
}
