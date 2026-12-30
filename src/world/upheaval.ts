/**
 * What an earthquake does (disasters.ts says when, and shakes the camera): the ground splits open in cracks that run
 * across it, buildings come down, masonry falls off those that don't, gas mains and cars go up, what's burning burns,
 * trees go over, and people die of all of it. How much is by its magnitude: under 5 it's windows and bins. A big one
 * has aftershocks. Shared by the web game and the native ports.
 */
import * as THREE from "three";
import { type Building, isCanopy, roofOf } from "./buildings";
import { Dressed, dressedMaterial } from "./dress";
import type { Fire } from "./explosions";
import { fallen, heapTop, isRuined, raise, ruin, stepRuins } from "./ruins";

type P = { x: number; z: number };
type At = P & { y: number };
export type UpheavalHost = {
  add(o: THREE.Object3D): void;
  remove(o: THREE.Object3D): void;
  ground(x: number, z: number): number;
  /** Open water: no crack runs into it. */
  wet(x: number, z: number): boolean;
  buildings(): Building[];
  player(): At;
  /** A building to leave standing: the one you're in, one that's a landmark. */
  spare(b: Building): boolean;
  explode(x: number, y: number, z: number): void;
  burn(at: At, seconds: number, size: number): void;
  /** A cloud of dust, `size` across. */
  dust(at: At, size: number, seconds: number): void;
  /** Whoever's within `radius` of `at` hurt, you too, up to `amount` in the middle; how many of them went down. */
  harm(at: At, radius: number, amount: number, cause: string): number;
  /** What's burning, and you burnt by it. */
  fires(): Fire[];
  scorch(amount: number): void;
  /** Where people stand, and all of them near you running for it. */
  people(): P[];
  panic(): void;
  /** The cars on the road, and one of them gone up. */
  cars(): At[];
  wreckCar(i: number): void;
  /** What's solid of a building brought down to `top` (undefined: stood up again); asked again now and then. */
  lower(b: Building, top: number | undefined): void;
  /** Trees within `reach` of `at` brought down, up to `count`. */
  trees(at: P, reach: number, count: number): void;
  sound(name: "thunder" | "crash", at: At): void;
  say(text: string): void;
  lightweight?: boolean;
  rand?: () => number;
};

/** What a magnitude brings: cracks, buildings down, explosions, falls of masonry, trees over. */
export function toll(magnitude: number) {
  const over = Math.max(0, magnitude - 4.5);
  return {
    cracks: Math.min(8, Math.round(over * 1.5)),
    buildings: Math.min(12, Math.round(over ** 1.45)),
    blasts: Math.min(18, Math.round(over * 3)),
    falls: Math.min(24, Math.round(over * 4)),
    trees: Math.min(24, Math.max(0, Math.round((magnitude - 6) * 6))),
    /** How wide the ground opens, metres either side. */
    wide: Math.max(0.25, over * 0.3),
    aftershocks: magnitude >= 8 ? 2 : magnitude >= 6.5 ? 1 : 0,
  };
}

type Event = { t: number; run: () => void };
type Section = At & { half: number; nx: number; nz: number; lift: [number, number]; lip: [number, number]; /** The ground at its two edges, and at the backs of its lips. */ edge: [number, number]; back: [number, number] };
type Piece = At & { vx: number; vy: number; vz: number; size: [number, number, number]; yaw: number; tip: number; spin: number; still: boolean; colour: THREE.Color; deadly: boolean };

const FORGET = 700; // metres off, the cracks are closed again
const OPENING = 6; // seconds after which another player's is long since done
const SEGMENT = 5; // cross-sections to a piece of crack
const rgb = (hex: number): [number, number, number] => new THREE.Color(hex).toArray() as [number, number, number];
const SOIL = rgb(0x6a543c), DEEP = rgb(0x120c08), TAR = rgb(0x55534f);

