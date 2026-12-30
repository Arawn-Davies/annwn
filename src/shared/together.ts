/**
 * Playing with others: whoever's on the same server (server/together.ts) is in your world and you in theirs, whatever
 * each is playing on. A few times a second a game says how its player is (`Seen`) and hears how the rest are; between
 * times each is drawn a moment behind, on the way from where they were to where they are. The same in the web game and
 * the ports, which only carry the text there and back.
 *
 * Here it's the players: where they are, what they look like, hold, ride, fly, fire and say; and the time of day and the
 * weather. What they do to each other, and their vehicles, are online.ts's; the people, the traffic and the police
 * sharedStreet.ts's; and what's become of the world, for whoever comes later too, sharedWorld.ts's.
 */
import * as THREE from "three";
import { rideHoverbike } from "../air/hoverbikeMesh";
import { buildPlaneMesh, showGear, spinPropeller, swivelNozzles } from "../air/planeMesh";
import { buildCanopy } from "../air/airport";
import type { Aircraft } from "../air/flight";
import { AIRCRAFT, type AircraftKind } from "../air/types";
import { BOATS, type BoatKind } from "../boats/boat";
import { buildBoat } from "../boats/boatModel";
import { type Deed, type Done, MOST, deedsFrom } from "../combat/deeds";
import { buildWeaponMesh } from "../combat/weaponMesh";
import { WEAPONS } from "../combat/weapons";
import { BIKE_SEAT, buildBikeMesh, crankAfter, riderTargets, turnBike, wheelAfter } from "../items/bikeMesh";
import { BMX_BARS, BMX_WHEEL, buildBmxMesh } from "../items/bmxMesh";
import { buildJetpack, showJetpack } from "../items/jetpack";
import { buildMotorbikeMesh, turnMotorbike } from "../items/motorbikeMesh";
import { motorbikeTargets } from "../items/motorbikes";
import { type Appearance, appearanceFrom } from "../npc/appearance";
import { type Tailored, dressPlayer } from "../npc/tailor";
import { buildHumanFigure } from "../npc/human";
import { createLocomotion } from "../npc/locomotion";
import { CAR_KINDS, type CarKind } from "../player/carKinds";
import { seatOf, shadeOf } from "../player/carMesh";
import { showNitro } from "../player/nitroFx";
import { plainVehicle } from "../player/plainVehicle";
import { OWN_BODIES } from "../player/vehicleMesh";
import { POSE_SIZE } from "../player/poses";
import type { Region } from "../region/api";
import type { JoinedOn } from "../region/joinedPack";
import { contactShade } from "../render/contactShade";
import type { MapMarker } from "../ui/minimap";
import { type CarSeen, carsFrom, mixCars } from "./sharedCars";
import type { SharedWorld } from "./sharedWorld";
import { type StreetHeard, type StreetSeen, streetFrom } from "./sharedStreet";
import { type Clock, type Weather, type WeatherKind, WEATHERS } from "../world/sky";

type Vec = [number, number, number];
type Turn = [number, number, number, number];
/** What someone's in or on. `at`, `turn`: the vehicle's own, as it's drawn. */
export type Ride = {
  what: "car" | "bike" | "plane" | "boat";
  kind: string;
  paint?: number;
  at: Vec;
  turn: Turn;
  /** How hard its engine's pulling, 0 to 1. */
  power?: number;
  /** An aircraft's: its wheels up, and its nozzles turned down (0 to 1). */
  gearUp?: boolean;
  nozzles?: number;
  boosting?: boolean;
  /** A tank's: how far round its turret is, and how far up its gun (combat/mounted.ts). */
  turret?: [round: number, up: number];
};
const HOWS = ["walk", "swim", "glide", "seat", "in", "away"] as const;
/** How a player is, for the others to draw. `away`: not anywhere the others can see (on a train of their own). */
export type Seen = {
  /** Whose metres `at` is in: the first of the regions their map's made of. */
  map: string;
  how: (typeof HOWS)[number];
  at: Vec;
  /** The way they're looking: round, and up or down. */
  yaw: number;
  pitch: number;
  aiming?: boolean;
  held?: string;
  /** Falling, rolling, flying a jetpack: the pose, and how much of it (player/poses.ts). */
  body?: number[];
  much?: number;
  /** A jetpack on: how hard it's pushing, 0 to 1. */
  jet?: number;
  ride?: Ride;
  /** Killed, and not up yet. */
  dead?: boolean;
  /** On fire. */
  alight?: boolean;
  /** Nothing hurts them (God Mode); and how many of the others they've killed, and times they've died. */
  unhurt?: boolean;
  score?: [kills: number, deaths: number];
  /** The vehicles their game has the running of: their own, and what's been knocked out of the traffic (online.ts). */
  cars?: CarSeen[];
  /** The people and the traffic near you both that their game has the running of (sharedStreet.ts). */
  street?: StreetSeen;
};

