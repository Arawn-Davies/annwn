import * as THREE from "three";
import { SOFT, fireMaterial } from "../world/fire";
import { soaked } from "./ablaze";
import { createFlameJet } from "./flameJet";
import type { SoundName } from "../audio/catalogue";
import { type Deed, type RoundKind, placed, pointed } from "./deeds";
import { type Aircraft, attitude } from "../air/flight";
import { AIRCRAFT, type AircraftKind } from "../air/types";
import type { ObstacleIndex, Spans } from "../world/obstacles";
import type { Sight } from "../ui/sights";
import { type ShotGround, type ShotInside, solidAhead } from "./rays";
import { buildWeaponMesh } from "./weaponMesh";
import type { HandRound } from "./weapons";

/**
 * The guns of what you drive and fly: a tank's (its turret swung round to where you look, no faster than its motor turns
 * it, the gun lifted to suit) and a military aircraft's rockets. What they fire flies, and goes off where it lands: on
 * people, cars, parked aircraft and those sent after you. The web game's and the native games' alike.
 */
type V3 = { x: number; y: number; z: number };

export const CANNON = { name: "120 mm gun", speed: 420, wait: 2.2, radius: 16, harm: 460, life: 4, turn: 0.95, lift: 0.7, up: 0.42, down: -0.17 };
export const ROCKETS = { name: "Rockets", speed: 230, wait: 0.4, radius: 14, harm: 400, life: 7, steer: 1.6 };
/** The helibike's: `worth` of its bullets wreck a vehicle, if they come within `keep` seconds of each other. */
export const MINIGUN = { name: "Minigun, rockets", speed: 380, wait: 0.065, radius: 0.9, harm: 70, life: 2.4, spread: 0.007, worth: 14, keep: 1.5 };
/** What's thrown or launched from the hand: how fast it goes and falls (m/s²), how long till it goes off by itself, what
 * it does then, and how much of its speed it keeps off what it hits (none: it goes off there). `steer`: how quickly it
 * turns after what it's locked on to (radians a second); `trips`: how near sets it off, where it lies. */
export const HAND_ROUNDS: Record<HandRound, { speed: number; fall: number; life: number; radius: number; harm: number; bounce?: number; burns?: number; up?: number; steer?: number; trips?: { person: number; vehicle: number } }> = {
  rocket: { speed: 120, fall: 0, life: 6, radius: 13, harm: 400 },
  missile: { speed: 120, fall: 0, life: 10, radius: 13, harm: 400, steer: 3.2 },
  shell40: { speed: 62, fall: 9.8, life: 8, radius: 10, harm: 330 },
  grenade: { speed: 17, fall: 9.8, life: 3, radius: 11, harm: 340, bounce: 0.32, up: 0.22 },
  petrol: { speed: 15, fall: 9.8, life: 6, radius: 4.5, harm: 150, burns: 16, up: 0.22 },
  flame: { speed: 20, fall: 0, life: 0.62, radius: 1.7, harm: 60 },
  // (it does no harm of its own as others do: that's all nuke.ts's)
  nuke: { speed: 85, fall: 2.6, life: 45, radius: 0, harm: 0, up: 0.06 },
  mine: { speed: 5, fall: 9.8, life: 600, radius: 11, harm: 380, bounce: 0.1, up: 0.2, trips: { person: 2.2, vehicle: 3.4 } },
};
/** Radians off its nose an aircraft's rockets can be sent: more at a hover, where it's you who looks about, not it. */
const OFF_NOSE = 0.25, OFF_HOVER = 0.6, OFF_BIKE = 0.9, SLOW = 40;
const LOCK = 0.22, LOCK_FAR = 1500; // radians off your aim, and metres, within which a rocket goes after an aircraft
const HAND_LOCK = { sky: 0.26, road: 0.13, far: 900, near: 10 }; // a homing launcher's: radians off your aim (a car, the ground so near it, needs more care); metres
const KEEPS_TO = 15; // metres from where it last was that a missile looks for what it's after
const ARMED = 1.2; // seconds after it's come to rest that a mine's live
const MINES = 8; // lying about at once: one more, and the first goes
const FUSE = 6; // metres from an aircraft that sets one off
const AIM_FAR = 1200, AIM_NEAR = 6; // metres: as far as you aim, and as near (past the tank's own hull)
const LOW = 40; // metres over the ground: any higher, and a round's nowhere near the street
const TURNS = 0.15; // seconds between the others being told which way one that's after something is going
const RAPID = 0.25; // seconds between them with God Mode's rapid fire
const SPOOL = 5; // per second: a minigun's barrels getting up to speed
const KICK = 0.45, KICK_BACK = 4; // metres the gun's thrown back, and how fast it runs out again

