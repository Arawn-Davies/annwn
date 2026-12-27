import * as THREE from "three";
import type { SoundName } from "../audio/catalogue";
import { type Aircraft, attitude } from "../air/flight";
import { AIRCRAFT, type AircraftKind } from "../air/types";
import type { ObstacleIndex, Spans } from "../world/obstacles";
import type { Sight } from "../ui/sights";
import { solidAhead } from "./rays";

/**
 * The guns of what you drive and fly: a tank's (its turret swung round to where you look, no faster than its motor turns
 * it, the gun lifted to suit) and a military aircraft's rockets. What they fire flies, and goes off where it lands: on
 * people, cars, parked aircraft and those sent after you. The web game's and the native games' alike.
 */
type V3 = { x: number; y: number; z: number };

export const CANNON = { name: "120 mm gun", speed: 420, wait: 2.2, radius: 9, harm: 220, life: 4, turn: 0.95, lift: 0.7, up: 0.42, down: -0.17 };
export const ROCKETS = { name: "Rockets", speed: 230, wait: 0.4, radius: 8, harm: 180, life: 7, steer: 1.6 };
/** Radians off its nose an aircraft's rockets can be sent: more at a hover, where it's you who looks about, not it. */
const OFF_NOSE = 0.25, OFF_HOVER = 0.6, SLOW = 40;
const LOCK = 0.22, LOCK_FAR = 1500; // radians off your aim, and metres, within which a rocket goes after an aircraft
const FUSE = 6; // metres from an aircraft that sets one off
const AIM_FAR = 1200, AIM_NEAR = 6; // metres: as far as you aim, and as near (past the tank's own hull)
const LOW = 40; // metres over the ground: any higher, and a round's nowhere near the street
const RAPID = 0.25; // seconds between them with God Mode's rapid fire
const KICK = 0.45, KICK_BACK = 4; // metres the gun's thrown back, and how fast it runs out again

/** The aircraft that carry rockets: the military ones. */
export const armedAircraft = (kind: AircraftKind): boolean => kind === "fighter" || kind === "jumpjet" || kind === "helicopter";

type Round = { mesh: THREE.Object3D; at: THREE.Vector3; dir: THREE.Vector3; speed: number; until: number; rocket: boolean; quarry?: V3; puffAt: number };
/** Something standing about that a shell wrecks: `r` metres round it. */
export type Target = V3 & { r: number; wreck: () => void };

