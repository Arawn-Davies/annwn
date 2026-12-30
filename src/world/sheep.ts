import * as THREE from "three";

/**
 * Sheep in the fields: flocks scattered over the farmland and meadows (the "field" land cover), each sheep
 * grazing (standing, head down, for a while) then ambling a few metres and grazing again, never far from its
 * flock. Placed the same every time from a seed; only those near you are walked and drawn. Shared by the web
 * game and the native ports (createSheep: each gives it the land cover and what's in the way).
 */

export type Sheep = {
  x: number;
  z: number;
  heading: number;
  /** The middle of its flock: it never wanders more than FLOCK_RADIUS from it. */
  homeX: number;
  homeZ: number;
  /** Seconds left grazing, or walking towards (toX, toZ) when walking. */
  left: number;
  walking: boolean;
  toX: number;
  toZ: number;
  seed: number;
};

/** One flock in this many field cells (8 m by 8 m each): about one to every six hectares of field. */
const FLOCK_EVERY = 900;
const FLOCK_MIN = 4;
const FLOCK_MAX = 10;
const FLOCK_RADIUS = 14; // metres
const WALK_SPEED = 0.6; // m/s
const COVER_STEP = 8; // metres between the land cover's samples
/** Sheep further off than this (metres) aren't walked or drawn, and no more than so many are. */
export const SHEEP_RANGE = 260;
const SHEEP_DRAWN = 600;

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}

/**
 * Flocks over the world's tiles: where the land cover is "field" (farmland, meadows), one flock in about
 * FLOCK_EVERY cells, each of FLOCK_MIN to FLOCK_MAX sheep round its middle. None where `blocked` (a building,
 * a road, water).
 */
export function placeSheep(
  tiles: { tx: number; tz: number }[],
  tileSize: number,
  coverAt: (x: number, z: number) => string | undefined,
  blocked: (x: number, z: number) => boolean,
  seed = 7,
): Sheep[] {
  const out: Sheep[] = [];
  const cells = Math.round(tileSize / COVER_STEP);
  for (const t of tiles) {
    const rand = rng((t.tx * 73856093) ^ (t.tz * 19349663) ^ seed);
    for (let j = 0; j < cells; j++)
      for (let i = 0; i < cells; i++) {
        if (rand() * FLOCK_EVERY >= 1) continue;
        const cx = t.tx * tileSize + (i + 0.5) * COVER_STEP, cz = t.tz * tileSize + (j + 0.5) * COVER_STEP;
        if (coverAt(cx, cz) !== "field" || blocked(cx, cz)) continue;
        const n = FLOCK_MIN + Math.floor(rand() * (FLOCK_MAX - FLOCK_MIN + 1));
        for (let k = 0; k < n; k++) {
          const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * FLOCK_RADIUS * 0.7;
          const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
          if (coverAt(x, z) !== "field" || blocked(x, z)) continue; // (each in the field itself)
          out.push({ x, z, heading: rand() * Math.PI * 2, homeX: cx, homeZ: cz, left: rand() * 10, walking: false, toX: x, toZ: z, seed: (Math.floor(rand() * 2 ** 31) | 1) >>> 0 });
        }
      }
  }
  return out;
}

/**
 * The flocks of a map, a tile's at a time as you near it (a map of several counties has a million sheep): the same ones
 * placeSheep puts there, on what's known of the land when you come (its cover, its roads), and let go far behind.
 */
