import * as THREE from "three";
import type { Body } from "../air/contact";
import type { HitBox } from "../combat/rays";
import { setWrecked } from "../world/wreck";
import { type Battered, type Mark, type Part, createBattered } from "./battered";
import { FLAT_DROP, TRACK, WHEELBASE, crashDamage } from "./car";
import { CAR_KINDS, type CarKind, MASS, sizeOf } from "./carKinds";
import { type Meeting, type Moving, knock, meeting, shareOf } from "./collide";
import type { V3 } from "./crumple";
import { plainVehicle, vehicleShape } from "./plainVehicle";

/**
 * Vehicles nobody's driving that stand where they are till they're hit, taken or blown up: knocked out of the traffic, put
 * out of a chase, or parked. Hit, each slides and spins as its weight and its tyres have it, into walls and into each
 * other, dented where it's struck, shedding what comes off; blown up, it's thrown, comes down on its wheels, its side or
 * its roof, and lies there burnt out. And the bits come off them, bouncing down the road.
 */
export type Loose = Moving & {
  kind: CarKind; colour: number;
  y: number; vy: number; pitch: number; roll: number;
  /** Left side down, stood across a slope or half on the kerb. */
  camber: number;
  /** Rolling over in the air, radians a second. */
  tumble: number;
  air: boolean;
  /** 0 as new, 100 done for. */
  damage: number;
  burnt: boolean;
  /** When it goes up, if it's alight. */
  goesUp?: number;
  /** Whoever's still in it, for the game to let out once it's stopped. */
  aboard?: Aboard;
  /** The place it was parked at, if it was. */
  place?: string;
  /** Seconds it's been still, and how long it's been about. */
  still: number; age: number;
  drawn: ReturnType<typeof plainVehicle>;
  look: Battered;
  /** Another player's, that only their game moves, dents and blows up (shared/online.ts): whose, which of theirs, whether
   * they're in it, and whether it's drawn with them in it (its mesh isn't ours to put up or take down). */
  theirs?: { by: string; id: number; driven: boolean; worn?: boolean };
  /** Its size against others of its kind (the traffic's cars are a little longer). */
  scale: readonly [number, number, number];
};
export type Aboard = { who: "driver" | "police" | "swat" | "army"; seats: number; hurt?: boolean };
export type Placed = { kind: CarKind; colour?: number; x: number; z: number; heading: number };
/** How something's stood: where, which way, nose up and left side down (the games' cars', turned about). */
export type Stood = Pick<Loose, "x" | "y" | "z" | "heading" | "pitch" | "roll">;

const E = new THREE.Euler(), Q = new THREE.Quaternion(), V = new THREE.Vector3();
const turned = (l: Stood) => Q.setFromEuler(E.set(l.pitch, l.heading, l.roll, "YXZ"));
/** A place in something's own frame, in the world. */
export const outOf = (l: Stood, at: V3): V3 => {
  const { x, y, z } = V.set(at.x, at.y, at.z).applyQuaternion(turned(l));
  return { x: x + l.x, y: y + l.y, z: z + l.z };
};
/** A place in the world (or, `way`, a direction), in something's own frame. */
export const into = (l: Stood, at: V3, way = false): V3 => {
  const { x, y, z } = V.set(at.x - (way ? 0 : l.x), at.y - (way ? 0 : l.y), at.z - (way ? 0 : l.z)).applyQuaternion(turned(l).invert());
  return { x, y, z };
};

const G = 9.81, IN_GEAR = 1.6, GRIP = 7, SCRAPE = 4.6, UNWIND = 5; // m/s²: rolling to a stop, sideways on its tyres, on its side or roof; rad/s² its turning's stopped at
const MOST = 14, FAR = 220; // how many are kept (not the parked), and metres past which they aren't
const PIECES = 30, PIECE_LIFE = 45;
const OUT_AFTER = 0.7; // seconds stood still before anyone gets out
const BURNS = 5; // seconds alight before it goes up
const SLOW = 2.5; // m/s: any faster and you can't get into one that's being driven
const TOPPLE = 12; // m/s side on that turns one over
/** The share of a bullet's harm to a person that it does a car. */
export const BULLET = 0.09;

