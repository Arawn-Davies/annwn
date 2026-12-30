/**
 * The people sat in the trains near you: for each car within PASSENGER_RANGE, its service's passengers
 * (carriage.ts `passengerSeats`), seated in their seats and carried with the car. Figures come from a pool
 * (no more than its size are ever drawn), each built for one person (its looks from the service, car and seat,
 * so the same person looks the same every time) and rebuilt only when it's given to someone else. Sat still, each is one
 * shape: drawn joint by joint, a train's people took longer than all else that moves put together.
 */
import * as THREE from "three";
import { SEATED_DROP, buildHumanFigure } from "../npc/human";
import { oneShape } from "../render/oneShape";
import { PLAYER_SEAT, type Seat, hashOf, passengerSeats, seatInWorld } from "./carriage";

/** How near (m) a car must be for its passengers to be drawn. */
export const PASSENGER_RANGE = 150;

/** The most that one car's middle is from the next one's. */
const LONGEST = 30;

type Pose = { x: number; y: number; z: number; heading: number };

let cloth: THREE.MeshStandardMaterial | undefined;
/** The person of `seed`, sat, their hips SEATED_DROP over the origin. */
function seated(seed: number): THREE.Mesh {
  const figure = buildHumanFigure(seed);
  figure.seat();
  const m = new THREE.Mesh(oneShape(figure.group), (cloth ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })));
  m.name = "passenger";
  return m;
}

/** `atOnce`: how many more may be made in one update (a full train coming in, all together, was a frame lost). */
export function createPassengers(parent: THREE.Object3D, poolSize = 32, atOnce = Infinity) {
  const pool: { figure?: THREE.Mesh; seed: number }[] = Array.from({ length: poolSize }, () => ({ seed: -1 }));
  let shown = 0;
  const place = (figure: THREE.Mesh, w: { p: Pose; seat: Seat }) => {
    const at = seatInWorld(w.p, w.seat);
    figure.position.set(at.x, at.y - SEATED_DROP, at.z);
    figure.rotation.y = at.heading;
    figure.visible = true;
  };
  return {
    /** Seat this frame's passengers: `pose(k, car)` is where train k's car is (as its mesh is placed), and `seats` those in it. */
    update(trains: { cars: unknown[]; service?: string; done?: boolean; near?: boolean }[], pose: (k: number, car: number) => Pose, seats: (k: number, car: number) => Seat[], viewer: { x: number; z: number }) {
      // the cars near enough, nearest first
      const near: { k: number; car: number; p: Pose; d: number }[] = [];
      trains.forEach((tr, k) => {
        if (tr.done || tr.near === false) return; // (too far off to see: trainService.ts)
        for (let car = 0; car < tr.cars.length; car++) {
          const p = pose(k, car);
          const d = Math.hypot(p.x - viewer.x, p.z - viewer.z);
          if (d <= PASSENGER_RANGE) near.push({ k, car, p, d });
          else if (!car && d > PASSENGER_RANGE + LONGEST * tr.cars.length) break; // (nor can the rest of it be)
        }
      });
      near.sort((a, b) => a.d - b.d);
      // who's to be seated, nearest cars first, as many as the pool holds
      const wanted: { seed: number; p: Pose; seat: Seat }[] = [];
      for (const { k, car, p } of near) {
        const service = trains[k].service ?? `train ${k}`;
        const list = seats(k, car);
        if (!list.length) continue; // (an engine)
        // (each car keeps your seat free: you sit in whichever you board)
        for (const s of passengerSeats(service, car, list.length, PLAYER_SEAT)) {
          if (wanted.length < pool.length) wanted.push({ seed: hashOf(`${service}:${car}:${s}`), p, seat: list[s] });
        }
      }
      // each keeps the figure it had (no rebuilding as the order changes); the rest take the free ones
      const taken = new Set<number>();
      const slotOf = new Map<number, number>();
      pool.forEach((slot, j) => slot.figure && slotOf.set(slot.seed, j));
      const fresh: typeof wanted = [];
      for (const w of wanted) {
        const j = slotOf.get(w.seed);
        if (j !== undefined && !taken.has(j)) {
          taken.add(j);
          place(pool[j].figure!, w);
        } else fresh.push(w);
      }
      let free = 0;
      for (const w of fresh.slice(0, atOnce)) {
        while (taken.has(free)) free++;
        const slot = pool[free];
        taken.add(free);
        if (slot.figure) {
          parent.remove(slot.figure);
          slot.figure.geometry.dispose(); // (freed, not left on the GPU)
        }
        slot.figure = seated(w.seed);
        slot.seed = w.seed;
        parent.add(slot.figure);
        place(slot.figure, w);
      }
      pool.forEach((slot, j) => slot.figure && !taken.has(j) && (slot.figure.visible = false));
      shown = wanted.length;
    },
    /** How many passengers are drawn now. */
    shown: () => shown,
  };
}