const BIKES = ["bike", "motorbike", "bmx"];
const KINDS: Record<Ride["what"], (kind: string) => boolean> = {
  car: (k) => Object.hasOwn(CAR_KINDS, k),
  bike: (k) => BIKES.includes(k),
  plane: (k) => Object.hasOwn(AIRCRAFT, k),
  boat: (k) => Object.hasOwn(BOATS, k),
};
const FAR = 1e6; // metres: further than any map goes

/** What another game said, or undefined if it isn't what a game says: nothing from outside is taken on trust. */
export function seenFrom(raw: unknown): Seen | undefined {
  const s = raw as Partial<Seen> | null;
  if (!s || typeof s !== "object") return undefined;
  const list = (v: unknown, n: number, most: number): v is number[] => Array.isArray(v) && v.length === n && v.every((x) => typeof x === "number" && Math.abs(x) <= most);
  const part = (v: unknown) => (typeof v === "number" && v >= 0 && v <= 1 ? v : 0);
  if (typeof s.map !== "string" || !HOWS.includes(s.how as Seen["how"]) || !list(s.at, 3, FAR) || !list([s.yaw, s.pitch], 2, FAR)) return undefined;
  const out: Seen = { map: s.map, how: s.how!, at: [...s.at] as Vec, yaw: s.yaw!, pitch: Math.max(-1.6, Math.min(1.6, s.pitch!)) };
  if (s.aiming === true) out.aiming = true;
  if (typeof s.held === "string" && WEAPONS.some((w) => w.id === s.held)) out.held = s.held;
  if (list(s.body, POSE_SIZE, 1000)) (out.body = [...s.body]), (out.much = part(s.much));
  if (typeof s.jet === "number") out.jet = part(s.jet);
  const r = s.ride;
  if (r && typeof r === "object") {
    if (!Object.hasOwn(KINDS, r.what) || typeof r.kind !== "string" || !KINDS[r.what](r.kind) || !list(r.at, 3, FAR) || !list(r.turn, 4, 1.01)) return undefined;
    out.ride = { what: r.what, kind: r.kind, at: [...r.at] as Vec, turn: [...r.turn] as Turn, power: part(r.power), nozzles: part(r.nozzles), gearUp: r.gearUp === true, boosting: r.boosting === true };
    if (Number.isInteger(r.paint) && r.paint! >= 0 && r.paint! <= 0xffffff) out.ride.paint = r.paint;
    if (r.kind === "tank" && list(r.turret, 2, 100)) out.ride.turret = [r.turret[0], r.turret[1]];
  }
  if (out.how === "in" && !out.ride) return undefined;
  if (s.dead === true) out.dead = true;
  if (s.alight === true) out.alight = true;
  if (s.unhurt === true) out.unhurt = true;
  if (list(s.score, 2, 1e6) && s.score.every((n) => Number.isInteger(n) && n >= 0)) out.score = [s.score[0], s.score[1]];
  const cars = carsFrom(s.cars);
  if (cars.length) out.cars = cars;
  const street = streetFrom(s.street);
  if (street) out.street = street;
  return out;
}