export function createFlocks(hasTile: (tx: number, tz: number) => boolean, tileSize: number, coverAt: (x: number, z: number) => string | undefined, blocked: (x: number, z: number) => boolean) {
  const held = new Map<string, { tx: number; tz: number; sheep: Sheep[] }>();
  return {
    near(x: number, z: number, range: number, cap: number): Sheep[] {
      const reach = Math.ceil((range + FLOCK_RADIUS) / tileSize), cx = Math.floor(x / tileSize), cz = Math.floor(z / tileSize);
      for (const [key, t] of held) if (Math.abs(t.tx - cx) > reach + 2 || Math.abs(t.tz - cz) > reach + 2) held.delete(key);
      for (let tz = cz - reach; tz <= cz + reach; tz++)
        for (let tx = cx - reach; tx <= cx + reach; tx++) {
          const key = `${tx}_${tz}`;
          // (a tile whose land isn't known yet: looked at again)
          if (held.has(key) || !hasTile(tx, tz) || coverAt((tx + 0.5) * tileSize, (tz + 0.5) * tileSize) === undefined) continue;
          held.set(key, { tx, tz, sheep: placeSheep([{ tx, tz }], tileSize, coverAt, blocked) });
        }
      return sheepNear([...held.values()].flatMap((t) => t.sheep), x, z, range, cap);
    },
    /** Those held now. */
    all: () => [...held.values()].flatMap((t) => t.sheep),
  };
}

/** Let `dt` seconds pass for these sheep: graze, then amble a few metres within the flock, then graze. */
export function stepSheep(flock: Sheep[], dt: number, clear: (x: number, z: number) => { x: number; z: number } = (x, z) => ({ x, z })): void {
  for (const s of flock) {
    const rand = rng(s.seed);
    if (!s.walking) {
      s.left -= dt;
      if (s.left > 0) continue;
      // off a few metres, somewhere within the flock
      const a = rand() * Math.PI * 2, r = 1 + rand() * 4;
      let tx = s.x + Math.cos(a) * r, tz = s.z + Math.sin(a) * r;
      const fromHome = Math.hypot(tx - s.homeX, tz - s.homeZ);
      if (fromHome > FLOCK_RADIUS) {
        tx = s.homeX + ((tx - s.homeX) / fromHome) * FLOCK_RADIUS * 0.8;
        tz = s.homeZ + ((tz - s.homeZ) / fromHome) * FLOCK_RADIUS * 0.8;
      }
      s.toX = tx;
      s.toZ = tz;
      s.walking = true;
      s.seed = (Math.floor(rand() * 2 ** 31) | 1) >>> 0;
      continue;
    }
    const dx = s.toX - s.x, dz = s.toZ - s.z, d = Math.hypot(dx, dz);
    if (d < 0.1) {
      s.walking = false;
      s.left = 4 + rand() * 10;
      s.seed = (Math.floor(rand() * 2 ** 31) | 1) >>> 0;
      continue;
    }
    const step = Math.min(d, WALK_SPEED * dt);
    s.heading = Math.atan2(-dx, -dz);
    const next = clear(s.x + (dx / d) * step, s.z + (dz / d) * step);
    if (Math.hypot(next.x - s.x, next.z - s.z) < step * 0.2) {
      // (walked into a wall or a fence: graze here instead)
      s.walking = false;
      s.left = 3 + rand() * 6;
      continue;
    }
    s.x = next.x;
    s.z = next.z;
  }
}

/** The sheep near (x, z), within `range` metres, nearest first, at most `cap`. */
export function sheepNear(all: Sheep[], x: number, z: number, range: number, cap: number): Sheep[] {
  const near: { s: Sheep; d: number }[] = [];
  for (const s of all) {
    const d = Math.abs(s.x - x) + Math.abs(s.z - z);
    if (d < range * 1.42) near.push({ s, d: Math.hypot(s.x - x, s.z - z) });
  }
  return near.filter((n) => n.d <= range).sort((a, b) => a.d - b.d).slice(0, cap).map((n) => n.s);
}

/**
 * The sheep, drawn: a woolly body, a dark face and four dark legs, as instanced boxes, `cap` at most. Pose
 * them with `update` each frame (the head drops while grazing).
 */
