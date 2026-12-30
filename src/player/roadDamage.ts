import * as THREE from "three";
import { type HitBox } from "../combat/rays";
import { FORCE, type Unit } from "../combat/pursuit";
import { coachBoxes, trafficBoxes, unitBoxes } from "../combat/vehicleBoxes";
import type { Target } from "../combat/mounted";
import { RAM_FAST, type Vehicle } from "../npc/traffic";
import type { TrafficPose } from "../npc/trafficSystem";
import { type Mark, createBattered } from "./battered";
import { type Car, crashDamage } from "./car";
import { CAR_KINDS, type CarKind, MASS, TRAFFIC_KINDS, sizeOf } from "./carKinds";
import { type Moving, knock, meeting, shareOf } from "./collide";
import { metAt } from "./crumple";
import { plainVehicle } from "./plainVehicle";
import { type Aboard, BULLET, type Loose, type Stood, createLoose, fromSide, into, outOf, wheelsOf } from "./loose";

/**
 * What cars do to each other, the same in both games: yours dented where it's hit, losing its doors, bumpers, glass and
 * tyres; and the traffic and what's after you knocked out of the way, stopped, shot up or blown up, and left there.
 */
/** The traffic's cars are a little longer than the ones you drive (npc/trafficSystem.ts trafficShapes). */
export const STRETCH = [1.8 / 1.67, 1, 4.3 / 3.8] as const;
const HARD = 2.5; // m/s closing: any slower and a car in the traffic just stops
const OUT_OF_IT = 4; // m/s (as a wall): one of theirs hit harder than that is out of the chase
const STOPS = 4; // seconds a car in the traffic stands after a touch
const OVER = 1.35; // metres up
const IN_REACH = 1.8; // metres from its side to get into it (session.ts)
const A_FRAME = 4; // milliseconds of a frame for showing what's been done to cars
const HOW_NEAR = 12; // metres: only those this near are looked at

type V3 = { x: number; y: number; z: number };
type Traffic = { vehicles: Vehicle[]; poses(): TrafficPose[]; remove(i: number): void; meshes: THREE.InstancedMesh[] };
/** Your car (or the bike you're on), what it is, whether you're driving it, and whether nothing can hurt it (God Mode). */
export type Yours = { car: Car; kind: CarKind; driven: boolean; unbreakable: boolean; /** A bicycle or a motorbike: its weight. */ bike?: number };