const round = (v: number, per: number) => Math.round(v * per) / per;
const vec = (v: { x: number; y: number; z: number }): Vec => [round(v.x, 100), round(v.y, 100), round(v.z, 100)];
/** What you're in or on, from how it's drawn. */
export function rideOf(what: Ride["what"], kind: string, mesh: THREE.Object3D, more: Partial<Ride> = {}): Ride {
  const q = mesh.quaternion, turret = kind === "tank" ? mesh.getObjectByName("turretMount") : undefined, gun = turret?.getObjectByName("gunMount");
  if (turret && gun) more = { ...more, turret: [round(turret.rotation.y, 1000), round(gun.rotation.x, 1000)] };
  return { what, kind, at: vec(mesh.position), turn: [q.x, q.y, q.z, q.w].map((v) => round(v, 1e4)) as Turn, ...more };
}
/** You, on foot or sat in something without walls, from how you're drawn. */
export const footOf = (at: { x: number; y: number; z: number }, yaw: number, pitch: number) => ({ at: vec(at), yaw: round(yaw, 1000), pitch: round(pitch, 1000) });
export const poseOf = (body: number[], much: number): Pick<Seen, "body" | "much"> => (much > 0.01 ? { body: body.map((v) => round(v, 1000)), much: round(much, 100) } : {});

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const mixAngle = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
const mixAll = <T extends number[]>(a: T, b: T, k: number) => a.map((v, i) => mix(v, b[i], k)) as T;
const Q = new THREE.Quaternion(), Q2 = new THREE.Quaternion();
const sameRide = (a?: Ride, b?: Ride) => a?.what === b?.what && a?.kind === b?.kind && a?.paint === b?.paint;
/** `k` of the way from `a` to `b`. (Not across a jump: from one place to another by /tp, or into a car across the road.) */
export function between(a: Seen, b: Seen, k: number, apart: number): Seen {
  const out = onTheWay(a, b, k, apart);
  return a.map === b.map && (a.cars || b.cars) ? { ...out, cars: mixCars(a.cars, b.cars, k) } : out;
}
function onTheWay(a: Seen, b: Seen, k: number, apart: number): Seen {
  const from = a.ride ?? a, to = b.ride ?? b, far = Math.hypot(to.at[0] - from.at[0], to.at[1] - from.at[1], to.at[2] - from.at[2]);
  if (a.map !== b.map || a.how !== b.how || !sameRide(a.ride, b.ride) || far > 30 + 700 * apart) return k < 1 ? a : b;
  const out: Seen = { ...b, at: mixAll(a.at, b.at, k), yaw: mixAngle(a.yaw, b.yaw, k), pitch: mix(a.pitch, b.pitch, k) };
  if (a.body && b.body) (out.body = mixAll(a.body, b.body, k)), (out.much = mix(a.much ?? 0, b.much ?? 0, k));
  if (a.ride && b.ride) {
    Q.fromArray(a.ride.turn).normalize().slerp(Q2.fromArray(b.ride.turn).normalize(), k);
    out.ride = { ...b.ride, at: mixAll(a.ride.at, b.ride.at, k), turn: [Q.x, Q.y, Q.z, Q.w] };
    const t = a.ride.turret, u = b.ride.turret;
    if (t && u) out.ride.turret = [mixAngle(t[0], u[0], k), mix(t[1], u[1], k)];
  }
  return out;
}

const NEAR = 2500; // metres: someone this near is told of often
const OFTEN = 0.1, SELDOM = 0.5, ALONE = 1.5; // seconds between
const GONE = 12; // seconds without a word, and they've gone
const DRAWN = 1500; // metres
export const COLOUR = "#ffb3f0"; // (what they say, and their names)
const ALONE_COLOUR = "#ffd98a"; // (what's said to you and nobody else)

type Answer = { me?: string; world?: unknown; came?: unknown; day?: { time?: unknown; sky?: unknown; n?: unknown; first?: unknown }; you?: string; /** It doesn't know what you look like. */ lookless?: boolean; last?: number; said?: ([number, string, string] | [number, string, string, true])[]; others?: { id: string; name: string; came?: unknown; t: number; s: unknown; v: number; look?: unknown }[] };
type Line = [text: string, colour: string];
/** Something said: to everyone, or to one of them. */
type Said = string | { to: string; text: string };

type Other = {
  name: string;
  /** What they've done that hasn't been seen yet, and the last there's been. */
  doing: Done[];
  done: number;
  heard: number;
  /** How they've been lately, by their own clock; how far that is behind ours; how much later than that they're drawn, so
   * that there's always somewhere they're on the way to; and how far behind they're being drawn, coming to that gently. */
  was: { t: number; s: Seen }[];
  off: number;
  late: number;
  behind?: number;
  /** How they are now, on our map. */
  now?: Seen;
  /** Which to come to the server they were; and the people and traffic of theirs. */
  came: number;
  street?: StreetHeard;
  /** Which of their looks they're in, and which they should be. */
  v: number;
  wants: number;
  body?: Body;
};
type Body = ReturnType<typeof embody>;

