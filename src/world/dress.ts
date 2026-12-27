/**
 * What's laid out in one flat colour, given its materials (skins.ts, matter.ts): the railway its stone and its rails
 * their sides, platforms their paving, coping and lines, bridges their concrete, field walls their stone, fences their
 * grain, hedges their leaves. The native ports do the same to maps baked before this (ports/core/src/dress.cpp).
 */
import * as THREE from "three";
import { seeded } from "./grove";
import { MATTER, type Matter } from "./matter";
import { eryri } from "../render/eryri";
import { detailWanted } from "./surfaces";
import { graphicsWanted } from "../ui/graphics";
import { leafPicture } from "./leaves";
import { SKIN_NAMES, type SkinName, addSkins } from "./skins";

/** The scans the world is drawn in (skins.ts), pixels a side; 0 on the plain settings, and where there's no page. */
export function skinScans(): number {
  if (typeof document === "undefined" || !detailWanted()) return 0;
  const g = graphicsWanted();
  return eryri() ? 1024 / g.eryriTextures : g.surfaces === "photos" ? 512 : g.surfaces === "detail" ? 256 : 0;
}

/** Whether what's laid out is dressed here: not in the native ports, which do it themselves (dress.cpp), quicker. */
export const dressing = (): boolean => typeof document !== "undefined";

let shared: THREE.MeshStandardMaterial | undefined, hedges: THREE.MeshStandardMaterial | undefined;
/** What everything dressed is drawn with: its colours and materials are its corners'. */
export function dressedMaterial(): THREE.MeshStandardMaterial {
  if (shared) return shared;
  shared = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  const size = skinScans();
  if (size) addSkins(shared, size);
  return shared;
}
/** ...and a hedge's leaves, close together. */
export function hedgeMaterial(): THREE.MeshStandardMaterial {
  if (hedges) return hedges;
  hedges = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const size = skinScans();
  if (size) addSkins(hedges, size, leafPicture);
  return hedges;
}

/** A sleeper: a baulk of timber, rough-sawn. */
export function sleeperShape(): THREE.BufferGeometry {
  const d = new Dressed();
  d.box([0, 0, 0], [2.6, 0.14, 0.26], rgb(0x665748), "sleeper");
  return d.geometry();
}

type V = [number, number, number];
const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: V, b: V): V => add(a, b, -1);
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V): V => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const same = (a: V, b: V) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 0.004;
const rgb = (hex: number, by = 1): V => {
  const c = new THREE.Color(hex);
  return [c.r * by, c.g * by, c.b * by];
};
export const matterOf = (k: Matter | SkinName): number => (k in MATTER ? MATTER[k as Matter] : (SKIN_NAMES as readonly string[]).indexOf(k));

/** Triangles, each corner with its place, its facing, its colour and its material (and how far up it is). */
export class Dressed {
  readonly at: V[] = [];
  readonly facing: V[] = [];
  readonly colour: V[] = [];
  readonly skin: number[] = [];

  static of(g: THREE.BufferGeometry): Dressed {
    const flat = g.index ? g.toNonIndexed() : g, d = new Dressed();
    if (!flat.getAttribute("normal")) flat.computeVertexNormals();
    const p = flat.getAttribute("position"), n = flat.getAttribute("normal");
    for (let i = 0; i < p.count; i++) d.corner([p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)], [1, 1, 1], 0, 0);
    return d;
  }
  corner(at: V, facing: V, colour: V, skin: number, up: number): void {
    this.at.push(at);
    this.facing.push(facing);
    this.colour.push(colour);
    this.skin.push(skin, up);
  }
  paint(i: number, colour: V, what: Matter | SkinName, up = 0): void {
    this.colour[i] = colour;
    this.skin[i * 2] = matterOf(what);
    this.skin[i * 2 + 1] = up;
  }
  /** Four corners in order, wound to face the way it's told. */
  quad(a: V, b: V, c: V, d: V, n: V, colour: V, what: Matter | SkinName, up = 0): void {
    const k = matterOf(what), order = dot(cross(sub(b, a), sub(c, a)), n) >= 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
    for (const p of order) this.corner(p, n, colour, k, up);
  }
  box(centre: V, size: V, colour: V, what: Matter | SkinName, up = 1): void {
    for (let axis = 0; axis < 3; axis++)
      for (const s of [-1, 1]) {
        const u = (axis + 1) % 3, v = (axis + 2) % 3, n: V = [0, 0, 0];
        n[axis] = s;
        const at = (p: number, q: number): V => {
          const c: V = [...centre];
          c[axis] += (s * size[axis]) / 2;
          c[u] += (p * size[u]) / 2;
          c[v] += (q * size[v]) / 2;
          return c;
        };
        this.quad(at(-1, -1), at(1, -1), at(1, 1), at(-1, 1), n, colour, what, up);
      }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(this.at.flat()), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(this.facing.flat()), 3));
    g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(this.colour.flat()), 3));
    g.setAttribute("skin", new THREE.BufferAttribute(new Float32Array(this.skin), 2));
    g.computeBoundingSphere();
    return g;
  }
}

