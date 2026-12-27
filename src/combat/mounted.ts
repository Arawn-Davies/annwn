import * as THREE from "three";
import type { SoundName } from "../audio/catalogue";
import { type Aircraft, attitude } from "../air/flight";
import { AIRCRAFT, type AircraftKind } from "../air/types";
import type { ObstacleIndex, Spans } from "../world/obstacles";
import type { Sight } from "../ui/sights";
import { solidAhead } from "./rays";
import { buildWeaponMesh } from "./weaponMesh";
import type { HandRound } from "./weapons";

/**
 * The guns of what you drive and fly: a tank's (its turret swung round to where you look, no faster than its motor turns
 * it, the gun lifted to suit) and a military aircraft's rockets. What they fire flies, and goes off where it lands: on
 * people, cars, parked aircraft and those sent after you. The web game's and the native games' alike.
 */
type V3 = { x: number; y: number; z: number };

export const CANNON = { name: "120 mm gun", speed: 420, wait: 2.2, radius: 9, harm: 220, life: 4, turn: 0.95, lift: 0.7, up: 0.42, down: -0.17 };
export const ROCKETS = { name: "Rockets", speed: 230, wait: 0.4, radius: 8, harm: 180, life: 7, steer: 1.6 };
/** The helibike's: `worth` of its bullets wreck a vehicle, if they come within `keep` seconds of each other. */
export const MINIGUN = { name: "Minigun, rockets", speed: 380, wait: 0.065, radius: 0.9, harm: 70, life: 2.4, spread: 0.007, worth: 14, keep: 1.5 };
/** What's thrown or launched from the hand: how fast it goes and falls (m/s²), how long till it goes off by itself, what
 * it does then, and how much of its speed it keeps off what it hits (none: it goes off there). */
export const HAND_ROUNDS: Record<HandRound, { speed: number; fall: number; life: number; radius: number; harm: number; bounce?: number; burns?: number; up?: number }> = {
  rocket: { speed: 120, fall: 0, life: 6, radius: 7, harm: 180 },
  shell40: { speed: 62, fall: 9.8, life: 8, radius: 5.5, harm: 150 },
  grenade: { speed: 17, fall: 9.8, life: 3, radius: 6.5, harm: 170, bounce: 0.32, up: 0.22 },
  petrol: { speed: 15, fall: 9.8, life: 6, radius: 3.6, harm: 110, burns: 14, up: 0.22 },
};
/** Radians off its nose an aircraft's rockets can be sent: more at a hover, where it's you who looks about, not it. */
const OFF_NOSE = 0.25, OFF_HOVER = 0.6, OFF_BIKE = 0.9, SLOW = 40;
const LOCK = 0.22, LOCK_FAR = 1500; // radians off your aim, and metres, within which a rocket goes after an aircraft
const FUSE = 6; // metres from an aircraft that sets one off
const AIM_FAR = 1200, AIM_NEAR = 6; // metres: as far as you aim, and as near (past the tank's own hull)
const LOW = 40; // metres over the ground: any higher, and a round's nowhere near the street
const RAPID = 0.25; // seconds between them with God Mode's rapid fire
const SPOOL = 5; // per second: a minigun's barrels getting up to speed
const KICK = 0.45, KICK_BACK = 4; // metres the gun's thrown back, and how fast it runs out again

/** The aircraft that carry rockets: the military ones. */
export const armedAircraft = (kind: AircraftKind): boolean => kind === "fighter" || kind === "jumpjet" || kind === "helicopter" || kind === "helibike";

