/**
 * The stations that only a map's added lines call at (railLines.ts): the map was built with their platforms and no more.
 * Their shelter, nameboard and departure board are put up as the ground they stand on comes in near you.
 */
import type * as THREE from "three";
import { boardSpots } from "./busService";
import type { Railway, Station } from "./railway";
import { SAME_STATION } from "./railways";
import { type nameSign, stationThings } from "./stations";

/** Metres from you a station's put up. */
const NEAR = 1500;

type Spot = { name: string; x: number; z: number; facing: number };
type Put = { x: number; z: number; objects: THREE.Object3D[]; solid: number[]; up: boolean };

export function lineStations(o: {
  add: (o: THREE.Object3D) => void;
  stand: (x: number, z: number) => number;
  ready: (x: number, z: number) => boolean;
  sign: typeof nameSign;
  /** The departure board there, its foot at its origin. */
  board: (spot: Spot) => THREE.Object3D;
  /** What's solid of a station come, or gone. */
  solid: (points: number[], up: boolean) => void;
}) {
  const known: Station[] = [], waiting: { rail: Railway; st: Station }[] = [], put: Put[] = [];
  const same = (a: Station, b: Station) => a.name === b.name && Math.hypot(a.x - b.x, a.z - b.z) < SAME_STATION;
  return {
    /** Stations there already. */
    has(stations: Station[]): void {
      known.push(...stations);
    },
    /** The stations of a line, those that aren't there yet to be put up. */
    call(rail: Railway): void {
      for (const st of rail.stations) {
        if (known.some((k) => same(k, st))) continue;
        known.push(st);
        waiting.push({ rail, st });
      }
    },
    /** One more station near (x, z) put up, if there's any to; those where it's `waste` gone. */
    look(x: number, z: number, waste: (x: number, z: number) => boolean = () => false): void {
      const k = waiting.findIndex(({ st }) => Math.hypot(st.x - x, st.z - z) < NEAR && o.ready(st.x, st.z));
      if (k >= 0) {
        const [{ rail, st }] = waiting.splice(k, 1);
        const { objects, solid } = stationThings(rail, st, o.stand, o.sign);
        const spot = boardSpots(rail).find((b, i) => rail.stations[i] === st && b)!, board = o.board(spot);
        board.position.set(spot.x, o.stand(spot.x, spot.z), spot.z);
        objects.push(board);
        for (const thing of objects) o.add(thing);
        o.solid(solid, true);
        put.push({ x: st.x, z: st.z, objects, solid, up: true });
      }
      for (const p of put) {
        const up = !waste(p.x, p.z);
        if (up === p.up) continue;
        p.up = up;
        for (const thing of p.objects) thing.visible = up;
        o.solid(p.solid, up);
      }
    },
  };
}
