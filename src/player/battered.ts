import * as THREE from "three";
import { type Press, type V3, depthOf, press } from "./crumple";

/**
 * How battered a vehicle looks: its bodywork pressed in where it's been hit (crumple.ts), and what's come off it or broken
 * on it. It's done to the vehicle's own model, whichever that is (your car's many meshes, or the one-piece ones other
 * people drive, plainVehicle.ts); each mesh keeps the shape it was made in until it's first hit, and has it back when mended.
 */
export type Part =
  | "bumper:front" | "bumper:rear" | "door:left" | "door:right" | "mirror:left" | "mirror:right"
  | "glass:front" | "glass:rear" | "glass:left" | "glass:right" | "lamps:front" | "lamps:rear";
/** One thing that's happened to it: enough of them, in order, make any other of its kind look the same. */
export type Mark = { press: Press } | { off: Part } | { flat: number };

/** Which corner a wheel's at: the bit it has in `flats`. Left front, right front, left rear, right rear. */
export const WHEELS = [1, 2, 4, 8] as const;

/** Whether the bit of bodywork named `of`, its middle at (x, y, z) and facing `n`, is some of a part. In a hatchback's own
 * metres (carShape.ts): the front doors run from the windscreen's foot to the B pillar, over the sills. */
const DOOR = { from: -0.8, to: 0.41, sill: 0.345, waist: 1.0 };
const doorway = (z: number) => z > DOOR.from && z < DOOR.to;
const PARTS: Record<Part, (of: string, x: number, y: number, z: number, nx: number, nz: number) => boolean> = {
  "bumper:front": (of, _x, y, z) => of === "bumper:front" || (z < -1.6 && (of === "plates" || (of === "bodyTrim" && y > 0.3))),
  "bumper:rear": (of, _x, y, z) => of === "bumper:rear" || (z > 1.6 && (of === "plates" || (of === "bodyTrim" && y > 0.34))),
  "door:left": (of, x, y, z, nx) => x < 0 && door(of, -x, y, z, nx),
  "door:right": (of, x, y, z, nx) => x > 0 && door(of, x, y, z, nx),
  "mirror:left": (of, x) => of === "mirrors" && x < 0,
  "mirror:right": (of, x) => of === "mirrors" && x > 0,
  "glass:front": (of, _x, _y, z, nx, nz) => of === "glass" && z < 0 && nz < 0 && Math.abs(nx) < 0.6,
  "glass:rear": (of, _x, _y, z, nx, nz) => of === "glass" && z > 1 && nz > 0 && Math.abs(nx) < 0.6,
  "glass:left": (of, x, _y, _z, nx) => of === "glass" && x < 0 && Math.abs(nx) >= 0.6,
  "glass:right": (of, x, _y, _z, nx) => of === "glass" && x > 0 && Math.abs(nx) >= 0.6,
  "lamps:front": (of) => of === "headlamps",
  "lamps:rear": (of) => of === "taillamps",
};
function door(of: string, x: number, y: number, z: number, nx: number): boolean {
  if (!doorway(z)) return false;
  if (of === "glass") return Math.abs(nx) >= 0.6;
  if (of === "mirrors") return true;
  if (of === "bodyTrim") return x > 0.75 && y > 0.7;
  if (of === "cabin") return x > 0.55 && y > DOOR.sill;
  if (of === "body" || of.startsWith("vehicle:")) return x > 0.66 && y > DOOR.sill && y < DOOR.waist;
  return false;
}
const SOCKET = new THREE.MeshStandardMaterial({ color: 0x141517, roughness: 0.8 });
/** What's glass or a lamp breaks up; the rest comes off whole. */
const BREAKS = (p: Part) => p.startsWith("glass") || p.startsWith("lamps");

type Skin = {
  mesh: THREE.Mesh;
  /** The mesh's own frame to the shell's, and back. */
  out: THREE.Matrix4; back: THREE.Matrix4;
  /** What each run of its triangles is. */
  runs: Run[];
  /** The shape it was made in, once it has one of its own; and what it was made of, if that's been changed. */
  made?: THREE.BufferGeometry;
  of?: THREE.Mesh["material"];
};
/** Some of a vehicle made in one piece (plainVehicle.ts), and what it was: its triangles, as places in the index, and its points. */
export type Run = { name: string; from: number; to: number; first: number; last: number };