/** Each strip across the track as trackMesh.ts lays them: left, right at one end; left, right at the other. */
function eachStrip(d: Dressed, count: number, f: (q: V[]) => void): void {
  for (let i = 0; i + 6 <= count; i += 6) if (same(d.at[i + 3], d.at[i + 2]) && same(d.at[i + 4], d.at[i + 1])) f([d.at[i], d.at[i + 2], d.at[i + 1], d.at[i + 5]]);
}
const outward = (q: V[], side: number): V => {
  const a = side ? sub(q[1], q[0]) : sub(q[0], q[1]);
  return unit([a[0], 0, a[2]]);
};

/** The strips themselves, wound to face up (they're laid seen from either side). */
function faceUp(d: Dressed, count: number): void {
  for (let i = 0; i + 3 <= count; i += 3) if (cross(sub(d.at[i + 1], d.at[i]), sub(d.at[i + 2], d.at[i]))[1] < 0) [d.at[i + 1], d.at[i + 2]] = [d.at[i + 2], d.at[i + 1]];
}

/** The track's stone: up to just under the sleepers' tops, a shoulder each side down into the ground. */
export function dressBallast(points: Float32Array): THREE.BufferGeometry {
  const d = Dressed.of(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(points, 3)));
  const stone = rgb(0x857d72), shoulder = rgb(0x857d72, 0.9), n = d.at.length;
  for (let i = 0; i < n; i++) {
    d.at[i][1] += 0.105;
    d.facing[i] = [0, 1, 0];
    d.paint(i, stone, "ballast");
  }
  eachStrip(d, n, (q) => {
    for (const side of [0, 1]) {
      const o = outward(q, side), down: V = [o[0] * 0.72, -0.46, o[2] * 0.72];
      d.quad(q[side], q[side + 2], add(q[side + 2], down), add(q[side], down), unit([o[0] * 0.46, 0.52, o[2] * 0.46]), shoulder, "ballast");
    }
  });
  faceUp(d, n);
  return d.geometry();
}

/** The rails: worn bright on top, rusty down their sides. */
export function dressRails(points: Float32Array): THREE.BufferGeometry {
  const d = Dressed.of(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(points, 3)));
  const worn = rgb(0xaeb2b5), rust = rgb(0x5b4434), n = d.at.length;
  for (let i = 0; i < n; i++) {
    d.facing[i] = [0, 1, 0];
    d.paint(i, worn, "rail");
  }
  eachStrip(d, n, (q) => {
    for (const side of [0, 1]) {
      const o = outward(q, side), foot: V = [o[0] * 0.035, -0.12, o[2] * 0.035];
      d.quad(q[side], q[side + 2], add(q[side + 2], foot), add(q[side], foot), unit([o[0], 0.3, o[2]]), rust, "rust");
    }
  });
  faceUp(d, n);
  return d.geometry();
}

type Top = { first: number; far: [V, V]; near: [V, V]; joined: [boolean, boolean] };
/** Platforms (stations.ts platformSlabs): tarmac, stone sides, a pale coping and a line along each edge, their slabs
 * brought together where one meets the next (each is laid level at its own middle's height). */
