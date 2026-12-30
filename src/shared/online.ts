/**
 * Everyone in one world: each game keeps its own player, with their health, what they carry and their vehicles, and says
 * what they've done; here that's done to yours, and their vehicles are stood in your world as solid as any other
 * (loose.ts), dented, shot at and taken like them. The same for both games; together.ts carries it all there and back.
 */
import { type Blaze, BURNS } from "../combat/ablaze";
import type { Fire } from "../world/explosions";
import * as THREE from "three";
import { AIRCRAFT, type AircraftKind } from "../air/types";
import type { Aircraft } from "../air/flight";
import type { SoundName } from "../audio/catalogue";
import type { Deed } from "../combat/deeds";
import { placed, pointed } from "../combat/deeds";
import type { Target } from "../combat/mounted";
import type { HitBox } from "../combat/rays";
import type { Unit } from "../combat/pursuit";
import { type Aloft, theirAircraft } from "../combat/response";
import type { Rival } from "../combat/session";
import type { Actor } from "../npc/behaviour";
import type { Car } from "../player/car";
import { CAR_KINDS, type CarKind } from "../player/carKinds";
import { type Loose, fromSide, outOf } from "../player/loose";
import { plainVehicle } from "../player/plainVehicle";
import { type RoadDamage, STRETCH } from "../player/roadDamage";
import { OWN_BODIES } from "../player/vehicleMesh";
import { type CarSeen, CARS, carNow, wornNow } from "./sharedCars";
import { type StreetGame, createStreet } from "./sharedStreet";
import type { Listed } from "../ui/playerList";
import type { Landed } from "../ui/hitMark";
import type { Seen, Together } from "./together";

type V3 = { x: number; y: number; z: number };
const TOLD = 600; // metres from someone else that your vehicles are told of
const RUN_DOWN = 2.5, PER_SPEED = 3; // m/s that hurts, and how much for each (session.ts CAR_DAMAGE)
const CREDIT = 8; // seconds after a blow that it's what killed you
const PLANE = 260; // the harm an aircraft takes
const UNITS = 1_000_000, UP = 10; // their numbers, among your vehicles, of what's after you by road; and, below nought, in the air
const PANE = 0.6; // the share of a bullet that comes through your window
const KEEPS = 200; // metres: within which a vehicle's kept by whoever's nearest it (loose.ts FAR)
const MARKS = 250; // the most dents and holes told of at once: they're long
export const NAME_KEY = "ardudwy-name";
const LONGEST = 20; // letters in a name

/** What you've said you're to be called, kept for next time. */
export function nameKept(store: () => Pick<Storage, "getItem" | "setItem"> | undefined) {
  let name: string | undefined;
  try {
    name = store()?.getItem(NAME_KEY) || undefined;
  } catch { /* (nowhere to keep it) */ }
  return {
    get: () => name,
    /** Called that from now on; false if it's no name. */
    set(to: string): boolean {
      const said = to.replace(/[\p{C}\s:<>]+/gu, " ").trim().slice(0, LONGEST).trim();
      if (!said) return false;
      name = said;
      try {
        store()?.setItem(NAME_KEY, said);
      } catch { /* (only for now, then) */ }
      return true;
    },
  };
}

export type Yours = {
  wrecks: RoadDamage;
  combat: {
    hurt(amount: number, now: number, cause?: string): void;
    light(harm: number, now: number, cause: string): void;
    theirs(d: Deed & { is: "bullet" }, now: number): void;
    join(a: Actor): boolean;
    leave(a: Actor): void;
    /** What's after you, by road and in the air. */
    pursuers: { list(): readonly Unit[] };
    lost(u: Unit): void;
    aircraft(): readonly Aloft[];
    shotAloft(n: number, harm: number, now: number): void;
  };
  /** The people and the traffic, once there are any. */
  street?: Omit<StreetGame, "you" | "join" | "leave" | "aircraft">;
  mounted: { theirs(d: Deed & { is: "round" | "turn" | "burst" }, by: string, now: number, cause?: string): void };
  /** The combat's clock. */
  now: number;
  /** Where you are, and whether you can be hit (not in a vehicle with a body to it). */
  you: V3 & { open: boolean };
  /** Your own car, and whether you're in it; none while you're on a bike. */
  car?: { car: Car; kind: CarKind; paint: number; driven: boolean; burnt?: boolean };
  /** What you're flying. */
  plane?: Aircraft;
  /** Someone's taken your car: out of it, if you're in it. */
  carTaken(by: string): void;
};

