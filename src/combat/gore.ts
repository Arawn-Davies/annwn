/**
 * Blood, and what else comes out of people: spray and spots, pools that spread and dry, smears, and (at its worst)
 * chunks and entrails that bounce, lie where they land and ride off on a car's roof. How much of it is a setting.
 *
 * Everything's an instanced mesh with a fixed number of copies, the oldest used again, and nothing's made once it's
 * running. What lies on the ground is `userData.still` (the ports are sent it again only when it changes: port.ts
 * moversFrame); what flies or rides is sent every frame, and only while there is any. Shared by the web game and the
 * native ports.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export type GoreLevel = "off" | "low" | "full" | "extreme";
type V3 = { x: number; y: number; z: number };
/** A vehicle something may land on: `y` where its wheels stand, facing `heading` (0 is -z), its size over all. */
export type GoreVehicle = { x: number; y: number; z: number; heading: number; length: number; width: number; height: number; key: object };

const POOLS = 24, SPOTS = 90, SMEARS = 60; // of each outline
const DROPS = 96, CHUNKS = 48, GUTS = 14;
const LASTS = 300; // seconds a stain's there
const BITS_LAST = 240;
const SPREADS = 10; // seconds a pool takes to its full size
const DRIES = 170; // seconds from wet to brown
const REDRAW = 0.1, REDRY = 4; // seconds between a spreading pool's sizes, and between looks at what's drying
const FAR = 150; // metres from the camera: nobody'd see it
const LIFT = 0.02, STACK = 0.0014; // metres off the ground, and between one stain and the next over it
const GRAVITY = 9.8;
const FLUNG = 6; // metres a second: a car stopped, turned or knocked by more than this at once throws off what's on it

// (linear; nothing here's glossy: low on the ground, a gloss has more of the sky in it than of the red)
const WET = [0.125, 0.0016, 0.0016], DRY = [0.05, 0.009, 0.006];
const FLESH = [0.24, 0.03, 0.025], GUT = [0.33, 0.085, 0.075];

/** A flat outline a metre across, facing up. */
function blob(sides: number, wobble: number, seed: number, x = 0, z = 0, size = 1): THREE.BufferGeometry {
  const at = [x, 0, z], index: number[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2, r = size * 0.5 * (1 - wobble * (0.5 + 0.5 * Math.sin(seed + i * 2.4) * Math.cos(seed * 1.7 + i * 1.3)));
    at.push(x + Math.cos(a) * r, 0, z + Math.sin(a) * r);
    index.push(0, 1 + ((i + 1) % sides), 1 + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(at), 3));
  g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(at.map((_, i) => (i % 3 === 1 ? 1 : 0))), 3));
  g.setIndex(index);
  return g;
}
/** A spot, with the few that flew off it ahead (along z). */
const spot = (seed: number) => mergeGeometries([blob(9, 0.4, seed, 0, -0.12, 0.72), blob(5, 0.3, seed + 1, 0.12, 0.3, 0.2), blob(4, 0.3, seed + 2, -0.14, 0.36, 0.13), blob(4, 0.3, seed + 3, 0.02, 0.45, 0.09)])!;
/** A streak a metre long along z and a metre wide, ragged at its sides. */
function streak(): THREE.BufferGeometry {
  const at: number[] = [], index: number[] = [];
  for (let j = 0; j <= 4; j++) at.push(-0.5 + 0.12 * (j % 2), 0, j / 4 - 0.5, 0.5 - 0.1 * ((j + 1) % 2), 0, j / 4 - 0.5);
  for (let j = 0; j < 4; j++) index.push(j * 2, j * 2 + 2, j * 2 + 1, j * 2 + 1, j * 2 + 2, j * 2 + 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(at), 3));
  g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(at.map((_, i) => (i % 3 === 1 ? 1 : 0))), 3));
  g.setIndex(index);
  return g;
}
/** A loop or two of tube, lying as it fell. */
const coil = (points: [number, number, number][]) =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 14, 0.024, 4);
const COILS: [number, number, number][][] = [
  [[-0.3, 0, 0.05], [-0.14, 0.01, -0.12], [0.05, 0.02, -0.08], [0.06, 0.03, 0.1], [-0.08, 0.05, 0.08], [0.02, 0.05, -0.05], [0.2, 0.02, 0], [0.34, 0, 0.12]],
  [[-0.2, 0, -0.16], [-0.02, 0.01, -0.2], [0.14, 0.01, -0.06], [0.04, 0.02, 0.12], [-0.12, 0.03, 0.06], [-0.06, 0.05, -0.08], [0.1, 0.03, 0.02], [0.16, 0, 0.24]],
];