/** Where a vehicle's wheels are in its own frame, life-size, and how big: left front, right front, left rear, right rear; none on tracks. */
export function wheelsOf(kind: CarKind, scale: readonly [number, number, number] = [1, 1, 1]): { x: number; y: number; z: number; r: number }[] {
  const { own, drive, scale: s } = CAR_KINDS[kind];
  if (drive?.tracked) return [];
  const track = own ? (drive?.track ?? TRACK) : TRACK * s[0] * scale[0], base = own ? (drive?.wheelbase ?? WHEELBASE) : WHEELBASE * s[2] * scale[2], r = own ? 0.46 : 0.29 * s[1] * scale[1];
  return [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => ({ x: (x * track) / 2, y: r, z: (z * base) / 2, r }));
}
/** A vehicle down on its flat tyres: nose up, left side up, and how much lower its middle is. */
export function leanOf(flats: number, track: number, base: number): { pitch: number; roll: number; drop: number } {
  const [lf, rf, lr, rr] = [1, 2, 4, 8].map((b) => (flats & b ? FLAT_DROP : 0));
  return { pitch: (lr + rr - lf - rf) / 2 / base, roll: (rf + rr - lf - lr) / 2 / track, drop: (lf + rf + lr + rr) / 4 };
}

type Piece = { mesh: THREE.Mesh; vx: number; vy: number; vz: number; spin: V3; life: number; thin: "x" | "y" | "z"; rests: number; down: boolean };

/** How far (x, z) is from a vehicle's bodywork, metres: 0 on it. */
export function fromSide(v: { x: number; z: number; heading: number; length: number; width: number }, at: { x: number; z: number }): number {
  const s = Math.sin(v.heading), c = Math.cos(v.heading), dx = at.x - v.x, dz = at.z - v.z;
  return Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - v.width / 2), Math.max(0, Math.abs(dx * s + dz * c) - v.length / 2));
}