export function createRoadDamage(o: {
  add: (m: THREE.Object3D) => void;
  remove: (m: THREE.Object3D) => void;
  ground: (x: number, z: number, near?: number) => number;
  clear: (x: number, z: number, r: number) => { x: number; z: number };
  sound: (name: "bump" | "smash" | "crash", at: V3) => void;
  shards: (at: V3) => void;
  /** One goes up there: the fire, the noise, and the harm to whoever's about. */
  explode: (at: V3) => void;
  burn: (at: V3, seconds: number) => V3 | void;
  /** Whoever was in it, out onto the road beside it. */
  letOut: (at: { x: number; z: number; heading: number }, width: number, who: Aboard) => void;
  carMesh: THREE.Object3D;
  traffic: () => Traffic | undefined;
  units: () => { list(): readonly Unit[]; take(u: Unit): unknown } | undefined;
  /** One of another player's, shot or taken (shared/online.ts). */
  shotTheirs?: Parameters<typeof createLoose>[0]["shotTheirs"];
  tookTheirs?: Parameters<typeof createLoose>[0]["tookTheirs"];
  rand?: () => number;
}) {
  let yours: Yours | undefined, was = 0, worn: { marks: Mark[]; damage: number } | undefined;
  let touched = false; // (anyone's car hit by yours, since the game last asked)
  /** A car that was in the traffic, and what it's been since. */
  const turned = new WeakMap<object, Loose>();
  const theirs = new WeakMap<Unit, { look: ReturnType<typeof createBattered>; harm: number }>();

  const loose: ReturnType<typeof createLoose> = createLoose({
    add: o.add, remove: o.remove, ground: o.ground, clear: o.clear, sound: o.sound, shards: o.shards, burn: o.burn, rand: o.rand, shotTheirs: o.shotTheirs, tookTheirs: o.tookTheirs, slowly: true,
    explode: (at, l) => {
      loose.blast(at, 6, l);
      o.explode(at);
    },
    letOut: (l, who) => o.letOut(l, l.width, who),
  });

  const standing = (car: Car): Stood & { vx: number; vz: number } => ({ x: car.x, y: car.y, z: car.z, heading: car.heading, pitch: car.pitch, roll: -car.roll, ...going(car) });
  const going = (car: Pick<Car, "heading" | "speed" | "slip">) => {
    const s = Math.sin(car.heading), c = Math.cos(car.heading);
    return { vx: -s * car.speed + c * car.slip, vz: -c * car.speed - s * car.slip };
  };
  const own = createBattered(o.carMesh.getObjectByName("shell") ?? o.carMesh, () => !!yours && !CAR_KINDS[yours.kind].own, {
    shed: (piece, _part, at) => yours && loose.shed(standing(yours.car), piece, at),
    smash: (_part, at) => {
      if (!yours) return;
      const w = outOf(standing(yours.car), at);
      o.shards(w);
      o.sound("smash", w);
    },
  }, true);
  own.wheels = () => (yours ? wheelsOf(yours.kind) : []);

  const movingCar = ({ car, kind, unbreakable, bike }: Yours): Moving => ({ x: car.x, z: car.z, heading: car.heading, ...(bike ? { length: 1.8, width: 0.6 } : sizeOf(kind)), ...going(car), spin: car.spin ?? 0, mass: unbreakable ? 4e5 : bike ?? MASS[kind] });
  const movingVehicle = (v: Vehicle, p: TrafficPose): Moving => {
    const kind = v.kind ?? "hatchback", { length, width } = sizeOf(kind);
    return { x: p.x, z: p.z, heading: p.heading, length: length * STRETCH[2], width: width * STRETCH[0], vx: -Math.sin(p.heading) * v.speed, vz: -Math.cos(p.heading) * v.speed, spin: 0, mass: MASS[kind] };
  };
  const movingUnit = (u: Unit): Moving => ({ x: u.x, z: u.z, heading: u.heading, ...sizeOf(u.kind), vx: -Math.sin(u.heading) * u.speed, vz: -Math.cos(u.heading) * u.speed, spin: 0, mass: MASS[u.kind] });

  /** The `i`th car in the traffic, out of it: stood (or still going) where it was, with whoever's driving still in it. */
  const outOfTraffic = (i: number): Loose | undefined => {
    const t = o.traffic(), v = t?.vehicles[i], p = t?.poses()[i];
    if (!t || !v || !p) return undefined;
    const { vx, vz } = movingVehicle(v, p);
    t.remove(i);
    const l = loose.put({ kind: v.kind ?? "hatchback", colour: v.colour, x: p.x, z: p.z, heading: p.heading, vx, vz, aboard: { who: "driver", seats: 1 } }, STRETCH);
    turned.set(v, l);
    return l;
  };
  const crewOf = (u: Unit): Aboard | undefined => (u.crew > 0 ? { who: u.kind === "police" ? "police" : FORCE[u.kind].crew ?? "police", seats: u.crew } : undefined);
  /** One of theirs, out of the chase: its crew get out once it's stopped. `gone`: it's been taken off already. */
  const outOfChase = (u: Unit, gone = false): Loose => {
    const { vx, vz } = movingUnit(u), was = theirs.get(u), marks = was ? [...was.look.marks()] : [];
    if (!gone) o.units()?.take(u);
    was?.look.mend();
    u.drawn.flash(undefined);
    return loose.put({ kind: u.kind, x: u.x, z: u.z, heading: u.heading, vx, vz, drawn: u.drawn, marks, damage: was?.harm ?? 0, aboard: crewOf(u) });
  };

  /** Your car run into something at (x, z) that pushed back the way (nx, nz), as hard as a wall at `speed`. */
  const hitYours = (y: Yours, x: number, z: number, nx: number, nz: number, speed: number) => {
    if (speed < 1.2) return;
    const { car } = y;
    if (speed > car.crash) {
      car.crash = speed;
      car.contact = { x, y: car.y + 1, z };
    }
    if (y.unbreakable) return;
    car.damage = Math.min(100, car.damage + crashDamage(speed) * (car.armour ?? 1));
    if (!y.bike) dent(y, x, z, nx, nz, speed, 0.95);
  };
  const dent = (y: Yours, x: number, z: number, ix: number, iz: number, speed: number, reach: number) => {
    const { car } = y, s = Math.sin(car.heading), c = Math.cos(car.heading), dx = x - car.x, dz = z - car.z;
    own.hit({ x: dx * c - dz * s, y: 0.55, z: dx * s + dz * c }, { x: ix * c - iz * s, y: 0, z: ix * s + iz * c }, speed, reach);
  };
  const moved = (y: Yours, m: Moving) => {
    const { car } = y, s = Math.sin(car.heading), c = Math.cos(car.heading);
    (car.x = m.x), (car.z = m.z);
    car.speed = -m.vx * s - m.vz * c;
    car.slip = m.vx * c - m.vz * s;
    car.spin = Math.max(-4, Math.min(4, m.spin)) || undefined;
  };
  const apart = (m: Moving, nx: number, nz: number, depth: number) => ((m.x -= nx * depth), (m.z -= nz * depth));

  /** Your car against everything else on wheels, each step you've moved. */
  const collide = (y: Yours) => {
    const { car } = y, me = movingCar(y), up = (at: number) => car.y - at < OVER && at - car.y < 2; // (over the top of it, a jump's cleared it)
    let hit = false;
    const against = (l: Loose): boolean => {
      const m = meeting(me, l);
      if (!m) return false;
      hit = true;
      const closing = loose.bang(me, l, m);
      if (closing >= 0.8) {
        loose.strike(l, m.x, m.z, m.nx, m.nz, shareOf(closing, l.mass, me.mass));
        hitYours(y, m.x, m.z, -m.nx, -m.nz, shareOf(closing, me.mass, l.mass));
      }
      return true;
    };
    const t = o.traffic();
    if (t) {
      const poses = t.poses();
      for (let i = poses.length - 1; i >= 0; i--) {
        const p = poses[i], v = t.vehicles[i];
        if (!v || Math.abs(p.x - car.x) > HOW_NEAR || Math.abs(p.z - car.z) > HOW_NEAR || !up(v.y ?? car.y)) continue;
        const it = movingVehicle(v, p), m = meeting(me, it);
        if (!m) continue;
        touched = true;
        const closing = knock({ ...me }, { ...it }, m);
        if (closing > HARD) {
          const l = outOfTraffic(i)!;
          if (y.unbreakable && closing >= RAM_FAST) {
            // (nothing stops it: what it hits goes up)
            loose.blow(l, 6, me);
            o.explode({ x: l.x, y: l.y + 1, z: l.z });
          } else against(l);
          continue;
        }
        // a touch: it stops, and you're stopped by it
        v.parked = Math.max(v.parked ?? 0, STOPS);
        if (y.unbreakable || me.mass > it.mass * 3) {
          // (or it's pushed aside)
          v.speed = 0;
          v.off = { x: (v.off?.x ?? 0) + m.nx * m.depth, z: (v.off?.z ?? 0) + m.nz * m.depth };
          continue;
        }
        hit = true;
        knock(me, { ...it, vx: 0, vz: 0, mass: Infinity }, m);
        apart(me, m.nx, m.nz, m.depth);
      }
    }
    for (const u of [...(o.units()?.list() ?? [])]) {
      if (Math.abs(u.x - car.x) > HOW_NEAR || Math.abs(u.z - car.z) > HOW_NEAR || !up(u.y)) continue;
      const it = movingUnit(u), m = meeting(me, it);
      if (!m) continue;
      touched = true;
      const closing = knock({ ...me }, { ...it }, m);
      if (shareOf(closing, it.mass, me.mass) > OUT_OF_IT) {
        const l = outOfChase(u);
        if (y.unbreakable && closing >= RAM_FAST) {
          loose.blow(l, 6, me);
          o.explode({ x: l.x, y: l.y + 1, z: l.z });
        } else against(l);
        continue;
      }
      hit = true;
      const share = shareOf(closing, me.mass, it.mass);
      knock(me, { ...it, mass: Infinity }, m);
      apart(me, m.nx, m.nz, m.depth);
      u.speed *= 0.4;
      if (closing > 1.2) hitYours(y, m.x, m.z, -m.nx, -m.nz, share);
    }
    for (const l of [...loose.list()]) {
      if (!up(l.y)) continue;
      if (against(l) && l.aboard) touched = true;
    }
    if (hit) moved(y, me);
  };

  /** Your own car's looks kept up with what's happened to it: another car, mended, dented by a wall. */
  const look = (y: Yours) => {
    const { car } = y;
    if (y.bike) return void (car.struck = undefined); // (your car's where you left it, as it was)
    if (yours?.car !== car || yours.kind !== y.kind) {
      own.mend();
      own.know();
      yours = y;
      if (worn) {
        car.damage = worn.damage;
        own.wear(worn.marks);
        worn = undefined;
      } else if (car.damage > 8) knockedAbout(car);
    } else {
      yours = y;
      if (car.damage < was - 0.5) own.mend(); // (repaired)
    }
    was = car.damage;
    const hit = car.struck;
    car.struck = undefined;
    if (hit && !y.unbreakable && hit.speed > HARD) {
      const s = Math.sin(car.heading), c = Math.cos(car.heading), { length, width } = sizeOf(y.kind);
      const ix = hit.x * c - hit.z * s, iz = hit.x * s + hit.z * c, at = metAt(width, length, ix, iz);
      own.hit({ ...at.at, y: 0.55 }, { x: ix, y: 0, z: iz }, hit.speed, at.reach);
    }
    car.flats = own.flats;
  };
  /** Dents for a car that comes already damaged, the same each time it does. */
  const knockedAbout = (car: Car) => {
    const { length, width } = sizeOf(yours!.kind), some = (k: number) => Math.abs(Math.sin((k + 1) * 12.9898 + car.damage) * 43758.5453) % 1;
    for (let k = 0; k < Math.min(6, car.damage / 14); k++) {
      const a = some(k) * 6.283, ix = Math.cos(a), iz = Math.sin(a), at = metAt(width, length, ix, iz);
      own.hit({ ...at.at, y: 0.45 + some(k + 9) * 0.5 }, { x: ix, y: 0, z: iz }, 5 + (some(k + 20) * car.damage) / 9, at.reach);
    }
  };

  /** What's been done to them all, shown a bit at a time: as much as there's room for in a frame, and always some. */
  const bodywork = () => {
    const until = Date.now() + A_FRAME;
    for (const b of [own, ...loose.list().map((l) => l.look)]) while (b.work()) if (Date.now() >= until) return;
  };
  // (every kind there is on the road made and gone over as the game loads, not as you hit the first of it)
  for (const kind of [...TRAFFIC_KINDS, "police"] as CarKind[]) createBattered(plainVehicle(kind).mesh, () => !CAR_KINDS[kind].own).know();

  /** A blow to everything of theirs or the traffic's that something loose slides into. */
  const pileUp = () => {
    for (const l of [...loose.list()]) {
      const speed = Math.hypot(l.vx, l.vz), t = o.traffic();
      if (t && speed > 2 && !l.theirs) { // (another player's: their game knocks the traffic about)
        const poses = t.poses();
        for (let i = poses.length - 1; i >= 0; i--) {
          const p = poses[i], v = t.vehicles[i];
          if (!v || Math.abs(p.x - l.x) > HOW_NEAR || Math.abs(p.z - l.z) > HOW_NEAR || Math.abs((v.y ?? l.y) - l.y) > 2.5) continue;
          const it = movingVehicle(v, p), m = meeting(l, it);
          if (m && knock({ ...l }, it, m) > HARD) outOfTraffic(i); // (and they meet as the two of them are now)
        }
      }
      // (one of theirs shoves it aside, and goes on)
      for (const u of o.units()?.list() ?? []) {
        if (Math.abs(u.x - l.x) > HOW_NEAR || Math.abs(u.z - l.z) > HOW_NEAR || Math.abs(u.y - l.y) > 2.5) continue;
        const it = { ...movingUnit(u), mass: 5e4 }, m = meeting(l, it);
        if (!m) continue;
        const closing = loose.bang(l, it, m);
        if (l.theirs?.driven && shareOf(closing, MASS[u.kind], l.mass) > OUT_OF_IT) {
          const out = outOfChase(u);
          loose.strike(out, m.x, m.z, m.nx, m.nz, shareOf(closing, out.mass, l.mass));
        } else if (closing > HARD) loose.strike(l, m.x, m.z, -m.nx, -m.nz, closing);
      }
    }
  };

  const shotAt = (u: Unit, at: V3, dir: V3, harm: number) => {
    let t = theirs.get(u);
    if (!t) {
      const frame = (): Stood & { vx: number; vz: number } => ({ x: u.x, y: u.y, z: u.z, heading: u.heading, pitch: u.drawn.mesh.rotation.x, roll: 0, vx: 0, vz: 0 });
      const look = createBattered(u.drawn.mesh, () => !CAR_KINDS[u.kind].own, {
        shed: (piece, _p, w) => loose.shed(frame(), piece, w),
        smash: (_p, w) => (o.shards(outOf(frame(), w)), o.sound("smash", outOf(frame(), w))),
      });
      look.wheels = () => wheelsOf(u.kind);
      theirs.set(u, (t = { look, harm: 0 }));
    }
    const s: Stood = { x: u.x, y: u.y, z: u.z, heading: u.heading, pitch: u.drawn.mesh.rotation.x, roll: 0 };
    const met = t.look.shot(into(s, at), into(s, dir, true));
    t.harm = Math.min(100, t.harm + harm * BULLET * (CAR_KINDS[u.kind].drive?.armour ?? 1));
    if (met === "tyre" || t.harm >= 100) {
      const l = outOfChase(u);
      l.spin = (Math.random() - 0.5) * Math.min(2.5, u.speed * 0.15);
      if (t.harm >= 100) loose.light(l);
    }
    return met;
  };
  /** Your own car shot, `at` and `dir` in its own frame: what of it was met. */
  const shotYours = (at: V3, dir: V3, harm: number) => {
    if (!yours) return undefined;
    const met = own.shot(at, dir);
    yours.car.flats = own.flats;
    if (!yours.unbreakable) yours.car.damage = was = Math.min(100, yours.car.damage + harm * BULLET * (yours.car.armour ?? 1));
    return met;
  };
  const K = new THREE.Matrix4(), P = new THREE.Vector3(), R = new THREE.Quaternion(), S = new THREE.Vector3();

  return {
    loose,
    /** What's happened to your own car. */
    own,
    collide,
    look,
    shotYours,
    /** Something of another player's gone off at `at`: what it does to your own car, driven or not. */
    blastYours(at: V3, radius: number, harm: number) {
      if (!yours || yours.unbreakable) return;
      const { car, kind } = yours, d = Math.hypot(car.x - at.x, car.y + 1 - at.y, car.z - at.z) - sizeOf(kind).length / 2;
      if (d > radius) return;
      const right = d < 1 + radius * 0.3, x = car.x + (at.x - car.x) * 0.5, z = car.z + (at.z - car.z) * 0.5, far = Math.hypot(car.x - at.x, car.z - at.z) || 1;
      // (one that lands on it is the end of any ordinary car; a tank takes a few)
      car.damage = was = Math.min(100, car.damage + (right ? harm * 0.6 : harm * 0.12 * (1 - Math.max(0, d) / radius)) * (car.armour === undefined ? 1 : Math.max(0.12, car.armour)));
      if (!yours.bike) dent(yours, x, z, (car.x - at.x) / far, (car.z - at.z) / far, right ? 16 : 7, 1.1);
    },
    /** After you and everyone else have moved. */
    step(dt: number, me: { x: number; z: number }) {
      pileUp();
      loose.step(dt, me);
      bodywork();
    },
    /** Whether your car's hit anyone else's since this was last asked. */
    hitSomeone(): boolean {
      const did = touched;
      touched = false;
      return did;
    },
    /** What a bullet meets on the road, and what it does to it. `parked`: your own car's box, when you're out of it. */
    boxes(parked: HitBox[], coaches: Parameters<typeof coachBoxes>[0]): HitBox[] {
      const t = o.traffic();
      return [
        ...parked.map((b): HitBox => ({ ...b, open: own.open, shot: (at, dir, harm) => {
          if (!yours) return;
          const s = standing(yours.car);
          return shotYours(into(s, at), into(s, dir, true), harm);
        } })),
        ...(t ? trafficBoxes(t).map((b): HitBox => {
          const v = b.key as Vehicle;
          return { ...b, shot: (at, dir, harm) => {
            // (whoever's in it stops, and gets out)
            const l = outOfTraffic(t.vehicles.indexOf(v));
            return l && loose.shot(l, at, dir, harm);
          }, place: () => {
            const l = turned.get(v);
            if (!l) return b.place!();
            if (!loose.list().includes(l)) return undefined;
            l.drawn.mesh.updateWorldMatrix(true, false);
            l.drawn.mesh.matrixWorld.decompose(P, R, S);
            const [w, h, d] = CAR_KINDS[l.kind].scale;
            return K.compose(P, R, S.set(w, h, d)).clone();
          } };
        }) : []),
        ...unitBoxes(o.units()?.list() ?? []).map((b, i): HitBox => {
          const u = o.units()!.list()[i];
          return { ...b, open: theirs.get(u)?.look.open, shot: (at, dir, harm) => shotAt(u, at, dir, harm) };
        }),
        ...coachBoxes(coaches),
        ...loose.boxes(),
      ];
    },
    /** One of those after you shot by another player: `at` and `dir` in its own frame. */
    shotUnit(u: Unit, at: V3, dir: V3, harm: number) {
      const s: Stood = { x: u.x, y: u.y, z: u.z, heading: u.heading, pitch: u.drawn.mesh.rotation.x, roll: 0 }, from = outOf(s, at), to = outOf(s, { x: at.x + dir.x, y: at.y + dir.y, z: at.z + dir.z });
      shotAt(u, from, { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }, harm);
    },
    /** What a rocket or a shell of yours meets. */
    targets: (): Target[] => loose.list().filter((l) => !l.burnt).map((l) => ({ x: l.x, y: l.y + 1, z: l.z, r: l.length / 2, theirs: !!l.theirs, wreck: (from) => loose.blow(l, 5, from) })),
    /** A car in the traffic blown up. */
    wreckTraffic(i: number, from?: { x: number; z: number }) {
      const l = outOfTraffic(i);
      if (l) loose.blow(l, 6, from);
    },
    /** One of theirs blown up, and off their list already. */
    wreckUnit(u: Unit, from?: { x: number; z: number }) {
      loose.blow(outOfChase(u, true), 6, from);
    },
    /** The one you're stood beside that you could get into, unless your own car's nearer; and how far it is, as if to
     * the middle of a car whose door you're at (a tank's middle is five metres from its back). */
    beside(me: { x: number; z: number }, own?: Pick<Yours, "car" | "kind">) {
      const by = loose.beside(me, IN_REACH);
      if (!by || (own && fromSide({ ...own.car, ...sizeOf(own.kind) }, me) < by.d)) return undefined;
      return { l: by.l, d: by.d + 1 };
    },
    /** The one you've got into: yours to be made, looking as it did. */
    take(l: Loose): Loose {
      if (l.aboard) o.letOut(l, l.width, l.aboard);
      worn = loose.take(l);
      return l;
    },
    clear() {
      loose.clear();
      own.mend();
      yours = worn = undefined;
      was = 0;
    },
  };
}
export type RoadDamage = ReturnType<typeof createRoadDamage>;