export function createFlockMesh(cap: number) {
  const group = new THREE.Group();
  group.name = "sheep";
  group.userData.cullRadius = Infinity; // (the ports: they're about you, wherever the group is)
  const wool = new THREE.MeshStandardMaterial({ color: 0xe9e4d8, roughness: 1 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.9 });
  const body = new THREE.InstancedMesh(new THREE.BoxGeometry(0.62, 0.55, 1.05), wool, cap);
  const head = new THREE.InstancedMesh(new THREE.BoxGeometry(0.26, 0.3, 0.36), dark, cap);
  const legs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.11, 0.42, 0.11), dark, cap * 4);
  for (const m of [body, head, legs]) {
    m.name = "sheep";
    m.castShadow = true;
    m.frustumCulled = false;
    m.count = 0;
    m.userData.still = true; // (the ports: sent again only when one's stirred, all at once)
    group.add(m);
  }
  const mat = new THREE.Matrix4(), part = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const one = new THREE.Vector3(1, 1, 1), at = new THREE.Vector3();
  const bodyAt = new THREE.Matrix4().makeTranslation(0, 0.68, 0);
  const headUp = new THREE.Matrix4().makeTranslation(0, 0.85, -0.62), headDown = new THREE.Matrix4().makeTranslation(0, 0.42, -0.62);
  const legAt = [-0.2, 0.2].flatMap((lx) => [-0.36, 0.36].map((lz) => new THREE.Matrix4().makeTranslation(lx, 0.21, lz)));
  // (how each was last drawn: one that hasn't stirred is left as it is, but for a few a frame, as the ground they stand on may
  // have changed. In the ports' script, every sheep's six parts again each frame would cost more than the town's traffic)
  const shown: { s?: Sheep; x: number; z: number; heading: number; walking: boolean }[] = [];
  let turn = 0;
  return {
    group,
    update(flock: Sheep[], ground: (x: number, z: number) => number) {
      const n = Math.min(flock.length, cap);
      body.count = head.count = n;
      legs.count = n * 4;
      turn = (turn + 1) % 60;
      let stirred = false;
      for (let k = 0; k < n; k++) {
        const s = flock[k], was = (shown[k] ??= { x: 0, z: 0, heading: 0, walking: false });
        if (was.s === s && was.x === s.x && was.z === s.z && was.heading === s.heading && was.walking === s.walking && k % 60 !== turn) continue;
        was.s = s, was.x = s.x, was.z = s.z, was.heading = s.heading, was.walking = s.walking;
        stirred = true;
        const y = ground(s.x, s.z);
        q.setFromAxisAngle(up, s.heading);
        mat.compose(at.set(s.x, y, s.z), q, one);
        body.setMatrixAt(k, part.copy(mat).multiply(bodyAt));
        // the head forward (its front is -z), down to the grass while it grazes
        head.setMatrixAt(k, part.copy(mat).multiply(s.walking ? headUp : headDown));
        legAt.forEach((leg, l) => legs.setMatrixAt(k * 4 + l, part.copy(mat).multiply(leg)));
      }
      if (stirred) for (const m of [body, head, legs]) m.instanceMatrix.needsUpdate = true;
    },
  };
}

/**
 * The sheep of a map: those near you walked and drawn, who they are looked at once a second. `coverAt` says what's on
 * the ground (undefined: not known yet), `clear` moves a sheep out of what's solid, `gone` is where there are none now.
 */
export function createSheep(o: {
  add: (o: THREE.Object3D) => void;
  hasTile: (tx: number, tz: number) => boolean;
  tileSize: number;
  coverAt: (x: number, z: number) => string | undefined;
  blocked: (x: number, z: number) => boolean;
  clear: (x: number, z: number) => { x: number; z: number };
  ground: (x: number, z: number) => number;
  gone: (x: number, z: number) => boolean;
}) {
  const flocks = createFlocks(o.hasTile, o.tileSize, o.coverAt, o.blocked);
  const mesh = createFlockMesh(SHEEP_DRAWN);
  o.add(mesh.group);
  let near: Sheep[] = [];
  let since = Infinity;
  return {
    /** Those walked and drawn now. */
    near: () => near,
    all: flocks.all,
    step(dt: number, x: number, z: number) {
      since += dt;
      if (since > 1) {
        since = 0;
        near = flocks.near(x, z, SHEEP_RANGE, SHEEP_DRAWN).filter((s) => !o.gone(s.x, s.z));
      }
      stepSheep(near, dt, o.clear);
      mesh.update(near, o.ground);
    },
  };
}