type Model = "shell" | "rocket" | "bullet" | HandRound;
type Round = { mesh: THREE.Object3D; at: THREE.Vector3; dir: THREE.Vector3; speed: number; until: number; is: Model; burst: { radius: number; harm: number }; hand?: (typeof HAND_ROUNDS)[HandRound]; quarry?: V3; puffAt: number };
/** Something standing about that a shell wrecks: `r` metres round it. */
export type Target = V3 & { r: number; wreck: () => void };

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
  ground: (x: number, z: number) => number;
  solids: () => { index: ObstacleIndex; spans: Spans } | undefined;
  /** The traffic, and one of it wrecked (gone, its fire left burning). */
  cars: () => readonly V3[];
  wreckCar: (i: number) => void;
  /** Aircraft on the ground or passing over, and your own car if you're not in it. */
  parked: () => readonly Target[];
  combat: {
    blast: (at: V3, radius: number, harm: number, now: number) => void;
    hostiles: () => readonly V3[];
    standing: () => readonly V3[];
  };
  explode: (x: number, y: number, z: number) => void;
  /** Set the ground alight there, for `seconds`. */
  burn?: (at: V3, seconds: number) => void;
  sound: (name: SoundName, at: V3) => void;
}) {
  const rounds: Round[] = [];
  let ready = 0, wait = 1, clock = 0, side = 1, kick = 0;
  let kicked: THREE.Object3D | undefined;
  let sights: Sight[] = [];

  // what's seen of them: a shell's glow, a rocket and its flame, and the smoke behind; kept, and used again
  const spare: Partial<Record<Model, THREE.Object3D[]>> = {};
  const glow = new THREE.MeshBasicMaterial({ color: 0xffb347 }), flame = new THREE.MeshBasicMaterial({ color: 0xff8a2a });
  const casing = new THREE.MeshStandardMaterial({ color: 0xc9ccc6, roughness: 0.6 });
  const shapes = {
    shell: new THREE.CylinderGeometry(0.08, 0.08, 2.4, 6).rotateX(Math.PI / 2),
    rocket: new THREE.CylinderGeometry(0.07, 0.07, 1.5, 8).rotateX(Math.PI / 2),
    flame: new THREE.ConeGeometry(0.13, 1.1, 8).rotateX(Math.PI / 2).translate(0, 0, 1.3),
    puff: new THREE.SphereGeometry(0.5, 8, 6),
    small: new THREE.CylinderGeometry(0.035, 0.035, 0.5, 8).rotateX(Math.PI / 2),
    jet: new THREE.ConeGeometry(0.06, 0.6, 8).rotateX(Math.PI / 2).translate(0, 0, 0.5),
    tracer: new THREE.CylinderGeometry(0.022, 0.012, 2.6, 5).rotateX(Math.PI / 2),
  };
  const model = (is: Model): THREE.Object3D => {
    const kept = spare[is]?.pop();
    if (kept) return kept;
    const g = is === "grenade" ? buildWeaponMesh("grenade")! : is === "petrol" ? buildWeaponMesh("petrol_bomb")! : new THREE.Group();
    g.name = is === "shell" || is === "shell40" ? "shell" : is === "rocket" || is === "bullet" ? is : `thrown:${is}`;
    if (is === "rocket") g.add(new THREE.Mesh(shapes.rocket, casing), new THREE.Mesh(shapes.flame, flame));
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
        const mesh = new THREE.Mesh(shapes.puff, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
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

  const launch = (from: THREE.Vector3, dir: THREE.Vector3, speed: number, now: number, quarry?: V3) => {
    const rocket = !!quarry || speed !== CANNON.speed, mesh = model(rocket ? "rocket" : "shell");
    mesh.visible = true;
    mesh.scale.setScalar(1);
    rounds.push({ mesh, at: from.clone(), dir: dir.clone().normalize(), speed, until: now + (rocket ? ROCKETS.life : CANNON.life), is: rocket ? "rocket" : "shell", burst: rocket ? ROCKETS : CANNON, quarry, puffAt: now });
  };

  /** How far along the next `len` metres a round comes within `r` of `p`; undefined if it doesn't. */
  const near = (at: THREE.Vector3, dir: THREE.Vector3, len: number, p: V3, up: number, r: number): number | undefined => {
    const dx = p.x - at.x, dy = p.y + up - at.y, dz = p.z - at.z;
    const t = Math.max(0, Math.min(len, dx * dir.x + dy * dir.y + dz * dir.z));
    return Math.hypot(dx - dir.x * t, dy - dir.y * t, dz - dir.z * t) <= r ? t : undefined;
  };

  // a minigun's bullets: people hit fall to them; a vehicle takes so many of them, close together, and then goes up
  const worn: { x: number; y: number; z: number; n: number; at: number }[] = [];
  let strays = 0;
  const riddle = (at: THREE.Vector3, r: Round, met: "vehicle" | "person" | undefined, now: number) => {
    puff(at, 0.35, 0.16, met === "vehicle" ? 0xffd27a : 0xb9b1a2);
    if (met !== "vehicle") {
      // (into the ground or a wall, one in a few is heard as shooting: they all are, there are so many)
      if (met || strays++ % 5 === 0) o.combat.blast({ x: at.x, y: at.y, z: at.z }, MINIGUN.radius, MINIGUN.harm, now);
      return;
    }
    for (let i = worn.length - 1; i >= 0; i--) if (now - worn[i].at > MINIGUN.keep) worn.splice(i, 1);
    let w = worn.find((v) => Math.hypot(v.x - at.x, v.y - at.y, v.z - at.z) < 5);
    if (!w) worn.push((w = { x: at.x, y: at.y, z: at.z, n: 0, at: now }));
    Object.assign(w, { x: at.x, y: at.y, z: at.z, n: w.n + 1, at: now });
    if (w.n % 4 === 1) o.sound("bump", at);
    if (w.n < MINIGUN.worth) return;
    worn.splice(worn.indexOf(w), 1);
    burst(at, { ...r, is: "rocket", burst: { radius: 4, harm: 90 } }, now);
  };

  const burst = (at: THREE.Vector3, r: Round, now: number) => {
    const { radius, harm } = r.burst;
    if (r.hand?.burns) {
      // (a bottle broken: fire where it lands, and round about)
      o.sound("smash", at);
      for (let k = 0; k < 5; k++) {
        const a = k * 1.26 + at.x, d = k ? radius * 0.4 : 0, x = at.x + Math.sin(a) * d, z = at.z + Math.cos(a) * d;
        o.burn?.({ x, y: o.ground(x, z), z }, r.hand.burns);
        puff({ x, y: at.y + 0.5, z }, 1.6, 0.5, 0xff9a2e);
      }
    } else o.explode(at.x, at.y, at.z);
    o.combat.blast({ x: at.x, y: at.y, z: at.z }, radius, harm, now);
    const cars = [...o.cars()];
    for (let i = cars.length - 1; i >= 0; i--) if (Math.hypot(cars[i].x - at.x, cars[i].y + 1 - at.y, cars[i].z - at.z) < radius * 0.6) o.wreckCar(i);
    for (const p of o.parked()) if (Math.hypot(p.x - at.x, p.y - at.y, p.z - at.z) < p.r + radius * 0.3) p.wreck();
  };

  const turn = new THREE.Vector3(), dir = new THREE.Vector3(), eye = new THREE.Vector3(), local = new THREE.Vector3();
  const stepRounds = (dt: number, now: number) => {
    // (who and what's about: listed once for them all, and only what's near the way one goes this frame looked at; nobody
    // in the street while they're all high over it)
    const low = rounds.some((r) => r.at.y - o.ground(r.at.x, r.at.z) < LOW);
    const about = rounds.length ? { people: low ? o.combat.standing() : [], cars: low ? [...o.cars()] : [], parked: o.parked(), hostiles: o.combat.hostiles() } : undefined;
    for (let i = rounds.length - 1; i >= 0; i--) {
      const r = rounds[i];
      if (r.quarry) {
        // after it, no quicker round than a rocket turns
        turn.set(r.quarry.x - r.at.x, r.quarry.y - r.at.y, r.quarry.z - r.at.z).normalize();
        const off = r.dir.angleTo(turn);
        if (off > 1.4) r.quarry = undefined; // (past it)
        else if (off > 1e-4) r.dir.lerp(turn, Math.min(1, (ROCKETS.steer * dt) / off)).normalize();
      }
      if (r.hand?.fall && r.speed) {
        // (falling: the way it goes and how fast, from the two together)
        r.dir.multiplyScalar(r.speed);
        r.dir.y -= r.hand.fall * dt;
        r.speed = r.dir.length();
        r.dir.divideScalar(r.speed || 1);
      }
      const len = r.speed * dt;
      let hit = !r.speed ? Infinity : solidAhead(r.at, r.dir, len, o.solids(), o.ground) ?? Infinity;
      let met: "vehicle" | "person" | undefined;
      const meet = (p: V3, up: number, within: number, is: "vehicle" | "person" = "vehicle") => {
        if (Math.abs(p.x - r.at.x) >= len + within || Math.abs(p.z - r.at.z) >= len + within) return;
        const t = near(r.at, r.dir, len, p, up, within);
        if (t !== undefined && t < hit) (hit = t), (met = is);
      };
      for (const p of about!.people) meet(p, 1, 0.9, "person");
      for (const p of about!.cars) meet(p, 0.9, 1.9);
      for (const p of about!.parked) meet(p, 0, p.r);
      if (!r.hand?.fall) for (const p of about!.hostiles) meet(p, r.is === "bullet" ? 1 : 0, r.is === "bullet" ? 2.6 : FUSE);
      r.at.addScaledVector(r.dir, Math.min(len, hit));
      if (hit <= len && r.hand?.bounce && now < r.until) {
        // off the ground, or back off a wall (or whatever else it met): slower each time, till it lies still
        const down = r.at.y - o.ground(r.at.x, r.at.z) < 0.25, keep = r.hand.bounce;
        r.at.addScaledVector(r.dir, -0.05);
        r.dir.multiplyScalar(r.speed);
        if (down) r.dir.set(r.dir.x * 0.6, Math.abs(r.dir.y) * keep, r.dir.z * 0.6);
        else r.dir.set(-r.dir.x * keep, r.dir.y * 0.7, -r.dir.z * keep);
        r.speed = r.dir.length();
        if (r.speed < 0.9 && down) {
          r.speed = 0;
          r.dir.set(0, 0, -1);
          r.at.y = o.ground(r.at.x, r.at.z) + 0.04;
        } else r.dir.divideScalar(r.speed || 1);
      } else if (hit <= len || now >= r.until) {
        if (r.is !== "bullet") burst(r.at, r, now);
        else if (hit <= len) riddle(r.at, r, met, now);
        r.mesh.visible = false;
        (spare[r.is] ??= []).push(r.mesh);
        rounds.splice(i, 1);
        continue;
      }
      r.mesh.position.copy(r.at);
      // (what's thrown turns over as it goes)
      const over = r.is === "grenade" || r.is === "petrol";
      r.mesh.rotation.set(over ? (r.speed ? (r.until - now) * 9 : Math.PI / 2) : Math.asin(r.dir.y), Math.atan2(-r.dir.x, -r.dir.z), 0, "YXZ");
      if (r.is === "petrol" && now >= r.puffAt) {
        r.puffAt = now + 0.05;
        puff(r.at, 0.35, 0.3, 0xff8a2a);
      }
      if (r.is === "rocket" && now >= r.puffAt) {
        r.puffAt = now + 0.035;
        puff({ x: r.at.x - r.dir.x * 2, y: r.at.y - r.dir.y * 2, z: r.at.z - r.dir.z * 2 }, 1.1, 0.9, 0xb9b9b4);
      }
    }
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
  const range = (from: THREE.Vector3, along: THREE.Vector3) => (looks++ % 3 ? seen : (seen = solidAhead(from, along, AIM_FAR, o.solids(), o.ground) ?? AIM_FAR));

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
    const to = Math.atan2(-local.x, -local.z) - turret.rotation.y, off = Math.atan2(Math.sin(to), Math.cos(to));
    turret.rotation.y += Math.max(-CANNON.turn * dt, Math.min(CANNON.turn * dt, off));
    const rise = Math.atan2(local.y - gun.position.y, Math.hypot(local.x, local.z) + gun.position.z) - gun.rotation.x;
    gun.rotation.x = Math.max(CANNON.down, Math.min(CANNON.up, gun.rotation.x + Math.max(-CANNON.lift * dt, Math.min(CANNON.lift * dt, rise))));
    gun.updateWorldMatrix(true, false);
    const muzzle = gun.localToWorld(new THREE.Vector3(0, 0, -(gun.userData.barrel as number)));
    const along = gun.getWorldDirection(new THREE.Vector3()).negate();
    if (pull(m, CANNON.wait, now)) {
      launch(muzzle, along, CANNON.speed, now);
      o.sound("boom", muzzle);
      puff(muzzle, 1.5, 0.12, 0xffd27a);
      for (let k = 1; k < 4; k++) puff(muzzle.clone().addScaledVector(along, k * 0.9), 1.2 + k * 0.5, 0.7 + k * 0.2, 0xa9a59b);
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
    const off = forward.angleTo(dir), most = bike ? OFF_BIKE : Math.abs(a.speed) < SLOW ? OFF_HOVER : OFF_NOSE;
    if (off > most) dir.lerpVectors(forward, dir, most / off).normalize();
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
        const mesh = model("bullet");
        mesh.visible = true;
        mesh.scale.setScalar(1);
        rounds.push({ mesh, at: from, dir: way.normalize(), speed: MINIGUN.speed + Math.abs(a.speed), until: now + MINIGUN.life, is: "bullet", burst: MINIGUN, puffAt: now });
        if (shots++ % 2 === 0) o.sound("smg", from);
        puff(from, 0.3, 0.05, 0xffd27a);
      }
    }
    if (pull(bike ? { ...m, fire: !!m.second } : m, ROCKETS.wait, now)) {
      side = -side;
      const from = new THREE.Vector3(a.x, a.y, a.z).addScaledVector(right, side * Math.min(2.6, AIRCRAFT[a.kind].span * 0.28)).addScaledVector(up, -0.5).addScaledVector(forward, 2);
      launch(from, target.clone().sub(from), ROCKETS.speed + Math.abs(a.speed), now, quarry);
      o.sound("chute", from);
      o.sound("shotgun", from);
      puff(from, 1.4, 0.4, 0xd8d2c4);
    }
    sights = [{ shape: "gun", at: target }, { shape: "dot", at: target }];
    if (quarry) sights.push({ shape: "lock", at: { x: quarry.x, y: quarry.y, z: quarry.z } });
  };

  return {
    /** Something thrown, or launched from the shoulder: from the hand to what's in the middle of the view (`eye`, `along`);
     * what falls is thrown a little upwards. */
    send(is: HandRound, hand: V3, eyeAt: V3, along: V3, now: number) {
      const hr = HAND_ROUNDS[is], from = new THREE.Vector3(hand.x, hand.y, hand.z), way = new THREE.Vector3(along.x, along.y, along.z);
      eye.set(eyeAt.x, eyeAt.y, eyeAt.z);
      // (from level with you on: the camera's behind you)
      eye.addScaledVector(way, Math.max(0, local.copy(from).sub(eye).dot(way)) + 0.5);
      const far = solidAhead(eye, way, AIM_FAR, o.solids(), o.ground) ?? AIM_FAR;
      const to = hr.fall ? way.clone() : eye.clone().addScaledVector(way, Math.max(4, far)).sub(from).normalize();
      to.y += hr.up ?? 0;
      const mesh = model(is);
      mesh.visible = true;
      mesh.scale.setScalar(is === "rocket" ? 0.55 : 1);
      rounds.push({ mesh, at: from, dir: to.normalize(), speed: hr.speed, until: now + hr.life, is, burst: hr, hand: hr, puffAt: now });
      if (is === "rocket" || is === "shell40") puff(from, 0.9, 0.35, 0xd8d2c4);
    },
    /** This frame: what you're in laid on where you look, and fired; and everything in the air. `now`: game seconds. */
    step(dt: number, now: number, m?: Mount) {
      clock = now;
      sights = [];
      if (m?.tank) stepTank(m.tank.mesh, m, dt, now);
      else if (m?.plane && armedAircraft(m.plane.kind) && !m.plane.wrecked) stepPlane(m.plane, m, dt, now);
      if (kicked) {
        kick = Math.max(0, kick - kick * KICK_BACK * dt - 0.02 * dt);
        kicked.position.z = kick;
      }
      stepRounds(dt, now);
    },
    /** Its crosshairs: where you look, where the gun points, and what a rocket would go after. */
    sights: () => sights,
    /** What it's called, for the bar (the tank's says while it's loading); none if what you're in has none. */
    named: (kind: "tank" | AircraftKind | undefined): string | undefined =>
      kind === "tank" ? (clock < ready ? `${CANNON.name} loading` : CANNON.name) : kind === "helibike" ? MINIGUN.name : kind && armedAircraft(kind) ? ROCKETS.name : undefined,
  };
}
