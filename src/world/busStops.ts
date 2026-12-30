import * as THREE from "three";
import { buildHumanFigure } from "../npc/human";
import { customerLook } from "../npc/looks";
import type { RoomPeople, RoomPerson } from "../npc/roomPeople";
import type { DriveGraph } from "../npc/traffic";
import type { Job } from "../shared/slices";
import type { Places } from "./districts";
import type { Railway } from "./railway";

/**
 * The bus stops: one by every station (where the rail replacement coach calls) and on the main road through each town
 * and village, with someone waiting. The map's held a part at a time, so each is put in once every road that could have
 * a say in where it goes is in: they're the same stops in the same places in the web game and the native ports, whichever
 * way you came and however much of the map each holds.
 */

export type BusStop = {
  x: number;
  z: number;
  name: string;
  station?: string;
  spokeHour: number;
  /** The way the road runs by it (radians), and the middle of the lane beside it. */
  facing: number;
  lane: { x: number; z: number };
};

/** A stop's put no further than this from the station or the town it's for (metres). */
const ROAD_REACH = 400;
/** No two stops are nearer than this. */
const APART = 150;
/** Places further off than this aren't looked at yet: the roads by them may be on their way out. */
const LOOK_REACH = 3000;
/** Drawn within this of you, and put away past the other. */
const DRAWN = 400, PUT_AWAY = 500;
/** ERYRI's people there within this of you, and moving within the last. */
const PEOPLE = 120, PEOPLE_GONE = 160, STIRRING = 40;
/** A line's bus calls at the stops this near it. */
const LINE_REACH = 3000;

type Spot = BusStop & { road: { x: number; z: number } };
/** Somewhere to have a stop: `spot`, where it would go (undefined: not known yet, null: no road near); `done`, settled. */
type Wanted = { x: number; z: number; name: string; station?: string; spot?: Spot | null; done?: boolean; stop?: boolean };

/** The kerb by point `n` of the roads: off to one side, however the road runs (its lower neighbour's way, as the roads
 * may have come in any order). */
function kerbBy(graph: DriveGraph, n: number, w: Wanted): Spot {
  const rx = graph.x(n), rz = graph.z(n);
  const nb = [...graph.neighbours(n)].sort((a, b) => graph.x(a) - graph.x(b) || graph.z(a) - graph.z(b))[0];
  const ex = nb !== undefined ? graph.x(nb) - rx : 1, ez = nb !== undefined ? graph.z(nb) - rz : 0, el = Math.hypot(ex, ez) || 1;
  const out = (nb !== undefined ? graph.edge(n, nb).width : 5) / 2 + 1.5;
  const off = (d: number) => ({ x: rx - (ez / el) * d, z: rz + (ex / el) * d });
  return { ...off(out), name: w.name, station: w.station, spokeHour: -1, facing: Math.atan2(ex, ez), lane: off(out - 2.6), road: { x: rx, z: rz } };
}