/** Someone else's figure, and whatever they're in or on. */
function embody(add: (o: THREE.Object3D) => void, remove: (o: THREE.Object3D) => void) {
  const figure = buildHumanFigure(4242, true, true), walk = createLocomotion(figure), g = figure.group;
  const canopy = buildCanopy(), pack = buildJetpack();
  g.add(canopy);
  g.getObjectByName("torso")!.parent!.add(pack);
  g.traverse((o) => void (o.castShadow = true));
  add(g);
  // (on top of what's drawn there, with the shade under them, as you are: contactShade.ts)
  const shades: THREE.Object3D[] = [], shaded = { add: (o: THREE.Object3D) => (shades.push(o), add(o)) };
  const feet = contactShade(shaded, false), wheels = contactShade(shaded, true);
  let ride: { of: Ride; mesh: THREE.Object3D; flash?: (seconds: number | undefined) => void; /** A car's, without whoever's in it. */ body?: THREE.Group } | undefined;
  let top = 0; // how high what they're in is
  let held = "fists", clock = 0, stroke = 0, crank = 0, wheel = 0, dressing: ReturnType<typeof dressPlayer> | undefined;
  let dressed = false; // (till they first are, it's nobody's body, and not shown)
  const last = new THREE.Vector3(NaN);
  const build = (r: Ride): NonNullable<typeof ride> => {
    // (its turret turns, so it isn't drawn all in one as the others are)
    if (r.kind === "tank") {
      const body = OWN_BODIES.tank!();
      body.traverse((o) => void (o.castShadow = true));
      return { of: r, mesh: new THREE.Group().add(body), body };
    }
    if (r.what === "car") {
      const { mesh, flash } = plainVehicle(r.kind as CarKind, r.paint);
      return { of: r, mesh: new THREE.Group().add(mesh), flash, body: mesh };
    }
    const mesh = r.what === "plane" ? buildPlaneMesh(r.kind as AircraftKind) : r.what === "boat" ? buildBoat(r.kind as BoatKind)
      : r.kind === "motorbike" ? buildMotorbikeMesh(r.paint, true) : r.kind === "bmx" ? buildBmxMesh(r.paint, true) : buildBikeMesh(r.paint, true);
    return { of: r, mesh };
  };
  return {
    group: g,
    top: () => top,
    /** What they're in or on, as it's drawn. */
    ride: () => ride,
    /** What to put on them, a piece at a time. */
    dress(a: Appearance) {
      dressing = dressPlayer(a, (globalThis as { tailored?: Tailored }).tailored, g);
    },
    /** On with dressing them: false when there's nothing to do (for now). */
    work(): boolean {
      const now = dressing?.();
      if (now === "done") (dressing = undefined), (dressed = true);
      return now === "more";
    },
    pose(s: Seen, shown: boolean, dt: number, floor: World["floor"], lift?: World["lift"]) {
      clock += dt;
      for (const o of shades) o.visible = false;
      if (!sameRide(ride?.of, s.ride)) {
        if (ride) remove(ride.mesh), g.parent === ride.mesh && (ride.mesh.remove(g), add(g));
        ride = s.ride && build(s.ride);
        top = ride ? new THREE.Box3().setFromObject(ride.mesh).max.y : 0;
        if (ride) add(ride.mesh);
      }
      const astride = ride?.of.kind === "helibike", bike = ride?.of.what === "bike", car = ride?.of.what === "car";
      const seen = shown && s.how !== "away";
      // (nobody's seen in a vehicle with a body of its own, or an aircraft: as you aren't in yours)
      g.visible = seen && dressed && (s.how !== "in" || astride || bike || (car && !CAR_KINDS[ride!.of.kind as CarKind].own));
      const inside = s.how === "in" && (bike || car) ? ride!.mesh : undefined;
      if (inside ? g.parent !== inside : ride && g.parent === ride.mesh) {
        g.removeFromParent();
        g.rotation.set(0, 0, 0);
        if (inside) inside.add(g);
        else add(g);
      }
      if (ride && s.ride) {
        const m = ride.mesh, r = s.ride;
        m.visible = seen;
        const gone = Math.hypot(r.at[0] - m.position.x, r.at[2] - m.position.z);
        m.position.set(...r.at);
        m.quaternion.set(...r.turn);
        showNitro(m, !!r.boosting, clock);
        if (r.turret) {
          m.getObjectByName("turretMount")!.rotation.y = r.turret[0];
          m.getObjectByName("gunMount")!.rotation.x = r.turret[1];
        }
        ride.flash?.(s.how === "in" ? clock : undefined);
        if (r.what === "plane") {
          spinPropeller(m, r.power ? Math.max(0.1, r.power) : 0, dt);
          swivelNozzles(m, r.nozzles ?? 0);
          showGear(m, !r.gearUp);
        } else if (bike && gone < 10) {
          crank = crankAfter(crank, gone);
          wheel = wheelAfter(wheel, gone, r.kind === "bmx" ? BMX_WHEEL : undefined);
          if (r.kind === "motorbike") turnMotorbike(m, wheel);
          else turnBike(m, crank, wheel);
        }
        if (car && seen) wheels(m, floor, true, lift, shadeOf(r.kind as CarKind));
      }
      canopy.visible = s.how === "glide";
      showJetpack(pack, s.jet !== undefined, s.jet ?? 0, clock);
      if (!g.visible) return;
      const weapon = s.held ?? "fists";
      if (weapon !== held) {
        held = weapon;
        figure.hold(buildWeaponMesh(weapon), WEAPONS.find((w) => w.id === weapon)?.slot !== "melee");
      }
      if (inside) {
        g.position.set(...(bike ? [0, BIKE_SEAT.y, BIKE_SEAT.z] as Vec : seatOf(ride!.of.kind as CarKind)));
        if (car) figure.sit();
        else figure.ride(ride!.of.kind === "motorbike" ? motorbikeTargets() : riderTargets(crank, ride!.of.kind === "bmx" ? BMX_BARS : undefined));
        last.setX(NaN);
        return;
      }
      if (astride && s.how === "in") {
        const e = new THREE.Euler().setFromQuaternion(ride!.mesh.quaternion, "YXZ"), p = ride!.mesh.position;
        rideHoverbike(figure, { x: p.x, y: p.y, z: p.z, pitch: e.x, heading: e.y, roll: -e.z } as Aircraft);
        last.setX(NaN);
        return;
      }
      // (their ground may be drawn a hand's breadth off ours: their feet go on ours)
      const under = s.how === "walk" && !s.body ? floor(s.at[0], s.at[2], s.at[1]) : NaN, y = Math.abs(under - s.at[1]) < 0.45 ? under : s.at[1];
      const dx = Number.isNaN(last.x) ? 0 : s.at[0] - last.x, dz = Number.isNaN(last.x) ? 0 : s.at[2] - last.z;
      last.set(s.at[0], y, s.at[2]);
      g.position.copy(last);
      g.rotation.set(0, s.yaw, 0);
      if (s.how === "swim") figure.swim((stroke += dt * (Math.hypot(dx, dz) > 1e-4 ? 4 : 1.5)));
      else if (s.how === "glide") figure.glide(clock);
      else if (s.how === "seat") figure.seat();
      else {
        walk(dx, dz, dt, s.pitch, !!s.aiming, s.yaw);
        if (s.body) figure.body(s.body, s.much ?? 1);
        feet(g, floor, true, lift);
      }
    },
    hide() {
      for (const o of [g, ride?.mesh, ...shades]) if (o) o.visible = false;
    },
    remove() {
      if (ride) remove(ride.mesh);
      for (const o of shades) remove(o);
      g.removeFromParent();
      remove(g);
      dressing = undefined;
    },
  };
}

