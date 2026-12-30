import type { Alight } from "../combat/ablaze";
import { ARMY, SHOOT } from "../combat/wanted";
import { devastated, mendings } from "../world/devastation";
import { newRagdoll } from "./ragdoll";
import { type Pedestrian, type WalkGraph, draw, nearestNode, pedestrianPose } from "./pedestrians";

/** A pedestrian who can be hurt, frightened, angered, or is a police officer. */
export type Actor = Pedestrian & {
  health: number;
  /** flee: running from you; fight: coming at you with fists; chase: police after you. */
  mood?: "flee" | "fight" | "chase";
  /** Seconds until a frightened or angry pedestrian calms down. */
  moodLeft?: number;
  police?: boolean;
  /** Not of the ordinary police: armed police, who come at SWAT stars; or a soldier or airman, at a base or sent after
   * you, who sees you as they do, but fights you only at ARMY stars. */
  service?: "swat" | "army" | "raf";
  post?: {x:number;z:number};
  /** Time (s) when they can next punch or shoot. */
  readyAt?: number;
  /** On fire (combat/ablaze.ts). */
  alight?: Alight;
  /** An officer's number, the same in every game on the server; and who has the running of this one, if that's another
   * player's game (shared/sharedStreet.ts). `taken`: they're to be yours, for you've had to do with them. */
  id?: number;
  theirs?: { by: string; taken?: boolean };
};

/** The person being chased, punched and shot at. */
export type Player = { x: number; z: number; health: number; wantedLevel: number };

export type CombatEvent = { kind: "punch" | "shot"; x: number; z: number; toX: number; toZ: number; hit: boolean; /** Who did it. */ who?: Actor };

/** Where somebody can be, if not quite at (x, z). */
type Clear = (x: number, z: number, who: Actor) => { x: number; z: number };
/** Where somebody makes for, to get to you: you, or the way round to you first (an underpass's mouth). */
type Way = (who: Actor, x: number, z: number) => { x: number; z: number } | undefined;

const RUN = 4.5; // m/s, fleeing
const CHARGE = 4; // m/s, coming at you
const POLICE_RUN = 5;
const PUNCH_REACH = 1.3;
const PUNCH_DAMAGE = 8;
const PUNCH_EVERY = 1;
/** How each shoots: how far, how often (s), the harm and how many hit; and the distance they keep when they can. */
const ARMS = {
  police: { range: 35, every: 1.2, damage: 12, hits: 0.45, keep: 12 },
  swat: { range: 45, every: 0.9, damage: 10, hits: 0.55, keep: 10 },
  soldier: { range: 55, every: 0.8, damage: 10, hits: 0.5, keep: 16 },
};
/** Metres within which an officer can take hold of you. */
export const HOLD = 1.8;
const SIGHT_RANGE = 80; // metres: further off, an officer can't see you whatever's between
export const FLEE_TIME = 20;
export const FIGHT_TIME = 25;
const GIVE_UP = 60; // metres: an angry pedestrian gives up beyond this
const KNOCKED_OUT = 25; // seconds before someone knocked out is back, elsewhere
const RESPAWN_AWAY = 120; // metres from the player that the recovered reappear
const TOUGH = 0.25; // share of pedestrians who fight back

export function newPlayer(x: number, z: number): Player {
  return { x, z, health: 100, wantedLevel: 0 };
}

/** Take `amount` of health; at none they are knocked out. Returns whether that happened. */
export function damage(p: Actor, amount: number, from: { x: number; z: number }, graph: WalkGraph): boolean {
  if (p.down) return false;
  p.health = Math.max(0, p.health - amount);
  if (p.health > 0) return false;
  const at = pedestrianPose(p, graph);
  // knocked off their feet away from whoever hit them
  const dx = at.x - from.x;
  const dz = at.z - from.z;
  const d = Math.hypot(dx, dz) || 1;
  const blow = Math.min(4, 1.5 + amount * 0.04);
  p.down = {
    x: at.x,
    z: at.z,
    heading: Math.atan2(-dx, -dz),
    elapsed: 0,
    lasts: Infinity,
    rag: newRagdoll(at.x, 0, at.z, { x: (dx / d) * blow, y: 1, z: (dz / d) * blow }, Math.round(at.x * 31 + at.z * 17)),
  };
  delete p.free;
  delete p.mood;
  return true;
}

/**
 * Something alarming happened at (x, z): everyone within `radius` who is on
 * their feet either runs or, for the tough ones, comes at you. `rand` gives
 * numbers in [0, 1).
 */