/** One piece of a crack: its two lips broken up out of the ground, and the dark between them. */
export function crackPiece(run: Section[], about: At = { x: 0, y: 0, z: 0 }): THREE.BufferGeometry {
  const d = new Dressed();
  const STEP = 0.8; // metres: over a wall or a platform's edge it breaks off, and goes on below
  /** `off` metres across it from its middle, `up` off the ground there. */
  const spot = (s: Section, off: number, up: number): [number, number, number] => {
    const side = off < 0 ? 0 : 1, out = Math.abs(off), y = out <= s.half ? s.y + ((s.edge[side] - s.y) * out) / s.half : s.edge[side] + ((s.back[side] - s.edge[side]) * (out - s.half)) / s.lip[side];
    return [s.x - about.x + s.nx * off, y - about.y + up, s.z - about.z + s.nz * off];
  };
  for (let i = 0; i + 1 < run.length; i++) {
    const a = run[i], b = run[i + 1];
    if (Math.abs(a.y - b.y) > STEP) continue;
    for (const side of [0, 1] as const) {
      const s = side ? 1 : -1, out: [number, number, number] = [a.nx * s * 0.35, 1, a.nz * s * 0.35], broken = (i + side) % 3 ? SOIL : TAR;
      // the lip's back, up out of the ground; its broken face, down into the crack; the crack's floor to its middle
      d.quad(spot(a, s * (a.half + a.lip[side]), -0.12), spot(b, s * (b.half + b.lip[side]), -0.12), spot(b, s * (b.half + 0.05), b.lift[side]), spot(a, s * (a.half + 0.05), a.lift[side]), out, broken, broken === TAR ? "asphalt" : "ballast");
      d.quad(spot(a, s * (a.half + 0.05), a.lift[side]), spot(b, s * (b.half + 0.05), b.lift[side]), spot(b, s * b.half * 0.72, 0.05), spot(a, s * a.half * 0.72, 0.05), [-a.nx * s, 0.5, -a.nz * s], SOIL.map((v) => v * 0.35) as [number, number, number], "ballast");
      d.quad(spot(a, s * a.half * 0.72, 0.05), spot(b, s * b.half * 0.72, 0.05), spot(b, 0, 0.04), spot(a, 0, 0.04), [0, 1, 0], DEEP, "plain");
    }
  }
  return d.geometry();
}

/** Where a crack starts, its way, its length and how wide; `seed` draws the same one every time. */
export type CrackAt = { x: number; z: number; heading: number; length: number; wide: number; seed: number };