/** The aircraft that carry rockets: the military ones. */
export const armedAircraft = (kind: AircraftKind): boolean => kind === "fighter" || kind === "jumpjet" || kind === "helicopter" || kind === "helibike";

type Model = RoundKind;
type Round = { mesh: THREE.Object3D; at: THREE.Vector3; dir: THREE.Vector3; speed: number; until: number; is: Model; burst: { radius: number; harm: number }; hand?: (typeof HAND_ROUNDS)[HandRound]; quarry?: V3; puffAt: number; born?: number; id: number; toldAt?: number; /** Another player's (whose, and which): only seen, it does nothing here. */ theirs?: string; lain?: { at: number; by: number } };
/** Something standing about that a shell wrecks: `r` metres round it. */
export type Target = V3 & { r: number; wreck: (from?: V3) => void; /** Another player's: what becomes of it is for their game to say. */ theirs?: boolean };

export type Mount = {
  /** The camera you aim along (or `aim`, where its middle isn't: an aircraft's looks over it). */
  camera: THREE.Camera;
  aim?: THREE.Vector3;
  fire: boolean;
  /** The other trigger (the right button): a helibike's rockets, its minigun being on the first. */
  second?: boolean;
  /** God Mode's rapid fire. */
  rapid: boolean;
  tank?: { mesh: THREE.Object3D };
  plane?: Aircraft;
};

