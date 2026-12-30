import { type Alight, type Blaze, BURNS, burn, soaked } from "./ablaze";
import { createBulletFlight } from "./bulletFlight";
import { POSTED } from "../shared/sharedStreet";
import { type Deed, placed } from "./deeds";
import type { Levels } from "../world/underpass";
import type { By, createWounds } from "./wounds";
import * as THREE from "three";
import type { DriveGraph } from "../npc/traffic";
import { type Actor, type CombatEvent, FLEE_TIME, HOLD, alarm, damage, laidToRest, newPlayer, spawnPolice, stepBehaviour } from "../npc/behaviour";
import { haulOut, someDriver } from "../npc/hauledOut";
import { type WalkGraph, knockDown, pedestrianPose } from "../npc/pedestrians";
import { newRagdoll } from "../npc/ragdoll";
import { devastated, diedAt } from "../world/devastation";
import type { Car } from "../player/car";
import type { SoundName } from "../audio/catalogue";
import { type ObstacleIndex, type Spans, resolve } from "../world/obstacles";
import { type Body, clearOfBodies } from "../air/contact";
import { type Crew, FORCE, type Force, type Unit, createPursuit } from "./pursuit";
import { sizeOf } from "../player/carKinds";
import { SHOT_DOWN, response } from "./response";
import type { Aboard } from "../player/loose";
import { boreOf } from "./bulletHoles";
import type { Shootable } from "./hitShape";
import { type HitBox, clearAbove, firstHit, lineOfSight } from "./rays";
import { type Sight, sightFor } from "../ui/sights";
import { ARREST, CRIME, type Crime, SHOOT, STOPPED, clearWanted, crime, newHavoc, newWanted, stepHavoc, stepWanted, worse, wreak } from "./wanted";
import { type Arsenal, type HandRound, type Slot, type Weapon, WEAPONS, canFire, cycle, equip, fireRound, give, newArsenal, pull, reload, select, slotsOf, stepReload, strip } from "./weapons";

const WEAPON_NUMBER = (id: string) => WEAPONS.findIndex((w) => w.id === id) + 1;

/** Who's after you on foot at each star: ordinary police, armed police, soldiers. */
const TURN_OUT: [police: number, swat: number, army: number][] = [[0, 0, 0], [1, 0, 0], [2, 0, 0], [4, 0, 0], [4, 3, 0], [3, 3, 4]];
const SORTS: Crew[] = [undefined, "swat", "army"];
const WAIT = 10; // looks for more of a sort that come by road (POLICE_SEARCH apart) before they come on foot
const STOP_AT = 4; // m/s: any faster and an officer can't stop you
const TAKE = 1.5; // seconds an officer's hold on you takes, you standing still (or nearly), to arrest you
const IN_CAR = 1.6; // metres further off they can reach you through a car's window
const ASK_AGAIN = 12, MADE_OFF = 9; // seconds before you're stopped again; metres away that's making off
export const MAX_POLICE = 14; // ten responders plus four base personnel
/** Room for them, and other players' that are near you (shared/sharedStreet.ts). */
export const ROOM_FOR_POLICE = 48;
const ADS_SPREAD = 0.35; // a gun's spread, aimed down the sights
const POLICE_SIGHT = 60; // metres
const POLICE_SEARCH = 2; // seconds between looks for more police: each goes through the whole map's paths
const POLICE_REHOME = 350; // metres: an officer further off than this is no use to the chase
const WITNESS = 30; // metres within which a pedestrian sees a quiet crime
const HEARD = 60; // metres within which a gunshot is heard
const FIST_ALARM = 12;
const GUN_ALARM = 45;
const BLAST_ALARM = 90; // metres within which a shell or a rocket going off sets people running
const BLAST_HEARD = 300; // and within which someone will have reported it
const IN_REACH = 1.8; // metres from the side of a police car or an army vehicle to get into it
const ANGRY = 0.3; // how often someone thrown out of their car comes at you for it
const SHADOWS = 2000; // metres of you: whose places are kept for the shadows a bomb leaves (bodyShadows.ts)
const BESIDE = 2; // metres from the middle of a car to what it has just hit
const REGEN = 2; // health per second once you have been left alone
const REGEN_AFTER = 6; // seconds
const SKY_RANGE = 130; // metres: a loud gun's bullets carry at least this far to what's up in the sky
const CAR_DAMAGE = 3; // health per metre per second of impact speed
const BODY_RADIUS = 0.5;
/** What each weapon sounds like. */
const soundOf = (w: Weapon): SoundName => w.sound ?? (w.slot === "melee" || w.slot === "heavy" ? "swing" : w.loud ? w.slot : "airgun");

type Controls = {
  mode(): "fly" | "walk" | "drive" | "pilot";
  player(): { x: number; y: number; z: number };
  heading(): number;
  car(): Car | undefined;
  respawn(x: number, z: number): void;
};

export type CombatView = {
  health: number;
  wanted: number;
  /** There's been violence in what you're wanted for: the stars red, not blue. */
  violent: boolean;
  weapon: string;
  aiming: boolean;
  /** Your crosshair, by what's in your hand; none where you've nothing to aim (or a vehicle's own gun, with its own). */
  sight?: Sight;
};

/**
 * The fighting side of the game: weapons, the wanted level, police, and
 * pedestrians who run or fight back. Owns no rendering beyond shot tracers.
 */
/** Another player, on foot or sat out in the open: where their feet are, and how they're hit (shared/online.ts). */
export type Rival = { x: number; y: number; z: number; hit(harm: number, how: string): void };