export function createBusStops(o: {
  add: (o: THREE.Object3D) => void;
  remove: (o: THREE.Object3D) => void;
  ground: (x: number, z: number) => number;
  /** Where everything's been laid waste. */
  gone: (x: number, z: number) => boolean;
  /** ERYRI's people (npc/roomPeople.ts), to have some of them waiting; Classic's plain figures without. */
  folk?: () => RoomPeople | undefined;
}) {
  const list: BusStop[] = [];
  let wanted: Wanted[] = [], lines: Railway[] = [];
  const lineOf = new Map<BusStop, { line: number; along: number }>();
  const drawn = new Map<BusStop, THREE.Object3D>(), here = new Map<BusStop, RoomPerson[]>();
  /** The height each was laid at, by its post and in the lane: a road drawn since, it's laid again on top of that. */
  const laidAt = new Map<BusStop, number[]>(), heights = (s: BusStop) => [o.ground(s.x, s.z), o.ground(s.lane.x, s.lane.z)];
  let tick = 0, looked = 0;
  /** Whoever's waiting there gone, kept for the next place they're in. */
  const sendOff = (s: BusStop) => {
    const people = here.get(s);
    if (people) o.folk?.()?.leave(people);
    here.delete(s);
  };
  /** Out of the scene, and its shapes and its flag's picture let go (not the people's: others have the same). */
  const putAway = (g: THREE.Object3D, s: BusStop) => {
    o.remove(g);
    sendOff(s);
    for (const c of g.children)
      if (c.name !== "waiting")
        c.traverse((m) => {
          if (!(m instanceof THREE.Mesh)) return;
          m.geometry.dispose();
          if (m.material !== marking) (m.material.map as THREE.Texture | null)?.dispose(), m.material.dispose();
        });
  };

  /** Which of the lines a stop's by, if any, and how far along it. */
  const byLine = (s: BusStop) => {
    let best: { line: number; along: number } | undefined, bestD = LINE_REACH ** 2;
    lines.forEach(({ points: p }, line) => {
      let along = 0;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const ax = p[i], az = p[i + 1], dx = p[i + 2] - ax, dz = p[i + 3] - az, len = dx * dx + dz * dz || 1, long = Math.sqrt(len);
        const t = Math.max(0, Math.min(1, ((s.x - ax) * dx + (s.z - az) * dz) / len));
        const d = (ax + dx * t - s.x) ** 2 + (az + dz * t - s.z) ** 2;
        if (d < bestD) (bestD = d), (best = { line, along: along + t * long });
        along += long;
      }
    });
    if (best) lineOf.set(s, best);
  };

  /** Those whose place is known settled, in their order: each a stop unless there's an earlier one by it. */
  function settle(): void {
    for (const [k, w] of wanted.entries()) {
      if (w.done || w.spot === undefined) continue;
      const spot = w.spot;
      let known = true, near = false;
      for (let j = 0; j < k && spot && !near; j++) {
        const e = wanted[j], reach = ROAD_REACH + APART + 20;
        if (Math.abs(e.x - spot.road.x) > reach || Math.abs(e.z - spot.road.z) > reach) continue;
        if (e.spot === undefined) known = false;
        else if (e.spot && Math.hypot(e.spot.x - spot.road.x, e.spot.z - spot.road.z) < APART) {
          if (!e.done) known = false;
          else near = !!e.stop;
        }
      }
      if (!near && !known) continue;
      w.done = true;
      w.stop = !!spot && !near;
      if (!w.stop) continue;
      list.push(spot!);
      byLine(spot!);
    }
  }

  return {
    /** The stops put in so far (the same list, added to). */
    list: list as readonly BusStop[],
    /** The map's railways, its own first, and its places: a stop by each station, then each town and village. */
    want(railways: Railway[], places: Places): void {
      list.length = 0;
      lineOf.clear();
      for (const [s, g] of drawn) putAway(g, s);
      drawn.clear();
      lines = railways;
      wanted = [
        ...railways.flatMap((r) => r.stations).map((st) => ({ x: st.x, z: st.z, name: `${st.name} station`, station: st.name })), // (not two stops called Harlech)
        ...places.places.filter((p) => p.kind === "town" || p.kind === "village").map((p) => ({ x: p.x, z: p.z, name: p.name })),
      ];
    },
    /**
     * The roads about `at` have changed: the places by them looked at again. Each stop's at the nearest point to its
     * place on a plain stretch of road (not a junction, where the kerb runs into the side road; failing one, the nearest
     * of any). `held`: whether every road within `r` metres of (x, z) is in. The roads are gone through once, each
     * point asked about only by the places round it.
     */
    *lookJob(graph: DriveGraph, held: (x: number, z: number, r: number) => boolean, at: { x: number; z: number }): Job {
      const near = wanted.filter((w) => w.spot === undefined && Math.hypot(w.x - at.x, w.z - at.z) < LOOK_REACH && held(w.x, w.z, 0));
      if (!near.length) return;
      const cell = (i: number, j: number) => i * 65536 + j;
      const round = new Map<number, number[]>(); // (each place in its square and the eight about it)
      near.forEach((p, k) => {
        const ci = Math.floor(p.x / ROAD_REACH), cj = Math.floor(p.z / ROAD_REACH);
        for (let i = ci - 1; i <= ci + 1; i++)
          for (let j = cj - 1; j <= cj + 1; j++) {
            const some = round.get(cell(i, j));
            if (some) some.push(k);
            else round.set(cell(i, j), [k]);
          }
      });
      yield;
      type Best = { n: number; d: number };
      const plain: (Best | undefined)[] = [], any: (Best | undefined)[] = [];
      for (let n = 0; n < graph.count; n++) {
        if (n % 1000 === 999) yield;
        const x = graph.x(n), z = graph.z(n), about = round.get(cell(Math.floor(x / ROAD_REACH), Math.floor(z / ROAD_REACH)));
        if (!about) continue;
        const best = graph.neighbours(n).length === 2 ? plain : any;
        for (const k of about) {
          const d = Math.hypot(near[k].x - x, near[k].z - z);
          if (d <= ROAD_REACH && d < (best[k]?.d ?? Infinity)) best[k] = { n, d };
        }
      }
      yield;
      for (const [k, w] of near.entries()) {
        if (w.spot !== undefined) continue; // (looked at by another job meanwhile)
        const found = plain[k];
        if (!held(w.x, w.z, found?.d ?? ROAD_REACH)) continue; // (there may be a nearer one still to come)
        const n = found ?? any[k];
        w.spot = n ? kerbBy(graph, n.n, w) : null;
        if (k % 8 === 7) yield;
      }
      yield;
      settle();
    },
    /** The stops near (x, z) drawn, one more a time, and those well behind put away; the people at them moved on `dt` seconds. */
    step(x: number, z: number, dt: number): void {
      const folk = o.folk?.();
      for (const [s, people] of here) if (Math.abs(s.x - x) < STIRRING && Math.abs(s.z - z) < STIRRING) folk?.step(people, { x, y: 0, z }, dt);
      if (++tick % 10) return;
      for (const s of drawn.keys()) {
        const d = Math.hypot(s.x - x, s.z - z);
        if (d > PEOPLE_GONE) sendOff(s);
        else if (folk && d < PEOPLE && !here.has(s)) {
          here.set(s, waiters(s).map((w, k) => folk.person(customerLook(Math.round(s.x * 3 + s.z) + k * 3), { ...w, role: "customer" }, o.ground(w.x, w.z))));
          for (const p of here.get(s)!) o.add(p.figure.group);
          return; // (one stop's a time)
        }
      }
      for (const [s, g] of drawn)
        if (Math.hypot(s.x - x, s.z - z) > PUT_AWAY || o.gone(s.x, s.z)) {
          putAway(g, s);
          drawn.delete(s);
        }
      const close = [...drawn.keys()].filter((s) => Math.hypot(s.x - x, s.z - z) < PEOPLE), again = close[++looked % (close.length || 1)];
      if (again && heights(again).some((y, k) => Math.abs(y - laidAt.get(again)![k]) > 0.02)) {
        putAway(drawn.get(again)!, again);
        drawn.delete(again);
      }
      const next = list.find((s) => !drawn.has(s) && Math.abs(s.x - x) < DRAWN && Math.abs(s.z - z) < DRAWN && Math.hypot(s.x - x, s.z - z) < DRAWN && !o.gone(s.x, s.z));
      if (!next) return;
      const g = buildBusStop(next, o.ground, !folk);
      drawn.set(next, g);
      laidAt.set(next, heights(next));
      o.add(g);
    },
    /** Those drawn now, and the height of the ground each is on. */
    shown: () => [...drawn].map(([stop, g]) => ({ stop, y: g.position.y })),
    /** Where the regular bus calls: the stops of the line whose stop's nearest (x, z), in its order. */
    route(x: number, z: number): BusStop[] {
      let line: number | undefined, best = Infinity;
      for (const [s, by] of lineOf) {
        const d = Math.hypot(s.x - x, s.z - z);
        if (d < best) (best = d), (line = by.line);
      }
      return [...lineOf].filter(([, by]) => by.line === line).sort(([, a], [, b]) => a.along - b.along).map(([s]) => s);
    },
  };
}