export function alarm(actors: Actor[], graph: WalkGraph, x: number, z: number, radius: number, rand: () => number): void {
  for (const p of actors) {
    if (p.down || p.police || p.mood === "fight") continue;
    const at = pedestrianPose(p, graph);
    if (Math.hypot(at.x - x, at.z - z) > radius) continue;
    if (rand() < TOUGH) {
      p.mood = "fight";
      p.moodLeft = FIGHT_TIME;
    } else {
      p.mood = "flee";
      p.moodLeft = FLEE_TIME;
    }
    p.free = { x: at.x, z: at.z, heading: at.heading };
  }
}

/** Police officers placed on the network out of sight, 45 m to 120 m from (x, z) where possible. */
export function spawnPolice(graph: WalkGraph, x: number, z: number, count: number, seed: number): Actor[] {
  if (count <= 0) return [];
  const pool: number[] = [];
  let nearest = Infinity;
  const distanceSq = (n: number) => (graph.x(n) - x) ** 2 + (graph.z(n) - z) ** 2;
  for (let n = 0; n < graph.count; n++) {
    const d = distanceSq(n);
    if (d >= nearest && (d < 45 ** 2 || d > 120 ** 2)) continue;
    if (!graph.neighbours(n).length) continue;
    nearest = Math.min(nearest, d);
    if (d >= 45 ** 2 && d <= 120 ** 2) pool.push(n);
  }
  // Off the network, collect only the nearest paths. Large regions exceed the
  // native JS argument limit if all node distances are spread into Math.min.
  if (!pool.length && Number.isFinite(nearest)) {
    const limit = (Math.sqrt(nearest) + 200) ** 2;
    for (let n = 0; n < graph.count; n++) {
      if (distanceSq(n) <= limit && graph.neighbours(n).length) pool.push(n);
    }
  }
  if (!pool.length) return [];
  const out: Actor[] = [];
  let s = seed | 0;
  let r: number;
  for (let k = 0; k < count; k++) {
    [r, s] = draw(s);
    const n = pool[Math.floor(r * pool.length)];
    out.push({
      from: n,
      to: graph.neighbours(n)[0],
      t: 0,
      speed: 1.4,
      seed: s ^ (k + 1),
      health: 100,
      police: true,
      mood: "chase",
      free: { x: graph.x(n), z: graph.z(n), heading: 0 },
    });
  }
  return out;
}

function moveTowards(p: Actor, x: number, z: number, speed: number, stopAt: number, dt: number, clear: Clear) {
  const f = p.free!;
  const dx = x - f.x;
  const dz = z - f.z;
  const d = Math.hypot(dx, dz);
  f.heading = Math.atan2(-dx, -dz);
  if (d <= stopAt) return d;
  const step = Math.min(speed * dt, d - stopAt);
  const to = clear(f.x + (dx / d) * step, f.z + (dz / d) * step, p);
  f.x = to.x;
  f.z = to.z;
  return d - step;
}

/** Dead, where a bomb's been: nobody comes back to it, so there's nothing more to work out for them. (Kept on them, till
 * some of it's put back: a county of them, asked after one by one, was most of a frame on a console.) */
export function laidToRest(p: Actor): boolean {
  const down = p.down;
  if (!down || p.health > 0 || down.elapsed < KNOCKED_OUT) return false;
  if (down.rest === mendings()) return true;
  if (!devastated(down.x, down.z)) return false;
  down.rest = mendings();
  return true;
}

/**
 * Advance everyone who is frightened, angry, a police officer or knocked out.
 * People walking calmly are left to stepPedestrians. `clear` keeps them out of
 * buildings, `canSee` says whether one point can see another, and `emit` hears
 * every punch thrown and shot fired at the player.
 */
export function stepBehaviour(
  actors: Actor[],
  graph: WalkGraph,
  player: Player,
  dt: number,
  now: number,
  clear: Clear,
  canSee: (x0: number, z0: number, x1: number, z1: number, who: Actor) => boolean,
  emit: (e: CombatEvent) => void,
  way?: Way,
): void {
  for (const p of actors) {
    if (p.theirs) continue;
    if (p.down) {
      if (p.health <= 0 && p.down.elapsed >= KNOCKED_OUT && !laidToRest(p)) recover(p, graph, player);
      continue;
    }
    if (p.police) {
      stepPolice(p, player, dt, now, clear, canSee, emit, way);
      continue;
    }
    if (!p.mood || !p.free) continue;
    // (once you're wanted it's the police's business: only they fight you)
    if (p.mood === "fight" && player.wantedLevel > 0) {
      p.mood = "flee";
      p.moodLeft = FLEE_TIME;
    }
    p.moodLeft = (p.moodLeft ?? 0) - dt;
    const f = p.free;
    if (p.mood === "flee") {
      const dx = f.x - player.x;
      const dz = f.z - player.z;
      const d = Math.hypot(dx, dz) || 1;
      moveTowards(p, f.x + (dx / d) * 10, f.z + (dz / d) * 10, RUN, 0, dt, clear);
    } else {
      const round = way?.(p, f.x, f.z);
      const d = round ? moveTowards(p, round.x, round.z, CHARGE, 0, dt, clear) : moveTowards(p, player.x, player.z, CHARGE, PUNCH_REACH * 0.8, dt, clear);
      if (!round && d <= PUNCH_REACH && now >= (p.readyAt ?? 0)) {
        p.readyAt = now + PUNCH_EVERY;
        player.health = Math.max(0, player.health - PUNCH_DAMAGE);
        emit({ kind: "punch", x: f.x, z: f.z, toX: player.x, toZ: player.z, hit: true });
      }
      if (d > GIVE_UP) p.moodLeft = 0;
    }
    if (p.moodLeft <= 0) calmDown(p, graph);
  }
}

