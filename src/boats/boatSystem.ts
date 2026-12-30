import type * as THREE from "three";
import { chaseCamera } from "../player/walker";
import { BOATS, type Boat, type BoatKind, newBoat, stepBoat, windAt } from "./boat";
import { buildBoat, trimToWind } from "./boatModel";
import { moorings } from "./moorings";
import { devastated } from "../world/devastation";

/** How far from a boat's middle, beyond half its length, you can board it, metres (from a quay or the bank, or
 * swimming alongside). */
export const BOARD_REACH = 4;
/** How far off a new boat is put on the water, metres. */
const LAUNCH_REACH = 80;
/** Where you sit in each kind, in its own frame (z along, aft +; y up from the waterline). */
const SEAT: Record<BoatKind, { z: number; y: number }> = {
  rowing: { z: 0.05, y: 0.3 },
  dinghy: { z: 0.25, y: 0.3 },
  motor: { z: 0.15, y: 0.75 },
  yacht: { z: 0.32, y: 0.85 },
  jetski: { z: 0.12, y: 0.45 },
};

/** What to say of a boat just put on the water: what it is, and how far off. */
export const launched = (boat: Boat, me: { x: number; z: number }): string => {
  const { name } = BOATS[boat.kind];
  return `${name[0].toUpperCase()}${name.slice(1)} · ${Math.round(Math.hypot(boat.x - me.x, boat.z - me.z))} m away`;
};

/** Metres off that a boat's stepped. */
const ROCKS = 1500;

/**
 * The boats at their moorings, the web game's and the port's alike: drawn (added by `add`: the scene, or the
 * port's movers), each stepped every frame (the one you're in by your input, the rest lying where they are,
 * bobbing), their sails trimmed to the wind and their oars rowing.
 */
export function createBoats(add: (o: THREE.Object3D) => void) {
  const put = (kind: BoatKind, x: number, z: number, heading: number, mooring: number) => {
    const mesh = buildBoat(kind);
    add(mesh);
    return { mooring, boat: newBoat(kind, x, z, heading) as Boat, mesh, late: devastated(x, z) && mooring < 0, taken: false };
  };
  /** Sunk: a bomb's been over it (one you've had brought since then is sound). */
  const sunk = (b: { boat: Boat; late: boolean }) => !b.late && devastated(b.boat.x, b.boat.z);
  const list = moorings.map((m, mooring) => put(m.kind, m.x, m.z, m.heading, mooring));
  let stroke = 0;
  return {
    list,
    /**
     * Another boat, on the nearest water to (x, z) with room for it, looked for ahead of you first (`heading`): which it
     * is, or undefined with no water within LAUNCH_REACH. `surface`: the water's level, undefined on land.
     */
    launch(kind: BoatKind, x: number, z: number, heading: number, surface: (x: number, z: number) => number | undefined): number | undefined {
      const half = BOATS[kind].length / 2 + 0.5;
      const afloat = (px: number, pz: number) => [[0, 0], [half, 0], [-half, 0], [0, half], [0, -half]].every(([a, b]) => surface(px + a, pz + b) !== undefined);
      for (let r = half + 1; r <= LAUNCH_REACH; r += 2)
        for (let k = 0; k < 24; k++) {
          const a = heading + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 12); // (ahead, then to either side, then behind)
          const px = x - Math.sin(a) * r, pz = z - Math.cos(a) * r;
          if (afloat(px, pz)) return list.push(put(kind, px, pz, heading, -1)) - 1;
        }
      return undefined;
    },
    /** Which boat a save's is: its mooring's, or one of its kind made again (one you'd spawned isn't at a mooring); -1, none. */
    saved({ mooring, kind, x, z, heading }: { mooring: number; kind?: BoatKind; x: number; z: number; heading: number }): number {
      if (list[mooring]) return mooring;
      return kind ? list.push(put(kind, x, z, heading, -1)) - 1 : -1;
    },
    /** One another player's left at (x, z). */
    left: (kind: BoatKind, x: number, z: number, heading: number) => list[list.push(put(kind, x, z, heading, -1)) - 1],
    /** The boat within reach of (x, z), or -1. */
    near(x: number, z: number): number {
      let best = -1, bestD = Infinity;
      for (const [i, entry] of list.entries()) {
        const { boat } = entry;
        if (sunk(entry) || entry.taken) continue;
        const d = Math.hypot(boat.x - x, boat.z - z);
        if (d < BOATS[boat.kind].length / 2 + BOARD_REACH && d < bestD) {
          best = i;
          bestD = d;
        }
      }
      return best;
    },
    /** Step them all, those near `near` if it's given: `boarded` the one you're in (-1: none), steered by `input`; `surface` the water's level. */
    step(dt: number, t: number, minutes: number, surface: (x: number, z: number) => number | undefined, boarded: number, input: { throttle: number; steer: number }, near?: { x: number; z: number }): "grounded" | undefined {
      const wind = windAt(minutes);
      let out: "grounded" | undefined;
      stroke += dt * 2.5 * Math.abs(input.throttle);
      for (const [i, entry] of list.entries()) {
        const { boat, mesh } = entry;
        mesh.visible = i === boarded || (!sunk(entry) && !entry.taken); // (taken: another player's off in it)
        // (nor one too far off to be seen to rock: it's as it was when you come back to it)
        if (!mesh.visible || (near && i !== boarded && Math.hypot(boat.x - near.x, boat.z - near.z) > ROCKS)) continue;
        const r = stepBoat(boat, i === boarded ? input : { throttle: 0, steer: 0 }, dt, surface, wind, t);
        if (i === boarded) out = r;
        mesh.position.set(boat.x, boat.y, boat.z);
        mesh.rotation.y = boat.heading;
        if (boat.kind === "yacht") {
          trimToWind(mesh, boat.heading, wind.from);
          mesh.traverse((o) => {
            if (o.name === "sail") o.visible = boat.sail; // (down: furled, it motors)
          });
        }
        if (boat.kind === "rowing")
          mesh.traverse((o) => {
            if (o.name === "oar") o.rotation.y = i === boarded ? Math.sin(stroke) * 0.5 * Math.sign(o.position.x) : 0; // (the oars sweep as you row)
          });
      }
      return out;
    },
    /** The yacht's sail down or up again (Space, or A); its new state, or undefined if boat `i` has none. */
    toggleSail(i: number): boolean | undefined {
      const { boat } = list[i];
      if (boat.kind !== "yacht") return undefined;
      boat.sail = !boat.sail;
      return boat.sail;
    },
    /** Where you sit in boat `i`, in the world, facing its way. */
    seat(i: number): { x: number; y: number; z: number; heading: number } {
      const { boat } = list[i], s = SEAT[boat.kind], L = BOATS[boat.kind].length;
      const fx = -Math.sin(boat.heading), fz = -Math.cos(boat.heading);
      return { x: boat.x - fx * s.z * L, y: boat.y + s.y, z: boat.z - fz * s.z * L, heading: boat.heading };
    },
    /** The camera behind boat `i` and over it, turned to `yaw`. */
    camera(i: number, yaw: number, pitch: number, zoom = 1): THREE.Vector3 {
      const { boat } = list[i], L = BOATS[boat.kind].length;
      return chaseCamera({ x: boat.x, y: boat.y + 1, z: boat.z }, yaw, pitch, (L * 1.3 + 5) * zoom, 1.5);
    },
  };
}
export type Boats = ReturnType<typeof createBoats>;