export function createCombat(opts: {
  scene: THREE.Scene;
  camera: THREE.Camera;
  actors: Actor[];
  graph: WalkGraph;
  /** The figures: how many there is room for, and how to put one in uniform. */
  crowd: { capacity: number; dress(i: number, police: boolean, dealer?:boolean, seed?:number, hairy?:boolean, service?:Actor["service"]): void };
  bases?: () => {x:number; z:number; name:string; kind:string}[];
  aircraft?: () => {x:number;y:number;z:number;grounded:boolean} | undefined;
  /** (With a height: the ground to a shot that's there, an underpass's floor and not what's on top.) */
  groundHeight: (x: number, z: number, y?: number) => number;
  /** The underpasses: who's down in one, and what a shot does in there (world/underpass.ts). */
  under?: Levels;
  obstacles: () => ObstacleIndex | undefined;
  /** How high the buildings are: what an aircraft sees you over. */
  tops?: () => Spans | undefined;
  /** What it does to whoever's hit: the blood, and the limbs (wounds.ts). */
  wounds?: ReturnType<typeof createWounds>;
  /** A shot in a wall: whether there was a window there (so no hole). */
  wallImpact?: (at: THREE.Vector3) => boolean | void;
  /** A bullet in a building or a vehicle (`facing` out of it), or in the ground: its hole (bulletHoles.ts), `scale` against a pistol's. */
  hole?: (at: THREE.Vector3, facing: { x: number; y: number; z: number } | undefined, now: number, scale: number, vehicle?: Shootable) => void;
  /** The vehicles about, that stop a bullet. */
  vehicles?: () => HitBox[];
  controls: Controls;
  /** Where the barrel ends of the gun in your hand, if it's to be seen: a shot's drawn from there (weaponMesh.ts muzzleOf). */
  muzzle?: () => THREE.Vector3 | undefined;
  /** Where you come round after being knocked out, and what that place is called. */
  respawnAt: () => { x: number; z: number; name: string };
  message: (text: string) => void;
  /** Something thrown or launched sets off from your hand, to where you look (`eye`, `along`): mounted.ts `send`. */
  launch?: (kind: HandRound, hand: { x: number; y: number; z: number }, eye: THREE.Vector3, along: THREE.Vector3, now: number) => void;
  /** Going down (or `busted`: arrested): show it (`cause`: what did it), then call `comeRound` to put you back on your feet. */
  wasted?: (cause: string, comeRound: () => void, busted?: boolean) => void;
  /** Where you're let out after an arrest (as respawnAt, if not given). */
  releasedAt?: () => { x: number; z: number; name: string } | undefined;
  /** An officer (by his place in `actors`) has stopped you, at one star: he says his piece. False if you can't be spoken to now. */
  stopped?: (who: number) => boolean;
  /** You're arrested: what else you carry goes, besides your weapons. */
  confiscate?: () => void;
  /** The roads, for what's sent after you by road. */
  roads?: () => { graph: DriveGraph; nearest: (x: number, z: number) => number | undefined } | undefined;
  /** One of them blown up, where it stood. */
  wrecked?: (u: Unit, from: { x: number; y: number; z: number }) => void;
  /** An aircraft sent after you shot down with bullets: up there, where it was. */
  shotDown?: (at: { x: number; y: number; z: number }) => void;
  /** Told whenever someone is knocked out, where they fell. */
  onKnockOut?: (x: number, z: number) => void;
  /** The other players that can be hit. */
  rivals?: () => readonly Rival[];
  /** What you've fired, for the others playing (deeds.ts). */
  did?: (d: Deed) => void;
  /** The water's surface at a place, none where it's dry; and whether you're out of it whatever's there (in a boat, or a room). */
  water?: (x: number, z: number) => number | undefined;
  dry?: () => boolean;
  /** The fire on someone who's alight (ablaze.ts). */
  blaze?: Blaze;
  /** Whether someone with their feet there is standing in a fire. */
  inFire?: (at: { x: number; y: number; z: number }) => boolean;
  /** A sound made: at a place, or (without one) by you. */
  sound?: (name: SoundName, at?: { x: number; y: number; z: number }) => void;
}) {
  const { scene, camera, actors, graph, crowd, groundHeight, controls } = opts;
  const support = response(scene,groundHeight);
  const dress = (a:Actor,i:number) => crowd.dress(i,true,false,a.id ?? i,false,a.service);
  let baseList: ReturnType<NonNullable<typeof opts.bases>> | undefined;
  let bases: typeof baseList = undefined;
  let stationed: {x:number;z:number} | undefined;
  const arsenal: Arsenal = newArsenal();
  const wanted = newWanted();
  const havoc = newHavoc();
  const start = controls.player();
  const player = newPlayer(start.x, start.z);
  let infiniteAmmo = false; // God mode
  let invincible = false; // God mode
  let rapid = false; // God mode
  let lastCause = "Hurt"; // what last hurt you, for when you go down
  let arrested = false; // (down for it, but not hurt)
  let dying = false; // gone down: the screen is up, and you come round when it says
  let lastHurt = -Infinity;
  let ablaze: (Alight & { cause: string }) | undefined; // on fire, and what of
  let alarmedAt = -Infinity; // when anybody was last frightened by a flamethrower
  /** What you have taken does to you: damage taken, healing and aim. */
  let mods = { resist: 1, regen: 1, spread: 1 };
  let aimingDown = false;
  let usedAt = -Infinity; // when you last fired or swung
  let mount: string | undefined; // the gun of what you're in (a tank's, an aircraft's rockets), instead of your own
  /** Where you can use what's in your hand: on foot, and out of the window of a car. */
  const armed = () => !mount && (controls.mode() === "walk" || controls.mode() === "drive");
  let policeSeed = 7;
  let searched = { at: -Infinity, wanted: 0 }; // when more police were last looked for, and how many were wanted
  const bullets = createBulletFlight(scene);

  let vehicles: Body[] = []; // what's pulled up by you: solid to people too
  /** Where somebody's feet are: an underpass's floor, if they're down in one. */
  const footing = (a: Actor, x: number, z: number) => (opts.under ? opts.under.floor(a, x, z, groundHeight(x, z)) : groundHeight(x, z));
  let youBelow = false; // (you, down in one, as of this step)
  const clear = (x: number, z: number, who?: Actor) => {
    const kept = who && opts.under?.kept(who, x, z, BODY_RADIUS); // (its walls, not what's built on top)
    if (kept) return vehicles.length ? clearOfBodies(kept, BODY_RADIUS, -Infinity, vehicles) : kept;
    const o = opts.obstacles(), at = o ? resolve(x, z, BODY_RADIUS, o) : { x, z };
    return vehicles.length ? clearOfBodies(at, BODY_RADIUS, -Infinity, vehicles) : at;
  };
  let lastMe: { x: number; z: number } | undefined, pace = { x: 0, z: 0 }; // how you're moving
  let askedAt: { x: number; z: number } | undefined, askAt = -Infinity, held = 0; // stopped by an officer, and where; the hold they have on you
  const waited = new Map<Crew, number>();
  const canSee = (x0: number, z0: number, x1: number, z1: number) => lineOfSight(x0, z0, x1, z1, opts.obstacles());
  /** Whether `a`, at (x, z), can see you: not through an underpass's lid or its walls, if either of you is down in one. */
  const seesYou = (a: Actor, x: number, z: number, youX: number, youZ: number) => {
    const below = !!opts.under?.below(a, x, z);
    if (!below && !youBelow) return canSee(x, z, youX, youZ);
    const from = new THREE.Vector3(x, footing(a, x, z) + 1.5, z), way = new THREE.Vector3(youX, controls.player().y + 1.2, youZ).sub(from), far = way.length();
    if (far < 0.1) return below === youBelow;
    const inner = opts.under!.inside(from, way.divideScalar(far), far);
    return !!inner && inner.distance >= far; // (none: over the top of it, from one to the other)
  };

  /** One of theirs shoots at you: seen and heard, by the others playing too. */
  const theyShoot = (from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }, now: number) => {
    bullets.fire(from, to, now);
    opts.sound?.("pistol", from);
    opts.did?.({ is: "bullet", from: placed(from), to: placed(to) });
    opts.did?.({ is: "sound", name: "pistol", at: placed(from) });
  };

  /** The same for a vehicle at height `y0` and you at `y1`. */
  const canSeeAt = (x0: number, z0: number, x1: number, z1: number, y0?: number, y1?: number) => {
    const u = opts.under;
    if (!u || y0 === undefined || y1 === undefined || (!u.holds(x0, z0, y0) && !u.holds(x1, z1, y1))) return canSee(x0, z0, x1, z1);
    const from = new THREE.Vector3(x0, y0 + 1.5, z0), way = new THREE.Vector3(x1, y1 + 1.2, z1).sub(from), far = way.length();
    const inner = far > 0.1 ? u.inside(from, way.divideScalar(far), far) : undefined;
    return !!inner && inner.distance >= far;
  };
  const units = createPursuit({ scene, ground: groundHeight, under: opts.under, roads: () => opts.roads?.(), canSee: canSeeAt });

  /** Whether a crime at (x, z) is seen or heard by anyone who would report it. */
  const witnessed = (x: number, z: number, loud: boolean) =>
    actors.some((a) => {
      if (a.down) return false;
      const at = pedestrianPose(a, graph);
      const d = Math.hypot(at.x - x, at.z - z);
      if (a.police) return d <= POLICE_SIGHT && seesYou(a, at.x, at.z, x, z);
      return d <= (loud ? HEARD : WITNESS);
    });

  // one pull of the trigger is one crime: a shotgun's pellets are gathered here and reported once, the worst
  // of them (each pellet a crime made one blast into the air worth four stars)
  let volley: { worst?: Crime; loud: boolean } | undefined;
  const offend = (c: Crime, loud: boolean) => {
    if (volley) {
      volley.worst = volley.worst ? worse(volley.worst, c) : c;
      volley.loud ||= loud;
    } else crime(wanted, c, witnessed(player.x, player.z, loud));
  };
  /** Hurting `a`, or (`out`) knocking them out. */
  const against = (a: Actor, out: boolean): Crime =>
    a.police ? (!out ? CRIME.policeAssault : a.service ? CRIME.military : CRIME.policeKilling) : out ? CRIME.killing : CRIME.assault;
  const hurt = (a: Actor, amount: number, now: number, by: By) => {
    const from = { x: player.x, z: player.z };
    const before = a.health;
    const at = pedestrianPose(a, graph);
    const out = damage(a, amount, from, graph);
    if (a.health < before) opts.wounds?.shot(a, at, amount, by);
    if (out && a.down) opts.onKnockOut?.(a.down.x, a.down.z);
    const loud = arsenal.current.loud;
    offend(loud ? worse(against(a, out), CRIME.shooting) : against(a, out), loud);
    void now;
  };

  const fire = (w: Weapon, me: { x: number; y: number; z: number }, now: number, rand: () => number) => {
    const origin = camera.getWorldPosition(new THREE.Vector3());
    const dir = camera.getWorldDirection(new THREE.Vector3());
    const steady = aimingDown ? ADS_SPREAD : 1; // down the sights, the shots go truer
    dir.x += (rand() - 0.5) * 2 * w.spread * mods.spread * steady;
    dir.y += (rand() - 0.5) * 2 * w.spread * mods.spread * steady;
    dir.normalize();
    // (at the wheel the camera's well behind the car: from level with you on, not at whoever's between)
    if (controls.mode() === "drive") origin.addScaledVector(dir, Math.max(0, (me.x - origin.x) * dir.x + (me.y + 1.2 - origin.y) * dir.y + (me.z - origin.z) * dir.z));
    const standing: number[] = [];
    const people = actors.flatMap((a, i) => {
      if (a.down) return [];
      const at = pedestrianPose(a, graph);
      standing.push(i);
      return [{ x: at.x, z: at.z, y: footing(a, at.x, at.z) }];
    });
    const rivals = opts.rivals?.() ?? [];
    people.push(...rivals);
    const up = support.meets(origin, dir, w.loud && w.slot !== "shotgun" ? Math.max(w.range, SKY_RANGE) : w.range);
    const about = opts.vehicles?.(), bore = boreOf(w);
    const hit = firstHit(
      { x: origin.x, y: origin.y, z: origin.z },
      { x: dir.x, y: dir.y, z: dir.z },
      up?.at ?? w.range,
      people,
      groundHeight,
      opts.obstacles(),
      opts.tops?.(),
      about,
      opts.under?.inside,
    );
    const end = origin.clone().addScaledVector(dir, hit.distance);
    if (up && hit.kind === "nothing") {
      opts.sound?.("bump", end);
      const down = up.harm(w.damage, now);
      if (down) {
        opts.message(SHOT_DOWN[up.kind]);
        opts.shotDown?.(up.place);
      }
      offend(down ? shotDownCrime(up.kind) : CRIME.policeAssault, true);
    } else if (hit.kind === "wall") {
      if (!opts.wallImpact?.(end) && hit.facing && bore) opts.hole?.(end, hit.facing, now, bore);
    } else if (hit.kind === "vehicle") {
      opts.sound?.("bump", end);
      if (about![hit.index!].shot?.(end, dir, w.damage) !== "glass" && bore) opts.hole?.(end, hit.facing, now, bore, hit.vehicle);
    } else if (hit.kind === "ground" && bore) opts.hole?.(end, undefined, now, bore);
    // (seen leaving the end of the barrel; with none to be seen, an arm's length out and a little to your right)
    const reach = Math.min(0.7, hit.distance / 2), flat = Math.hypot(dir.x, dir.z) || 1;
    const out = opts.muzzle?.(), mine = out && Math.hypot(out.x - me.x, out.y - me.y - 1.2, out.z - me.z) < 2.5;
    const from = mine ? out : { x: me.x + dir.x * reach - (dir.z / flat) * 0.18, y: me.y + 1.35 + dir.y * reach, z: me.z + dir.z * reach + (dir.x / flat) * 0.18 };
    bullets.fire(from, end, now);
    opts.did?.({ is: "bullet", from: placed(from), to: placed(end) });
    if (hit.kind === "person" && hit.index! >= standing.length) {
      const it = rivals[hit.index! - standing.length];
      it.hit(w.damage, w.name);
      opts.wounds?.other(end, dir, w.damage);
      if (w.loud) offend(CRIME.shooting, true);
    } else if (hit.kind === "person" && hit.index !== undefined) {
      hurt(actors[standing[hit.index]], w.damage, now, { w, at: end, way: dir, d: Math.hypot(end.x - me.x, end.z - me.z) });
    } else if (w.loud && !(up && hit.kind === "nothing")) {
      offend(CRIME.shooting, true);
    }
  };
  /** The police's helicopter brought down is an officer killed; a jet, the armed forces'. */
  const shotDownCrime = (kind: keyof typeof SHOT_DOWN) => (kind === "helicopter" ? CRIME.policeKilling : CRIME.military);

  const hurtYou = (amount: number, now: number, cause: string) => {
    if (invincible) return;
    player.health = Math.max(0, player.health - amount);
    if (amount > 0) lastCause = cause;
    lastHurt = now;
  };
  const inWater = () => {
    const at = controls.player();
    return controls.mode() === "walk" && !opts.dry?.() && soaked(at.y, opts.water?.(at.x, at.z));
  };
  /** Set alight (and it's `cause`, if you die of it): not in the water. */
  const lightYou = (cause: string) => {
    if (invincible || dying || inWater()) return;
    if (!ablaze) opts.message("You're on fire! Get into water");
    ablaze = { ...ablaze, left: BURNS.lasts, cause };
  };
  /** A flame on `a`, stood at `p`: whether that's the end of them. */
  const lightUp = (a: Actor, p: { x: number; z: number; heading: number }): boolean => {
    if (!(a.health >= 0)) return false; // (nothing hurts them)
    if (damage(a, BURNS.lick, p, graph)) return true;
    if (soaked(footing(a, p.x, p.z), opts.water?.(p.x, p.z))) return false;
    if (!a.alight) opts.sound?.("hurt", { x: p.x, y: footing(a, p.x, p.z) + 1, z: p.z });
    a.alight = { ...a.alight, left: BURNS.lasts, mine: true };
    if (a.police) return false;
    a.mood = "flee"; // (whatever they'd have done about you otherwise)
    a.moodLeft = FLEE_TIME;
    a.free ??= { x: p.x, z: p.z, heading: p.heading };
    return false;
  };
  /** Whoever's alight burns, till it's out: burnt out, or in the water. */
  /** Everybody with something the matter with them (the police, and anyone down, alight, frightened or angry), looked for once a
   * frame: nearly all of a county's people are only out walking, and going over them for each thing in turn was most of this. */
  let stirred: Actor[] | undefined;
  const astir = (): Actor[] => {
    if (stirred) return stirred;
    stirred = [];
    for (let i = 0, n = actors.length; i < n; i++) {
      const a = actors[i];
      if (a.down ? a.police || a.alight || !laidToRest(a) : a.police || a.mood || a.alight) stirred.push(a);
    }
    return stirred;
  };
  const stepBurning = (dt: number, now: number) => {
    if (opts.inFire && controls.mode() === "walk" && opts.inFire(controls.player())) lightYou("Burned to death");
    if (ablaze) {
      const wet = inWater();
      if (dying || invincible || wet) ablaze.left = 0;
      else hurtYou(burn(ablaze, dt), now, ablaze.cause);
      if (wet && !dying) opts.message("The water's put you out");
      const { x, y, z } = controls.player();
      ablaze.fire = opts.blaze?.({ x, y, z }, ablaze.left, ablaze.fire);
      if (ablaze.left <= 0) ablaze = undefined;
    }
    for (const a of astir()) {
      if (!a.alight) continue;
      const p = pedestrianPose(a, graph), y = footing(a, p.x, p.z);
      if (soaked(y, opts.water?.(p.x, p.z))) a.alight.left = 0;
      const harm = burn(a.alight, dt);
      // (one that another player's game has the running of burns there)
      if (harm > 0 && !a.down && a.health >= 0 && (!a.theirs || a.theirs.taken) && damage(a, harm, p, graph)) {
        opts.onKnockOut?.(p.x, p.z);
        if (a.alight.mine) crime(wanted, against(a, true), witnessed(p.x, p.z, true));
      }
      a.alight.fire = opts.blaze?.({ x: p.x, y, z: p.z }, a.alight.left, a.alight.fire);
      if (a.alight.left <= 0) delete a.alight;
    }
  };

  /** Down, or `busted`: the screen for it, and then you come round. */
  const goDown = (cause: string, busted = false) => {
    const comeRound = () => {
      dying = false;
      player.health = 100;
      clearWanted(wanted);
      havoc.done = 0;
      units.clear();
      for (let i = actors.length - 1; i >= 0; i--) if (actors[i].police && !actors[i].post && !actors[i].theirs) actors.splice(i, 1);
      const wake = (busted ? opts.releasedAt?.() : undefined) ?? opts.respawnAt();
      controls.respawn(wake.x, wake.z);
      if (busted) opts.message(`Let out in ${wake.name}`);
      else opts.message(opts.wasted ? `Woke up at ${wake.name}` : `WASTED: ${cause} · woke up at ${wake.name}`);
      lastCause = "Hurt";
    };
    askedAt = undefined;
    held = 0;
    arrested = busted;
    if (opts.wasted) {
      dying = true;
      if (!busted) player.health = 0;
      opts.wasted(cause, comeRound, busted);
    } else comeRound();
  };
  /** Arrested: your weapons and what you carry are gone from now. */
  const arrest = () => {
    if (dying) return;
    strip(arsenal);
    opts.confiscate?.();
    goDown("Arrested", true);
  };
  /** The officers who can take you in: one within reach of you stops you, or gets hold of you. */
  const police = (dt: number, now: number, speed: number, airborne: boolean) => {
    const stars = player.wantedLevel;
    if (dying || airborne || stars < STOPPED || stars >= SHOOT) {
      askedAt = undefined;
      held = 0;
      return;
    }
    const reach = HOLD + (controls.mode() === "drive" ? IN_CAR + (controls.car()?.ends ?? 0) : 0);
    const by = actors.findIndex((a) => a.police && !a.theirs && !a.down && a.free && (!a.service || a.service === "swat") && Math.hypot(a.free.x - player.x, a.free.z - player.z) <= reach && !!opts.under?.below(a, a.free.x, a.free.z) === youBelow);
    if (stars === ARREST) {
      askedAt = undefined;
      held = by >= 0 && speed < STOP_AT / 2 ? held + dt : Math.max(0, held - dt * 2);
      if (held >= TAKE) arrest();
      return;
    }
    if (askedAt && Math.hypot(askedAt.x - player.x, askedAt.z - player.z) > MADE_OFF) {
      askedAt = undefined;
      crime(wanted, CRIME.evading, true);
    } else if (by >= 0 && speed < STOP_AT && now >= askAt && opts.stopped?.(by)) {
      askedAt = { x: player.x, z: player.z };
      askAt = now + ASK_AGAIN;
    }
  };

  /** Whoever's in `u`, one of theirs, thrown out of it, and it's off their list: how many there were. */
  const turnOutOf = (u: Unit): number => {
    const { kind, x, y, z, heading, crew: aboard } = units.take(u), crew = FORCE[kind].crew, width = sizeOf(kind).width;
    for (let seat = 0; seat < aboard && actors.length < crowd.capacity; seat++) {
      const a: Actor = { from: 0, to: 0, t: 0, speed: 1.4, seed: policeSeed++, health: 100, police: true, mood: "chase", ...(crew ? { service: crew } : {}) };
      haulOut(a, { x, z, heading }, width, seat, false);
      actors.push(a);
      dress(a, actors.length - 1);
    }
    if (aboard) opts.sound?.("hurt", { x, y: y + 1, z });
    return aboard;
  };

  return {
    /** What's after you by road: solid, and on the map. */
    pursuers: units,
    /** Another player's bullet, seen going by. */
    theirs: (d: Deed & { is: "bullet" }, now: number) => bullets.fire(new THREE.Vector3(...d.from), new THREE.Vector3(...d.to), now),
    /** The fine's paid: you're free to go. */
    letOff() {
      clearWanted(wanted);
      askedAt = undefined;
    },
    /** Taken in (you went quietly). */
    arrest,
    /** You've taken a car, `width` across, that was being driven: out they come, onto the road beside it. */
    haulDriver(at: { x: number; z: number; heading: number }, width: number) {
      const i = someDriver(actors, graph, at);
      if (i === undefined) return;
      haulOut(actors[i], at, width, 0, Math.random() < ANGRY);
      crowd.dress(i, false, false, i);
      opts.sound?.("hurt", { x: at.x, y: groundHeight(at.x, at.z) + 1, z: at.z });
    },
    /** Whoever was in a vehicle that's been stopped, out onto the road beside it. */
    getOut(at: { x: number; z: number; heading: number }, width: number, who: Aboard) {
      if (who.who === "driver") {
        const i = someDriver(actors, graph, at);
        if (i === undefined) return;
        haulOut(actors[i], at, width, 0, !who.hurt && Math.random() < ANGRY);
        if (who.hurt) actors[i].health = Math.min(actors[i].health, 25);
        crowd.dress(i, false, false, i);
      } else {
        for (let seat = 0; seat < who.seats && actors.length < crowd.capacity; seat++) {
          const a: Actor = { from: 0, to: 0, t: 0, speed: 1.4, seed: policeSeed++, health: who.hurt ? 40 : 100, police: true, mood: "chase", ...(who.who === "police" ? {} : { service: who.who }) };
          haulOut(a, at, width, seat, false);
          actors.push(a);
          dress(a, actors.length - 1);
        }
      }
      opts.sound?.("hurt", { x: at.x, y: groundHeight(at.x, at.z) + 1, z: at.z });
    },
    /** What's after you that you're beside, and could get into: which, and how far to the middle of it. */
    pursuerBeside(): { kind: Force; d: number } | undefined {
      const me = controls.player(), u = units.beside(me, IN_REACH);
      return u && { kind: u.kind, d: Math.hypot(u.x - me.x, u.z - me.z) };
    },
    /** It's yours, whoever's still in it thrown out: what it is, and where. */
    takePursuer(): { kind: Force; x: number; z: number; heading: number } | undefined {
      const u = units.beside(controls.player(), IN_REACH);
      if (!u) return undefined;
      const { kind, x, z, heading } = u, aboard = turnOutOf(u);
      // (theirs, and they know where it is: it needs nobody to see)
      crime(wanted, aboard ? CRIME.policeAssault : CRIME.carTheft, true);
      return { kind, x, z, heading };
    },
    /** What's after you, for the other players: each by its number. One of them taken by one; and an aircraft shot at. */
    lost: (u: Unit) => void turnOutOf(u),
    aircraft: () => support.told(),
    shotAloft(n: number, harm: number, now: number) {
      const down = support.shot(n, harm, now);
      if (!down) return;
      opts.message(SHOT_DOWN[down.kind]);
      opts.shotDown?.(down.at);
    },
    /** An officer another player's game has the running of, stood here: false if there's no room; and gone. */
    join(a: Actor): boolean {
      if (actors.length >= crowd.capacity) return false;
      actors.push(a);
      dress(a, actors.length - 1);
      return true;
    },
    leave(a: Actor) {
      const i = actors.indexOf(a);
      if (i < 0) return;
      actors.splice(i, 1);
      actors.forEach((b, k) => b.police && dress(b, k));
    },
    /** Down (the Wasted screen up): a game saved now comes back at a health centre. */
    isDown: () => dying,
    /** Down for an arrest: on your feet still. */
    isArrested: () => dying && arrested,
    radar: () => [...support.markers(), ...units.markers()],
    view(): CombatView {
      return {
        health: Math.round(player.health),
        wanted: wanted.level,
        violent: wanted.violent,
        weapon: (() => {
          if (mount) return mount;
          const w = arsenal.current;
          const am = arsenal.ammo[w.id];
          if (!w.magazine || !am) return w.name;
          if (infiniteAmmo) return `${w.name} ∞`;
          return arsenal.reloadingUntil ? `${w.name} reloading` : `${w.name} ${am.mag}/${am.spare}`;
        })(),
        aiming: armed(),
        sight: armed() ? { shape: sightFor(arsenal.current.slot) } : undefined,
      };
    },

    /** What you're in has a gun of its own (`name`, shown for the one in your hand), and that's what fires; or not. */
    setMount(name: string | undefined) {
      mount = name;
    },
    /** The aircraft out after you: where each is. */
    hostiles: () => support.aloft(),
    /** Everyone on their feet: where each stands. */
    standing: () => [
      ...actors.flatMap((a) => {
        if (a.down) return [];
        const at = pedestrianPose(a, graph);
        return [{ x: at.x, y: footing(a, at.x, at.z), z: at.z }];
      }),
      ...(opts.rivals?.() ?? []),
    ],
    /** A shell or a rocket going off at `at`: `amount` of harm in the middle of it, none past `radius`. With a `cause`
     * it's nobody's doing (an earthquake's), and no crime; `by`: another player's, whose game's done it to those it has
     * the running of. How many people went down. */
    blast(at: { x: number; y: number; z: number }, radius: number, amount: number, now: number, cause?: string, by?: string): number {
      let worst: Crime = CRIME.shooting, hit = false, went = 0;
      for (const kind of support.strike(at, radius, now)) {
        opts.message(SHOT_DOWN[kind]);
        worst = worse(worst, shotDownCrime(kind));
        hit = true;
      }
      for (const w of units.strike(at, radius)) {
        opts.wrecked?.(w, at);
        worst = worse(worst, w.kind === "police" ? CRIME.policeKilling : CRIME.military);
        hit = true;
      }
      const harm = (x: number, y: number, z: number) => amount * (1 - Math.hypot(x - at.x, y - at.y, z - at.z) / radius);
      const here = by ? actors.filter((a) => a.theirs?.by !== by) : actors;
      for (const a of here) {
        const p = pedestrianPose(a, graph);
        if (Math.hypot(p.x - at.x, p.z - at.z) >= radius) continue; // (the ground under everyone in town needn't be found)
        const y = footing(a, p.x, p.z), h = harm(p.x, y, p.z);
        if (h <= 0) continue;
        if (a.down) {
          opts.wounds?.blown(a, p, at, h); // (dead already, or knocked down: blown up all the same)
          continue;
        }
        hit = true;
        const out = damage(a, h, at, graph);
        opts.wounds?.blown(a, p, at, h);
        if (out) opts.onKnockOut?.(p.x, p.z), went++;
        worst = worse(worst, against(a, out));
      }
      // (one of a minigun's bullets that's found another player. What goes off, their own game's told of)
      if (!cause && radius < 2) for (const r of opts.rivals?.() ?? []) {
        const h = harm(r.x, Math.max(r.y, Math.min(r.y + 1.7, at.y)), r.z);
        if (h > 0) r.hit(h, "Minigun"), opts.wounds?.other({ x: r.x, y: r.y + 1.1, z: r.z }, { x: 0, y: 0.5, z: 0 }, h);
      }
      const heard = cause ? false : hit || actors.some((a) => {
        const p = pedestrianPose(a, graph);
        return !a.down && Math.hypot(p.x - at.x, p.z - at.z) <= BLAST_HEARD;
      });
      if (!cause) crime(wanted, worst, heard);
      alarm(here, graph, at.x, at.z, BLAST_ALARM, cause ? () => 1 : Math.random); // (nobody to fight for what the ground does)
      const me = controls.player(), mine = harm(me.x, me.y, me.z);
      if (mine > 0 && controls.mode() === "walk") this.hurt(mine, now, cause ?? "Blown up");
      return went;
    },

    /** Your flamethrower's flame, ending at `at`: whoever it's on is set alight. */
    scorch(at: { x: number; y: number; z: number }, now: number) {
      const on = (x: number, y: number, z: number, reach = BURNS.reach) => Math.hypot(x - at.x, Math.max(y, Math.min(y + 1.7, at.y)) - at.y, z - at.z) < reach;
      const met = actors.flatMap((a) => {
        const p = a.down ? undefined : pedestrianPose(a, graph);
        return p && on(p.x, footing(a, p.x, p.z), p.z) ? [{ a, p }] : [];
      });
      const fresh = met.some(({ a }) => !a.alight);
      if (fresh || now - alarmedAt >= 1 || now < alarmedAt) {
        alarmedAt = now;
        alarm(actors, graph, at.x, at.z, BLAST_ALARM, Math.random);
      }
      let worst: Crime = CRIME.shooting;
      for (const { a, p } of met) {
        const lit = !!a.alight, out = lightUp(a, p);
        if (out) opts.onKnockOut?.(p.x, p.z);
        if (out || !lit) worst = worse(worst, against(a, out));
      }
      crime(wanted, worst, met.length > 0 || actors.some((a) => {
        if (a.down) return false;
        const p = pedestrianPose(a, graph);
        return Math.hypot(p.x - at.x, p.z - at.z) <= BLAST_HEARD;
      }));
      for (const r of opts.rivals?.() ?? []) if (on(r.x, r.y, r.z)) r.hit(BURNS.lick, "Flamethrower");
      const me = controls.player();
      if (controls.mode() === "walk" && on(me.x, me.y, me.z, BURNS.yours)) hurtYou(BURNS.lick, now, "Set yourself on fire"), lightYou("Set yourself on fire");
    },
    /** Another player's flame on you: `cause`, if you die of it. */
    light(harm: number, now: number, cause: string) {
      hurtYou(harm, now, cause);
      lightYou(cause);
    },
    /** Whether you're on fire. */
    alight: () => !!ablaze,

    /** A bomb's front has been over (world/devastation.ts): everyone where it's been is dead, and what was after you
     * there is wrecked. How many people, and how many vehicles. */
    raze(now: number): { people: number; vehicles: number } {
      const me = controls.player(), done = { people: 0, vehicles: 0 };
      for (const a of actors) {
        if (a.down && a.health <= 0) continue;
        const p = pedestrianPose(a, graph);
        if (!devastated(p.x, p.z)) continue;
        done.people++;
        if (Math.hypot(p.x - me.x, p.z - me.z) < SHADOWS) diedAt(p.x, p.z);
        a.health = 0;
        delete a.free;
        delete a.mood;
        // (thrown off their feet if you're near enough to see it; hundreds of them are too many to throw)
        a.down = { x: p.x, z: p.z, heading: p.heading, elapsed: 0, lasts: Infinity,
          ...(Math.hypot(p.x - me.x, p.z - me.z) < 150 ? { rag: newRagdoll(p.x, 0, p.z, { x: Math.sin(a.seed) * 3, y: 2, z: Math.cos(a.seed) * 3 }, a.seed) } : {}) };
      }
      for (const u of [...units.list()]) if (devastated(u.x, u.z)) for (const w of units.strike({ x: u.x, y: groundHeight(u.x, u.z), z: u.z }, 6)) opts.wrecked?.(w, u), done.vehicles++;
      for (const u of support.aloft()) if (devastated(u.x, u.z)) done.vehicles += support.strike({ x: u.x, y: u.y, z: u.z }, 1, now).length;
      return done;
    },
    /** What you're threatening people with: a gun that's aimed or has just been fired, something heavy you've just swung. */
    threat(now: number): "gun" | "hand" | undefined {
      const w = arsenal.current, used = now - usedAt;
      if (dying || !armed()) return undefined;
      if (w.slot === "melee") return w.id !== "fists" && used < 0.6 ? "hand" : undefined;
      return aimingDown || used < 1.5 ? "gun" : undefined;
    },
    /** Whether anyone's still on their feet. */
    anyoneLeft: () => actors.some((a) => !a.down),

    /** Aiming down the sights (steadier shots), or from the hip. */
    setAiming(on: boolean) {
      aimingDown = on;
    },
    /** God mode: set health outright. */
    setHealth(h: number) {
      player.health = Math.max(0, Math.min(100, h));
    },
    /** A crime at (x, z): it counts towards the wanted level if anyone sees (or hears) it. */
    report(c: Crime, x: number, z: number, loud = false) {
      crime(wanted, c, witnessed(x, z, loud));
    },
    /** `cost` of damage (car.ts crashDamage) done with your car at (x, z), to someone's car (`driven`: they saw it
     * all) or else to whatever solid's there. A lot of it, and the police are called. */
    smash(cost: number, x: number, z: number, driven: boolean) {
      if (!driven) {
        const o = opts.obstacles();
        const at = o && resolve(x, z, BESIDE, o);
        if (!at || (at.x === x && at.z === z)) return; // (nothing of anyone's: the water's edge)
      }
      if (!wreak(havoc, cost, driven || witnessed(x, z, true))) return;
      if (wanted.level === 0) opts.message("Police called");
      crime(wanted, CRIME.damage, true);
    },
    /** God mode: set the wanted level outright. */
    setWanted(level: number) {
      if (Math.round(level) <= 0) return clearWanted(wanted);
      wanted.level = Math.min(5, Math.round(level));
      wanted.violent ||= wanted.level >= SHOOT;
      wanted.unseen = wanted.calm = 0;
    },
    /** God mode: the magazine never runs down. */
    setInfiniteAmmo(on: boolean) {
      infiniteAmmo = on;
    },
    /** God Mode's infinite health: nothing hurts you at all (topping up each frame let one big hit, a long
     * fall or a train, kill you first). */
    setInvincible(on: boolean) {
      invincible = on;
    },
    /** R: reload the gun in hand. */
    /** Reload now: `now` is the same clock as update's and attack's (game time, not the page's). */
    reload(now: number) {
      if (!reload(arsenal, now)) return;
      opts.message("Reloading");
      opts.sound?.("reload");
    },
    /** God mode: no wait between shots or swings. */
    setRapidFire(on: boolean) {
      rapid = on;
    },
    select(n: number) {
      select(arsenal, n);
    },
    /** Pick up a weapon; false if you already had one. */
    give(id: string) {
      return give(arsenal, id);
    },
    equip(id: string) {
      return equip(arsenal, id);
    },
    cycle(slot: Slot, dir: number) {
      cycle(arsenal, slot, dir);
    },
    slots: () => slotsOf(arsenal),
    current: () => arsenal.current,

    setModifiers(m: { resist: number; regen: number; spread: number }) {
      mods = { resist: m.resist, regen: m.regen, spread: m.spread };
    },

    /** Lose health directly, from overdoing it. */
    hurt: (amount: number, now: number, cause = "Hurt") => hurtYou(amount, now, cause),

    /** A crime that someone saw. */
    offend(c: Crime) {
      crime(wanted, c, true);
    },

    /** Taking something where the police can see is a crime. */
    reportUse() {
      const me = controls.player();
      const seenByPolice = actors.some((a) => {
        if (!a.police || a.down) return false;
        const at = pedestrianPose(a, graph);
        return Math.hypot(at.x - me.x, at.z - me.z) <= 40 && seesYou(a, at.x, at.z, me.x, me.z);
      });
      crime(wanted, CRIME.possession, seenByPolice);
    },

    snapshot() {
      // saved while the Wasted screen's up: as you'll come round (well, and no longer wanted), not half dead
      // and still chased
      return { health: dying ? 100 : player.health, wanted: dying ? 0 : wanted.level, violent: !dying && wanted.violent, weapon: WEAPON_NUMBER(arsenal.current.id), owned: [...arsenal.owned], ammo: JSON.parse(JSON.stringify(arsenal.ammo)) as Record<string, { mag: number; spare: number }> };
    },

    restore(s: { health: number; wanted: number; violent?: boolean; weapon: number; owned?: string[]; ammo?: Record<string, { mag: number; spare: number }> }) {
      player.health = s.health;
      wanted.level = s.wanted;
      wanted.violent = s.violent ?? s.wanted >= SHOOT;
      wanted.unseen = 0;
      for (const id of s.owned ?? []) if (WEAPONS.some((w) => w.id === id)) give(arsenal, id);
      // (a magazine never more than full)
      for (const [id, am] of Object.entries(s.ammo ?? {}))
        if (arsenal.owned.has(id)) arsenal.ammo[id] = { mag: Math.min(am.mag, WEAPONS.find((w) => w.id === id)?.magazine ?? am.mag), spare: am.spare };
      const w = WEAPONS[s.weapon - 1];
      if (w) equip(arsenal, w.id);
    },

    /** Use the current weapon, on foot or at the wheel of a car. */
    attack(now: number) {
      if (dying || !armed()) return; // (no fighting on from the Wasted screen)
      // a drive-by with nothing to shoot in your hand: the first gun you have is drawn
      if (controls.mode() === "drive" && arsenal.current.slot === "melee") {
        const gun = slotsOf(arsenal).findIndex((s) => s.slot !== "melee" && s.weapons.length);
        if (gun < 0) return;
        select(arsenal, gun + 1);
      }
      if (!canFire(arsenal, now)) return;
      const shot = fireRound(arsenal, now, infiniteAmmo);
      if (shot === "reloading") return;
      if (shot === "empty") {
        opts.message("Reloading");
        opts.sound?.("reload");
        return;
      }
      if (shot === "dry") {
        pull(arsenal, now);
        opts.message("Out of ammo");
        opts.sound?.("click");
        return;
      }
      pull(arsenal, now);
      usedAt = now;
      if (rapid) arsenal.readyAt = now + 0.06;
      const me = controls.player();
      const w = arsenal.current;
      const rand = Math.random;

      if (!w.roars) opts.sound?.(soundOf(w));
      if (w.slot !== "melee" && !w.roars) opts.did?.({ is: "sound", name: soundOf(w), at: placed({ x: me.x, y: me.y + 1.4, z: me.z }) });
      if (w.slot === "melee") {
        const yaw = controls.heading();
        const fx = -Math.sin(yaw);
        const fz = -Math.cos(yaw);
        let target: Actor | undefined;
        let best = Infinity;
        for (const a of actors) {
          if (a.down) continue;
          const at = pedestrianPose(a, graph);
          const dx = at.x - me.x;
          const dz = at.z - me.z;
          const d = Math.hypot(dx, dz);
          if (d > w.range || d < 1e-6 || (dx * fx + dz * fz) / d < 0.5) continue;
          if (d < best) {
            best = d;
            target = a;
          }
        }
        let rival: Rival | undefined;
        for (const r of opts.rivals?.() ?? []) {
          const dx = r.x - me.x, dz = r.z - me.z, d = Math.hypot(dx, dz);
          if (d < w.range && d < best && d > 1e-6 && Math.abs(r.y - me.y) < 2 && (dx * fx + dz * fz) / d >= 0.5) (best = d), (rival = r);
        }
        if (rival) {
          rival.hit(w.damage, w.name);
          opts.wounds?.other({ x: rival.x, y: rival.y + 1.3, z: rival.z }, { x: fx, y: 0, z: fz }, w.damage);
          const at = placed({ x: rival.x, y: rival.y + 1.3, z: rival.z });
          opts.sound?.("punch");
          opts.did?.({ is: "sound", name: "punch", at });
          return;
        }
        if (target) {
          hurt(target, w.damage, now, { w, way: { x: fx, y: 0, z: fz }, d: best });
          opts.sound?.("punch");
          if (w.hitLine) opts.message(w.hitLine);
          alarm(actors, graph, me.x, me.z, FIST_ALARM, rand);
        }
        return;
      }

      if (w.round) {
        // thrown, or launched: it does its harm where it lands (mounted.ts), and a grenade's heard only then
        const eye = camera.getWorldPosition(new THREE.Vector3()), along = camera.getWorldDirection(new THREE.Vector3());
        const yaw = controls.heading(), out = controls.mode() === "drive" ? 3 : 0.6;
        // (a flamethrower's stream is from the end of it, that you're looking at; the rest from about there)
        const end = w.round === "flame" ? opts.muzzle?.() : undefined, there = end && Math.hypot(end.x - me.x, end.y - me.y - 1.2, end.z - me.z) < 2.5;
        opts.launch?.(w.round, there ? end : { x: me.x + along.x * out + Math.cos(yaw) * 0.25, y: me.y + 1.45 + along.y * out, z: me.z + along.z * out - Math.sin(yaw) * 0.25 }, eye, along, now);
        if (w.loud) {
          crime(wanted, CRIME.shooting, witnessed(me.x, me.z, true));
          alarm(actors, graph, me.x, me.z, GUN_ALARM, rand);
        }
        return;
      }

      // a gun: fire along the camera's line, through the crosshair; a shotgun fires a spread of pellets
      const v: NonNullable<typeof volley> = (volley = { loud: false });
      try {
        for (let shot = 0; shot < (w.pellets ?? 1); shot++) fire(w, me, now, rand);
      } finally {
        volley = undefined; // (cleared whatever happens, or later crimes would go unreported)
      }
      if (v.worst) crime(wanted, v.worst, witnessed(me.x, me.z, v.loud));
      alarm(actors, graph, me.x, me.z, w.loud ? GUN_ALARM : FIST_ALARM, rand);
    },

    update(dt: number, now: number) {
      stepReload(arsenal, now);
      const aircraft = opts.aircraft?.();
      const me = aircraft ?? controls.player();
      const airborne = !!aircraft && !aircraft.grounded && me.y - groundHeight(me.x,me.z)>15;
      player.x = me.x;
      player.z = me.z;
      const wasteland = devastated(me.x, me.z); // (nobody comes for you there: there's nobody to)
      player.wantedLevel = controls.mode() === "fly" || wasteland ? 0 : wanted.level;
      if (dt > 0) {
        const gone = lastMe ? Math.hypot(me.x - lastMe.x, me.z - lastMe.z) / dt : 0;
        pace = lastMe && gone < 400 ? { x: (me.x - lastMe.x) / dt, z: (me.z - lastMe.z) / dt } : { x: 0, z: 0 }; // (put somewhere else: not a speed)
        lastMe = { x: me.x, z: me.z };
      }

      // running people down
      const car = controls.car();
      if (car && Math.abs(car.speed) > 0.5) {
        // driven or abandoned and still rolling, it knocks people down
        const speed = Math.abs(car.speed);
        knockDown(actors, graph, car, clear, (p) => {
          const a = p as Actor;
          const lived = a.health > 0;
          a.health = Math.max(0, a.health - speed * CAR_DAMAGE);
          if (lived) opts.wounds?.runDown(a, car, speed * CAR_DAMAGE);
          opts.sound?.("bump", { x: car.x, y: car.y, z: car.z });
          if (a.health === 0 && a.down) {
            a.down.lasts = Infinity;
            opts.onKnockOut?.(a.down.x, a.down.z);
          }
          crime(wanted, against(a, a.health === 0), witnessed(car.x, car.z, false));
          alarm(actors, graph, car.x, car.z, 20, Math.random);
        });
      }

      const places = opts.bases?.();
      if (places !== baseList) {
        baseList = places;
        bases = places?.filter(p=>p.kind==="aerodrome" && /^RAF\b/i.test(p.name));
      }
      const base = bases?.find(b=>!devastated(b.x,b.z) && Math.hypot(me.x-b.x,me.z-b.z)<550);
      if (base !== stationed) {
        for (let i=actors.length-1;i>=0;i--) if (actors[i].post && !actors[i].theirs) actors.splice(i,1);
        stationed = base;
        if (base) for (let i=0;i<4 && actors.length<crowd.capacity;i++) {
          if (actors.some(a=>a.id===POSTED+i)) continue; // (another player's game has them there already)
          const post=clear(base.x+(i-1.5)*13,base.z+(i%2?18:-18));
          actors.push({id:POSTED+i,from:0,to:0,t:0,speed:1.3,seed:701+i,health:100,police:true,service:i%2?"army":"raf",post,
            free:{...post,heading:0}});
        }
        actors.forEach((a,i)=>a.police && dress(a,i));
      }
      // officers left far behind (you drove off, they turned out miles away) stand down, and fresh ones
      // turn out near you instead
      if (wanted.level > 0) {
        let retired = false;
        for (let i = actors.length - 1; i >= 0; i--) {
          const a = actors[i];
          if (!a.police || a.post || a.theirs) continue;
          const at = pedestrianPose(a, graph);
          if (Math.hypot(at.x - player.x, at.z - player.z) > POLICE_REHOME) {
            actors.splice(i, 1);
            retired = true;
          }
        }
        if (retired) actors.forEach((a, i) => a.police && dress(a, i));
      }
      // they turn out in proportion to the wanted level, out of what's pulled up by you if there's any of them in it
      stirred = undefined;
      const after = astir().filter((a) => a.police && !a.post && !a.down && !a.theirs); // (one knocked out is no use to the chase)
      const turnOut = airborne ? TURN_OUT[0] : TURN_OUT[wanted.level], wantedPolice = turnOut[0] + turnOut[1] + turnOut[2];
      const due = wantedPolice > searched.wanted || Math.abs(now - searched.at) >= POLICE_SEARCH;
      if (wantedPolice < searched.wanted) searched.wanted = wantedPolice;
      if (due && !wasteland && after.length < wantedPolice && actors.length < crowd.capacity) {
        searched = { at: now, wanted: wantedPolice };
        SORTS.forEach((sort, k) => {
          let short = turnOut[k] - after.filter((a) => a.service === sort).length;
          const join = (a: Actor) => {
            if (actors.length >= crowd.capacity) return;
            if (sort) a.service = sort;
            actors.push(a);
            stirred = undefined;
            dress(a, actors.length - 1);
            short--;
          };
          for (let out; short > 0 && actors.length < crowd.capacity && (out = units.letOut(sort)); ) {
            // (down in an underpass, what's built on top is in nobody's way)
            const at = out.below ? { x: out.x, z: out.z } : clear(out.x, out.z);
            const a: Actor = { from: 0, to: 0, t: 0, speed: 1.4, seed: policeSeed++, health: 100, police: true, mood: "chase", free: { ...at, heading: 0 } };
            if (out.below) opts.under?.put(a, true);
            join(a);
          }
          // (none of them here yet, and they come by road: given a while to)
          const wait = short > 0 && units.coming(sort, wanted.level) ? (waited.get(sort) ?? 0) + 1 : WAIT;
          waited.set(sort, short > 0 ? wait : 0);
          if (short > 0 && wait >= WAIT) spawnPolice(graph, player.x, player.z, short, policeSeed++).forEach(join);
        });
      }
      // more standing than the level asks for (fresh ones came while others were knocked out, and they've got
      // up; or it's come down): the furthest stand down once they're out of sight, so a chase stays a chase, not a siege
      if (wanted.level > 0) {
        const far = SORTS.flatMap((sort, k) => {
          const sorted = after.filter((a) => a.service === sort);
          if (sorted.length <= turnOut[k]) return [];
          return sorted
            .map((a) => ({ a, d: Math.hypot(pedestrianPose(a, graph).x - player.x, pedestrianPose(a, graph).z - player.z) }))
            .sort((p, q) => q.d - p.d)
            .slice(0, sorted.length - turnOut[k])
            .filter((e) => e.d > POLICE_SIGHT)
            .map((e) => e.a);
        });
        if (far.length) {
          for (let i = actors.length - 1; i >= 0; i--) if (far.includes(actors[i])) actors.splice(i, 1);
          stirred = undefined;
          actors.forEach((a, i) => a.police && dress(a, i));
        }
      }
      const allPolice = astir().filter((a) => a.police && !a.post && !a.theirs);
      if (wanted.level === 0 && allPolice.length > 0) {
        const stillNear = allPolice.some((a) => {
          const at = pedestrianPose(a, graph);
          return Math.hypot(at.x - player.x, at.z - player.z) < 100;
        });
        if (!stillNear) {
          for (let i = actors.length - 1; i >= 0; i--) if (actors[i].police && !actors[i].post && !actors[i].theirs) actors.splice(i, 1);
          stirred = undefined;
        }
      }

      stepBurning(dt, now);
      const before = player.health;
      let shotAt = false;
      youBelow = !!opts.under?.holds(me.x, me.z, me.y);
      stepBehaviour(astir(), graph, player, dt, now, clear, airborne ? () => false : (x, z, youX, youZ, a) => seesYou(a, x, z, youX, youZ), (e: CombatEvent) => {
        if (e.kind === "shot") {
          if (e.hit) shotAt = true;
          const y0 = (e.who ? footing(e.who, e.x, e.z) : groundHeight(e.x, e.z)) + 1.4;
          const y1 = me.y + 1.2;
          theyShoot({ x: e.x, y: y0, z: e.z }, { x: e.toX + (e.hit ? 0 : 1.5), y: y1, z: e.toZ }, now);
        }
      }, opts.under && ((a, x, z) => {
        const to = opts.under!.way(a, x, z, player, youBelow);
        return to === player ? undefined : to; // (nothing between: straight at you)
      }));
      if (player.health < before) {
        player.health = Math.max(0, before - (before - player.health) * mods.resist);
        lastHurt = now;
        lastCause = shotAt ? "Shot by the police" : "Beaten up";
      }

      const seen = !airborne && astir().some((a) => {
        if (!a.police || a.down) return false;
        const at = pedestrianPose(a, graph);
        return Math.hypot(at.x - player.x, at.z - player.z) <= POLICE_SIGHT && seesYou(a, at.x, at.z, player.x, player.z);
      });
      const tracked = support.update(player.wantedLevel, me, airborne, seen, now, dt, (from, to) => clearAbove(from, to, opts.obstacles(), opts.tops?.(), groundHeight), (from, amount) => {
        theyShoot(from,{x:me.x,y:me.y+1,z:me.z},now);
        if (!invincible) {
          player.health=Math.max(0,player.health-amount*mods.resist);
          lastHurt=now;
          lastCause="Military response";
        }
      });
      units.update({
        stars: player.wantedLevel, me, vx: pace.x, vz: pace.z, now, dt, aloft: airborne,
        shoot(from, amount, hit) {
          theyShoot(from, { x: me.x + (hit ? 0 : 1.5), y: me.y + 1, z: me.z }, now);
          if (!hit || invincible) return;
          player.health = Math.max(0, player.health - amount * mods.resist);
          lastHurt = now;
          lastCause = "Shot by the army";
        },
      });
      vehicles = units.solids(me.x, me.z);
      police(dt, now, Math.hypot(pace.x, pace.z), airborne);
      if (!invincible && player.health < before) opts.wounds?.you({ x: me.x, y: me.y + 1, z: me.z }, before - player.health);
      stepWanted(wanted, dt, seen || !!tracked);
      stepHavoc(havoc, dt);

      if (now - lastHurt > REGEN_AFTER) player.health = Math.min(100, player.health + REGEN * mods.regen * dt);

      if (invincible) player.health = 100; // (shots and blows in the step above don't go through hurt)
      if (player.health <= 0 && !dying) goDown(lastCause);
      if (dying && !arrested) player.health = 0;

      bullets.update(now, camera.position);
    },
  };
}