function stepPolice(
  p: Actor,
  player: Player,
  dt: number,
  now: number,
  clear: Clear,
  canSee: (x0: number, z0: number, x1: number, z1: number, who: Actor) => boolean,
  emit: (e: CombatEvent) => void,
  way?: Way,
): void {
  const f = p.free!;
  const soldier = p.service === "army" || p.service === "raf";
  // (an ordinary officer's stays in its holster till they're told to shoot)
  p.gun = soldier ? "assault_rifle" : p.service === "swat" ? "carbine" : player.wantedLevel >= SHOOT ? "pistol" : undefined;
  p.aims = false;
  if (player.wantedLevel === 0 || (soldier && player.wantedLevel < ARMY)) {
    // (a soldier stands guard, and leaves you to the police)
    if (p.post) {
      const x = p.post.x + Math.sin(now * .28 + p.seed) * 5;
      moveTowards(p, x, p.post.z, 1.3, .3, dt, clear);
      return;
    }
    // stood down: walk off
    const dx = f.x - player.x;
    const dz = f.z - player.z;
    const d = Math.hypot(dx, dz) || 1;
    moveTowards(p, f.x + (dx / d) * 10, f.z + (dz / d) * 10, 1.4, 0, dt, clear);
    return;
  }
  // up to SHOOT stars they want you alive: up to you, to stop you or take you in (combat/session.ts)
  const armed = player.wantedLevel >= SHOOT, arms = ARMS[soldier ? "soldier" : p.service === "swat" ? "swat" : "police"];
  // only near enough to see you is worth the (costly) line-of-sight check
  const sees = armed && Math.hypot(f.x - player.x, f.z - player.z) <= SIGHT_RANGE && canSee(f.x, f.z, player.x, player.z, p);
  const round = sees ? undefined : way?.(p, f.x, f.z);
  const d = round ? moveTowards(p, round.x, round.z, POLICE_RUN, 0, dt, clear) : moveTowards(p, player.x, player.z, POLICE_RUN, sees ? arms.keep : HOLD * 0.6, dt, clear);
  p.aims = sees && d <= arms.range;
  if (!sees || d > arms.range || now < (p.readyAt ?? 0)) return;
  p.readyAt = now + arms.every;
  let r: number;
  [r, p.seed] = draw(p.seed);
  const hit = r < arms.hits;
  if (hit) player.health = Math.max(0, player.health - arms.damage);
  emit({ kind: "shot", x: f.x, z: f.z, toX: player.x, toZ: player.z, hit, who: p });
}

/** They walk on, from where they are. `nearest`: a quicker way to the nearest point of the paths. */
export function calmDown(p: Actor, graph: WalkGraph, nearest = (x: number, z: number) => nearestNode(graph, x, z)): void {
  const f = p.free;
  delete p.mood;
  delete p.moodLeft;
  if (!f) return;
  const n = nearest(f.x, f.z);
  if (n !== undefined) {
    p.from = n;
    p.to = graph.neighbours(n)[0];
    p.t = 0;
  }
  p.shown = { x: f.x, z: f.z }; // they walk back to the path from where they are
  delete p.free;
}

/** Put on the paths somewhere well away from (x, z). */
export function sendFar(p: Actor, graph: WalkGraph, away: { x: number; z: number }): void {
  let r: number;
  for (let tries = 0; tries < 50; tries++) {
    [r, p.seed] = draw(p.seed);
    const n = Math.floor(r * graph.count);
    if (graph.neighbours(n).length === 0) continue;
    if (Math.hypot(graph.x(n) - away.x, graph.z(n) - away.z) < RESPAWN_AWAY && tries < 49) continue;
    p.from = n;
    p.to = graph.neighbours(n)[0];
    p.t = 0;
    break;
  }
  delete p.shown;
}

function recover(p: Actor, graph: WalkGraph, player: Player): void {
  sendFar(p, graph, player);
  p.health = 100;
  delete p.down;
  delete p.mood;
  // an officer is never on the paths: he gets up where he's put, standing (without a place, stepPolice fails)
  if (p.police) p.free = { x: graph.x(p.from), z: graph.z(p.from), heading: 0 };
  else delete p.free;
}