export function createUpheaval(o: UpheavalHost) {
  const rand = o.rand ?? Math.random;
  const between = (a: number, b: number) => a + (b - a) * rand();
  let events: Event[] = [];
  let time = 0, singed = 0, shake = 0, dead = 0, down = 0;
  const cracks: THREE.Mesh[] = [];
  const splits: Section[][] = [];
  let version = 0;
  // what's happened here, for the other players' games: the buildings down, and the cracks (each with its own seed, that
  // draws the same one again)
  const downNews: Building[] = [], crackNews: CrackAt[] = [];
  // the rubble: what's in the air, and where it's lain
  const limit = o.lightweight ? 220 : 420;
  let rubble: THREE.InstancedMesh | undefined;
  const pieces: Piece[] = [];
  let next = 0, moving = false;
  const pivot = new THREE.Object3D();

  function make() {
    if (rubble) return;
    // (a broken block: no two corners square)
    const g = new THREE.BoxGeometry(1, 1, 1), p = g.getAttribute("position");
    for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (1 + 0.28 * Math.sin(p.getY(i) * 9 + p.getZ(i) * 5)), p.getY(i) * (1 + 0.3 * Math.sin(p.getX(i) * 7 + p.getZ(i) * 3)), p.getZ(i));
    g.computeVertexNormals();
    rubble = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: 0.95 }), limit);
    rubble.name = "rubble";
    rubble.count = 0;
    rubble.frustumCulled = false;
    rubble.castShadow = rubble.receiveShadow = true;
    rubble.userData.cullRadius = 1e9;
    rubble.userData.still = true; // (the ports: sent again only when it's moved)
    o.add(rubble);
  }
  const cloud = (at: At, size: number, life = 5) => o.dust(at, size, life);
  function throwPiece(at: At, vx: number, vy: number, vz: number, big: number, colour: THREE.Color, deadly = false) {
    const p: Piece = { ...at, vx, vy, vz, size: [big * between(0.6, 1.4), big * between(0.35, 0.8), big * between(0.5, 1.1)], yaw: rand() * 6.28, tip: rand() * 6.28, spin: between(-5, 5), still: false, colour, deadly };
    if (pieces.length < limit) pieces.push(p);
    else pieces[next++ % limit] = p;
    moving = true;
  }
  const brick = (b: Building, k: number) => new THREE.Color([0x8f8778, 0x7b7468, 0x9a5c42, 0x50545a][(b.id + k) % 4]).multiplyScalar(between(0.75, 1.1));

  /** `theirs`: in another player's game; what burns and blows up there is told of by itself. */
  function collapse(b: Building, theirs = false) {
    if (isRuined(b)) return;
    if (!theirs) downNews.push(b);
    const { rect } = roofOf(b), foot = b.floor ?? b.base, high = b.top - foot;
    const [x, , z] = rect.at((rect.a0 + rect.a1) / 2, (rect.b0 + rect.b1) / 2, 0), la = (rect.a1 - rect.a0) / 2, lb = (rect.b1 - rect.b0) / 2;
    const back = ruin(b);
    if (back) o.lower(back, undefined);
    o.lower(b, heapTop(b));
    if (!theirs) down++;
    make();
    const spot = (a: number, c: number, y: number): At => ({ x: x + rect.u[0] * a * la - rect.u[2] * c * lb, y, z: z + rect.u[2] * a * la + rect.u[0] * c * lb });
    const n = Math.min(o.lightweight ? 22 : 40, Math.round(12 + la * lb * 0.5));
    for (let k = 0; k < n; k++) {
      // off its walls all round, outwards
      const edge = k % 4, t = between(-1, 1), a = edge < 2 ? (edge ? 1 : -1) : t, c = edge < 2 ? t : edge === 2 ? 1 : -1;
      const at = spot(a, c, foot + between(0.3, 1) * high), l = Math.hypot(at.x - x, at.z - z) || 1, out = between(0.6, 3.4);
      throwPiece(at, ((at.x - x) / l) * out, between(-1, 2), ((at.z - z) / l) * out, between(0.3, 0.95), brick(b, k));
    }
    const wide = Math.max(la, lb);
    for (let k = 0; k < 5; k++) cloud(spot(between(-1, 1), between(-1, 1), foot + between(0.5, high * 0.6)), wide * between(0.6, 1) + 1.5, 7);
    o.sound("crash", { x, y: foot + 2, z });
    o.sound("thunder", { x, y: foot + 2, z });
    dead += o.harm({ x, y: foot + 1, z }, Math.hypot(la, lb) + 4, 260, "A building came down on you");
    const near = Math.hypot(x - o.player().x, z - o.player().z);
    shake = Math.max(shake, 0.5 * Math.max(0, 1 - near / 70));
    if (theirs) return;
    if (rand() < 0.65) events.push({ t: time + between(1, 3), run: () => { for (let k = 0; k < 3; k++) o.burn(spot(between(-0.7, 0.7), between(-0.7, 0.7), foot + 1), between(50, 110), between(1.2, 2.2)); } });
    if (rand() < 0.35) events.push({ t: time + between(1.2, 5), run: () => blast(spot(between(-0.6, 0.6), between(-0.6, 0.6), foot + 1)) });
  }
  function blast(at: At) {
    o.explode(at.x, at.y, at.z);
    dead += o.harm({ ...at, y: at.y + 0.5 }, 10, 200, "Blown up in the earthquake");
    o.burn(at, between(35, 90), between(0.9, 1.7));
  }
  /** Bricks and slates off a building that's still up. */
  function fall(b: Building) {
    if (isRuined(b)) return;
    const { rect, eaves } = roofOf(b), n = b.points.length / 2, i = Math.floor(rand() * n), j = (i + 1) % n, t = rand();
    const x = b.points[i * 2] + (b.points[j * 2] - b.points[i * 2]) * t, z = b.points[i * 2 + 1] + (b.points[j * 2 + 1] - b.points[i * 2 + 1]) * t;
    const [cx, , cz] = rect.at((rect.a0 + rect.a1) / 2, (rect.b0 + rect.b1) / 2, 0), l = Math.hypot(x - cx, z - cz) || 1;
    make();
    for (let k = 0; k < 6; k++) throwPiece({ x, y: eaves, z }, ((x - cx) / l) * between(0.5, 2.2), between(0, 1.5), ((z - cz) / l) * between(0.5, 2.2), between(0.14, 0.4), brick(b, k), k === 0);
  }

  /** A crack from `from`, its way and its length: laid out now, and opened a piece at a time from `t`. */
  function crack({ x: fromX, z: fromZ, heading, length, wide, seed }: CrackAt, t: number, hot: boolean, near: Building[], theirs?: { ago: number }) {
    let drawn = seed;
    const between = (a: number, b: number) => a + ((b - a) * ((drawn = (drawn * 48271) % 2147483647) - 1)) / 2147483646;
    if (!theirs) crackNews.push({ x: fromX, z: fromZ, heading, length, wide, seed });
    const n = Math.max(SEGMENT, Math.round(length / 1.7)), line: Section[] = [];
    let x = fromX, z = fromZ, way = heading;
    for (let i = 0; i <= n; i++) {
      if (o.wet(x, z)) break;
      const taper = Math.min(1, (4 * Math.min(i, n - i)) / n + 0.06);
      const y = o.ground(x, z), half = wide * taper * between(0.6, 1.25), nx = Math.cos(way), nz = -Math.sin(way), lip: [number, number] = [between(0.5, 1.5), between(0.5, 1.5)];
      // (a wall or a platform's edge along it isn't a slope: level with its middle there)
      const beside = (off: number) => { const g = o.ground(x + nx * off, z + nz * off); return Math.abs(g - y) < 0.8 ? g : y; };
      line.push({ x, z, y, half, nx, nz, lift: [between(0.05, 0.34) * taper, between(0.05, 0.34) * taper], lip, edge: [beside(-half), beside(half)], back: [beside(-half - lip[0]), beside(half + lip[1])] });
      way += between(-0.42, 0.42) + (heading - way) * 0.25;
      x += Math.sin(way) * 1.7;
      z += Math.cos(way) * 1.7;
    }
    const hit = new Set<Building>(), opened: THREE.Mesh[] = [];
    const open = (part: Section[]) => {
      const at = part[Math.floor(part.length / 2)], mesh = new THREE.Mesh(crackPiece(part, at), dressedMaterial());
      mesh.name = "crack";
      mesh.position.set(at.x, at.y, at.z);
      mesh.receiveShadow = true;
      o.add(mesh);
      cracks.push(mesh);
      return mesh;
    };
    const close = (mesh: THREE.Mesh) => {
      o.remove(mesh);
      mesh.geometry.dispose();
      cracks.splice(cracks.indexOf(mesh), 1);
    };
    if (theirs && theirs.ago > OPENING) {
      // (long since)
      if (line.length > 1) make(), open(line), splits.push(line), version++;
      return line;
    }
    for (let i = 0; i + 1 < line.length; i += SEGMENT - 1) {
      const part = line.slice(i, i + SEGMENT), mid = part[Math.floor(part.length / 2)];
      if (part.length < 2) break;
      const at = t + (i / SEGMENT) * 0.16;
      // (what it runs under comes down as it gets there)
      for (const b of near) {
        if (hit.has(b) || Math.hypot(b.points[0] - mid.x, b.points[1] - mid.z) > 40 || !inside(b.points, mid.x, mid.z)) continue;
        hit.add(b);
        if (down + hit.size <= 12) events.push({ t: at + 0.4, run: () => collapse(b) });
      }
      events.push({ t: at, run: () => {
        make();
        opened.push(open(part));
        if (i + SEGMENT >= line.length) {
          // all the way open: one piece from now on
          opened.forEach(close);
          open(line);
          splits.push(line);
          version++;
        }
        for (let k = 0; k < 3; k++) throwPiece({ x: mid.x, y: mid.y + 0.2, z: mid.z }, between(-3, 3), between(2, 5), between(-3, 3), between(0.1, 0.34), new THREE.Color(k ? 0x5f4a34 : 0x55534f));
        if (i % 2 === 0) cloud({ x: mid.x, y: mid.y + 0.4, z: mid.z }, 1.6 + wide, 3);
        // whoever's on it goes in
        dead += o.harm({ x: mid.x, y: mid.y, z: mid.z }, 1.6 + mid.half * 2, 150, "The ground opened under you");
        if (theirs) return;
        for (const [k, c] of o.cars().entries())
          if (Math.hypot(c.x - mid.x, c.z - mid.z) < 2.5 + mid.half) {
            o.wreckCar(k);
            blast({ x: c.x, y: c.y + 0.6, z: c.z });
            break;
          }
        // (a hot one burns all along)
        for (const s of hot ? part.slice(1) : rand() < 0.4 ? [mid] : []) o.burn({ x: s.x, y: s.y, z: s.z }, between(30, 95), (hot ? between(0.35, 0.8) : between(0.6, 1.1)) + s.half * 0.3);
      } });
    }
    return line;
  }

  function schedule(magnitude: number, seconds: number, from: number) {
    const will = toll(magnitude), me = o.player();
    const all = o.buildings().filter((b) => Math.hypot(b.points[0] - me.x, b.points[1] - me.z) < 190 && !isCanopy(b) && !isRuined(b) && !o.spare(b));
    const far = (b: Building) => Math.hypot(b.points[0] - me.x, b.points[1] - me.z);
    const late = (k: number, n: number, a = 0.12, b = 0.9) => from + seconds * (a + (b - a) * ((k + rand()) / Math.max(1, n)));
    const lines: Section[][] = [];
    for (let k = 0; k < will.cracks; k++) {
      // the first across the way in front of you, the rest anywhere about
      const a = rand() * Math.PI * 2, r = k ? between(18, 95) : between(9, 15), heading = k ? rand() * Math.PI * 2 : a + Math.PI / 2 + between(-0.3, 0.3), length = between(26, 40) + will.wide * 26;
      const start = { x: me.x + Math.sin(a) * r - Math.sin(heading) * (k ? 0 : length / 2), z: me.z + Math.cos(a) * r - Math.cos(heading) * (k ? 0 : length / 2) };
      lines.push(crack({ ...start, heading, length, wide: will.wide, seed: 1 + Math.floor(rand() * 2147483645) }, late(k, will.cracks, 0.08, 0.7), magnitude >= 7.5 && k % 2 === 0, all));
    }
    // the buildings: ones you'd see go, each of a size to go down in one
    const able = all.filter((b) => {
      const { rect } = roofOf(b);
      return far(b) > 14 && b.top - b.base > 2.4 && b.top - b.base < 32 && (rect.a1 - rect.a0) * (rect.b1 - rect.b0) < 1600;
    });
    for (let k = 0; k < will.buildings && able.length; k++) {
      const pick = able.splice([0, 0, 0].map(() => Math.floor(rand() * able.length)).reduce((x, y) => (far(able[y]) < far(able[x]) ? y : x)), 1)[0];
      events.push({ t: late(k, will.buildings, 0.15, 0.98), run: () => down < 12 && collapse(pick) });
    }
    for (let k = 0; k < will.blasts; k++)
      events.push({ t: late(k, will.blasts), run: () => {
        // a car, else a gas main: along a crack, else in the ground somewhere about (not on top of you)
        const now = o.player(), cars = o.cars().map((c, i) => ({ ...c, i })).filter((c) => { const d = Math.hypot(c.x - now.x, c.z - now.z); return d > 11 && d < 130; });
        if (cars.length && rand() < 0.55) {
          const c = cars[Math.floor(rand() * cars.length)];
          o.wreckCar(c.i);
          return blast({ x: c.x, y: c.y + 0.6, z: c.z });
        }
        const people = o.people().filter((p) => { const d = Math.hypot(p.x - now.x, p.z - now.z); return d > 13 && d < 110; });
        if (people.length && rand() < 0.5) {
          const p = people[Math.floor(rand() * people.length)], x = p.x + between(-3, 3), z = p.z + between(-3, 3);
          return void (o.wet(x, z) || blast({ x, y: o.ground(x, z) + 0.3, z }));
        }
        const line = lines.filter((l) => l.length)[Math.floor(rand() * lines.length)];
        const a = rand() * Math.PI * 2, r = between(16, 80), s = line && rand() < 0.6 ? line[Math.floor(rand() * line.length)] : { x: now.x + Math.sin(a) * r, z: now.z + Math.cos(a) * r };
        if (!o.wet(s.x, s.z) && Math.hypot(s.x - now.x, s.z - now.z) > 9) blast({ x: s.x, y: o.ground(s.x, s.z) + 0.3, z: s.z });
      } });
    const close = all.filter((b) => far(b) < 90);
    for (let k = 0; k < will.falls && close.length; k++) events.push({ t: late(k, will.falls, 0.03, 1), run: () => {
      // (as often as not off the one somebody's running past)
      const people = o.people().filter((p) => Math.hypot(p.x - me.x, p.z - me.z) < 90), p = people[Math.floor(rand() * people.length)];
      const by = (b: Building) => Math.hypot(b.points[0] - p.x, b.points[1] - p.z);
      fall(p && rand() < 0.6 ? close.reduce((a, b) => (by(b) < by(a) ? b : a)) : close[Math.floor(rand() * close.length)]);
    } });
    if (will.trees) for (let k = 0; k < 4; k++) events.push({ t: late(k, 4), run: () => o.trees(o.player(), 85, Math.ceil(will.trees / 4)) });
    for (let t = from; t < from + seconds; t += 5) events.push({ t, run: () => o.panic() });
  }

  return {
    /** An earthquake of `magnitude`, `seconds` long. */
    start(magnitude: number, seconds: number) {
      if (magnitude < 5) return;
      dead = down = 0;
      schedule(magnitude, seconds, time);
      const more = toll(magnitude).aftershocks;
      let t = time + seconds;
      for (let k = 0; k < more; k++) {
        t += between(16, 34);
        const lesser = magnitude - 1.3 - 0.5 * k;
        events.push({ t, run: () => {
          o.say("AFTERSHOCK!");
          shake = 0.35;
          schedule(lesser, 6, time);
        } });
      }
      events.push({ t: time + seconds + 0.5, run: () => o.say(`${dead} ${dead === 1 ? "casualty" : "casualties"} · ${down} ${down === 1 ? "building" : "buildings"} down`) });
    },
    /** What's come down and what's opened here since it was last asked. */
    news: () => ({ down: downNews.splice(0), cracks: crackNews.splice(0) }),
    /** A building that's come down in another player's game, and a crack that's opened there, `ago` seconds since. */
    fell(b: Building, ago: number) {
      if (ago < OPENING) return collapse(b, true);
      if (isRuined(b)) return;
      const back = ruin(b);
      if (back) o.lower(back, undefined);
      o.lower(b, heapTop(b));
      stepRuins(60);
    },
    /** One that's been stood up again there. */
    raised: (b: Building) => void (raise(b) && o.lower(b, undefined)),
    opened: (c: CrackAt, ago: number) => void crack(c, time, false, [], { ago }),
    /** Step on `dt` seconds: how hard the ground's kicking just now, on top of the quake's own shaking. */
    step(dt: number): number {
      time += dt;
      if (events.length) {
        const due = events.filter((e) => e.t <= time);
        if (due.length) {
          events = events.filter((e) => e.t > time);
          // (a few a frame: a big one's cracks and blasts together were a hitch)
          due.sort((a, b) => a.t - b.t);
          for (const e of due.splice(0, 3)) e.run();
          events.push(...due);
        }
      }
      shake = Math.max(0, shake - dt * 0.3);
      if ((singed += dt) > 0.5) {
        singed = 0;
        for (const b of fallen()) o.lower(b, heapTop(b)); // (its square of the map let go and come again: solid as it was)
        const me = o.player();
        if (o.fires().some((f) => f.size && !f.car && Math.abs(f.y - me.y) < 2.5 && Math.hypot(f.x - me.x, f.z - me.z) < 0.5 + f.size * 0.7)) o.scorch(7);
      }
      stepRuins(dt);
      if (moving && rubble) {
        moving = false;
        rubble.count = pieces.length;
        pieces.forEach((p, i) => {
          if (p.still) return; // (where it lay)
          {
            p.vy -= 9.81 * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.z += p.vz * dt;
            p.tip += p.spin * dt;
            const floor = o.ground(p.x, p.z) + p.size[1] * 0.3;
            if (p.y <= floor && p.vy < 0) {
              if (p.deadly) {
                p.deadly = false;
                dead += o.harm({ x: p.x, y: floor, z: p.z }, 2.2, 130, "Falling masonry");
              }
              p.y = floor;
              if (p.vy > -2.5) {
                p.still = true;
                p.tip = Math.round(p.tip / Math.PI) * Math.PI + 0.2 * Math.sin(p.yaw * 5);
              }
              p.vy *= -0.24;
              p.vx *= 0.5;
              p.vz *= 0.5;
              p.spin *= 0.5;
            }
            moving ||= !p.still;
          }
          pivot.position.set(p.x, p.y, p.z);
          pivot.rotation.set(p.tip, p.yaw, 0);
          pivot.scale.set(...p.size);
          pivot.updateMatrix();
          rubble!.setMatrixAt(i, pivot.matrix);
          rubble!.setColorAt(i, p.colour);
        });
        rubble.instanceMatrix.needsUpdate = true;
        if (rubble.instanceColor) rubble.instanceColor.needsUpdate = true;
      }
      if (cracks.length && !events.length) {
        const me = o.player();
        for (let i = cracks.length - 1; i >= 0; i--) {
          const c = cracks[i];
          if (Math.hypot(c.position.x - me.x, c.position.z - me.z) < FORGET) continue;
          o.remove(c);
          c.geometry.dispose();
          cracks.splice(i, 1);
        }
      }
      return shake;
    },
    /** Whether the ground's open at (x, z): no grass there. */
    split: (x: number, z: number): boolean =>
      splits.some((l) => Math.abs(l[0].x - x) + Math.abs(l[0].z - z) < 160 && l.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 < (s.half + 0.9) ** 2)),
    /** Changes each time the ground's opened. */
    version: () => version,
    /** Whether anything's still to come. */
    busy: () => events.length > 0,
    cracks: () => cracks.length,
  };
}

function inside(points: number[], x: number, z: number): boolean {
  let within = false;
  for (let i = 0, j = points.length - 2; i < points.length; j = i, i += 2) {
    const zi = points[i + 1], zj = points[j + 1];
    if (zi > z !== zj > z && x < ((points[j] - points[i]) * (z - zi)) / (zj - zi) + points[i]) within = !within;
  }
  return within;
}