export function createOnline(o: { others: Together; game: () => Yours | undefined; sound: (name: SoundName, at: V3) => void; tell: (line: string) => void;
  /** The fire on one of them who's alight (combat/ablaze.ts). */ blaze?: Blaze;
  /** Something of yours has landed on one of them (ui/hitMark.ts). */ landed?: (how: Landed) => void;
  /** Where what's in the air after the others is drawn. */ scene?: { add: (o: THREE.Object3D) => unknown; remove: (o: THREE.Object3D) => unknown } }) {
  const { others } = o;
  let playing: { of: NonNullable<Yours["street"]>; is: StreetGame } | undefined;
  const street = createStreet({ others, game: () => {
    const g = o.game(), s = g?.street;
    if (!g || !s) return undefined;
    // (asked many times a frame: made once)
    if (playing?.of.actors !== s.actors) playing = { of: s, is: { ...s, you: g.you, join: g.combat.join, leave: g.combat.leave, aircraft: g.combat.aircraft } };
    playing.is.you = g.you;
    return playing.is;
  } });
  const sky = o.scene && theirAircraft(o.scene), unitNumbers = new WeakMap<Unit, number>();
  let units = UNITS;
  const unitNumber = (u: Unit) => unitNumbers.get(u) ?? (unitNumbers.set(u, ++units), units);
  let clock = 0, planeHurt = 0, planeWas: Aircraft | undefined, blow: { by: string; how: string; at: number } | undefined;
  const numbers = new WeakMap<Loose, number>(), changed = new Map<number, { marks: number; at: number }>();
  let next = 0;
  /** Theirs, stood here; and those just taken or lost, that their game may still be saying are there. */
  const stood = new Map<string, Loose>(), left = new Map<string, number>(), ranDown = new Map<string, number>();
  /** What's on each of theirs, as last told; and how many marks the one stood here was last given. */
  const known = new Map<string, { marks: number; worn: NonNullable<CarSeen["worn"]> }>(), given = new WeakMap<Loose, number>();
  /** The fires on those of them who're alight. */
  const lit = new Map<string, Fire | undefined>();
  const numberOf = (l: Loose) => numbers.get(l) ?? (numbers.set(l, ++next), next);
  const keyOf = (l: Loose) => `${l.theirs!.by}/${l.theirs!.id}`;
  const name = (by: string) => others.nameOf(by);
  let kills = 0, deaths = 0; // yours, since you came
  const landed = (on: Seen | undefined) => on && !on.dead && o.landed?.(on.unhurt ? "none" : "hit");

  const drop = (key: string) => {
    const l = stood.get(key), loose = o.game()?.wrecks.loose;
    stood.delete(key);
    if (l && loose?.list().includes(l)) loose.gone(l);
  };
  /** One that whoever had it isn't telling of any more, though it's still there: they've left, or gone out of sight of it. It's
   * kept by whoever's by it (and has been here longest), as if it had been theirs all along: that's you, or it goes. */
  const inherited = (key: string, l: Loose): boolean => {
    const by = l.theirs!.by, them = others.here().find((x) => x.key === by), at = o.game()?.you, me = others.me();
    // (someone who's gone took the car they came in with them, if it still goes)
    if (left.has(key) || l.theirs!.worn || l.theirs!.id > UNITS || !at || !me || (l.theirs!.id === 0 && !l.burnt)) return false;
    const off = (p: { x: number; z: number }) => Math.hypot(p.x - l.x, p.z - l.z), place = (p: Seen) => ({ x: p.at[0], z: p.at[2] });
    if (off(at) > KEEPS || (them && off(place(them.now)) < KEEPS)) return false;
    return !others.here().some((x) => x.key !== by && x.came < me.came && off(place(x.now)) < KEEPS);
  };
  /** Struck by `by`: what's said of you if it's the end of you. */
  const struck = (by: string, how: string, harm: number, g: Yours) => {
    blow = { by, how, at: clock };
    // (a flamethrower's sets you alight: it's the burning that does it, if anything does)
    g.combat[how === "Flamethrower" && g.you.open ? "light" : "hurt"](harm, g.now, `Killed by ${name(by)}`);
  };
  const planeHit = (by: string, how: string, harm: number, g: Yours) => {
    if (!g.plane || g.plane.wrecked) return;
    if (g.plane !== planeWas) (planeWas = g.plane), (planeHurt = 0);
    blow = { by, how, at: clock };
    if ((planeHurt += harm) >= PLANE) g.plane.wrecked = true;
  };

  return {
    /** Your vehicles, for the others: your own car, and what you've knocked out of the traffic. */
    cars(): CarSeen[] | undefined {
      const g = o.game();
      if (!g) return undefined;
      const near = (p: { x: number; z: number }) => others.here().some(({ now }) => Math.hypot(now.at[0] - p.x, now.at[2] - p.z) < TOLD);
      let room = MARKS;
      const told = (id: number, marks: ReturnType<Loose["look"]["marks"]>): Pick<CarSeen, "marks" | "worn"> => {
        const c = changed.get(id);
        if (!c || c.marks !== marks.length) changed.set(id, { marks: marks.length, at: clock });
        // (what they are is long: sent when there's a new one, and now and then for whoever's just come)
        const since = clock - changed.get(id)!.at;
        const say = marks.length > 0 && (since < 1.5 || since % 4 < 0.4) && (room -= marks.length) >= 0;
        return { marks: marks.length, ...(say ? { worn: wornNow(marks) } : {}) };
      };
      const out: CarSeen[] = [];
      if (g.car && near(g.car.car)) {
        const { car, kind, paint, driven } = g.car, s = Math.sin(car.heading), c = Math.cos(car.heading);
        out.push({ id: 0, kind, paint, ...carNow({ ...car, roll: 0, camber: -car.roll, vx: -s * car.speed + c * car.slip, vz: -c * car.speed - s * car.slip, spin: car.spin ?? 0 }),
          ...(driven ? { driven } : {}), ...(car.damage >= 100 ? { is: g.car.burnt ? "burnt" as const : "alight" as const } : {}), ...told(0, g.wrecks.own.marks()) });
      }
      for (const u of g.combat.pursuers.list()) {
        if (out.length >= CARS || !near(u)) continue;
        const { x, z } = u.drawn.mesh.rotation;
        out.push({ id: unitNumber(u), kind: u.kind, paint: CAR_KINDS[u.kind].paint ?? 0xf1f3f4, ...carNow({ ...u, pitch: x, roll: 0, camber: z, vx: -Math.sin(u.heading) * u.speed, vz: -Math.cos(u.heading) * u.speed, spin: 0, damage: 0 }), ...(u.leaving ? {} : { lights: true }), marks: 0 });
      }
      for (const l of g.wrecks.loose.list()) {
        if (l.theirs || l.place || out.length >= CARS || !near(l)) continue;
        out.push({ id: numberOf(l), kind: l.kind, paint: l.colour, ...carNow(l), ...(l.burnt ? { is: "burnt" as const } : l.goesUp !== undefined ? { is: "alight" as const } : {}), ...(l.scale[2] > 1.05 ? { long: true } : {}), ...told(numberOf(l), l.look.marks()) });
      }
      return out;
    },

    /** Everyone's vehicles where they are now, and whether one's run you down. */
    step(dt: number) {
      clock += dt;
      street.step(dt);
      sky?.show(street.aircraft(), dt);
      for (const { key, now } of others.here()) if (now.alight && now.how !== "away") lit.set(key, o.blaze?.({ x: now.at[0], y: now.at[1], z: now.at[2] }, BURNS.lasts, lit.get(key)));
      for (const [key, fire] of lit) if (!others.here().some((t) => t.key === key && t.now.alight && t.now.how !== "away")) o.blaze?.({ x: 0, y: 0, z: 0 }, 0, fire), lit.delete(key);
      const g = o.game();
      if (!g) return;
      const { loose } = g.wrecks, seen = new Set<string>();
      for (const [k, until] of left) if (clock > until) left.delete(k);
      for (const them of others.here())
        for (const c of them.now.cars ?? []) {
          const key = `${them.key}/${c.id}`, worn = !!c.driven;
          // (just taken out from under them: gone from here, whatever their game's still saying)
          if (left.has(key) && worn && them.ride) them.ride.mesh.visible = false;
          if (left.has(key) || (worn && !them.ride?.body)) continue;
          seen.add(key);
          let l = stood.get(key);
          if (l && (!loose.list().includes(l) || l.kind !== c.kind || l.colour !== c.paint || !!l.theirs!.worn !== worn || (worn && l.drawn.mesh !== them.ride!.body))) drop(key), (l = undefined);
          if (!l) {
            const flash = () => {}, body = c.kind === "tank" && !worn ? OWN_BODIES.tank!() : undefined;
            const drawn = worn ? { mesh: them.ride!.body!, flash } : body ? { mesh: body, flash } : plainVehicle(c.kind, c.paint);
            l = loose.put({ kind: c.kind, colour: c.paint, x: c.at[0], z: c.at[2], heading: c.turn[0], drawn, theirs: { by: them.key, id: c.id, driven: worn, worn } }, c.long ? STRETCH : undefined);
            stood.set(key, l);
          }
          loose.follow(l, { x: c.at[0], y: c.at[1], z: c.at[2], heading: c.turn[0], pitch: c.turn[1], roll: c.turn[2], camber: c.lean, vx: c.go[0], vz: c.go[1], spin: c.go[2], damage: c.damage }, c.is);
          if (c.id > UNITS) l.drawn.flash(c.lights ? clock + c.id * 0.13 : undefined);
          if (c.worn) known.set(key, { marks: c.marks, worn: c.worn });
          const on = known.get(key), has = given.get(l) ?? 0;
          if (has !== c.marks && (!c.marks || on?.marks === c.marks)) {
            if (has || l.look.marks().length) l.look.mend();
            if (c.marks) l.look.wear(on!.worn);
            given.set(l, c.marks);
          }
          // run down by it
          const speed = Math.hypot(l.vx, l.vz);
          if (speed > RUN_DOWN && g.you.open && Math.abs(g.you.y - l.y) < 1.8 && clock > (ranDown.get(key) ?? 0) && fromSide(l, g.you) < 0.35) {
            ranDown.set(key, clock + 1);
            o.sound("bump", g.you);
            struck(them.key, "Run over", speed * PER_SPEED, g);
          }
        }
      for (const [key, l] of [...stood])
        if (!seen.has(key)) {
          if (loose.list().includes(l) && inherited(key, l)) stood.delete(key), Object.assign(l, { theirs: undefined, vx: 0, vz: 0, spin: 0 });
          else drop(key);
          known.delete(key);
        }
    },

    /** What another player's done. */
    deed(d: Deed, by: string) {
      const g = o.game(), me = others.me()?.key;
      if (d.is === "sound") return o.sound(d.name, { x: d.at[0], y: d.at[1], z: d.at[2] });
      if (d.is === "died") {
        if (d.by === me && me !== undefined) kills++, o.landed?.("kill");
        const killer = d.by === undefined ? undefined : d.by === me ? "You" : name(d.by);
        return o.tell(killer ? `${killer} killed ${name(by)} · ${d.how}` : `${name(by)} died · ${d.how}`);
      }
      if (!g) return;
      if (d.is === "bullet") return g.combat.theirs(d, g.now);
      if (d.is === "round" || d.is === "turn") return g.mounted.theirs(d, by, g.now);
      if (d.is === "burst") {
        const at = { x: d.at[0], y: d.at[1], z: d.at[2] }, { radius = 0, harm = 0 } = d, far = (p: V3) => Math.hypot(p.x - at.x, p.y - at.y, p.z - at.z);
        if (radius && far(g.you) < radius + 4) blow = { by, how: d.round === "flame" ? "Flamethrower" : "Blown up", at: clock };
        g.mounted.theirs(d, by, g.now, `Killed by ${name(by)}`);
        g.wrecks.blastYours(at, radius, harm);
        if (g.plane && far(g.plane) < 4 + radius * 0.4) planeHit(by, "Shot down", harm, g);
        return;
      }
      if (d.who !== me) return;
      if (d.is === "hit") return struck(by, d.how, d.harm, g);
      if (d.is === "took") {
        if (d.car === 0) return g.car && g.carTaken(name(by));
        const u = d.car > UNITS && g.combat.pursuers.list().find((x) => unitNumbers.get(x) === d.car);
        if (u) return g.combat.lost(u);
        const l = g.wrecks.loose.list().find((x) => numbers.get(x) === d.car);
        return l && g.wrecks.loose.gone(l);
      }
      const at = { x: d.at[0], y: d.at[1], z: d.at[2] }, way = { x: d.way[0], y: d.way[1], z: d.way[2] };
      if (d.car <= -UP) return g.combat.shotAloft(-UP - d.car, d.harm, g.now);
      if (d.car < 0) return planeHit(by, d.how, d.harm, g);
      if (d.car > UNITS) {
        const u = g.combat.pursuers.list().find((x) => unitNumbers.get(x) === d.car);
        return u && g.wrecks.shotUnit(u, at, way, d.harm);
      }
      if (d.car === 0) {
        const met = g.wrecks.shotYours(at, way, d.harm);
        if (g.car?.driven) blow = { by, how: d.how, at: clock }, met === "glass" && struck(by, d.how, d.harm * PANE, g);
        return;
      }
      const l = g.wrecks.loose.list().find((x) => numbers.get(x) === d.car);
      if (!l) return;
      const w = outOf(l, at), out = outOf(l, { x: at.x + way.x, y: at.y + way.y, z: at.z + way.z });
      g.wrecks.loose.shot(l, w, { x: out.x - w.x, y: out.y - w.y, z: out.z - w.z }, d.harm);
    },

    /** One of theirs shot here, or taken: for roadDamage.ts. `how`: what with. */
    shotTheirs: (how: () => string) => (l: Loose, at: V3, way: V3, harm: number) => {
      if (l.theirs!.driven) landed(others.here().find((x) => x.key === l.theirs!.by)?.now);
      others.did({ is: "dent", who: l.theirs!.by, car: l.theirs!.id, at: placed(at), way: pointed(way), harm, how: how() });
    },
    tookTheirs(l: Loose) {
      others.did({ is: "took", who: l.theirs!.by, car: l.theirs!.id });
      left.set(keyOf(l), clock + 3);
      stood.delete(keyOf(l));
    },

    /** The others who can be hit: on foot, or out in the open on something. */
    rivals: (): Rival[] => others.here().flatMap(({ key, now }) => {
      const on = now.ride, open = now.how !== "away" && !now.dead && (now.how !== "in" || on!.what === "bike" || on!.kind === "helibike");
      return open ? [{ x: now.at[0], y: now.at[1], z: now.at[2], hit: (harm: number, how: string) => (landed(now), others.did({ is: "hit", who: key, harm: Math.round(Math.min(500, harm) * 10) / 10, how })) }] : [];
    }),
    /** The people and traffic near you, the same for everyone (sharedStreet.ts); and all that's told of them and your
     * vehicles, for what's sent. */
    street,
    telling() {
      const s = street.tell();
      return { cars: this.cars(), score: this.score(), ...(s ? { street: s } : {}) };
    },

    /** Their aircraft, and what's after them, as a bullet meets them; and as a rocket does. */
    boxes: (how: () => string): HitBox[] => [...street.aircraft().flatMap((a): HitBox[] => {
      const mesh = sky?.model(a.key, a.n), { length, span } = AIRCRAFT[a.kind];
      return mesh ? [{ x: a.x, y: a.y - 1, z: a.z, heading: a.heading, length, width: Math.min(span, 4), height: 3.6, mesh, shot: (_at, _dir, harm) => void others.did({ is: "dent", who: a.key, car: -UP - a.n, at: [0, 0, 0], way: [0, 0, 1], harm, how: how() }) }] : [];
    }), ...others.here().flatMap(({ key, now, ride }): HitBox[] => {
      if (now.ride?.what !== "plane" || now.ride.kind === "helibike" || now.how !== "in" || !ride) return [];
      const { length, span } = AIRCRAFT[now.ride.kind as AircraftKind], [x, y, z] = now.ride.at, heading = new THREE.Euler().setFromQuaternion(ride.mesh.quaternion, "YXZ").y;
      return [{ x, y: y - 1.6, z, heading, length, width: span * 0.45, height: 3.6, mesh: ride.mesh, shot: (_at, _dir, harm) => (landed(now), void others.did({ is: "dent", who: key, car: -1, at: [0, 0, 0], way: [0, 0, 1], harm, how: how() })) }];
    })],
    targets: (): Target[] => others.here().flatMap(({ now }) => {
      if (now.ride?.what !== "plane" || now.how !== "in") return [];
      const [x, y, z] = now.ride.at;
      // (what goes off there, their own game's told of)
      return [{ x, y, z, r: Math.min(8, AIRCRAFT[now.ride.kind as AircraftKind].length * 0.45), theirs: true, wreck: () => {} }];
    }),

    /** What you've done, on its way to them: anything of yours going off by one of them has landed on them. */
    did(d: Deed) {
      if (d.is === "burst" && d.radius && d.harm && d.round !== "flame") {
        const by = others.here().map((x) => x.now).filter((n) => {
          const [x, y, z] = n.ride?.at ?? n.at;
          return n.how !== "away" && !n.dead && Math.hypot(x - d.at[0], y - d.at[1], z - d.at[2]) < d.radius! + (n.ride ? 1.5 : 0.5);
        });
        landed(by.find((n) => !n.unhurt) ?? by[0]);
      }
      others.did(d);
    },
    /** How many you've killed, and times you've died. */
    score: (): [number, number] => [kills, deaths],
    /** Everyone on the server, you first (ui/playerList.ts); nobody, if there's no server. */
    players(): Listed[] {
      const me = others.me(), you = o.game()?.you;
      if (!me) return [];
      return [{ name: me.name, you: true, kills, deaths }, ...others.everyone().map(({ name, now, last }): Listed => ({
        name, kills: last?.score?.[0] ?? 0, deaths: last?.score?.[1] ?? 0, ...(last?.dead ? { dead: true } : {}), ...(last?.unhurt ? { unhurt: true } : {}),
        ...(you && now ? { metres: Math.hypot((now.ride?.at ?? now.at)[0] - you.x, (now.ride?.at ?? now.at)[2] - you.z) } : {}),
      }))];
    },

    /** You've died: whoever last hit you did it, or `cause`. */
    died(cause: string) {
      const by = blow && clock - blow.at < CREDIT ? blow : undefined, me = others.me();
      blow = undefined;
      if (!me) return;
      deaths++;
      others.did({ is: "died", how: by?.how ?? cause, ...(by ? { by: by.by } : {}) });
      if (others.here().length) o.tell(by ? `${name(by.by)} killed you · ${by.how}` : `You died · ${cause}`);
    },
  };
}
export type Online = ReturnType<typeof createOnline>;