export function dressPlatforms(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const d = Dressed.of(g), n = d.at.length;
  const paving = rgb(0x85827c), wall = rgb(0x84796a), coping = rgb(0xb7b1a4), line = rgb(0xe9e4d2);
  const tops: Top[] = [];
  for (let i = 0; i + 6 <= n; i += 3) {
    if (d.facing[i][1] < 0.6 || d.facing[i + 3][1] < 0.6 || !same(d.at[i + 3], d.at[i + 1]) || !same(d.at[i + 5], d.at[i + 2])) continue;
    tops.push({ first: i, far: [[...d.at[i]], [...d.at[i + 2]]], near: [[...d.at[i + 1]], [...d.at[i + 4]]], joined: [false, false] });
    i += 3;
  }
  const move = (t: Top, farEnd: boolean, by: V) => {
    for (const corner of farEnd ? t.far : t.near) {
      for (let i = Math.max(0, t.first - 12); i < Math.min(n, t.first + 24); i++) {
        const p = d.at[i];
        if (Math.abs(p[0] - corner[0]) + Math.abs(p[2] - corner[2]) > 0.01) continue;
        if (Math.abs(p[1] - corner[1]) < 0.01) p[1] += by[1];
        p[0] += by[0];
        p[2] += by[2];
      }
      for (let k = 0; k < 3; k++) corner[k] += by[k];
    }
  };
  const middle = (t: Top, farEnd: boolean): V => (farEnd ? add(t.far[0], sub(t.far[1], t.far[0]), 0.5) : add(t.near[0], sub(t.near[1], t.near[0]), 0.5));
  for (const a of tops)
    for (const b of tops) {
      if (a === b) continue;
      const p = middle(a, true), q = middle(b, false), step = q[1] - p[1];
      if (Math.hypot(p[0] - q[0], p[2] - q[2]) > 1.7 || Math.abs(step) > 0.5) continue;
      a.joined[0] = b.joined[1] = true;
      move(a, true, [0, step / 2, 0]);
      move(b, false, [0, -step / 2, 0]);
      const flat = (v: V): V => unit([v[0], 0, v[2]]), da = flat(sub(p, middle(a, false))), db = flat(sub(middle(b, true), q));
      const lap: V = [(p[0] - q[0]) / 2, 0, (p[2] - q[2]) / 2];
      if (dot(da, db) > 0.9995 && dot(lap, da) > 0) move(a, true, [-lap[0], 0, -lap[2]]), move(b, false, lap);
      else move(b, false, [0, -0.02, 0]); // (round a bend they lap, one a little under the other)
    }
  for (let i = 0; i < n; i += 3) {
    const flat = d.facing[i][1] > 0.55, low = Math.min(d.at[i][1], d.at[i + 1][1], d.at[i + 2][1]);
    for (let j = i; j < i + 3; j++) flat ? d.paint(j, paving, "asphalt") : d.paint(j, wall, "stoneSquared", d.at[j][1] - low);
  }
  for (const t of tops) {
    const wide = sub(t.far[1], t.far[0]);
    // the face at an end that meets the next: only its top edge can be seen, a hair's step, and as paving
    const along = unit(sub(middle(t, true), middle(t, false)));
    for (let i = Math.max(0, t.first - 12); i < Math.min(n, t.first + 24); i++) {
      const k = dot(d.facing[i], along);
      if ((k > 0.9 && t.joined[0]) || (k < -0.9 && t.joined[1])) d.facing[i] = [0, 1, 0], d.paint(i, paving, "asphalt");
    }
    if (Math.hypot(...wide) < 1.6) continue;
    const across = unit(wide);
    for (const side of [0, 1]) {
      const band = (from: number, to: number, lift: number, colour: V) => {
        const s = side ? -1 : 1, off = (p: V, k: number): V => add([p[0], p[1] + lift, p[2]], across, k * s);
        d.quad(off(t.far[side], from), off(t.near[side], from), off(t.near[side], to), off(t.far[side], to), [0, 1, 0], colour, "concrete", 1);
      };
      band(-0.04, 0.46, 0.008, coping);
      band(0.62, 0.72, 0.012, line);
    }
  }
  return d.geometry();
}

export function dressBridges(g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!g.getAttribute("position")) return g;
  const d = Dressed.of(g), deck = rgb(0x83817c), side = rgb(0xa39e92);
  d.facing.forEach((n, i) => (n[1] > 0.55 ? d.paint(i, deck, "asphalt") : d.paint(i, side, "concrete", 3)));
  return d.geometry();
}

export function dressWalls(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const d = Dressed.of(g), stone = rgb(0x918b7f);
  for (let i = 0; i + 2 < d.at.length; i += 3) {
    const low = Math.min(d.at[i][1], d.at[i + 1][1], d.at[i + 2][1]);
    for (let j = i; j < i + 3; j++) d.paint(j, stone, "stoneRubble", d.facing[j][1] > 0.5 ? 1.2 : d.at[j][1] - low);
  }
  return d.geometry();
}