export type Mount = {
  /** The camera you aim along (or `aim`, where its middle isn't: an aircraft's looks over it). */
  camera: THREE.Camera;
  aim?: THREE.Vector3;
  fire: boolean;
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
  sound: (name: SoundName, at: V3) => void;
}) {
  const rounds: Round[] = [];
  let ready = 0, wait = 1, clock = 0, side = 1, kick = 0;
  let kicked: THREE.Object3D | undefined;
  let sights: Sight[] = [];

  // what's seen of them: a shell's glow, a rocket and its flame, and the smoke behind; kept, and used again
  const spare = { shell: [] as THREE.Object3D[], rocket: [] as THREE.Object3D[] };
  const glow = new THREE.MeshBasicMaterial({ color: 0xffb347 }), flame = new THREE.MeshBasicMaterial({ color: 0xff8a2a });
  const casing = new THREE.MeshStandardMaterial({ color: 0xc9ccc6, roughness: 0.6 });
  const shapes = {
    shell: new THREE.CylinderGeometry(0.08, 0.08, 2.4, 6).rotateX(Math.PI / 2),
    rocket: new THREE.CylinderGeometry(0.07, 0.07, 1.5, 8).rotateX(Math.PI / 2),
    flame: new THREE.ConeGeometry(0.13, 1.1, 8).rotateX(Math.PI / 2).translate(0, 0, 1.3),
    puff: new THREE.SphereGeometry(0.5, 8, 6),
  };
  const model = (rocket: boolean): THREE.Object3D => {
    const kept = spare[rocket ? "rocket" : "shell"].pop();
    if (kept) return kept;
    const g = new THREE.Group();
    g.name = rocket ? "rocket" : "shell";
    if (rocket) g.add(new THREE.Mesh(shapes.rocket, casing), new THREE.Mesh(shapes.flame, flame));
    else g.add(new THREE.Mesh(shapes.shell, glow));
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
    const rocket = !!quarry || speed !== CANNON.speed, mesh = model(rocket);
    mesh.visible = true;
    rounds.push({ mesh, at: from.clone(), dir: dir.clone().normalize(), speed, until: now + (rocket ? ROCKETS.life : CANNON.life), rocket, quarry, puffAt: now });
  };

  /** How far along the next `len` metres a round comes within `r` of `p`; undefined if it doesn't. */
  const near = (at: THREE.Vector3, dir: THREE.Vector3, len: number, p: V3, up: number, r: number): number | undefined => {
    const dx = p.x - at.x, dy = p.y + up - at.y, dz = p.z - at.z;
    const t = Math.max(0, Math.min(len, dx * dir.x + dy * dir.y + dz * dir.z));
    return Math.hypot(dx - dir.x * t, dy - dir.y * t, dz - dir.z * t) <= r ? t : undefined;
  };

  const burst = (at: THREE.Vector3, r: Round, now: number) => {
    const { radius, harm } = r.rocket ? ROCKETS : CANNON;
    o.explode(at.x, at.y, at.z);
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
      const len = r.speed * dt;
      let hit = solidAhead(r.at, r.dir, len, o.solids(), o.ground) ?? Infinity;
      const meet = (p: V3, up: number, within: number) => {
        if (Math.abs(p.x - r.at.x) < len + within && Math.abs(p.z - r.at.z) < len + within) hit = Math.min(hit, near(r.at, r.dir, len, p, up, within) ?? Infinity);
      };
      for (const p of about!.people) meet(p, 1, 0.9);
      for (const p of about!.cars) meet(p, 0.9, 1.9);
      for (const p of about!.parked) meet(p, 0, p.r);
      for (const p of about!.hostiles) meet(p, 0, FUSE);
      r.at.addScaledVector(r.dir, Math.min(len, hit));
      if (hit <= len || now >= r.until) {
        burst(r.at, r, now);
        r.mesh.visible = false;
        spare[r.rocket ? "rocket" : "shell"].push(r.mesh);
        rounds.splice(i, 1);
        continue;
      }
      r.mesh.position.copy(r.at);
      r.mesh.rotation.set(Math.asin(r.dir.y), Math.atan2(-r.dir.x, -r.dir.z), 0, "YXZ");
      if (r.rocket && now >= r.puffAt) {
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
  const stepPlane = (a: Aircraft, m: Mount, now: number) => {
    const { forward, up } = attitude(a), right = new THREE.Vector3().crossVectors(forward, up);
    if (m.aim) dir.copy(m.aim).normalize();
    else m.camera.getWorldDirection(dir);
    const off = forward.angleTo(dir), most = Math.abs(a.speed) < SLOW ? OFF_HOVER : OFF_NOSE;
    if (off > most) dir.lerpVectors(forward, dir, most / off).normalize();
    eye.set(a.x, a.y, a.z).addScaledVector(forward, AIRCRAFT[a.kind].length * 0.5);
    let quarry: V3 | undefined, best = LOCK;
    for (const h of o.combat.hostiles()) {
      local.set(h.x - eye.x, h.y - eye.y, h.z - eye.z);
      const far = local.length(), by = local.angleTo(dir);
      if (far < LOCK_FAR && by < best) (best = by), (quarry = h);
    }
    const target = eye.clone().addScaledVector(dir, range(eye, dir));
    if (pull(m, ROCKETS.wait, now)) {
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
    /** This frame: what you're in laid on where you look, and fired; and everything in the air. `now`: game seconds. */
    step(dt: number, now: number, m?: Mount) {
      clock = now;
      sights = [];
      if (m?.tank) stepTank(m.tank.mesh, m, dt, now);
      else if (m?.plane && armedAircraft(m.plane.kind) && !m.plane.wrecked) stepPlane(m.plane, m, now);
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
      kind === "tank" ? (clock < ready ? `${CANNON.name} loading` : CANNON.name) : kind && armedAircraft(kind) ? ROCKETS.name : undefined,
  };
}