export type World = {
  add: (o: THREE.Object3D) => void;
  remove: (o: THREE.Object3D) => void;
  /** Where another map's metres are on ours, or undefined if it isn't joined on to it. */
  placeOf: (map: string) => { x: number; z: number } | undefined;
  /** The floor by a height, and how far over it what's drawn there is (underfoot.ts). */
  floor: (x: number, z: number, y?: number) => number;
  lift?: (x: number, z: number, floor: number) => number;
  /** This game's clock and weather, that everyone's are kept to; `fast`: its time isn't going at the usual rate (God Mode). */
  sky?: () => { clock: Clock; weather: Weather; fast: boolean } | undefined;
  /** What you've said you're to be called, if not what the server knows you as. */
  called?: () => string | undefined;
  /** What's become of the world you're all in (sharedWorld.ts): it goes with the rest. */
  world?: Pick<SharedWorld, "out" | "heard" | "unheard" | "left">;
  /** Something another player (`by`: which) has done, to be seen and heard: now, and where it is on this map. */
  deed?: (d: Deed, by: string) => void;
};

/** Where another map's metres are on the one played: the map `mine`, with `joins` joined on to it. */
export function placeOnMap(map: string, mine: string, joins: readonly JoinedOn[], packs: Record<string, Pick<Region, "joins">>): { x: number; z: number } | undefined {
  if (map === mine) return { x: 0, z: 0 };
  const on = joins.find((j) => j.region === map), under = Object.hasOwn(packs, map) ? packs[map].joins?.find((j) => j.region === mine) : undefined;
  return on ? { x: on.x, z: on.z } : under && { x: -under.x, z: -under.z };
}

/** A deed, on this map: theirs may begin somewhere else (`to`, placeOnMap's). */
function moved<D extends Deed>(d: D, to: { x: number; z: number }): D {
  const out = { ...d } as Record<string, unknown>;
  for (const k of ["from", "to", "at"]) if (Array.isArray(out[k])) out[k] = [out[k][0] + to.x, out[k][1], out[k][2] + to.z];
  return out as D;
}