// ---- What's there: the post and its flag, BUS STOP on the road, and whoever's waiting ----

/** The flag's foot, and its size (metres): black over yellow, "BWS · BUS" over the stop's name. */
export const FLAG = { bottom: 1.75, width: 0.8, height: 1 };
const INK = 0x1a1a1a, YELLOW = 0xffd23f;

/** Where the ports' host writes a stop's flag, both sides: [x, y, z, facing, text, its board, letters] each 0.5 m high. */
export function flagWords(s: BusStop, y: number): { x: number; y: number; z: number; facing: number; text: string; board: number; ink: number }[] {
  return [s.facing, s.facing + Math.PI].flatMap((facing) => {
    const at = { x: s.x + Math.sin(facing) * 0.04, z: s.z + Math.cos(facing) * 0.04, facing };
    return [
      { ...at, y: y + FLAG.bottom + 0.5, text: "BWS · BUS", board: INK, ink: YELLOW },
      { ...at, y: y + FLAG.bottom, text: s.name, board: YELLOW, ink: INK },
    ];
  });
}

const canDraw = () => typeof document !== "undefined";
const steel = () => new THREE.MeshStandardMaterial({ color: 0x555a60, roughness: 0.6 });

/** Where the one or two waiting stand: along the kerb from the post and a little back from it, facing the road. */
function waiters(s: BusStop): { x: number; z: number; yaw: number }[] {
  const along = { x: Math.sin(s.facing), z: Math.cos(s.facing) }, back = { x: -along.z, z: along.x };
  return Array.from({ length: 1 + (Math.abs(Math.round(s.x + s.z)) % 2) }, (_, k) => ({
    x: s.x + along.x * (0.8 + k * 0.7) + back.x * 0.3,
    z: s.z + along.z * (0.8 + k * 0.7) + back.z * 0.3,
    yaw: Math.atan2(back.x, back.z),
  }));
}