export function createLoose(o: {
  add: (m: THREE.Object3D) => void;
  remove: (m: THREE.Object3D) => void;
  ground: (x: number, z: number, near?: number) => number;
  /** Where something `r` round at (x, z) is clear of the walls. */
  clear: (x: number, z: number, r: number) => { x: number; z: number };
  sound?: (name: "bump" | "smash", at: V3) => void;
  /** Glass broken: bits of it from there. */
  shards?: (at: V3) => void;
  /** One goes up: the fire, the noise and the harm of it. */
  explode?: (at: V3, l: Loose) => void;
  /** Alight there; where it's moved to is written to what's given back. */
  burn?: (at: V3, seconds: number) => V3 | void;
  /** It's stopped, with someone in it. */
  letOut?: (l: Loose, aboard: Aboard) => void;
  /** One of another player's: shot (where, and which way, in its own frame), or taken. */
  shotTheirs?: (l: Loose, at: V3, dir: V3, harm: number) => void;
  tookTheirs?: (l: Loose) => void;
  rand?: () => number;
  /** What's done to them is shown bit by bit, as `look.work` is called (battered.ts). */
  slowly?: boolean;
}) {
  const rand = o.rand ?? Math.random;
  const all: Loose[] = [], pieces: Piece[] = [];
  const fires = new Map<Loose, V3>();
  const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15, side: THREE.DoubleSide });

  /** Something come off a vehicle, thrown on as it was going and out from it. */
  const shed = (from: Stood & { vx: number; vz: number }, piece: THREE.BufferGeometry, at: V3) => {
    const mid = outOf(from, at);
    piece.translate(-at.x, -at.y, -at.z);
    piece.computeBoundingBox();
    const size = piece.boundingBox!.getSize(new THREE.Vector3()), thin = size.x < size.y && size.x < size.z ? "x" : size.y < size.z ? "y" : "z";
    const mesh = new THREE.Mesh(piece, skin);
    mesh.name = "come off";
    mesh.castShadow = true;
    mesh.position.set(mid.x, mid.y, mid.z);
    mesh.rotation.set(from.pitch, from.heading, from.roll, "YXZ");
    const out = Math.hypot(mid.x - from.x, mid.z - from.z) || 1, push = 1.5 + rand() * 2;
    pieces.push({
      mesh, vx: from.vx * 0.75 + ((mid.x - from.x) / out) * push, vz: from.vz * 0.75 + ((mid.z - from.z) / out) * push, vy: 1.5 + rand() * 2.5,
      spin: { x: (rand() - 0.5) * 7, y: (rand() - 0.5) * 6, z: (rand() - 0.5) * 7 }, life: PIECE_LIFE, thin, rests: size[thin] / 2, down: false,
    });
    o.add(mesh);
    if (pieces.length > PIECES) drop(pieces[0]);
  };
  const drop = (p: Piece) => {
    o.remove(p.mesh);
    p.mesh.geometry.dispose();
    pieces.splice(pieces.indexOf(p), 1);
  };
  const stepPieces = (dt: number) => {
    for (const p of [...pieces]) {
      if ((p.life -= dt) <= 0) {
        drop(p);
        continue;
      }
      const { position: at, rotation: r } = p.mesh;
      const speed = Math.hypot(p.vx, p.vz);
      if (p.down && speed < 0.05) continue;
      at.x += p.vx * dt;
      at.z += p.vz * dt;
      p.vy -= G * dt;
      at.y += p.vy * dt;
      const floor = o.ground(at.x, at.z, at.y) + p.rests + 0.01;
      if (at.y > floor + 0.02 && !p.down) {
        (r.x += p.spin.x * dt), (r.y += p.spin.y * dt), (r.z += p.spin.z * dt);
        continue;
      }
      at.y = Math.max(at.y, floor);
      if (p.vy < -2.5 && !p.down) {
        p.vy *= -0.3;
        (p.vx *= 0.7), (p.vz *= 0.7);
        continue;
      }
      // down, and scraping to a stop, on its flat
      p.down = true;
      p.vy = 0;
      at.y = floor;
      const slow = Math.max(0, 1 - (SCRAPE * dt) / Math.max(speed, 1e-6)), ease = Math.min(1, dt * 9);
      (p.vx *= slow), (p.vz *= slow);
      const lie = (a: number, to: number) => a + (Math.round((a - to) / Math.PI) * Math.PI + to - a) * ease;
      r.x = lie(r.x, p.thin === "z" ? Math.PI / 2 : 0);
      r.z = lie(r.z, p.thin === "x" ? Math.PI / 2 : 0);
      r.y += p.spin.y * dt * slow * 0.3;
    }
  };

  /** How far up its middle must be to stand on the ground rolled over by `roll`: on its side, on its roof. */
  const lift = (l: Loose): number => {
    const h = heightOf(l), s = Math.sin(l.roll), c = Math.cos(l.roll), w = l.width / 2;
    return -Math.min(w * s, -w * s, w * s + h * c, -w * s + h * c);
  };
  const heightOf = (l: Pick<Loose, "kind">) => (CAR_KINDS[l.kind].own ? 2.4 : 1.45 * CAR_KINDS[l.kind].scale[1]);

  const pose = (l: Loose) => {
    const w = wheelsOf(l.kind, l.scale), lean = l.look.flats && w.length ? leanOf(l.look.flats, w[1].x - w[0].x, w[2].z - w[0].z) : undefined;
    const { mesh } = l.drawn;
    mesh.position.set(l.x, l.y + lift(l) - (lean?.drop ?? 0), l.z);
    mesh.rotation.set(l.pitch + (lean?.pitch ?? 0), l.heading, l.roll + l.camber - (lean?.roll ?? 0), "YXZ");
  };

  const make = (p: Placed, scale: readonly [number, number, number] = [1, 1, 1], drawn = plainVehicle(p.kind, p.colour), worn = false): Loose => {
    const { length, width } = sizeOf(p.kind);
    if (!worn) drawn.mesh.scale.set(...scale);
    const l = {
      kind: p.kind, colour: p.colour ?? CAR_KINDS[p.kind].paint ?? 0xf1f3f4, x: p.x, z: p.z, y: o.ground(p.x, p.z), heading: p.heading, vx: 0, vz: 0, vy: 0, spin: 0,
      pitch: 0, roll: 0, camber: 0, tumble: 0, air: false, damage: 0, burnt: false, still: 0, age: 0, length: length * scale[2], width: width * scale[0], mass: MASS[p.kind], drawn, scale,
    } as Loose;
    l.look = createBattered(drawn.mesh, () => !CAR_KINDS[p.kind].own, {
      shed: (piece, _part: Part, at) => shed(l, piece, at),
      smash: (_part, at) => {
        const w = outOf(l, at);
        o.shards?.(w);
        o.sound?.("smash", w);
      },
    }, o.slowly);
    l.look.wheels = () => wheelsOf(l.kind, l.scale);
    settle(l, 1);
    if (!worn) pose(l);
    if (!worn) o.add(drawn.mesh);
    all.push(l);
    return l;
  };
  const gone = (l: Loose) => {
    if (!l.theirs?.worn) o.remove(l.drawn.mesh);
    l.look.mend(); // (its own shape freed)
    fires.delete(l);
    all.splice(all.indexOf(l), 1);
  };

  /** On the ground as it lies: how high, and tipped along the slope. */
  const settle = (l: Loose, ease: number) => {
    const d = l.length * 0.3, fx = -Math.sin(l.heading) * d, fz = -Math.cos(l.heading) * d;
    const a = o.ground(l.x + fx, l.z + fz, l.y), b = o.ground(l.x - fx, l.z - fz, l.y);
    const w = l.width * 0.4, rx = Math.cos(l.heading) * w, rz = -Math.sin(l.heading) * w;
    const right = o.ground(l.x + rx, l.z + rz, l.y), left = o.ground(l.x - rx, l.z - rz, l.y);
    l.pitch += (Math.max(-0.5, Math.min(0.5, Math.atan2(a - b, d * 2))) - l.pitch) * ease;
    // (across a wall or a drop: as if it were level)
    l.camber += ((Math.abs(right - left) < w ? Math.atan2(right - left, w * 2) : 0) - l.camber) * ease;
    return (a + b + left + right) / 4;
  };

  /** `l` hit at (x, z), the way (ix, iz) into it, as hard as a wall at `speed`. */
  const strike = (l: Loose, x: number, z: number, ix: number, iz: number, speed: number, reach = 0.95) => {
    if (speed <= 0) return;
    const s = Math.sin(l.heading), c = Math.cos(l.heading), dx = x - l.x, dz = z - l.z;
    const over = Math.cos(l.roll) < 0.5; // (on its side or its roof: it's scraped, not dented)
    if (!over && !l.theirs) l.look.hit({ x: dx * c - dz * s, y: 0.55, z: dx * s + dz * c }, { x: ix * c - iz * s, y: 0, z: ix * s + iz * c }, speed, reach);
    if (speed > 2.5) o.sound?.("bump", { x, y: l.y + 0.6, z });
    if (l.burnt || l.theirs) return;
    l.damage = Math.min(100, l.damage + crashDamage(speed) * (CAR_KINDS[l.kind].drive?.armour ?? 1));
    if (l.aboard && speed > 13) l.aboard.hurt = true;
    // well over, side on: it goes over
    if (!l.air && l.mass < 3000 && speed > TOPPLE && Math.abs(ix * c - iz * s) > 0.75) {
      l.air = true;
      l.vy = 2 + (speed - TOPPLE) * 0.25;
      l.tumble = -Math.sign(ix * c - iz * s) * (2.5 + (speed - TOPPLE) * 0.35);
    }
    if (l.damage >= 100 && l.goesUp === undefined) light(l);
  };
  /** Shot, a bullet going `dir`: what it met. */
  const shot = (l: Loose, at: V3, dir: V3, harm: number) => {
    const its = into(l, at), way = into(l, dir, true), met = l.look.shot(its, way);
    if (l.theirs) return o.shotTheirs?.(l, its, way, harm), met;
    if (met === "tyre") pose(l); // (stood still, nothing else would)
    if (l.burnt) return met;
    l.damage = Math.min(100, l.damage + harm * BULLET * (CAR_KINDS[l.kind].drive?.armour ?? 1));
    if (l.damage >= 100 && l.goesUp === undefined) light(l);
    return met;
  };
  const light = (l: Loose) => {
    if (l.theirs) return;
    l.goesUp = BURNS;
    const f = o.burn?.({ x: l.x, y: l.y, z: l.z }, BURNS + 25);
    if (f) fires.set(l, f);
  };
  /** Blown up: burnt out, and thrown `up` m/s and away from `from`. */
  const blow = (l: Loose, up: number, from?: { x: number; z: number }) => {
    if (l.theirs) return;
    l.goesUp = undefined;
    l.aboard = undefined;
    l.damage = 100;
    const light1 = Math.min(1, 1800 / l.mass), dx = from ? l.x - from.x : 0, dz = from ? l.z - from.z : 0, d = Math.hypot(dx, dz);
    l.air = true;
    l.still = 0;
    l.vy = up * light1;
    l.vx += (d > 0.3 ? (dx / d) * 5 : (rand() - 0.5) * 4) * light1;
    l.vz += (d > 0.3 ? (dz / d) * 5 : (rand() - 0.5) * 4) * light1;
    l.spin += (rand() - 0.5) * 5 * light1;
    l.tumble = (rand() - 0.5) * 9 * light1;
    if (l.burnt) return;
    if (!CAR_KINDS[l.kind].own) for (const part of ["door:left", "door:right", "bumper:front", "bumper:rear"] as const) if (rand() < 0.6) l.look.off(part);
    for (let k = 0; k < 3; k++) {
      const a = rand() * 6.28, x = Math.cos(a), z = Math.sin(a);
      l.look.hit({ x: x * l.width * 0.45, y: 0.4 + rand() * 0.8, z: z * l.length * 0.45 }, { x: -x, y: 0, z: -z }, 9 + rand() * 8, 0.8);
    }
    l.burnt = true;
    l.look.then(() => setWrecked(l.drawn.mesh, true, { seed: Math.round(l.x + l.z), crumple: 0 }));
    l.drawn.flash(undefined);
    if (!fires.has(l)) {
      const f = o.burn?.({ x: l.x, y: l.y, z: l.z }, 30);
      if (f) fires.set(l, f);
    }
  };

  const move = (l: Loose, h: number) => {
    const s = Math.sin(l.heading), c = Math.cos(l.heading);
    if (!l.air) {
      const upright = Math.cos(l.roll) > 0.7;
      let along = -l.vx * s - l.vz * c, side = l.vx * c - l.vz * s;
      const slow = (v: number, by: number) => Math.sign(v) * Math.max(0, Math.abs(v) - by * h);
      const flat = [1, 2, 4, 8].filter((b) => l.look.flats & b).length;
      (along = slow(along, upright ? IN_GEAR + flat * 0.8 : SCRAPE)), (side = slow(side, upright ? GRIP : SCRAPE));
      l.vx = -along * s + side * c;
      l.vz = -along * c - side * s;
      l.spin = slow(l.spin, upright ? UNWIND : UNWIND * 0.6);
    } else {
      l.vy -= G * h;
      l.roll += l.tumble * h;
    }
    l.x += l.vx * h;
    l.z += l.vz * h;
    l.heading += l.spin * h;
    const was = l.y, floor = settle(l, l.air ? 0 : Math.min(1, h * 12));
    if (l.air) {
      l.y += l.vy * h;
      if (l.y <= floor && l.vy <= 0) {
        l.y = floor;
        const hard = -l.vy;
        l.vy = hard > 3 ? hard * 0.22 : 0;
        l.air = l.vy > 0;
        l.tumble *= 0.6;
        (l.vx *= 0.85), (l.vz *= 0.85);
        if (hard > 2) o.sound?.("bump", { x: l.x, y: l.y, z: l.z });
      }
    } else if (floor < was - 0.35 - Math.hypot(l.vx, l.vz) * h) (l.air = true), (l.vy = 0); // (off an edge)
    else l.y = floor;
    if (!l.air) {
      // down on whichever side it's nearest: its wheels, a side or its roof
      const quarter = Math.round(l.roll / (Math.PI / 2)) * (Math.PI / 2);
      l.roll += (quarter - l.roll) * Math.min(1, h * 7);
      l.tumble = 0;
    }
    // the walls: its nose and its tail, each as wide as it is
    const r = l.width / 2, e = Math.max(0, l.length / 2 - r);
    for (const end of [-1, 1]) {
      const x = l.x + Math.sin(l.heading) * e * end, z = l.z + Math.cos(l.heading) * e * end, at = o.clear(x, z, r);
      const px = at.x - x, pz = at.z - z, d = Math.hypot(px, pz);
      if (d < 1e-3 || !Number.isFinite(d) || d > 3) continue;
      const nx = px / d, nz = pz / d, wall: Moving = { x: x - nx * r, z: z - nz * r, heading: 0, length: 1, width: 1, vx: 0, vz: 0, spin: 0, mass: Infinity };
      l.x += px;
      l.z += pz;
      const closing = knock(l, wall, { nx: -nx, nz: -nz, depth: d, x: wall.x, z: wall.z });
      if (closing > 2.5) strike(l, wall.x, wall.z, nx, nz, closing);
    }
  };
  const awake = (l: Loose) => l.air || l.vx !== 0 || l.vz !== 0 || l.spin !== 0;

  /** Two of them that are touching, parted and knocked: how fast they closed. */
  const bang = (a: Moving, b: Moving, m: Meeting): number => {
    const ia = 1 / a.mass, ib = 1 / b.mass, all = ia + ib || 1;
    (a.x -= (m.nx * m.depth * ia) / all), (a.z -= (m.nz * m.depth * ia) / all);
    (b.x += (m.nx * m.depth * ib) / all), (b.z += (m.nz * m.depth * ib) / all);
    return knock(a, b, m);
  };

  const self = {
    list: (): readonly Loose[] => all,
    pieces: (): number => pieces.length,
    /** One stood somewhere. `scale`: its size against its kind's. */
    put: (p: Placed & Partial<Pick<Loose, "vx" | "vz" | "spin" | "aboard" | "place" | "damage" | "drawn" | "theirs">> & { marks?: readonly Mark[] }, scale?: readonly [number, number, number]): Loose => {
      const l = make(p, scale, p.drawn, p.theirs?.worn);
      if (p.marks) l.look.wear(p.marks);
      Object.assign(l, { vx: p.vx ?? 0, vz: p.vz ?? 0, spin: p.spin ?? 0, aboard: p.aboard, place: p.place, damage: p.damage ?? 0, theirs: p.theirs });
      const rest = all.filter((x) => !x.place && !x.theirs && x !== l);
      if (rest.length >= MOST) gone(rest[0]);
      return l;
    },
    gone,
    /** Another player's, where they have it now: drawn there (unless it's drawn with them), alight or burnt out as it is there. */
    follow(l: Loose, at: Pick<Loose, "x" | "y" | "z" | "heading" | "pitch" | "roll" | "camber" | "vx" | "vz" | "spin" | "damage">, state?: "alight" | "burnt") {
      Object.assign(l, at);
      if (!l.theirs?.worn) pose(l);
      const now = state === "burnt";
      if (state && !fires.has(l) && (!now || !l.burnt) && l.age > 1) {
        const f = o.burn?.({ x: l.x, y: l.y, z: l.z }, 30);
        if (f) fires.set(l, f);
      }
      if (now !== l.burnt) setWrecked(l.drawn.mesh, (l.burnt = now), { seed: Math.round(l.x + l.z), crumple: 0 });
    },
    shed,
    strike,
    shot,
    light,
    blow,
    bang,
    /** Those that `m` is touching, up or down within reach of `y`. */
    touching: (m: Moving, y: number): { l: Loose; at: Meeting }[] => all.flatMap((l) => (l === m || Math.abs(l.y - y) > 2.5 ? [] : [{ l, at: meeting(m, l)! }].filter((t) => t.at))),
    /** A blast at `at`: those in it thrown and burnt out, or only knocked about at its edge. */
    blast(at: V3, radius: number, but?: Loose) {
      for (const l of all) {
        if (l === but || l.theirs) continue;
        const d = Math.hypot(l.x - at.x, l.y + 0.8 - at.y, l.z - at.z) - l.length * 0.3;
        if (d > radius) continue;
        if (d < radius * 0.7) blow(l, 4 + 5 * (1 - Math.max(0, d) / radius), at);
        else {
          const s = 6 / Math.hypot(l.x - at.x, l.z - at.z);
          (l.vx += (l.x - at.x) * s), (l.vz += (l.z - at.z) * s);
          strike(l, l.x - (l.x - at.x) * 0.2, l.z - (l.z - at.z) * 0.2, (l.x - at.x) * (s / 6), (l.z - at.z) * (s / 6), 8);
        }
      }
    },
    /** What a bullet meets of them. */
    boxes: (): HitBox[] => all.map((l) => ({
      x: l.x, y: l.y, z: l.z, heading: l.heading, length: l.length, width: l.width, height: Math.max(heightOf(l), l.width), mesh: l.drawn.mesh, shape: () => vehicleShape(l.kind), open: l.look.open,
      shot: (at, dir, harm) => shot(l, at, dir, harm),
    })),
    /** Solid to you, your aircraft and everyone on foot: those near (x, z). */
    solids: (x: number, z: number): Body[] =>
      all.filter((l) => Math.abs(l.x - x) < 60 && Math.abs(l.z - z) < 60).map((l) => {
        const e = Math.max(0, l.length / 2 - l.width / 2);
        return { x: l.x, z: l.z, dx: -Math.sin(l.heading) * e, dz: -Math.cos(l.heading) * e, r: l.width / 2, top: l.y + heightOf(l) };
      }),
    /** The one near enough to get into, `reach` metres from its side: stood still, on its wheels and not burnt out. */
    beside(at: { x: number; z: number }, reach: number): { l: Loose; d: number } | undefined {
      let best: Loose | undefined, bestD = reach;
      for (const l of all) {
        if (l.burnt || (l.theirs ? Math.hypot(l.vx, l.vz) > SLOW : awake(l)) || l.goesUp !== undefined || Math.cos(l.roll) < 0.7) continue;
        const d = fromSide(l, at);
        if (d < bestD) (bestD = d), (best = l);
      }
      return best && { l: best, d: bestD };
    },
    /** It's yours: gone from here. How it looked, for your own to look the same. */
    take(l: Loose): { marks: Mark[]; damage: number } {
      const marks = [...l.look.marks()];
      if (l.theirs) o.tookTheirs?.(l);
      gone(l);
      return { marks, damage: l.damage };
    },
    step(dt: number, me: { x: number; z: number }) {
      if (dt <= 0) return;
      const n = Math.max(1, Math.ceil(dt / 0.02));
      for (const l of [...all]) {
        l.age += dt;
        if (l.theirs) {
          // (it knocks ours about; how it comes off is for their game)
          const it = { ...l }, f = fires.get(l);
          if (f) (f.x = l.x), (f.y = l.y), (f.z = l.z);
          if (awake(l)) for (const b of all) {
            const m = !b.theirs && Math.abs(b.y - l.y) < 2.5 ? meeting(it, b) : undefined;
            if (!m) continue;
            const closing = bang(it, b, m);
            if (closing > 2.5) strike(b, m.x, m.z, m.nx, m.nz, shareOf(closing, b.mass, l.mass));
            pose(b);
          }
          continue;
        }
        if (awake(l)) {
          l.still = 0;
          for (let k = 0; k < n; k++) move(l, dt / n);
          if (!l.air && Math.hypot(l.vx, l.vz) < 0.12 && Math.abs(l.spin) < 0.12 && Math.abs(Math.sin(l.roll * 2)) < 0.05) l.vx = l.vz = l.spin = 0;
          for (const b of all) {
            if (b === l) continue;
            const m = Math.abs(b.y - l.y) < 2.5 ? meeting(l, b) : undefined;
            if (!m) continue;
            const closing = bang(l, b, m);
            if (closing > 2.5) {
              strike(l, m.x, m.z, -m.nx, -m.nz, shareOf(closing, l.mass, b.mass));
              strike(b, m.x, m.z, m.nx, m.nz, shareOf(closing, b.mass, l.mass));
            }
            if (!b.theirs) pose(b);
          }
          pose(l);
          const f = fires.get(l);
          if (f) (f.x = l.x), (f.y = l.y), (f.z = l.z);
        } else if ((l.still += dt) > OUT_AFTER && l.aboard) {
          const who = l.aboard;
          l.aboard = undefined;
          o.letOut?.(l, who);
        }
        if (l.goesUp !== undefined && (l.goesUp -= dt) <= 0) {
          blow(l, 5);
          o.explode?.({ x: l.x, y: l.y + 0.8, z: l.z }, l);
        }
        if (!l.place && Math.hypot(l.x - me.x, l.z - me.z) > FAR) gone(l);
      }
      stepPieces(dt);
    },
    clear() {
      while (all.length) gone(all[0]);
      while (pieces.length) drop(pieces[0]);
    },
  };
  return self;
}