/** What a mesh is: its own name, or what it's part of. */
export const nameOf = (o: THREE.Object3D, shell: THREE.Object3D): string => {
  for (let p: THREE.Object3D | null = o; p && p !== shell; p = p.parent) if (p.name) return p.name;
  return "";
};
const WHEEL = /^(tyre|rim|wheel)/;

/** Told of what's come off (its shape, in the vehicle's own metres, coloured) and what's broken, and where on it. */
export type Shedding = { shed?(piece: THREE.BufferGeometry, part: Part, at: V3): void; smash?(part: Part, at: V3): void };

export type Battered = ReturnType<typeof createBattered>;

/**
 * `shell`: what holds the vehicle's bodywork, scaled for its kind. `family`: it's built on the hatchback's body, so its
 * doors, bumpers and glass are where the hatchback's are, and can come off.
 */
export function createBattered(shell: THREE.Object3D, family: () => boolean, on: Shedding = {}) {
  const marks: Mark[] = [];
  const gone = new Set<Part>();
  let flats = 0, front = 0, rear = 0;
  const sides = { left: 0, right: 0 };
  const skins = new Map<THREE.Mesh, Skin>();
  const N = new THREE.Matrix3(), V = new THREE.Vector3(), W = new THREE.Vector3();

  /** Its bodywork as it's shown now (not its wheels, its flames, nor whoever's in it). */
  const each = (visit: (s: Skin) => void) => {
    const stack: THREE.Object3D[] = [...shell.children];
    while (stack.length) {
      const o = stack.pop()!;
      if (!o.visible || o.name === "nitro" || o.userData.rider || WHEEL.test(o.name)) continue;
      stack.push(...o.children);
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) continue;
      let s = skins.get(mesh);
      if (!s) {
        const g = mesh.geometry, out = new THREE.Matrix4();
        for (let p: THREE.Object3D = mesh; p !== shell; p = p.parent!) (p.updateMatrix(), out.premultiply(p.matrix));
        s = { mesh, out, back: out.clone().invert(), runs: (g.userData.runs as Run[] | undefined) ?? [{ name: nameOf(mesh, shell), from: 0, to: g.getIndex()?.count ?? 0, first: 0, last: g.getAttribute("position").count }] };
        skins.set(mesh, s);
      }
      visit(s);
    }
  };
  /** A mesh's shape made its own, to be changed (it's shared with every other of its kind). */
  const own = (s: Skin): THREE.BufferGeometry => {
    if (s.made) return s.mesh.geometry;
    s.made = s.mesh.geometry;
    const g = s.made.clone();
    if (!g.getIndex()) g.setIndex([...Array(g.getAttribute("position").count).keys()]);
    g.userData = {};
    s.mesh.geometry = g;
    // (the native games are sent it again: moversFrame)
    s.mesh.userData.drape = () => s.mesh.userData.reshaped === true && !(s.mesh.userData.reshaped = false);
    return g;
  };
  const changed = (s: Skin) => {
    const g = s.mesh.geometry;
    g.getAttribute("position").needsUpdate = g.getAttribute("normal").needsUpdate = true;
    s.mesh.userData.reshaped = true;
  };

  const dent = (p: Press) => {
    each((s) => {
      const at = V.set(p.at.x, p.at.y, p.at.z).applyMatrix4(s.back), into = W.set(p.into.x, p.into.y, p.into.z).applyMatrix3(N.setFromMatrix4(s.back)).normalize();
      const g0 = s.mesh.geometry;
      // (nowhere near it: left alone)
      if (!g0.boundingSphere) g0.computeBoundingSphere();
      const b = g0.boundingSphere!;
      if (b.center.distanceTo(at) > b.radius + p.reach + p.depth * 3) return;
      const g = own(s), rest = s.made!.getAttribute("position").array;
      const points = g.getAttribute("position").array as Float32Array, normals = g.getAttribute("normal").array as Float32Array;
      const q: Press = { at: { x: at.x, y: at.y, z: at.z }, into: { x: into.x, y: into.y, z: into.z }, depth: p.depth, reach: p.reach };
      let any = false;
      for (const r of s.runs) if (!WHEEL.test(r.name)) any = press(points, normals, rest, q, r.first, r.last) || any;
      if (any) changed(s);
    });
  };

  /** What of it is `part`, taken off it: its shape, in the vehicle's own metres, or undefined if it has none (or it's gone already). */
  const cut = (part: Part): { piece: THREE.BufferGeometry; at: V3 } | undefined => {
    const is = PARTS[part], at: number[] = [], nor: number[] = [], rgb: number[] = [];
    const P = [0, 1, 2].map(() => new THREE.Vector3()), Q = new THREE.Vector3(), c = new THREE.Color();
    each((s) => {
      const g0 = s.made ?? s.mesh.geometry, idx0 = g0.getIndex(), rest = g0.getAttribute("position");
      if (!idx0) return;
      const picked: number[] = [];
      for (const run of s.runs) {
        for (let k = run.from; k < run.to; k += 3) {
          // (by where it was made, not where it's been knocked to)
          for (let i = 0; i < 3; i++) P[i].fromBufferAttribute(rest, idx0.getX(k + i)).applyMatrix4(s.out);
          const x = (P[0].x + P[1].x + P[2].x) / 3, y = (P[0].y + P[1].y + P[2].y) / 3, z = (P[0].z + P[1].z + P[2].z) / 3;
          Q.crossVectors(P[1].sub(P[0]), P[2].sub(P[0])).normalize();
          if (is(run.name, x, y, z, Q.x, Q.z)) picked.push(k);
        }
      }
      if (!picked.length) return;
      const g = own(s), idx = g.getIndex()!, pos = g.getAttribute("position"), n = g.getAttribute("normal"), colours = g.getAttribute("color");
      const m = (Array.isArray(s.mesh.material) ? s.mesh.material[0] : s.mesh.material) as THREE.MeshStandardMaterial;
      N.getNormalMatrix(s.out);
      if (part.startsWith("lamps")) {
        // (broken where they are: dark sockets, not bare paint)
        for (const k of picked) for (let i = 0; i < 3; i++) {
          const v = idx.getX(k + i);
          V.fromBufferAttribute(pos, v).applyMatrix4(s.out).multiply(shell.scale);
          at.push(V.x, V.y, V.z);
          if (m.vertexColors && colours) colours.setXYZ(v, 0.012, 0.013, 0.015);
        }
        if (m.vertexColors && colours) colours.needsUpdate = true;
        else (s.of ??= s.mesh.material), (s.mesh.material = SOCKET);
        changed(s);
        return;
      }
      for (const k of picked) {
        if (idx.getX(k) === idx.getX(k + 1)) continue; // (gone with something else)
        for (let i = 0; i < 3; i++) {
          const v = idx.getX(k + i);
          V.fromBufferAttribute(pos, v).applyMatrix4(s.out).multiply(shell.scale);
          at.push(V.x, V.y, V.z);
          V.fromBufferAttribute(n, v).applyMatrix3(N).normalize();
          nor.push(V.x, V.y, V.z);
          c.copy(m.color ?? c.set(0xffffff));
          if (m.vertexColors && colours) (c.r *= colours.getX(v)), (c.g *= colours.getY(v)), (c.b *= colours.getZ(v));
          rgb.push(c.r, c.g, c.b);
        }
        idx.setX(k + 1, idx.getX(k));
        idx.setX(k + 2, idx.getX(k));
      }
      idx.needsUpdate = true;
      g.userData.triangles = undefined; // (what the native games were sent of it: portShape)
      changed(s);
    });
    if (!at.length) return undefined;
    const piece = new THREE.BufferGeometry();
    piece.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
    if (nor.length) piece.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)).setAttribute("color", new THREE.Float32BufferAttribute(rgb, 3));
    piece.computeBoundingBox();
    const mid = piece.boundingBox!.getCenter(new THREE.Vector3());
    return { piece, at: { x: mid.x, y: mid.y, z: mid.z } };
  };
  const off = (part: Part, quietly = false): boolean => {
    if (gone.has(part) || !family()) return false;
    gone.add(part);
    marks.push({ off: part });
    const c = cut(part);
    if (!c) return false;
    if (part.startsWith("door")) gone.add(part === "door:left" ? "mirror:left" : "mirror:right"); // (it's on the door)
    if (!quietly) BREAKS(part) ? on.smash?.(part, c.at) : on.shed?.(c.piece, part, c.at);
    return true;
  };
  const pressed = (p: Press) => {
    marks.push({ press: p });
    dent(p);
  };

  const self = {
    /** Which tyres are flat (WHEELS). */
    get flats() {
      return flats;
    },
    has: (part: Part) => !gone.has(part),
    /** Whether the window at `at`, facing `n`, is out, or the door it was in is off. */
    open: (at: V3, n: V3): boolean => {
      for (const p of gone) if (PARTS[p]("glass", at.x, at.y, at.z, n.x, n.z)) return true;
      return false;
    },
    /** What's happened to it, in order (kept, for another to be shown the same). */
    marks: (): readonly Mark[] => marks,
    get battered() {
      return marks.length > 0;
    },
    /**
     * Hit at `at`, going `into` it (a unit vector), as hard as running into a wall at `speed` m/s, over `reach` metres; all in
     * its own frame and life-size. It's dented there, and what can't take it comes off or breaks.
     */
    hit(at: V3, into: V3, speed: number, reach: number) {
      const depth = depthOf(speed);
      if (!depth) return;
      const s = shell.scale, a = { x: at.x / s.x, y: at.y / s.y, z: at.z / s.z };
      pressed({ at: a, into, depth, reach });
      if (into.z > 0.6) {
        front += depth;
        if (front > 0.11) off("lamps:front");
        if (front > 0.21) off("bumper:front");
        if (front > 0.42) off("glass:front");
      } else if (into.z < -0.6) {
        rear += depth;
        if (rear > 0.11) off("lamps:rear");
        if (rear > 0.21) off("bumper:rear");
        if (rear > 0.37) off("glass:rear");
      }
      if (Math.abs(into.x) > 0.6) {
        const side = into.x > 0 ? "left" : "right";
        sides[side] += depth;
        if (sides[side] > 0.075 && a.z < 0.6) off(`mirror:${side}`);
        if (sides[side] > 0.16) off(`glass:${side}`);
        if (sides[side] > 0.3 && a.z < 1.2) off(`door:${side}`);
      }
      // a corner hit hard enough takes the tyre there with it
      if (depth > 0.3 && Math.abs(a.x) > 0.5 && Math.abs(a.z) > 0.7) this.burst((a.x > 0 ? 1 : 0) + (a.z > 0 ? 2 : 0));
    },
    /** A bullet at `at`, going `dir` (its own frame, life-size): a tyre let down, a pane or a lamp broken, or a small dent. What it met. */
    shot(at: V3, dir: V3): "tyre" | "glass" | "body" {
      const s = shell.scale, a = { x: at.x / s.x, y: at.y / s.y, z: at.z / s.z };
      const wheel = (this.wheels?.() ?? []).findIndex((w) => Math.hypot(w.y - at.y, w.z - at.z) < w.r + 0.03 && Math.abs(w.x - at.x) < 0.45);
      if (wheel >= 0) return this.burst(wheel), "tyre";
      if (family()) {
        if (a.y > 0.98 && a.y < 1.42) {
          const part: Part | undefined = Math.abs(dir.x) > Math.abs(dir.z) ? (a.x < 0 ? "glass:left" : "glass:right") : a.z < 0 ? "glass:front" : "glass:rear";
          if (off(part)) return "glass";
        }
        if (a.y > 0.6 && a.y < 0.85 && Math.abs(a.x) > 0.35 && Math.abs(a.z) > 1.6 && off(a.z < 0 ? "lamps:front" : "lamps:rear")) return "glass";
      }
      if (marks.length < 200) pressed({ at: a, into: dir, depth: 0.022, reach: 0.13 });
      return "body";
    },
    /** Where its wheels are and how big, if they can be shot out: left front, right front, left rear, right rear (set by whoever has the vehicle). */
    wheels: undefined as undefined | (() => { x: number; y: number; z: number; r: number }[]),
    /** A tyre let down: the `k`th of WHEELS. Whether it was up. */
    burst(k: number): boolean {
      if (!(k >= 0 && k < 4) || flats & WHEELS[k]) return false;
      flats |= WHEELS[k];
      marks.push({ flat: k });
      return true;
    },
    off: (part: Part) => off(part),
    /** As another of its kind that's had `done` happen to it. */
    wear(done: readonly Mark[]) {
      for (const m of done) {
        if ("press" in m) pressed(m.press);
        else if ("off" in m) off(m.off, true);
        else this.burst(m.flat);
      }
    },
    /** As new. */
    mend() {
      if (!marks.length) return;
      for (const s of skins.values()) {
        if (!s.made) continue;
        const worn = s.mesh.geometry;
        s.mesh.geometry = s.made;
        s.made = undefined;
        if (s.of) s.mesh.material = s.of;
        s.of = undefined;
        s.mesh.userData.reshaped = true;
        worn.dispose();
      }
      skins.clear();
      marks.length = 0;
      gone.clear();
      flats = front = rear = sides.left = sides.right = 0;
    },
  };
  return self;
}