/** The stop at `s`, with Classic's plain people waiting if `plain`. */
function buildBusStop(s: BusStop, ground: (x: number, z: number) => number, plain: boolean): THREE.Group {
  const g = new THREE.Group(), y = ground(s.x, s.z);
  g.name = "bus stop";
  g.position.set(s.x, y, s.z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, FLAG.bottom, 6).translate(0, FLAG.bottom / 2, 0), steel());
  pole.name = "bus stop post";
  pole.castShadow = true;
  g.add(pole);
  // the flag, facing along the road (read from either way), its edge dark
  const flag = new THREE.Group();
  flag.position.y = FLAG.bottom + FLAG.height / 2;
  flag.rotation.y = s.facing;
  flag.add(new THREE.Mesh(new THREE.BoxGeometry(FLAG.width + 0.08, FLAG.height + 0.08, 0.05), new THREE.MeshStandardMaterial({ color: 0x2b2f2e, roughness: 0.7 })));
  if (canDraw()) {
    const face = new THREE.MeshBasicMaterial({ map: flagPicture(s.name) }), plane = new THREE.PlaneGeometry(FLAG.width, FLAG.height);
    for (const side of [0, Math.PI]) {
      const m = new THREE.Mesh(plane, face);
      m.position.z = side ? -0.03 : 0.03;
      m.rotation.y = side;
      flag.add(m);
    }
  } else
    for (const [hex, up] of [[INK, 0.25], [YELLOW, -0.25]]) flag.add(new THREE.Mesh(new THREE.BoxGeometry(FLAG.width, 0.5, 0.06).translate(0, up, 0), new THREE.MeshStandardMaterial({ color: hex, roughness: 0.6 })));
  for (const m of flag.children) m.name = "bus stop flag";
  g.add(flag, roadWords(s, ground, y));
  for (const [k, w] of plain ? waiters(s).entries() : []) {
    const f = buildHumanFigure(Math.round(s.x * 3 + s.z) + k).group;
    f.name = "waiting";
    f.position.set(w.x - s.x, ground(w.x, w.z) - y, w.z - s.z);
    f.rotation.y = w.yaw;
    g.add(f);
  }
  g.userData.cullRadius = 5; // (the ports: drawn as near as it's built)
  return g;
}

