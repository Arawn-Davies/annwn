import * as THREE from "three";
import { JET, fireMaterial, setFireTime } from "../world/fire";

/**
 * A flamethrower's stream, as it's seen: one long roaring flame from the nozzle to as far as it reaches, thin and white
 * hot where it leaves, billowing out orange and then dark red and sooty as it burns away, and spreading over whatever
 * it meets. Drawn as many licks of flame, each overlapping the next, all in one shape (the turning and tearing of them
 * is the shader's: world/fire.ts). What it burns is worked out for each flame sent (mounted.ts), not here.
 */
type V3 = { x: number; y: number; z: number };
type Lick = {
  id: number; from: THREE.Vector3; dir: THREE.Vector3; speed: number;
  /** When it left the nozzle, and how far it gets before it meets something. */
  left: number; reach: number;
  seed: number; side: THREE.Vector3; spread: THREE.Vector3;
};

/** The most licks at once, how many leave the nozzle a second, and how long after a flame's sent the next may be and it
 * still be one stream (it goes on from the nozzle for that long, whether there's another or not). */
const MOST = 300, A_SECOND = 120, UNBROKEN = 0.1;
/** Seconds it flies, and then burns out in. */
const FLIES = 0.62, FADES = 0.4, LIVES = FLIES + FADES;

const AHEAD = new THREE.Vector3(0, 0, 1);

export function createFlameJet(add: (o: THREE.InstancedMesh) => void) {
  let mesh: THREE.InstancedMesh | undefined;
  const licks: Lick[] = [];
  /** Each stream, by whose it is: its nozzle and which way that points, the last flame sent (and how far it got, once it's
   * met something), and when the last lick of it left. */
  type Stream = { from: THREE.Vector3; dir: THREE.Vector3; id: number; reach: number; speed: number; sent: number; fed: number };
  const streams = new Map<string, Stream>();
  /** One leaving `from` at `left`. */
  const lick = (s: Stream, from: THREE.Vector3, dir: THREE.Vector3, left: number) => {
    // (which way it wanders, across the stream; and spreads, over what it meets: back off it, never through)
    const any = () => Math.random() - 0.5, side = new THREE.Vector3(any(), any(), any()).cross(dir).normalize();
    const spread = new THREE.Vector3(any(), any() * 0.8 + 0.2, any()).normalize();
    spread.addScaledVector(dir, -Math.max(0, spread.dot(dir)) - 0.25);
    licks.push({ id: s.id, from, dir, speed: s.speed, left, reach: s.reach, seed: Math.random(), side, spread });
    if (licks.length > MOST) licks.shift();
  };
  /** The stream kept up to `now`, its nozzle having got to `from`. */
  const feed = (s: Stream, from: THREE.Vector3, dir: THREE.Vector3, now: number) => {
    const n = Math.floor((now - s.fed) * A_SECOND + 1e-6), since = now - s.fed;
    if (n < 1) return;
    for (let k = 1; k <= n; k++) {
      const f = k / A_SECOND / since;
      lick(s, s.from.clone().lerp(from, f), s.dir.clone().lerp(dir, f).normalize(), s.fed + k / A_SECOND);
    }
    const f = n / A_SECOND / since;
    s.from.lerp(from, f);
    s.dir.lerp(dir, f).normalize();
    s.fed += n / A_SECOND;
  };
  const at = new THREE.Vector3(), size = new THREE.Vector3(), turn = new THREE.Quaternion(), placed = new THREE.Matrix4();

  return {
    /** A flame sent off (`id`: which, `by`: whose): the stream's begun, or goes on. */
    sent(o: { id: number; by: string; from: V3; dir: V3; speed: number; now: number }) {
      const from = new THREE.Vector3(o.from.x, o.from.y, o.from.z), dir = new THREE.Vector3(o.dir.x, o.dir.y, o.dir.z).normalize();
      const s = streams.get(o.by);
      if (s && o.now - s.sent < UNBROKEN * 1.5) feed(s, from, dir, o.now), Object.assign(s, { id: o.id, reach: Infinity, sent: o.now });
      else {
        const begun = { from: from.clone(), dir, id: o.id, reach: Infinity, speed: o.speed, sent: o.now, fed: o.now };
        streams.set(o.by, begun);
        lick(begun, from, dir.clone(), o.now);
      }
    },
    /** That one's met something, so far from the nozzle. */
    met(id: number, reach: number) {
      for (const l of licks) if (l.id === id) l.reach = Math.min(l.reach, reach);
      for (const s of streams.values()) if (s.id === id) s.reach = Math.min(s.reach, reach);
    },
    /** Where each stream there is now is coming from. */
    nozzles: (): V3[] => [...streams.values()].map((s) => s.from),
    /** All of it as it is at `now`. `nozzle`: where your own is by now. */
    step(now: number, nozzle?: () => THREE.Vector3 | undefined) {
      for (const [by, s] of streams)
        if (now - s.sent > UNBROKEN) streams.delete(by);
        else feed(s, (by === "" && nozzle?.()) || s.from, s.dir, now);
      while (licks.length && now - licks[0].left > LIVES) licks.shift();
      if (!licks.length && !mesh?.count) return;
      if (!mesh) {
        const ball = new THREE.SphereGeometry(1, 14, 10);
        ball.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(ball.getAttribute("position").count * 3).fill(1), 3));
        mesh = new THREE.InstancedMesh(ball, fireMaterial(JET), MOST);
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 3), 3);
        mesh.name = "flameJet";
        mesh.frustumCulled = false;
        mesh.userData.cullRadius = 1e9;
        add(mesh);
      }
      setFireTime(now);
      const colour = mesh.instanceColor!.array;
      let n = 0;
      // (the furthest first: what's nearest whoever's holding it is over the rest)
      for (const l of licks) {
        const age = now - l.left;
        if (age < 0 || age > LIVES) continue;
        // on its way at first, then slowing as it burns out, and rising
        const flown = l.speed * Math.min(age, FLIES) + l.speed * 0.09 * (1 - Math.exp(-Math.max(0, age - FLIES) / 0.09));
        const far = Math.min(flown, l.reach), over = (flown - far) / l.speed, past = Math.max(0, age - FLIES);
        const wander = 0.028 * far * Math.sin(l.seed * 40 + age * 7), spread = 1 - Math.exp(-6 * over);
        const wide = (0.03 + 0.03 * far + 0.0042 * far * far) * (0.75 + 0.5 * l.seed) * (1 + 0.5 * past / FADES) + 0.5 * spread;
        // (long enough to run into the next, and never back past the nozzle)
        const long = Math.min(Math.max(wide, 0.42 * (1 - spread)), Math.max(far, 0.05));
        at.copy(l.from).addScaledVector(l.dir, far).addScaledVector(l.side, wander).addScaledVector(l.spread, 1.05 * spread);
        at.y += 3.4 * past * past + 1.1 * over * over + 0.012 * far * far * Math.max(0, age - 0.2);
        turn.setFromUnitVectors(AHEAD, l.dir);
        size.set(wide, wide, over > 0 ? Math.max(long, wide * 0.8) : long);
        placed.compose(at, turn, size).toArray(mesh.instanceMatrix.array, n * 16);
        const old = Math.min(1, age / LIVES + over * 1.1);
        colour[n * 3] = old;
        colour[n * 3 + 1] = (0.3 + 0.45 * THREE.MathUtils.smoothstep(far, 1, 7)) * (1 - THREE.MathUtils.smoothstep(old, 0.55, 1));
        colour[n * 3 + 2] = l.seed;
        n++;
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true;
    },
  };
}
export type FlameJet = ReturnType<typeof createFlameJet>;
