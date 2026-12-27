import * as THREE from "three";
import { putOn } from "./avatar";
import { SEATED_DROP, buildHumanFigure } from "./human";
import { lookOf } from "./looks";
import { type Tailored, clothesJob, keep, madeFor } from "./tailor";
import type { Job } from "../shared/slices";

/** What someone does in a room (world/fitout.ts says who's where), and how high what they're sat on is. */
export type RoomRole = "till" | "counter" | "bar" | "floor" | "kitchen" | "customer" | "seated";
export type RoomPlace = { x: number; z: number; yaw: number; role: RoomRole; seat?: number };
type Figure = ReturnType<typeof buildHumanFigure>;
/** Someone in a room: who they are, where they belong, and what they're doing now. */
export type RoomPerson = {
  figure: Figure;
  place: RoomPlace;
  look: number;
  state: { dressed: boolean; up: boolean; spoken: boolean; clock: number; own: number; owed: number; yaw: number; nod: number };
};

const SEES = 6; // metres: how near you are when they look at you
const LEAVES = 3.6; // and how far you've gone when someone you spoke to turns back
const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * The people in the rooms you go into. Each is the same kind of body as you and those in the street (looks.ts), kept
 * when you leave for the next room they're in, since making one takes the game's engine a good part of a frame. They
 * stand, or sit, as what they're there for has them; breathe; look at you when you're near and in front of them, and
 * about the room when not; and turn to you when you speak to them.
 */
export function createRoomPeople(tailored?: Tailored) {
  const resting = new Map<number, Figure[]>(), raise = new WeakMap<Figure, Figure["cheer"]>(), wearing = new WeakSet<Figure>();
  let making: { look: number; job: Job } | undefined, turn = 0;

  const dress = (o: RoomPerson): boolean => {
    const clothes = madeFor(o.look, tailored);
    if (clothes) {
      putOn(lookOf(o.look).who, "clear", clothes, o.figure.group);
      o.figure.group.userData.cullRadius = 1.5;
      wearing.add(o.figure);
      return true;
    }
    // (nobody else to make them: a few milliseconds of it a frame)
    if (clothes === undefined && !making) making = { look: o.look, job: (function* () { keep(o.look, yield* clothesJob(o.look)); })() };
    return false;
  };

  const pose = (o: RoomPerson, you: { x: number; z: number }, dt: number) => {
    const { figure: f, state: s, place } = o, g = f.group, seated = place.role === "seated";
    s.clock += dt;
    if (seated) f.seat();
    else f.animate(0, 0, false);
    const dx = you.x - g.position.x, dz = you.z - g.position.z, off = Math.hypot(dx, dz), to = Math.atan2(-dx, -dz);
    if (s.spoken && off > LEAVES) s.spoken = false;
    const facing = s.spoken && !seated ? to : place.yaw;
    g.rotation.y = Math.abs(turnTo(g.rotation.y, facing)) < 0.004 ? facing : g.rotation.y + turnTo(g.rotation.y, facing) * (1 - Math.exp(-dt * 6));
    const joints = g.userData.joints as THREE.Object3D[] | undefined;
    if (!joints) return;
    const [torso, head, rightArm, rightElbow, , , , leftArm, leftElbow] = joints, t = s.clock + s.own * 37;
    // at you, if you're near and not behind them; or slowly about the room
    const at = turnTo(g.rotation.y, to), sees = off < SEES && Math.abs(at) < 1.9;
    const look = sees ? THREE.MathUtils.clamp(at, -1.05, 1.05) : 0.26 * Math.sin(t * 0.31) + 0.14 * Math.sin(t * 0.83);
    const soon = 1 - Math.exp(-dt * (sees ? 6 : 2));
    s.yaw += (look - s.yaw) * soon;
    s.nod += ((sees ? (seated ? 0.16 : 0) : place.role === "till" || place.role === "kitchen" ? -0.24 : -0.04) - s.nod) * soon;
    head.rotation.y = s.yaw;
    head.rotation.x = s.nod;
    torso.rotation.y = s.yaw * 0.1;
    g.userData.chestLift = 0.0035 * Math.sin(t * 1.5);
    if (s.up) return raise.get(f)!(true);
    const ease = 0.012 * Math.sin(t * 0.7);
    const arms = (upper: number, lower: number, out: number, across: number) => {
      for (const [arm, elbow, side] of [[rightArm, rightElbow, 1], [leftArm, leftElbow, -1]] as const) {
        arm.rotation.set(upper + side * ease, side * across, side * out);
        elbow.rotation.x = lower - side * ease;
      }
    };
    if (seated) arms(0.5, 0.75, 0.05, 0.25);
    else if (place.role === "till" || place.role === "counter" || place.role === "bar") arms(0.14, 1.06, 0.07, 0.1); // (their hands on it)
    else if (place.role === "kitchen") arms(0.3, 1.15, 0.05, 0.3);
    else if (s.own < 0.35) arms(0.16, 1.0, 0.06, 0.55); // (one hand in the other, in front of them)
    else arms(0.02, 0.2, 0.055, 0);
  };

  return {
    /** Someone who looks like `look` (looks.ts) at `place`, on a floor `floor` metres up. */
    person(look: number, place: RoomPlace, floor: number): RoomPerson {
      const figure = resting.get(look)?.pop() ?? buildHumanFigure(look, true, true), g = figure.group;
      const own = Math.abs(Math.sin(place.x * 12.9898 + place.z * 78.233) * 43758.5453) % 1;
      const o: RoomPerson = { figure, place, look, state: { dressed: wearing.has(figure), up: false, spoken: false, clock: 0, own, owed: 0, yaw: 0, nod: 0 } };
      if (!raise.has(figure)) raise.set(figure, figure.cheer);
      figure.cheer = (up) => { o.state.up = up; };
      g.scale.setScalar(0.955 + 0.075 * own);
      g.position.set(place.x, floor + (place.role === "seated" ? (place.seat ?? 0.45) - SEATED_DROP * g.scale.y : 0), place.z);
      g.rotation.set(0, place.yaw, 0);
      g.visible = true;
      if (!o.state.dressed) o.state.dressed = dress(o);
      pose(o, { x: 1e6, z: 0 }, 0);
      g.traverse((p) => (p.castShadow = true));
      return o;
    },
    /** You've spoken to them. */
    spokenTo(o: RoomPerson) {
      o.state.spoken = true;
    },
    step(people: readonly RoomPerson[], you: { x: number; y: number; z: number }, dt: number) {
      if (making) {
        for (const until = Date.now() + 3; making && Date.now() < until; ) if (making.job.next().done) making = undefined;
      }
      turn++;
      let one = true; // (one put in their clothes a frame)
      people.forEach((o, k) => {
        const s = o.state;
        if (!s.dressed && one && dress(o)) { s.dressed = true; one = false; }
        // those by you every other frame, and the rest less often: each is thousands of points to bend
        s.owed += dt;
        const off = Math.hypot(you.x - o.figure.group.position.x, you.z - o.figure.group.position.z), every = s.spoken || off < 3.5 ? 2 : off < 8 ? 4 : 10;
        if ((turn + k) % every) return;
        pose(o, you, Math.min(s.owed, 0.25));
        s.owed = 0;
      });
    },
    /** You've left: they're kept for the next room. */
    leave(people: readonly RoomPerson[]) {
      for (const { figure, look } of people) {
        figure.group.removeFromParent();
        resting.set(look, [...(resting.get(look) ?? []), figure]);
      }
    },
  };
}
export type RoomPeople = ReturnType<typeof createRoomPeople>;