type Stain = { on: boolean; born: number; size: number; long: number; spreads: boolean; drawn: number; shade: number; key: object | undefined; at: THREE.Vector3; turn: THREE.Quaternion };
type Bit = {
  state: 0 | 1 | 2 | 3; // none, flying, lying, on a vehicle
  born: number; bounces: number; size: number;
  at: THREE.Vector3; v: THREE.Vector3; turn: THREE.Quaternion; spin: THREE.Vector3;
  key: object | undefined; along: number; across: number; up: number; yaw: number;
};

export function createGore(o: {
  add: (m: THREE.Object3D) => void;
  /** The drawn ground at (x, z): road, pavement, grass, or a floor indoors at about `y`. */
  ground: (x: number, z: number, y?: number) => number;
  vehicles: () => readonly GoreVehicle[];
  level: () => GoreLevel;
  rand?: () => number;
}) {
  const rand = o.rand ?? Math.random;
  const m = new THREE.Matrix4(), size = new THREE.Vector3(), c = new THREE.Color(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), place = new THREE.Vector3();
  let clock = 0, eyeX = 0, eyeZ = 0, dryAt = REDRY, redraw = 0, spreading = false, empty = true;

  const mesh = (name: string, shape: THREE.BufferGeometry, most: number, rough: number, still: boolean) => {
    const made = new THREE.InstancedMesh(shape, new THREE.MeshStandardMaterial({ roughness: rough }), most);
    made.name = `gore:${name}`;
    made.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(most * 3), 3);
    made.count = 0;
    made.visible = false; // (nothing to go through with none)
    made.frustumCulled = false;
    made.receiveShadow = true;
    made.userData.cullRadius = 1e9; // (its place is the map's middle, and what's in it is anywhere)
    if (still) made.userData.still = true;
    o.add(made);
    return made;
  };
  /** Stains of one outline: a ring of them, the oldest used again. */
  const flats = (name: string, shape: THREE.BufferGeometry, most: number, rough: number) => ({
    mesh: mesh(name, shape, most, rough, true), next: 0, changed: false,
    all: Array.from({ length: most }, (): Stain => ({ on: false, born: 0, size: 0, long: 0, spreads: false, drawn: 0, shade: 1, key: undefined, at: new THREE.Vector3(), turn: new THREE.Quaternion() })),
  });
  type Flats = ReturnType<typeof flats>;
  const bits = (name: string, shape: THREE.BufferGeometry, most: number, colour: number[], rough: number) => ({
    mesh: mesh(name, shape, most, rough, false), next: 0, live: 0, colour,
    all: Array.from({ length: most }, (): Bit => ({ state: 0, born: 0, bounces: 0, size: 1, at: new THREE.Vector3(), v: new THREE.Vector3(), turn: new THREE.Quaternion(), spin: new THREE.Vector3(), key: undefined, along: 0, across: 0, up: 0, yaw: 0 })),
  });
  type Bits = ReturnType<typeof bits>;

  const pools = [1.3, 4.1, 7.7].map((seed, i) => flats(`pool:${i}`, blob(18, 0.42, seed), POOLS, 0.75));
  const spots = [2.2, 5.9].map((seed, i) => flats(`spot:${i}`, spot(seed), SPOTS, 0.9));
  const smears = flats("smear", streak(), SMEARS, 0.9);
  const stains = [...pools, ...spots, smears];
  const drops = bits("drop", new THREE.TetrahedronGeometry(0.5), DROPS, WET, 0.3);
  const chunks = bits("chunk", new THREE.IcosahedronGeometry(0.5, 0).scale(1, 0.7, 0.8), CHUNKS, FLESH, 0.35);
  const guts = COILS.map((points, i) => bits(`entrails:${i}`, coil(points), GUTS, GUT, 0.22));
  const loose = [drops, chunks, ...guts];

  const tint = (f: Flats, i: number) => {
    const s = f.all[i], k = Math.min(1, (clock - s.born) / DRIES);
    f.mesh.setColorAt(i, c.setRGB((WET[0] + (DRY[0] - WET[0]) * k) * s.shade, (WET[1] + (DRY[1] - WET[1]) * k) * s.shade, (WET[2] + (DRY[2] - WET[2]) * k) * s.shade));
  };
  const put = (f: Flats, i: number) => {
    const s = f.all[i];
    const k = s.spreads ? 0.25 + 0.75 * (1 - (1 - Math.min(1, (clock - s.born) / SPREADS)) ** 2) : 1;
    s.drawn = s.on ? s.size * k : 0;
    f.mesh.setMatrixAt(i, m.compose(s.at, s.turn, size.set(s.drawn, s.on ? 1 : 0, s.on ? s.long * k : 0)));
    f.changed = true;
  };
  /** Whoever changed anything: sent again. */
  const send = (f: Flats) => {
    if (!f.changed) return;
    f.changed = false;
    let most = 0;
    for (let i = 0; i < f.all.length; i++) if (f.all[i].on) most = i + 1;
    f.mesh.count = most;
    f.mesh.visible = most > 0;
    f.mesh.instanceMatrix.needsUpdate = true; // (what the ports go by, for the colours too)
    f.mesh.instanceColor!.needsUpdate = true;
  };

  /** Lay a stain on the ground at (x, z), `wide` across and `long` along (fx, fz): tipped to its slope and clear of
   * every bump in it; smaller where there's a kerb or an edge. Whether there was anywhere to lay it. */
  const lay = (f: Flats, x: number, y: number, z: number, wide: number, long: number, fx: number, fz: number, spreads: boolean, key?: object): boolean => {
    if (Math.hypot(x - eyeX, z - eyeZ) > FAR) return false;
    for (let go = 0; go < 4; go++, wide *= 0.62, long *= 0.62) {
      const a = long / 2, b = wide / 2;
      const mid = o.ground(x, z, y), ahead = o.ground(x + fx * a, z + fz * a, y), behind = o.ground(x - fx * a, z - fz * a, y);
      const right = o.ground(x + fz * b, z - fx * b, y), left = o.ground(x - fz * b, z + fx * b, y);
      if (!Number.isFinite(mid + ahead + behind + right + left)) return false;
      const rise = (ahead - behind) / 2, tip = (right - left) / 2, level = Math.max(mid, (ahead + behind) / 2, (right + left) / 2);
      const flat = Math.max(Math.abs((ahead + behind) / 2 - mid), Math.abs((right + left) / 2 - mid));
      if (flat > 0.035 && go < 3) continue;
      const i = f.next, s = f.all[i];
      f.next = (i + 1) % f.all.length;
      Z.set(fx * a, rise, fz * a).normalize();
      X.set(fz * b, tip, -fx * b).normalize();
      Y.crossVectors(Z, X).normalize();
      X.crossVectors(Y, Z);
      s.turn.setFromRotationMatrix(m.makeBasis(X, Y, Z));
      s.at.set(x, level + LIFT + (i % 10) * STACK, z);
      s.on = true;
      s.born = clock;
      s.size = wide;
      s.long = long;
      s.spreads = spreads;
      s.key = key;
      s.shade = 0.75 + rand() * 0.4;
      if (spreads) spreading = true;
      empty = false;
      put(f, i);
      tint(f, i);
      return true;
    }
    return false;
  };
  const splash = (x: number, y: number, z: number, wide: number, vx: number, vz: number) => {
    const speed = Math.hypot(vx, vz), turn = rand() * Math.PI * 2;
    const fx = speed > 0.3 ? vx / speed : Math.cos(turn), fz = speed > 0.3 ? vz / speed : Math.sin(turn);
    lay(spots[rand() < 0.5 ? 0 : 1], x, y, z, wide, wide * (1 + Math.min(1.6, speed * 0.25)), fx, fz, false);
  };
  const pool = (at: V3, wide: number, key?: object) => {
    if (key) for (const f of pools) for (const s of f.all) if (s.on && s.key === key) return void (s.size < wide && ((s.long *= wide / s.size), (s.size = wide), (spreading = true)));
    const turn = rand() * Math.PI * 2;
    lay(pools[Math.floor(rand() * pools.length) % pools.length], at.x, at.y, at.z, wide, wide * (0.8 + rand() * 0.2), Math.cos(turn), Math.sin(turn), true, key);
  };

  const fling = (b: Bits, at: V3, vx: number, vy: number, vz: number, wide: number) => {
    if (Math.hypot(at.x - eyeX, at.z - eyeZ) > FAR) return;
    const i = b.next, one = b.all[i];
    b.next = (i + 1) % b.all.length;
    if (!one.state) b.live++;
    one.state = 1;
    one.born = clock;
    one.bounces = 0;
    one.size = wide;
    one.key = undefined;
    one.at.set(at.x, at.y, at.z);
    one.v.set(vx, vy, vz);
    one.spin.set((rand() - 0.5) * 14, (rand() - 0.5) * 14, (rand() - 0.5) * 14);
    one.turn.setFromEuler(e.set(rand() * 6, rand() * 6, rand() * 6));
    const k = 0.75 + rand() * 0.5;
    b.mesh.setColorAt(i, c.setRGB(b.colour[0] * k, b.colour[1] * k, b.colour[2] * k));
    b.mesh.instanceColor!.needsUpdate = true;
    empty = false;
  };
  const spray = (at: V3, dx: number, dy: number, dz: number, n: number, fast: number, wide: number) => {
    for (let k = 0; k < n; k++) {
      const s = fast * (0.35 + rand() * 0.8);
      fling(drops, at, dx * s + (rand() - 0.5) * fast * wide, dy * s + rand() * 1.6, dz * s + (rand() - 0.5) * fast * wide, 0.018 + rand() * 0.03);
    }
  };

  /** How high a car is at a place on it, `along` it from its middle: its bonnet and boot are lower than its roof. */
  const topOf = (v: GoreVehicle, along: number) => v.height * (v.height > 1.9 ? 1 : along > v.length * 0.2 ? 0.62 : along < -v.length * 0.38 ? 0.68 : 1);
  const alongOf = (v: GoreVehicle, x: number, z: number) => -(x - v.x) * Math.sin(v.heading) - (z - v.z) * Math.cos(v.heading);
  const acrossOf = (v: GoreVehicle, x: number, z: number) => (x - v.x) * Math.cos(v.heading) - (z - v.z) * Math.sin(v.heading);
  /** How thick it lies: from its middle to what it's on. */
  const lies = (b: Bits, one: Bit) => (b === drops ? 0.006 : b === chunks ? one.size * 0.3 : 0.03);

  const fly = (b: Bits, one: Bit, dt: number, cars: readonly GoreVehicle[]) => {
    const { at, v } = one, was = at.y;
    v.y -= GRAVITY * dt;
    at.addScaledVector(v, dt);
    const spun = one.spin.length() * dt;
    if (spun > 1e-6) one.turn.premultiply(q.setFromAxisAngle(place.copy(one.spin).normalize(), spun));
    const thick = lies(b, one);
    for (const car of cars) {
      if (Math.abs(at.x - car.x) > car.length || Math.abs(at.z - car.z) > car.length) continue;
      const along = alongOf(car, at.x, at.z), across = acrossOf(car, at.x, at.z);
      if (Math.abs(along) > car.length / 2 || Math.abs(across) > car.width / 2) continue;
      const top = car.y + topOf(car, along) + thick;
      if (at.y > top || at.y < car.y) continue;
      if (was >= top - 0.12 && v.y <= 0) {
        // on its roof or its bonnet: it stays, and goes where the car goes
        one.state = 3;
        one.key = car.key;
        one.along = along;
        one.across = across;
        one.up = top - car.y;
        one.yaw = rand() * Math.PI * 2;
        at.y = top;
        v.set(0, 0, 0);
        one.bounces = -1; // (the car's speed isn't known yet)
        return;
      }
      // into its side: back off it
      const out = Math.hypot(at.x - car.x, at.z - car.z) || 1;
      at.x -= v.x * dt;
      at.z -= v.z * dt;
      v.x = ((at.x - car.x) / out) * 0.6;
      v.z = ((at.z - car.z) / out) * 0.6;
    }
    const floor = o.ground(at.x, at.z, was) + thick;
    if (!(at.y <= floor)) {
      if (!Number.isFinite(floor) || clock - one.born > 12) one.state = 0; // (off the edge of the world)
      return;
    }
    at.y = floor;
    if (b === drops) {
      splash(at.x, at.y, at.z, one.size * (2.6 + rand() * 2.4), v.x, v.z);
      one.state = 0;
      return;
    }
    if (!one.bounces) splash(at.x, at.y, at.z, 0.16 + rand() * 0.2, v.x, v.z);
    if (++one.bounces > 2 || v.y > -1.2) {
      one.state = 2;
      one.turn.setFromAxisAngle(Y.set(0, 1, 0), rand() * Math.PI * 2);
      return;
    }
    v.set(v.x * 0.5, -v.y * 0.28, v.z * 0.5);
    one.spin.multiplyScalar(0.5);
  };
  const ride = (one: Bit, dt: number, cars: readonly GoreVehicle[]) => {
    let car: GoreVehicle | undefined;
    for (const v of cars) if (v.key === one.key) { car = v; break; }
    if (!car) return void (one.state = 0); // (the car's gone, and it with it)
    const sin = Math.sin(car.heading), cos = Math.cos(car.heading);
    place.set(car.x - sin * one.along + cos * one.across, car.y + one.up, car.z - cos * one.along - sin * one.across);
    X.copy(place).sub(one.at).divideScalar(dt); // how fast it's going now
    if (one.bounces < 0) (one.bounces = 0), one.v.copy(X);
    if (X.length() > 150) one.v.copy(X); // (put somewhere else: not a speed)
    else if (X.distanceTo(one.v) > FLUNG) {
      // stopped dead, spun or thrown over: off it goes, the way it was going
      one.state = 1;
      one.key = undefined;
      one.v.y = Math.max(one.v.y, 0) + 1.2;
      one.at.y += 0.15;
      return;
    } else one.v.lerp(X, Math.min(1, dt * 8));
    one.at.copy(place);
    one.turn.setFromAxisAngle(Y.set(0, 1, 0), car.heading + one.yaw);
  };

  const clear = () => {
    for (const f of stains) {
      for (let i = 0; i < f.all.length; i++) if (f.all[i].on) (f.all[i].on = false), (f.all[i].key = undefined), put(f, i);
      send(f);
    }
    for (const b of loose) {
      for (const one of b.all) (one.state = 0), (one.key = undefined);
      b.live = 0;
      b.mesh.count = 0;
      b.mesh.visible = false;
    }
    spreading = false;
    empty = true;
  };
  const NONE: readonly GoreVehicle[] = [];

  return {
    /** A bullet or a blade at `at`, going `away` (any length), for `hurt` health: it sprays on that way. */
    hit(at: V3, away: V3, hurt: number) {
      const level = o.level();
      if (level === "off") return;
      const l = Math.hypot(away.x, away.y, away.z) || 1, much = Math.max(0.3, Math.min(1.5, hurt / 40));
      spray(at, away.x / l, away.y / l, away.z / l, Math.round((level === "low" ? 4 : level === "full" ? 9 : 14) * much), 4.5, 0.35);
      if (level === "extreme" && hurt >= 60) for (let k = 0; k < 2; k++) fling(chunks, at, (away.x / l) * 3 + rand() - 0.5, 1 + rand() * 1.5, (away.z / l) * 3 + rand() - 0.5, 0.035 + rand() * 0.04);
    },
    /** Blood spreading from under someone, to `size` metres across. With a `key`, one pool for each: asked again, it grows. */
    pool(at: V3, wide: number, key?: object) {
      const level = o.level();
      if (level === "full" || level === "extreme") pool(at, Math.min(4, wide), key);
    },
    /** Someone blown apart, `parts` of them, thrown the way of `push` (metres a second). */
    burst(at: V3, push: V3, parts: number) {
      const level = o.level();
      if (level === "off") return;
      const n = Math.max(1, Math.min(8, parts));
      for (let k = 0, all = level === "low" ? 8 : 18 + n * 2; k < all; k++) {
        const a = rand() * Math.PI * 2, s = 1.5 + rand() * 4;
        fling(drops, at, Math.cos(a) * s + push.x * 0.5, 1.5 + rand() * 4 + push.y * 0.3, Math.sin(a) * s + push.z * 0.5, 0.025 + rand() * 0.04);
      }
      if (level === "low") return;
      pool(at, 1.3 + n * 0.12);
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2 + rand() * 0.6, d = 0.5 + rand() * 1.3;
        splash(at.x + Math.cos(a) * d, at.y, at.z + Math.sin(a) * d, 0.25 + rand() * 0.35, Math.cos(a) * 3, Math.sin(a) * 3);
      }
      if (level !== "extreme") return;
      for (let k = 0; k < 3 + n; k++) {
        const a = rand() * Math.PI * 2, s = 1 + rand() * 3.2;
        fling(chunks, at, Math.cos(a) * s + push.x * 0.7, 2 + rand() * 3.5 + push.y * 0.5, Math.sin(a) * s + push.z * 0.7, 0.06 + rand() * 0.09);
      }
      for (let k = 0; k < 2 + (n > 3 ? 1 : 0); k++) {
        const a = rand() * Math.PI * 2, s = 0.6 + rand() * 1.8;
        fling(guts[k % guts.length], at, Math.cos(a) * s + push.x * 0.6, 1.5 + rand() * 2.5 + push.y * 0.4, Math.sin(a) * s + push.z * 0.6, 0.85 + rand() * 0.4);
      }
    },
    /** Something dragged through it, or a tyre: a streak along the ground. (Less than 15 cm is too short to show: call
     * it again from the same `from` once it's gone further.) */
    smear(from: V3, to: V3) {
      const level = o.level();
      if (level !== "full" && level !== "extreme") return;
      const dx = to.x - from.x, dz = to.z - from.z, long = Math.hypot(dx, dz);
      if (long < 0.15) return;
      const n = Math.min(10, Math.ceil(long / 1.1)), each = long / n;
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        lay(smears, from.x + dx * t, from.y + (to.y - from.y) * t, from.z + dz * t, 0.2 + rand() * 0.06, each * 1.04, dx / long, dz / long, false);
      }
    },
    /** Each frame. Next to nothing with none about. */
    step(dt: number, eye: { x: number; z: number }) {
      eyeX = eye.x;
      eyeZ = eye.z;
      if (empty) return;
      if (o.level() === "off") return clear();
      if (dt <= 0) return;
      clock += dt;
      let flying = false;
      for (const b of loose) if (b.live) flying = true;
      const cars = flying ? o.vehicles() : NONE;
      for (const b of loose) {
        if (!b.live) continue;
        let n = 0, top = 0;
        for (let i = 0; i < b.all.length; i++) {
          const one = b.all[i];
          if (one.state === 1) fly(b, one, dt, cars);
          else if (one.state === 3) ride(one, dt, cars);
          if (one.state && clock - one.born > BITS_LAST) one.state = 0;
          if (one.state) n++, (top = i + 1);
          const s = one.state ? one.size : 0;
          // (a drop that's landed on a car is a spot on it)
          const thin = b === drops && one.state === 3;
          b.mesh.setMatrixAt(i, m.compose(one.at, one.turn, size.set(thin ? s * 3 : s, thin ? s * 0.12 : s, thin ? s * 3 : s)));
        }
        b.live = n;
        b.mesh.count = top;
        b.mesh.visible = n > 0;
        b.mesh.instanceMatrix.needsUpdate = true;
      }
      if (spreading && (redraw -= dt) <= 0) {
        redraw = REDRAW;
        spreading = false;
        for (const f of pools)
          for (let i = 0; i < f.all.length; i++) {
            const s = f.all[i];
            if (!s.on || (s.drawn >= s.size * 0.999 && clock - s.born >= SPREADS)) continue;
            put(f, i);
            if (clock - s.born < SPREADS) spreading = true;
          }
      }
      if ((dryAt -= dt) <= 0) {
        dryAt = REDRY;
        for (const f of stains)
          for (let i = 0; i < f.all.length; i++) {
            const s = f.all[i], age = clock - s.born;
            if (!s.on) continue;
            if (age > LASTS) (s.on = false), (s.key = undefined), put(f, i);
            else if (age < DRIES + REDRY) tint(f, i), (f.changed = true);
          }
      }
      empty = !spreading;
      for (const f of stains) {
        send(f);
        if (f.mesh.count) empty = false;
      }
      for (const b of loose) if (b.live) empty = false;
    },
    clear,
  };
}