/** Posts and rails, their grain the way each is longest. */
export function dressTimber(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const d = Dressed.of(g), wood = rgb(0x7d6a54);
  for (let i = 0; i + 2 < d.at.length; i += 3) {
    const longest = [0, 1, 2].map((j) => sub(d.at[i + j], d.at[i + ((j + 1) % 3)])).reduce((a, b) => (dot(b, b) > dot(a, a) ? b : a));
    for (let j = i; j < i + 3; j++) d.paint(j, wood, Math.abs(longest[1]) > Math.hypot(longest[0], longest[2]) ? "woodUp" : "woodAlong", 1);
  }
  return d.geometry();
}

/** A hedge: a close mass of leaves, and the sprays over it that keep it from being a box (their pictures' place in
 * foliage.ts's leaves as uv, their light as colour). */
export function dressHedges(g: THREE.BufferGeometry): { mass: THREE.BufferGeometry; sprays: THREE.BufferGeometry } {
  const d = Dressed.of(g), green = rgb(0x42592f, 0.75), random = seeded(77);
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], light: number[] = [], index: number[] = [];
  let owed = 0;
  for (let i = 0; i + 2 < d.at.length; i += 3) {
    for (let j = i; j < i + 3; j++) d.paint(j, green, "hedge", 1);
    const [a, b, c] = [d.at[i], d.at[i + 1], d.at[i + 2]], face = d.facing[i];
    if (face[1] < -0.5) continue;
    for (owed += (Math.hypot(...cross(sub(b, a), sub(c, a))) / 2) * 3.2; owed >= 1; owed--) {
      let u = random(), w = random();
      if (u + w > 1) (u = 1 - u), (w = 1 - w);
      const f = unit(add(face, [random() - 0.5, random() * 0.6, random() - 0.5], 1.1));
      const x = unit(cross(Math.abs(f[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0], f)), y = cross(f, x);
      const half = 0.3 + random() * 0.14, lit = 0.62 + random() * 0.4, k = pos.length / 3, shade = unit(add(face, [0, 0.45, 0]));
      const centre = add(add(add(add(a, sub(b, a), u), sub(c, a), w), face, 0.05), [0, half * 0.35, 0]);
      for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        pos.push(...add(add(centre, x, s * half), y, t * half));
        nor.push(...shade);
        uv.push(0.5 + (s + 1) / 4, 0.5 + (1 - t) / 4);
        const l = lit * (0.72 + 0.28 * t);
        light.push(0.055 * l, 0.1 * l, 0.028 * l);
      }
      index.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
  }
  const sprays = new THREE.BufferGeometry();
  sprays.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
  sprays.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(nor), 3));
  sprays.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(uv), 2));
  sprays.setAttribute("color", new THREE.BufferAttribute(new Float32Array(light), 3));
  sprays.setIndex(index);
  return { mass: d.geometry(), sprays };
}

/** A station's shelter, about its middle (3 x 2.4 x 1.4 m): a roof on four posts, a glazed screen down the middle and
 * a bench each side of it, so it's the same from the platform's either edge. */
export function shelterShape(): THREE.BufferGeometry {
  const d = new Dressed(), green = rgb(0x2f4a3a), pane = rgb(0x9fb4b4), wood = rgb(0x8a7256);
  const plain = (at: V, size: V, c: V) => d.box(at, size, c, "rust");
  for (const x of [-1.4, 1.4]) for (const z of [-0.6, 0.6]) plain([x, -0.1, z], [0.09, 2.2, 0.09], green);
  plain([0, 1.06, 0], [3.3, 0.14, 1.7], green);
  d.box([0, 1.16, 0], [3.4, 0.06, 1.8], rgb(0x6f7271), "felt", 3);
  for (const y of [-0.55, 0.88]) plain([0, y, 0], [2.8, 0.07, 0.07], green);
  for (const x of [-0.7, 0, 0.7]) plain([x, 0.16, 0], [0.05, 1.4, 0.05], green);
  d.box([0, 0.16, 0], [2.8, 1.4, 0.02], pane, "concrete", 3);
  for (const z of [-0.3, 0.3]) {
    d.box([0, -0.74, z], [2.5, 0.05, 0.36], wood, "woodAlong");
    for (const x of [-1.1, 0, 1.1]) plain([x, -0.98, z], [0.06, 0.44, 0.3], green);
  }
  return d.geometry();
}