/** The others on your server. */
export function createTogether({ add, remove, placeOf, floor, lift, sky, deed, called, world }: World) {
  const others = new Map<string, Other>();
  // (this game, this time: the same person on two computers is two of them)
  const id = Math.floor(Math.random() * 2 ** 48).toString(36);
  let clock = 0, next = 0, asked = -1, you = "", key = "", came = Infinity, after = -1, saying: Said[] = [], sending: Said[] = [];
  let look = "", v = 0, greeted = false, joined = false;
  // what you've done lately, sent till everyone's had time to hear of it
  const done: Done[] = [];
  let deeds = 0;
  // the time and the weather as they were a frame ago: changed by hand (not by going on), it's changed for everyone
  let was: { time: number; next: WeatherKind } | undefined, led = false, leading = false, told = -1;
  const total = (c: Clock) => (c.day ?? 0) * 1440 + c.minutes;
  const watchDay = (dt: number) => {
    const s = sky?.();
    if (!s) return;
    const time = total(s.clock), { kind, next: to, blend } = s.weather;
    if (was && told >= 0 && (Math.abs(time - was.time) > 1 + dt || (blend >= 1 && kind !== was.next))) led = true;
    if (s.fast && told >= 0) led = true;
    was = { time, next: to };
  };
  const hearDay = (d: Answer["day"]) => {
    const s = sky?.();
    if (!s || !d || typeof d !== "object" || typeof d.time !== "number" || !(d.time >= 0 && d.time < 1e9)) return;
    // (changed here since that was asked: what it says is from before)
    if (led) return;
    if (Math.abs(total(s.clock) - d.time) > 0.25) {
      s.clock.day = Math.floor(d.time / 1440);
      s.clock.minutes = d.time - s.clock.day * 1440;
    }
    const [kind, to, blend, left] = Array.isArray(d.sky) ? d.sky : [], known = (k: unknown): k is WeatherKind => WEATHERS.includes(k as WeatherKind);
    if ((!d.first || d.n !== told) && known(kind) && known(to) && typeof blend === "number" && blend >= 0 && blend <= 1 && typeof left === "number") Object.assign(s.weather, { kind, next: to, blend, left });
    told = Number(d.n) || 0;
    was = { time: total(s.clock), next: s.weather.next };
  };

  const drop = (key: string) => {
    others.get(key)?.body?.remove();
    others.delete(key);
  };
  return {
    /**
     * Time going on by `dt` seconds, with you as you are now (undefined: not in the game yet), in your clothes: what to
     * send the server, or "" (nothing yet, or it hasn't answered the last). `more`: the rest of what's to be said of you,
     * worked out only when it's sent.
     */
    next(dt: number, me: Seen | undefined, wearing: Appearance, more?: () => Partial<Seen>): string {
      clock += dt;
      joined = true;
      // (at the title, a saved game's opened with its own time: that isn't changing it)
      if (me) watchDay(dt);
      else (was = undefined), (told = -1), (led = false);
      if (!me && greeted) {
        // (gone to the title: everyone's told straight away)
        for (const k of [...others.keys()]) drop(k);
        greeted = false;
        you = "";
        asked = clock;
        world?.left();
        return JSON.stringify({ id, bye: true });
      }
      if (!me || clock < next || (asked >= 0 && clock - asked < 20)) return "";
      const worn = JSON.stringify(wearing);
      const fresh = worn !== look;
      if (fresh) (look = worn), v++;
      let nearest = Infinity;
      for (const o of others.values()) if (o.now) nearest = Math.min(nearest, Math.hypot(o.now.at[0] - me.at[0], o.now.at[2] - me.at[2]));
      next = clock + (nearest < NEAR ? OFTEN : others.size ? SELDOM : ALONE);
      if (saying.length) next = Math.min(next, clock + OFTEN);
      asked = clock;
      sending = saying;
      saying = [];
      while (done.length > MOST || (done.length && clock - done[0].t > (nearest < NEAR ? 1.2 : 3))) done.shift();
      const s = sky?.();
      leading = led;
      led = false;
      const day = s && { time: round(total(s.clock), 1000), sky: [s.weather.kind, s.weather.next, round(s.weather.blend, 1000), round(s.weather.left, 10)], n: Math.max(0, told), ...(leading ? { lead: true } : {}) };
      // (looks are long, and hardly change: sent when they do, or when it's a new server; asked for when they're not known)
      const want = [...others].filter(([, o]) => o.wants && o.v !== o.wants).map(([k]) => k);
      const name = called?.(), all = world?.out();
      return JSON.stringify({ id, t: round(clock, 1000), ...(all ? { world: all } : {}), ...(name ? { name } : {}), s: { ...me, ...more?.(), ...(done.length ? { did: done } : {}) }, v, after, ...(day ? { day } : {}), ...(fresh || !you ? { look: wearing } : {}), ...(want.length ? { want } : {}), ...(sending.length ? { say: sending } : {}) });
    },
    /** What the server answered (`status` 0: nothing): lines for the chat. */
    heard(status: number, text: string): Line[] {
      asked = -1;
      let a: Answer | null = null;
      if (status === 200)
        try {
          a = JSON.parse(text) as Answer;
        } catch { /* (not our server) */ }
      if (!a || !Array.isArray(a.others)) {
        // (what was being said is said again; the server may have started afresh, and know nothing of you)
        saying = [...sending, ...saying].slice(-20);
        sending = [];
        next = clock + 3;
        you = "";
        world?.unheard();
        led ||= leading;
        return [];
      }
      sending = [];
      const lines: Line[] = [], first = !greeted;
      const was = you;
      you = typeof a.you === "string" ? a.you : "You";
      if (typeof a.me === "string") key = a.me;
      came = Number(a.came) || Infinity;
      // (said already, if it's what you asked for: /name)
      if (was && was !== you && you !== called?.()) lines.push([`You're ${you} now`, COLOUR]);
      greeted = true;
      if (a.lookless === true) look = "";
      hearDay(a.day);
      world?.heard(a.world);
      // (whoever the server's no word of has gone)
      for (const [k, o] of others) if (!a.others.some((x) => x.id === k)) o.heard = -Infinity;
      for (const o of a.others) {
        const s = seenFrom(o.s);
        if (!s || typeof o.id !== "string" || typeof o.t !== "number") continue;
        let k = others.get(o.id);
        if (!k) {
          others.set(o.id, (k = { name: String(o.name).slice(0, 32), heard: clock, was: [], off: clock - o.t, late: 0.3, came: Infinity, v: 0, wants: 0, done: 0, doing: [] }));
          if (!first) lines.push([`${k.name} joined`, COLOUR]);
        } else if (o.name !== k.name && typeof o.name === "string") {
          lines.push([`${k.name} is ${o.name.slice(0, 32)} now`, COLOUR]);
          k.name = o.name.slice(0, 32);
        }
        k.came = Number(o.came) || Infinity;
        const latest = k.was[k.was.length - 1];
        if (!latest || o.t > latest.t) {
          if (latest) k.late += (Math.min(3, Math.max(0.25, (o.t - latest.t) * 1.5 + 0.1)) - k.late) * 0.2;
          k.was.push({ t: o.t, s });
          // (what they did before they were first heard of is over)
          const did = deedsFrom((o.s as { did?: unknown }).did);
          for (const d of did) if (d.n > k.done) (k.done = d.n), latest && k.doing.push(d);
          if (k.was.length > 30) k.was.shift();
          const off = clock - o.t;
          k.off = Math.abs(off - k.off) > 3 ? off : Math.min(off, k.off + 0.004); // (the quickest any's come, and the clocks drifting)
          k.heard = clock;
        } else if (o.t < latest.t - 5) (k.was = [{ t: o.t, s }]), (k.done = 0), (k.doing = []); // (their clock's started again)
        k.wants = Number(o.v) || 0;
        if (o.look !== undefined) {
          k.v = k.wants;
          k.body ??= embody(add, remove);
          k.body.dress(appearanceFrom(o.look));
        }
      }
      if (first) lines.push([others.size ? `You're ${you}. Also here: ${[...others.values()].map((o) => o.name).join(", ")}` : `You're ${you}. Nobody else is here yet`, COLOUR]);
      for (const s of Array.isArray(a.said) ? a.said : []) if (Array.isArray(s) && s[0] > after && s.length >= 3) lines.push([`${String(s[1]).slice(0, 32)}${s[3] === true ? " (only to you)" : ""}: ${String(s[2]).slice(0, 256)}`, s[3] === true ? ALONE_COLOUR : COLOUR]);
      if (typeof a.last === "number") after = a.last;
      return lines;
    },
    /** Everyone where they are now, drawn if they're near enough to (x, z). Returns lines for the chat: who's gone. */
    step(dt: number, x: number, z: number): Line[] {
      const gone: Line[] = [];
      for (const [key, o] of others) {
        if (clock - o.heard > GONE) {
          drop(key);
          gone.push([`${o.name} left`, COLOUR]);
          continue;
        }
        const aim = o.off + o.late, on = o.behind === undefined || Math.abs(aim - o.behind) > 4 ? aim : o.behind + Math.max(-0.3 * dt, Math.min(0.3 * dt, aim - o.behind));
        o.behind = on;
        const t = clock - on;
        while (o.was.length > 2 && o.was[1].t <= t) o.was.shift();
        const [a, b = a] = o.was, apart = b.t - a.t;
        const s = apart > 0 ? between(a.s, b.s, Math.min(1, Math.max(0, (t - a.t) / apart)), apart) : a.s;
        const to = placeOf(s.map), k = apart > 0 ? Math.min(1, Math.max(0, (t - a.t) / apart)) : 1;
        o.street = to && b.s.street && a.s.map === b.s.map ? { a: a.s.street, b: b.s.street, k, x: to.x, z: to.z } : undefined;
        o.now = to && { ...s, at: [s.at[0] + to.x, s.at[1], s.at[2] + to.z], ride: s.ride && { ...s.ride, at: [s.ride.at[0] + to.x, s.ride.at[1], s.ride.at[2] + to.z] },
          cars: s.cars?.map((c) => ({ ...c, at: [c.at[0] + to.x, c.at[1], c.at[2] + to.z] as Vec })) };
        // (as they're seen doing it)
        while (o.doing.length && o.doing[0].t <= t) {
          const d = o.doing.shift()!;
          if (to && t - d.t < 2) deed?.(moved(d, to), key);
        }
        const at = o.now?.ride?.at ?? o.now?.at;
        if (o.now) o.body?.pose(o.now, Math.hypot(at![0] - x, at![2] - z) < DRAWN, dt, floor, lift);
        else o.body?.hide();
      }
      return gone;
    },
    /** A few milliseconds' more dressing of whoever's new: a piece at a time until `enough()`. */
    work(enough: () => boolean) {
      for (const o of others.values()) while (o.body?.work()) if (enough()) return;
    },
    /** Which of the server's players you are, and what you're called; undefined till it's said. */
    me: (): { key: string; name: string; came: number } | undefined => (key && you ? { key, name: you, came } : undefined),
    /** Whether you're in a world others can be in: it goes on whatever you're doing, your menu up or not. */
    live: (): boolean => !!key && !!you,
    /** Whether you've been there longest: what comes by itself (a disaster) comes in that one's game, for all of them. */
    eldest: (): boolean => [...others.values()].every((o) => o.came > came),
    anyone: (): boolean => others.size > 0,
    nameOf: (k: string): string => (k === key ? you : others.get(k)?.name) ?? "Someone",
    /** The others as they are now on this map, and what each is in as it's drawn. */
    here: (): { key: string; name: string; came: number; now: Seen; ride?: ReturnType<Body["ride"]>; street?: StreetHeard }[] => [...others].flatMap(([k, o]) => (o.now ? [{ key: k, name: o.name, came: o.came, now: o.now, ride: o.body?.ride(), street: o.street }] : [])),
    /** All of them, on this map or not, with the last that's been heard of each. */
    everyone: (): { name: string; now?: Seen; last?: Seen }[] => [...others.values()].map((o) => ({ name: o.name, now: o.now, last: o.was[o.was.length - 1]?.s })),
    /** You've done something the others see. */
    did(d: Deed) {
      done.push({ ...d, n: ++deeds, t: round(clock, 1000) });
      if (done.length > MOST * 2) done.shift(); // (nobody to tell)
    },
    say(line: string) {
      const text = line.trim().slice(0, 256);
      if (text) saying.push(text), (next = Math.min(next, clock));
    },
    /** To one of them, by name, and nobody else. */
    tell(name: string, line: string) {
      const text = line.trim().slice(0, 256), to = [...others].find(([, o]) => o.name === name)?.[0];
      if (text && to) saying.push({ to, text }), (next = Math.min(next, clock));
    },
    /** How playing with others stands, for the title: `server`, whether there is one. */
    about: (server = joined) => (!server ? "Multiplayer (no server)" : !greeted ? "Multiplayer: go into a game to join" : others.size ? `Multiplayer: ${[...others.values()].map((o) => o.name).join(", ")}` : "Multiplayer: nobody else is on"),
    /** Everyone there's a place for: where their name goes, over their head. */
    names(): { name: string; x: number; y: number; z: number }[] {
      return [...others.values()].filter((o) => o.now && o.now.how !== "away").map(({ name, now, body }) => {
        const [x, y, z] = now!.how === "in" ? now!.ride!.at : now!.at;
        return { name, x, y: y + (now!.how === "swim" ? 0.7 : now!.how === "in" ? Math.max(2.15, (body?.top() ?? 0) + 0.4) : 2.15), z };
      });
    },
    marks: (): MapMarker[] => [...others.values()].filter((o) => o.now).map(({ name, now }) => ({ kind: "friend", x: now!.at[0], z: now!.at[2], colour: COLOUR, size: 5, label: name })),
    /** Their bodies, for a renderer that has to be told of them. */
    groups: () => [...others.values()].flatMap((o) => (o.body ? [o.body.group] : [])),
    clear() {
      for (const key of [...others.keys()]) drop(key);
    },
  };
}
export type Together = ReturnType<typeof createTogether>;