const BAY = { width: 2.4, length: 9 };
let marking: THREE.MeshBasicMaterial | undefined;
/** BUS STOP in yellow on the road, in the lane beside the stop, as on the real road: laid along the ground. */
function roadWords(s: BusStop, ground: (x: number, z: number) => number, y: number): THREE.Mesh {
  const along = { x: Math.sin(s.facing), z: Math.cos(s.facing) };
  const at = Array.from({ length: 7 }, (_, k) => ground(s.lane.x + along.x * (k / 6 - 0.5) * BAY.length, s.lane.z + along.z * (k / 6 - 0.5) * BAY.length) - y);
  const height = (z: number) => {
    const f = Math.max(0, Math.min(5.999, (z / BAY.length + 0.5) * 6)), k = Math.floor(f);
    return at[k] + (at[k + 1] - at[k]) * (f - k) + 0.04;
  };
  let geometry: THREE.BufferGeometry;
  if (canDraw()) {
    marking ??= new THREE.MeshBasicMaterial({ map: roadPicture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    geometry = new THREE.PlaneGeometry(BAY.width, BAY.length, 1, 6).rotateX(-Math.PI / 2);
  } else {
    marking ??= new THREE.MeshBasicMaterial({ color: 0xe6bd3c });
    geometry = paintedWords();
  }
  const p = geometry.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setY(i, height(p.getZ(i)));
  const mark = new THREE.Mesh(geometry, marking);
  mark.name = "bus stop words";
  mark.position.set(s.lane.x - s.x, 0, s.lane.z - s.z);
  mark.rotation.y = s.facing;
  mark.renderOrder = 1;
  return mark;
}

/** The letters on the road as paint, where there's no canvas to draw them on: five squares wide and seven high each. */
const LETTERS: Record<string, string[]> = {
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
};
function paintedWords(): THREE.BufferGeometry {
  const corners: number[] = [];
  /** A patch of paint from (x0, z0) to (x1, z1), seen from above. */
  const patch = (x0: number, z0: number, x1: number, z1: number) => corners.push(x0, 0, z0, x0, 0, z1, x1, 0, z1, x0, 0, z0, x1, 0, z1, x1, 0, z0);
  const W = BAY.width / 2 - 0.1, L = BAY.length / 2 - 0.1, line = 0.15, dash = 0.45, gap = 0.3;
  for (let z = -L; z < L - dash / 2; z += dash + gap) for (const x of [-W, W - line]) patch(x, z, x + line, Math.min(L, z + dash));
  for (let x = -W; x < W - dash / 2; x += dash + gap) for (const z of [-L, L - line]) patch(x, z, Math.min(W, x + dash), z + line);
  // (the words run the way of the road, their tops to the left of it)
  const px = 0.1, words = "BUS STOP", long = words.length * 6 - 1;
  [...words].forEach((c, k) =>
    LETTERS[c]?.forEach((row, r) => {
      for (const run of row.matchAll(/#+/g)) {
        const from = (long / 2 - k * 6 - run.index) * px;
        patch((r - 3.5) * px, from - run[0].length * px, (r - 2.5) * px, from);
      }
    }),
  );
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(corners, 3));
  g.computeVertexNormals();
  return g;
}

function roadPicture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 480;
  const g = c.getContext("2d")!;
  g.strokeStyle = "rgba(255,210,63,.9)";
  g.lineWidth = 8;
  g.setLineDash([24, 16]);
  g.strokeRect(6, 6, 116, 468);
  g.fillStyle = "rgba(255,210,63,.9)";
  g.font = "bold 46px Helvetica, Arial, sans-serif";
  g.textAlign = "center";
  g.save();
  g.translate(64, 240);
  g.rotate(-Math.PI / 2);
  g.fillText("BUS STOP", 0, 16);
  g.restore();
  return new THREE.CanvasTexture(c);
}

/** A bus stop's sign: "BWS · BUS" over the stop's name, as the flag on its pole. */
function flagPicture(name: string): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 320;
  const g = c.getContext("2d")!;
  g.fillStyle = "#ffd23f";
  g.fillRect(0, 0, 256, 320);
  g.fillStyle = "#1a1a1a";
  g.fillRect(14, 14, 228, 150);
  g.fillStyle = "#ffd23f";
  g.font = "bold 64px Helvetica, Arial, sans-serif";
  g.textAlign = "center";
  g.fillText("BWS", 128, 80);
  g.fillText("BUS", 128, 148);
  g.fillStyle = "#1a1a1a";
  g.font = "bold 34px Helvetica, Arial, sans-serif";
  const words = name.split(" ");
  const lines = words.length > 1 && name.length > 12 ? [words.slice(0, Math.ceil(words.length / 2)).join(" "), words.slice(Math.ceil(words.length / 2)).join(" ")] : [name];
  lines.forEach((l, k) => g.fillText(l, 128, 220 + k * 44, 236));
  return new THREE.CanvasTexture(c);
}