export function createMounted(o: {
  add: (m: THREE.Object3D) => void;
  ground: ShotGround;
  /** What a round does down in an underpass (rays.ts). */
  inside?: ShotInside;
  solids: () => { index: ObstacleIndex; spans: Spans } | undefined;
  /** The traffic, and one of it wrecked (gone, its fire left burning). */
  cars: () => readonly V3[];
  wreckCar: (i: number, from?: V3) => void;
  /** Aircraft on the ground or passing over, and your own car if you're not in it. */
  parked: () => readonly Target[];
  combat: {
    blast: (at: V3, radius: number, harm: number, now: number, cause?: string, by?: string) => void;
    /** A flame on whoever's there: they're set alight (ablaze.ts). */
    scorch: (at: V3, now: number) => void;
    hostiles: () => readonly V3[];
    standing: () => readonly V3[];
  };
  /** The water's surface at a place, none where it's dry: nothing's left burning on it. */
  water?: (x: number, z: number) => number | undefined;
  explode: (x: number, y: number, z: number) => void;
  /** A nuclear bomb going off (nuke.ts). */
  nuke?: (at: V3) => void;
  /** Set the ground alight there, for `seconds`. */
  burn?: (at: V3, seconds: number) => void;
  sound: (name: SoundName, at: V3) => void;
  /** What you've fired and what's gone off, for the others playing (deeds.ts). */
  did?: (d: Deed) => void;
  /** Where the barrel ends of the gun in your hand, if it's to be seen (weaponMesh.ts muzzleOf). */
  muzzle?: () => THREE.Vector3 | undefined;
}) {
  /** Heard here, and by the others. */
  const heard = (name: SoundName, at: V3) => {
    o.sound(name, at);
    o.did?.({ is: "sound", name, at: placed(at) });
  };
  let sent = 0;
  const rounds: Round[] = [];
  let ready = 0, wait = 1, clock = 0, side = 1, kick = 0;
  let kicked: THREE.Object3D | undefined;
  let sights: Sight[] = [];

  // what's seen of them: a shell's glow, a rocket and its flame, and the smoke behind; kept, and used again
  const spare: Partial<Record<Model, THREE.Object3D[]>> = {};
  const glow = new THREE.MeshBasicMaterial({ color: 0xffb347 }), flame = new THREE.MeshBasicMaterial({ color: 0xff8a2a });
  const soft = (color: number, opacity: number) => fireMaterial(SOFT, { color, opacity, vertexColors: false }); // (no hard edge to it)
  const jet = createFlameJet(o.add); // (a flamethrower's stream: drawn all together, not flame by flame)
  const casing = new THREE.MeshStandardMaterial({ color: 0xc9ccc6, roughness: 0.6 });
  const shapes = {
    shell: new THREE.CylinderGeometry(0.08, 0.08, 2.4, 6).rotateX(Math.PI / 2),
    rocket: new THREE.CylinderGeometry(0.07, 0.07, 1.5, 8).rotateX(Math.PI / 2),
    flame: new THREE.ConeGeometry(0.13, 1.1, 8).rotateX(Math.PI / 2).translate(0, 0, 1.3),
    puff: new THREE.SphereGeometry(0.5, 12, 9),
    bomb: new THREE.CapsuleGeometry(0.2, 0.5, 6, 14).rotateX(Math.PI / 2),
    small: new THREE.CylinderGeometry(0.035, 0.035, 0.5, 8).rotateX(Math.PI / 2),
    jet: new THREE.ConeGeometry(0.06, 0.6, 8).rotateX(Math.PI / 2).translate(0, 0, 0.5),
    tracer: new THREE.CylinderGeometry(0.022, 0.012, 2.6, 5).rotateX(Math.PI / 2),
  };
  const model = (is: Model): THREE.Object3D => {
    const kept = spare[is]?.pop();
    if (kept) return kept;
    const g = is === "grenade" || is === "mine" ? buildWeaponMesh(is)! : is === "petrol" ? buildWeaponMesh("petrol_bomb")! : new THREE.Group();
    g.name = is === "shell" || is === "shell40" ? "shell" : is === "rocket" || is === "bullet" ? is : is === "missile" ? "rocket" : `thrown:${is}`;
    if (is === "nuke") g.add(new THREE.Mesh(shapes.bomb, casing), new THREE.Mesh(shapes.flame, flame));
    if (is === "rocket" || is === "missile") g.add(new THREE.Mesh(shapes.rocket, casing), new THREE.Mesh(shapes.flame, flame));
    else if (is === "shell") g.add(new THREE.Mesh(shapes.shell, glow));
    else if (is === "bullet") g.add(new THREE.Mesh(shapes.tracer, glow));
    else if (is === "shell40") g.add(new THREE.Mesh(shapes.small, casing));
    o.add(g);
    return g;
  };
  type Puff = { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; age: number; life: number; size: number };
  const puffs: Puff[] = [];
  let nextPuff = 0;
  const puff = (at: V3, size: number, life: number, colour: number) => {
    if (!puffs.length)
      for (let i = 0; i < 48; i++) {
        const mesh = new THREE.Mesh(shapes.puff, soft(0xffffff, 0));
        mesh.name = "smoke";
        mesh.visible = false;
        o.add(mesh);
        puffs.push({ mesh, age: 1, life: 0, size: 1 });
      }
    const p = puffs[nextPuff++ % puffs.length];
    p.mesh.position.set(at.x, at.y, at.z);
    p.mesh.material.color.setHex(colour);
    p.mesh.visible = true;
    Object.assign(p, { age: 0, life, size });
  };

  /** One sent off: yours, and the others are told; or (`theirs`) someone else's. `hand`: from the hand, not off an aircraft. */
  const off = (is: Model, from: THREE.Vector3, dir: THREE.Vector3, speed: number, now: number, how: Pick<Round, "burst" | "hand" | "quarry" | "theirs"> & { life: number }) => {
    const mesh = model(is), { life, ...rest } = how, rocket = is === "rocket" || is === "missile";
    mesh.visible = true;
    mesh.scale.setScalar(!how.hand ? 1 : rocket ? 0.55 : is === "mine" ? 1.7 : 1); // (a mine drawn bigger than it is, to be seen)
    const r: Round = { mesh, at: from.clone(), dir: dir.clone().normalize(), speed, until: now + life, is, puffAt: now, born: now, id: ++sent, ...rest };
    rounds.push(r);
    // (the smoke and the flash of it)
    if (is === "shell") {
      puff(from, 1.5, 0.12, 0xffd27a);
      for (let k = 1; k < 4; k++) puff(from.clone().addScaledVector(r.dir, k * 0.9), 1.2 + k * 0.5, 0.7 + k * 0.2, 0xa9a59b);
    } else if (is === "flame") jet.sent({ id: r.id, by: how.theirs?.slice(0, how.theirs.lastIndexOf("/")) ?? "", from, dir: r.dir, speed, now });
    else if (is === "bullet") puff(from, 0.3, 0.05, 0xffd27a);
    else if (rocket || is === "shell40" || is === "nuke") puff(from, how.hand ? 0.9 : 1.4, how.hand ? 0.35 : 0.4, 0xd8d2c4);
    // (a rocket off an aircraft is told from one off the shoulder by `hand`)
    if (!how.theirs) o.did?.({ is: "round", round: is, id: r.id, from: placed(from), way: pointed(r.dir), speed: Math.round(speed), ...(how.hand ? { hand: true } : {}) });
  };

  /** How far along the next `len` metres a round comes within `r` of `p`; undefined if it doesn't. */
  const near = (at: THREE.Vector3, dir: THREE.Vector3, len: number, p: V3, up: number, r: number): number | undefined => {
    const dx = p.x - at.x, dy = p.y + up - at.y, dz = p.z - at.z;
    const t = Math.max(0, Math.min(len, dx * dir.x + dy * dir.y + dz * dir.z));
    return Math.hypot(dx - dir.x * t, dy - dir.y * t, dz - dir.z * t) <= r ? t : undefined;
  };

  // a minigun's bullets: people hit fall to them; a vehicle takes so many of them, close together, and then goes up
  let licked = 0;
  /** Where a flame ends: on someone, on a vehicle (enough of them and it goes up), or on what's there, which burns. */
  const lick = (at: THREE.Vector3, r: Round, met: "vehicle" | "person" | undefined, now: number) => {
    if (met === "vehicle") return riddle(at, r, met, now);
    if (met || licked++ % 5 === 0) o.combat.scorch({ x: at.x, y: at.y, z: at.z }, now);
    if (!met && licked % 5 === 1) show(at, r.is), tell(at, r);
  };
  const worn: { x: number; y: number; z: number; n: number; at: number }[] = [];
  let strays = 0;
  const riddle = (at: THREE.Vector3, r: Round, met: "vehicle" | "person" | undefined, now: number) => {
    puff(at, 0.35, 0.16, met === "vehicle" ? 0xffd27a : 0xb9b1a2);
    if (r.theirs) return;
    if (met !== "vehicle") {
      // (into the ground or a wall, one in a few is heard as shooting: they all are, there are so many)
      if (met || strays++ % 5 === 0) o.combat.blast({ x: at.x, y: at.y, z: at.z }, MINIGUN.radius, MINIGUN.harm, now);
      return;
    }
    for (let i = worn.length - 1; i >= 0; i--) if (now - worn[i].at > MINIGUN.keep) worn.splice(i, 1);
    let w = worn.find((v) => Math.hypot(v.x - at.x, v.y - at.y, v.z - at.z) < 5);
    if (!w) worn.push((w = { x: at.x, y: at.y, z: at.z, n: 0, at: now }));
    Object.assign(w, { x: at.x, y: at.y, z: at.z, n: w.n + 1, at: now });
    if (w.n % 4 === 1) heard("bump", at);
    if (w.n < MINIGUN.worth) return;
    worn.splice(worn.indexOf(w), 1);
    const blow = { ...r, is: "rocket" as const, burst: { radius: 4, harm: 90 } };
    // (in the flames, another player's takes the harm of them, and there's no explosion till it goes up)
    if (r.is === "flame" && !ends(at, blow.burst.radius)) return tell(at, { ...blow, is: "flame" });
    burst(at, blow, now);
  };

  /** What's seen and heard of one going off, yours or another player's. */
  const show = (at: V3, is: Model) => {
    if (is === "flame" && soaked(at.y - 0.4, o.water?.(at.x, at.z))) return;
    if (is === "flame") return o.burn?.({ x: at.x, y: Math.max(at.y - 0.4, o.ground(at.x, at.z, at.y)), z: at.z }, 5);
    if (is !== "petrol") return o.explode(at.x, at.y, at.z);
    // (a bottle broken: fire where it lands, and round about)
    const { radius, burns } = HAND_ROUNDS.petrol;
    o.sound("smash", at);
    for (let k = 0; k < 5; k++) {
      const a = k * 1.26 + at.x, d = k ? radius * 0.4 : 0, x = at.x + Math.sin(a) * d, z = at.z + Math.cos(a) * d;
      o.burn?.({ x, y: o.ground(x, z, at.y), z }, burns!);
      puff({ x, y: at.y + 0.5, z }, 1.6, 0.5, 0xff9a2e);
    }
  };
  const tell = (at: V3, r: Round) => o.did?.({ is: "burst", round: r.is, id: r.id, at: placed(at), ...(r.burst.radius < 2 || r.is === "nuke" ? {} : { radius: r.burst.radius, harm: r.burst.harm }) });
  const burst = (at: THREE.Vector3, r: Round, now: number) => {
    tell(at, r);
    if (r.is === "nuke") return o.nuke?.({ x: at.x, y: at.y, z: at.z });
    show(at, r.is);
    harmed(at, r.burst.radius, r.burst.harm, now);
  };
  const reached = (at: V3, radius: number) => ({
    car: (c: V3) => Math.hypot(c.x - at.x, c.y + 1 - at.y, c.z - at.z) < radius * 0.75,
    parked: (p: Target) => Math.hypot(p.x - at.x, p.y - at.y, p.z - at.z) < p.r + radius * 0.3,
  });
  /** Whether something going off there would be the end of any vehicle (another player's is for their game to say). */
  const ends = (at: V3, radius: number): boolean => {
    const { car, parked } = reached(at, radius);
    return o.cars().some(car) || o.parked().some((p) => !p.theirs && parked(p));
  };
  /** What it does to whoever and whatever's about. `cause`: it's another player's (no crime of yours). */
  const harmed = (at: V3, radius: number, harm: number, now: number, cause?: string, by?: string) => {
    const near = reached(at, radius);
    o.combat.blast({ x: at.x, y: at.y, z: at.z }, radius, harm, now, cause, by);
    const cars = [...o.cars()];
    for (let i = cars.length - 1; i >= 0; i--) if (near.car(cars[i])) o.wreckCar(i, at);
    for (const p of o.parked()) if (near.parked(p)) p.wreck(at);
  };

  /** What a homing missile goes after: the aircraft after you, and whatever's about that's driven or flown. */
  const quarries = (): (V3 & { sky?: boolean })[] => [
    ...o.combat.hostiles().map(({ x, y, z }) => ({ x, y: y + 1, z, sky: true })),
    ...o.parked().map(({ x, y, z }) => ({ x, y, z, sky: y - o.ground(x, z) > 12 })),
    ...o.cars().map(({ x, y, z }) => ({ x, y: y + 0.9, z })),
  ];
  let mark: V3 | undefined, still = 0;
  /** With a homing launcher in your hands: what it would go after, the nearest your aim that's in plain sight. */
  const seek = (camera: THREE.Camera) => {
    camera.getWorldPosition(eye);
    camera.getWorldDirection(dir);
    const near = quarries().flatMap((q) => {
      local.set(q.x - eye.x, q.y - eye.y, q.z - eye.z);
      const far = local.length(), most = q.sky ? HAND_LOCK.sky : HAND_LOCK.road, off = local.angleTo(dir) / most;
      return far > HAND_LOCK.near && far < HAND_LOCK.far && off < 1 ? [{ q, far, off: q.sky ? off * 0.5 : off }] : [];
    });
    mark = near.sort((a, b) => a.off - b.off).slice(0, 3).find(({ q, far }) => (solidAhead(eye, local.set(q.x - eye.x, q.y - eye.y, q.z - eye.z).normalize(), far - 3, o.solids(), o.ground, o.inside) ?? Infinity) >= far - 3)?.q;
  };
  const turn = new THREE.Vector3(), dir = new THREE.Vector3(), eye = new THREE.Vector3(), local = new THREE.Vector3();
  const stepRounds = (dt: number, now: number) => {
    // (who and what's about: listed once for them all, and only what's near the way one goes this frame looked at; nobody
    // in the street while they're all high over it)
    if (rounds.length && rounds.every((r) => r.lain) && still++ % 6) return stepPuffs(dt); // (only mines, lying there: looked at now and then)
    const low = rounds.some((r) => r.at.y - o.ground(r.at.x, r.at.z, r.at.y) < LOW);
    const about = rounds.length ? { people: low ? o.combat.standing() : [], cars: low ? [...o.cars()] : [], parked: o.parked(), hostiles: o.combat.hostiles() } : undefined;
    for (let i = rounds.length - 1; i >= 0; i--) {
      const r = rounds[i];
      if (r.quarry && r.hand) {
        // (a missile's: a car's somewhere new each frame, so whatever's nearest where it was)
        const was = r.quarry;
        let by = KEEPS_TO;
        r.quarry = undefined;
        for (const q of quarries()) {
          const d = Math.hypot(q.x - was.x, q.y - was.y, q.z - was.z);
          if (d < by) (by = d), (r.quarry = q);
        }
      }
      if (r.quarry) {
        // after it, no quicker round than a rocket turns
        turn.set(r.quarry.x - r.at.x, r.quarry.y - r.at.y, r.quarry.z - r.at.z).normalize();
        const off = r.dir.angleTo(turn);
        if (off > 1.4) r.quarry = undefined; // (past it)
        else if (off > 1e-4) r.dir.lerp(turn, Math.min(1, ((r.hand?.steer ?? ROCKETS.steer) * dt) / off)).normalize();
        if (o.did && now - (r.toldAt ?? r.born!) > TURNS) (r.toldAt = now), o.did({ is: "turn", id: r.id, at: placed(r.at), way: pointed(r.dir) });
      }
      if (r.hand?.fall && r.speed) {
        // (falling: the way it goes and how fast, from the two together)
        r.dir.multiplyScalar(r.speed);
        r.dir.y -= r.hand.fall * dt;
        r.speed = r.dir.length();
        r.dir.divideScalar(r.speed || 1);
      }
      const len = r.speed * dt;
      let hit = !r.speed ? Infinity : solidAhead(r.at, r.dir, len, o.solids(), o.ground, o.inside) ?? Infinity;
      let met: "vehicle" | "person" | undefined;
      const meet = (p: V3, up: number, within: number, is: "vehicle" | "person" = "vehicle") => {
        if (!r.speed || Math.abs(p.x - r.at.x) >= len + within || // (lying still: it meets nothing)
          Math.abs(p.z - r.at.z) >= len + within) return;
        const t = near(r.at, r.dir, len, p, up, within);
        if (t !== undefined && t < hit) (hit = t), (met = is);
      };
      if (!r.theirs) {
        for (const p of about!.people) meet(p, 1, 0.9, "person");
        for (const p of about!.cars) meet(p, 0.9, 1.9);
        for (const p of about!.parked) meet(p, 0, p.r);
      }
      if (!r.theirs && !r.hand?.fall && r.is !== "flame") for (const p of about!.hostiles) meet(p, r.is === "bullet" ? 1 : 0, r.is === "bullet" ? 2.6 : FUSE);
      r.at.addScaledVector(r.dir, Math.min(len, hit));
      if (r.is === "flame" && hit <= len) jet.met(r.id, (now - r.born! - dt) * r.speed + hit);
      if (r.theirs && !r.speed) r.lain ??= { at: now, by: 0 };
      else if (r.hand?.trips && !r.speed) {
        // lying there: live once whoever laid it's had time to get clear, and set off by anyone or anything that comes near
        const { person, vehicle } = r.hand.trips, within = (p: V3, d: number) => Math.abs(p.y - r.at.y) < 3 && Math.hypot(p.x - r.at.x, p.z - r.at.z) < d;
        let by = 0;
        for (const p of about!.people) if (within(p, person)) by++;
        for (const p of [...about!.cars, ...about!.parked]) if (within(p, vehicle)) by++;
        r.lain ??= { at: now, by };
        if (now - r.lain.at > ARMED && by > r.lain.by) r.until = now;
        else r.lain.by = Math.min(by, r.lain.by);
      }
      if (hit <= len && r.hand?.bounce && now < r.until) {
        // off the ground, or back off a wall (or whatever else it met): slower each time, till it lies still
        const down = r.at.y - o.ground(r.at.x, r.at.z, r.at.y) < 0.25, keep = r.hand.bounce;
        r.at.addScaledVector(r.dir, -0.05);
        r.dir.multiplyScalar(r.speed);
        if (down) r.dir.set(r.dir.x * 0.6, Math.abs(r.dir.y) * keep, r.dir.z * 0.6);
        else r.dir.set(-r.dir.x * keep, r.dir.y * 0.7, -r.dir.z * keep);
        r.speed = r.dir.length();
        if (r.speed < 0.9 && down) {
          r.speed = 0;
          r.dir.set(0, 0, -1);
          r.at.y = o.ground(r.at.x, r.at.z, r.at.y) + 0.04;
        } else r.dir.divideScalar(r.speed || 1);
      } else if (hit <= len || now >= r.until) {
        // (another's goes off when their game says it has)
        if (r.theirs) r.is === "bullet" && hit <= len && riddle(r.at, r, met, now);
        else if (r.is === "flame") hit <= len && lick(r.at, r, met, now);
        else if (r.is !== "bullet") burst(r.at, r, now);
        else if (hit <= len) riddle(r.at, r, met, now);
        r.mesh.visible = false;
        (spare[r.is] ??= []).push(r.mesh);
        rounds.splice(i, 1);
        continue;
      }
      r.mesh.position.copy(r.at);
      // (what's thrown turns over as it goes)
      const over = r.is === "grenade" || r.is === "petrol";
      if (r.is === "mine") r.mesh.rotation.set(0, r.born! * 7, 0);
      else r.mesh.rotation.set(over ? (r.speed ? (r.until - now) * 9 : Math.PI / 2) : Math.asin(r.dir.y), Math.atan2(-r.dir.x, -r.dir.z), 0, "YXZ");
      if (r.is === "petrol" && now >= r.puffAt) {
        r.puffAt = now + 0.05;
        puff(r.at, 0.35, 0.3, 0xff8a2a);
      }
      if ((r.is === "rocket" || r.is === "missile" || r.is === "nuke") && now >= r.puffAt) {
        r.puffAt = now + 0.035;
        puff({ x: r.at.x - r.dir.x * 2, y: r.at.y - r.dir.y * 2, z: r.at.z - r.dir.z * 2 }, 1.1, 0.9, 0xb9b9b4);
      }
    }
    stepPuffs(dt);
  };
  const stepPuffs = (dt: number) => {
    for (const p of puffs) {
      if (!p.mesh.visible) continue;
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) p.mesh.visible = false;
      p.mesh.scale.setScalar(p.size * (0.6 + 1.6 * k));
      p.mesh.position.y += dt * 0.8;
      p.mesh.material.opacity = 0.6 * (1 - k);
    }
  };

  const pull = (m: Mount, every: number, now: number) => {
    if (!m.fire || now < ready) return false;
    wait = m.rapid ? Math.min(every, RAPID) : every;
    ready = now + wait;
    return true;
  };
  const load = (now: number) => (now >= ready ? 1 : 1 - (ready - now) / wait);

  let looks = 0, seen = AIM_FAR;
  /** How far off what you're aiming at is: looked up every third frame (it's a long way to look). */
  const range = (from: THREE.Vector3, along: THREE.Vector3) => (looks++ % 3 ? seen : (seen = solidAhead(from, along, AIM_FAR, o.solids(), o.ground, o.inside) ?? AIM_FAR));

  /** The tank's gun, laid on what's in the middle of the screen; its mark is where it points now. */
  const stepTank = (mesh: THREE.Object3D, m: Mount, dt: number, now: number) => {
    const turret = mesh.getObjectByName("turretMount"), gun = mesh.getObjectByName("gunMount");
    if (!turret?.parent || !gun) return;
    m.camera.getWorldPosition(eye);
    m.camera.getWorldDirection(dir);
    turret.parent.updateWorldMatrix(true, false);
    // (from past the tank itself: the camera's behind it)
    const skip = Math.max(0, turret.getWorldPosition(local).sub(eye).dot(dir)) + AIM_NEAR;
    eye.addScaledVector(dir, skip);
    const target = eye.clone().addScaledVector(dir, range(eye, dir));
    turret.parent.worldToLocal(local.copy(target)).sub(turret.position);
    const to = Math.atan2(-local.x, -local.z) - turret.rotation.y, short = Math.atan2(Math.sin(to), Math.cos(to));
    turret.rotation.y += Math.max(-CANNON.turn * dt, Math.min(CANNON.turn * dt, short));
    const rise = Math.atan2(local.y - gun.position.y, Math.hypot(local.x, local.z) + gun.position.z) - gun.rotation.x;
    gun.rotation.x = Math.max(CANNON.down, Math.min(CANNON.up, gun.rotation.x + Math.max(-CANNON.lift * dt, Math.min(CANNON.lift * dt, rise))));
    gun.updateWorldMatrix(true, false);
    const muzzle = gun.localToWorld(new THREE.Vector3(0, 0, -(gun.userData.barrel as number)));
    const along = gun.getWorldDirection(new THREE.Vector3()).negate();
    if (pull(m, CANNON.wait, now)) {
      off("shell", muzzle, along, CANNON.speed, now, { burst: CANNON, life: CANNON.life });
      heard("boom", muzzle);
      kick = KICK;
      kicked = gun.getObjectByName("gun");
    }
    sights = [{ shape: "cross" }, { shape: "gun", at: along.multiplyScalar(muzzle.distanceTo(target)).add(muzzle), load: load(now) }];
  };

  /** An aircraft's rockets: along its nose, or as far off it as you look; after an aircraft that's near your aim. */
  let shotAt = 0, shots = 0;
  const stepPlane = (a: Aircraft, m: Mount, dt: number, now: number) => {
    const { forward, up } = attitude(a), right = new THREE.Vector3().crossVectors(forward, up);
    if (m.aim) dir.copy(m.aim).normalize();
    else m.camera.getWorldDirection(dir);
    const bike = a.kind === "helibike"; // (its minigun's on a mount that swings)
    const wide = forward.angleTo(dir), most = bike ? OFF_BIKE : Math.abs(a.speed) < SLOW ? OFF_HOVER : OFF_NOSE;
    if (wide > most) dir.lerpVectors(forward, dir, most / wide).normalize();
    eye.set(a.x, a.y, a.z).addScaledVector(forward, AIRCRAFT[a.kind].length * 0.5);
    let quarry: V3 | undefined, best = LOCK;
    for (const h of o.combat.hostiles()) {
      local.set(h.x - eye.x, h.y - eye.y, h.z - eye.z);
      const far = local.length(), by = local.angleTo(dir);
      if (far < LOCK_FAR && by < best) (best = by), (quarry = h);
    }
    const target = eye.clone().addScaledVector(dir, range(eye, dir));
    if (bike && m.fire) {
      a.spin = Math.min(1, (a.spin ?? 0) + SPOOL * dt); // (its barrels up to speed first)
      if (a.spin > 0.6 && now >= shotAt) {
        shotAt = now + MINIGUN.wait;
        const from = new THREE.Vector3(a.x, a.y, a.z).addScaledVector(forward, 1.5).addScaledVector(up, -0.18), way = target.clone().sub(from).normalize();
        way.x += (Math.random() - 0.5) * 2 * MINIGUN.spread;
        way.y += (Math.random() - 0.5) * 2 * MINIGUN.spread;
        way.z += (Math.random() - 0.5) * 2 * MINIGUN.spread;
        off("bullet", from, way, MINIGUN.speed + Math.abs(a.speed), now, { burst: MINIGUN, life: MINIGUN.life });
        if (shots++ % 2 === 0) heard("smg", from);
      }
    }
    if (pull(bike ? { ...m, fire: !!m.second } : m, ROCKETS.wait, now)) {
      side = -side;
      const from = new THREE.Vector3(a.x, a.y, a.z).addScaledVector(right, side * Math.min(2.6, AIRCRAFT[a.kind].span * 0.28)).addScaledVector(up, -0.5).addScaledVector(forward, 2);
      off("rocket", from, target.clone().sub(from), ROCKETS.speed + Math.abs(a.speed), now, { burst: ROCKETS, life: ROCKETS.life, quarry });
      heard("chute", from);
      heard("shotgun", from);
    }
    sights = [{ shape: "gun", at: target }, { shape: "dot", at: target }];
    if (quarry) sights.push({ shape: "lock", at: { x: quarry.x, y: quarry.y, z: quarry.z } });
  };

  return {
    /** Where each flamethrower going now is, yours and the others' (what's heard of them: audio/scene.ts). */
    flames: jet.nozzles,
    /** Something thrown, or launched from the shoulder: from the hand to what's in the middle of the view (`eye`, `along`);
     * what falls is thrown a little upwards. */
    send(is: HandRound, hand: V3, eyeAt: V3, along: V3, now: number) {
      const hr = HAND_ROUNDS[is], from = new THREE.Vector3(hand.x, hand.y, hand.z), way = new THREE.Vector3(along.x, along.y, along.z);
      eye.set(eyeAt.x, eyeAt.y, eyeAt.z);
      // (from level with you on: the camera's behind you)
      eye.addScaledVector(way, Math.max(0, local.copy(from).sub(eye).dot(way)) + 0.5);
      const far = solidAhead(eye, way, AIM_FAR, o.solids(), o.ground, o.inside) ?? AIM_FAR;
      const to = hr.fall ? way.clone() : eye.clone().addScaledVector(way, Math.max(4, far)).sub(from).normalize();
      to.y += hr.up ?? 0;
      if (is === "flame") to.normalize().add(local.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.09));
      const mines = is === "mine" ? rounds.filter((r) => r.is === "mine" && !r.theirs) : [];
      if (mines.length >= MINES) mines[0].until = now; // (one too many: the first goes off)
      off(is, from, to, hr.speed, now, { burst: hr, life: hr.life, hand: hr, quarry: is === "missile" ? mark : undefined });
    },
    /** What another player's (`by`) sent off, or had go off (`cause`: what's said of whoever it kills). */
    theirs(d: Deed & { is: "round" | "turn" | "burst" }, by: string, now: number, cause = "Blown up") {
      if (d.is === "round") {
        const hand = d.hand && d.round !== "shell" && d.round !== "bullet" ? HAND_ROUNDS[d.round] : undefined;
        return off(d.round, new THREE.Vector3(...d.from), new THREE.Vector3(...d.way), d.speed, now, { burst: MINIGUN, life: hand?.life ?? ROCKETS.life, hand, theirs: `${by}/${d.id}` });
      }
      const r = d.id === undefined ? undefined : rounds.find((k) => k.theirs === `${by}/${d.id}`);
      if (d.is === "turn") return void (r && (r.at.set(...d.at), r.dir.set(...d.way).normalize()));
      if (r) r.until = now;
      const at = { x: d.at[0], y: d.at[1], z: d.at[2] };
      show(at, d.round);
      if (d.radius && d.harm && d.round !== "flame") harmed(at, d.radius, d.harm, now, cause, by);
    },
    /** This frame: what you're in laid on where you look, and fired; and everything in the air. `now`: game seconds.
     * `homing`: the camera you aim along, with a homing launcher in your hands. */
    step(dt: number, now: number, m?: Mount, homing?: THREE.Camera) {
      clock = now;
      sights = [];
      mark = undefined;
      if (homing) seek(homing);
      if (m?.tank) stepTank(m.tank.mesh, m, dt, now);
      else if (m?.plane && armedAircraft(m.plane.kind) && !m.plane.wrecked) stepPlane(m.plane, m, dt, now);
      if (kicked) {
        kick = Math.max(0, kick - kick * KICK_BACK * dt - 0.02 * dt);
        kicked.position.z = kick;
      }
      stepRounds(dt, now);
      jet.step(now, o.muzzle);
    },
    /** What a homing launcher's locked on to, marked. */
    locked: (): Sight[] => (mark ? [{ shape: "lock", at: { x: mark.x, y: mark.y, z: mark.z } }] : []),
    /** Its crosshairs: where you look, where the gun points, and what a rocket would go after. */
    sights: () => sights,
    /** What it's called, for the bar (the tank's says while it's loading); none if what you're in has none. */
    named: (kind: "tank" | AircraftKind | undefined): string | undefined =>
      kind === "tank" ? (clock < ready ? `${CANNON.name} loading` : CANNON.name) : kind === "helibike" ? MINIGUN.name : kind && armedAircraft(kind) ? ROCKETS.name : undefined,
  };
}
