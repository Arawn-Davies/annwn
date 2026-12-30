import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { seeded, windTime } from "./grove";

const CELL = 8;
const PLANTING_MS = 2; // a frame, natively
const TURF = 0.62, EDGING = 0.33, REACH = TURF * 1.34; // metres out from a clump of turf's middle, how much smaller one is beside a kerb, and as far as a blade of the biggest leans
const SITES = 12; // clumps along a patch each way: the whole of the ground covered twice over
const NEAR = 7; // metres it's all there within; further out there's less, wider spread
const RANGE = 24; // metres: none past this (at the standard distance)
const density: Record<string, number> = {
  field: 1, grass: 0.62, gardens: 0.2, fairway: 0.14, heath: 1.3, woodland: 0.65, marsh: 1.6,
};

/**
 * How a clump of turf stands, for both versions' shaders. `own`: how far off it's gone by, and whether it may spread
 * (one by a kerb keeps to its place); `feet`: yours, and in w how far off there's any. The further off, the wider each
 * clump and its blades, as there are fewer of them: the ground's as well covered with a tenth of the drawing.
 */
export const TURF_GLSL = `
vec3 turfStand(vec3 p, vec2 own, float off, float range) {
  float end = min(own.x, range * (0.84 + 0.16 * fract(own.x * 7.31)));
  float gone = smoothstep(0.78, 1.0, off / end);
  float wide = mix(1.0, clamp(off / ${NEAR}.0, 1.0, 2.3), own.y);
  p.xz *= wide;
  p.y = p.y * (1.0 + 0.1 * (wide - 1.0)) * (1.0 - gone) - 0.06 * gone;
  return p;
}
/* metres a point so far up from its root leans: in the wind, and away from feet */
vec3 turfLean(vec2 root, vec2 at, float up, vec4 feet, float floorY, float seconds) {
  up = max(up, 0.0);
  float wind = sin(dot(root, vec2(0.46, 0.32)) + seconds * 1.8 + sin(dot(root, vec2(-0.19, 0.37)) + seconds * 0.53));
  vec2 lean = vec2(1.0, 0.45) * (0.65 * wind + 0.22 * sin(3.1 * seconds + at.x * 5.0 + at.y * 3.0)) * up * up * 1.1;
  vec2 from = at - feet.xz;
  float d = length(from), under = (1.0 - smoothstep(0.12, 0.5, d)) * (1.0 - smoothstep(0.3, 0.6, abs(floorY - feet.y)));
  return vec3(lean + from / max(d, 0.05) * under * up * 0.7, -0.72 * under * up).xzy;
}
/* the tips catch the light as the wind goes over */
float turfShine(vec2 root, float up, float seconds) {
  float gust = max(0.0, sin(dot(root, vec2(0.46, 0.32)) + seconds * 1.8 + sin(dot(root, vec2(-0.19, 0.37)) + seconds * 0.53)));
  return 1.0 + 1.3 * gust * gust * clamp(up, 0.0, 0.2);
}
`;

/** Turf: short blades all over a disc of ground, thick enough that the next one along closes over it. */
export function turf(blades = 140) {
  const rand = seeded(977), pos: number[] = [], normal: number[] = [], colours: number[] = [], indices: number[] = [];
  for (let i = 0; i < blades; i++) {
    const a = i * 2.39996 + rand() * 0.7, r = TURF * 0.94 * Math.sqrt((i + rand()) / blades), x = Math.cos(a) * r, z = Math.sin(a) * r;
    const way = rand() * Math.PI * 2, sx = Math.cos(way), sz = Math.sin(way), long = rand() < 0.12;
    const h = (long ? 0.24 : 0.13) + rand() * 0.11, lean = h * (0.12 + rand() * 0.7), w = 0.0066 + rand() * 0.0052;
    const old = rand() < 0.09, tone = 0.72 + rand() * 0.5, k = pos.length / 3;
    const point = (t: number, side: number) => {
      const out = lean * t * t, wide = side * w * (1 - t * 0.5);
      pos.push(x + sz * out + sx * wide, h * t * (1 - 0.18 * t * t) - 0.02 * (1 - t), z - sx * out + sz * wide);
      const n = [sz * 0.34 + sx * side * 0.3, 1, -sx * 0.34 + sz * side * 0.3], l = Math.hypot(n[0], n[1], n[2]);
      normal.push(n[0] / l, n[1] / l, n[2] / l);
      const light = tone * (0.3 + 1.12 * t);
      colours.push(light * (old ? 1.5 : 0.86 + 0.2 * t), light * (old ? 1.12 : 1), light * (old ? 0.92 : 0.74));
    };
    for (const t of [0, 0.52]) point(t, -1), point(t, 1);
    point(1, 0);
    indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 2, k + 3, k + 4);
  }
  return shaped(pos, normal, colours, indices);
}
/** Daisies, buttercups and clover, as they come up in it. */
export function wildflowers() {
  const rand = seeded(388), pos: number[] = [], normal: number[] = [], colours: number[] = [], indices: number[] = [];
  const point = (x: number, y: number, z: number, c: readonly number[]) => (pos.push(x, y, z), normal.push(0, 1, 0), colours.push(c[0], c[1], c[2]), pos.length / 3 - 1);
  const round = (x: number, y: number, z: number, r: number, sides: number, c: readonly number[], cup: number, middle = c) => {
    const at = point(x, y - cup, z, middle), turn = rand() * 6, tx = (rand() - 0.5) * 0.5, tz = (rand() - 0.5) * 0.5, first = pos.length / 3;
    for (let i = 0; i < sides; i++) {
      const a = turn + (i / sides) * Math.PI * 2, px = Math.cos(a) * r, pz = Math.sin(a) * r;
      point(x + px, y + px * tx + pz * tz, z + pz, c);
    }
    for (let i = 0; i < sides; i++) indices.push(at, first + ((i + 1) % sides), first + i);
  };
  const LEAF = [0.24, 0.42, 0.13], WHITE = [1.05, 1.03, 0.98], YELLOW = [1.05, 0.72, 0.05];
  for (let i = 0; i < 17; i++) {
    const a = i * 2.39996, r = TURF * 0.9 * Math.sqrt((i + rand()) / 17), x = Math.cos(a) * r, z = Math.sin(a) * r;
    const kind = i % 3 === 2 ? "clover" : i % 5 === 1 ? "buttercup" : "daisy";
    if (kind === "clover") {
      for (let k = 0; k < 3; k++) round(x + Math.cos(a + k * 2.09) * 0.019, 0.055 + rand() * 0.02, z + Math.sin(a + k * 2.09) * 0.019, 0.017, 5, LEAF, 0.004, [0.42, 0.6, 0.3]);
      continue;
    }
    const h = kind === "daisy" ? 0.075 + rand() * 0.06 : 0.13 + rand() * 0.09, s = point(x - 0.003, -0.02, z, LEAF);
    point(x + 0.003, -0.02, z, LEAF), point(x, h, z, LEAF), indices.push(s, s + 1, s + 2, s, s + 2, s + 1);
    if (kind === "daisy") round(x, h, z, 0.021, 8, WHITE, 0.003), round(x, h + 0.004, z, 0.0075, 5, YELLOW, -0.003);
    else round(x, h, z, 0.016, 5, YELLOW, 0.009, [0.7, 0.42, 0.02]);
  }
  return shaped(pos, normal, colours, indices);
}
function shaped(pos: number[], normal: number[], colours: number[], indices: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  g.setIndex(indices);
  return g;
}

/** A tuft of tapered, arching blades. The root stays anchored as gusts pass. */
export function tuft(broad: boolean) {
  const rand = seeded(broad ? 541 : 214);
  const pos: number[] = [], colours: number[] = [], indices: number[] = [];
  const vertex = (x: number, y: number, z: number, light: number) => {
    pos.push(x, y, z);
    colours.push(light * (0.76 + 0.25 * light), light, light * 0.78);
  };
  for (let i = 0; i < (broad ? 9 : 19); i++) {
    const a = i * 2.4 + rand() * 0.5, x = Math.cos(a), z = Math.sin(a);
    const r = broad ? 0.012 : rand() * 0.17;
    const h = 0.145 + rand() * 0.235, bend = h * (0.23 + rand() * (broad ? 1.2 : 0.48));
    const w = broad ? 0.045 : 0.011 + rand() * 0.011;
    const k = pos.length / 3;
    for (const t of [0, 0.55]) {
      const width = w * (broad ? 0.2 + 1.5 * t : 1 - t * 0.45);
      for (const side of [-width, width]) {
        vertex((r + bend * t * t) * x - side * z, h * t - 0.024, (r + bend * t * t) * z + side * x, 0.26 + t * 1.36);
      }
    }
    vertex((r + bend) * x, h - (broad ? bend * 0.5 : 0), (r + bend) * z, 1.46);
    indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 2, k + 3, k + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

type Ground = {
  groundHeight(x: number, z: number): number;
  coverAt(x: number, z: number): string | undefined;
  layersVersion(): number;
};

/** Long grass going to seed, and a dock in it. */
function rough() {
  const long = tuft(false).scale(1.05, 1.7, 1.05), dock = tuft(true).scale(0.8, 0.9, 0.8);
  return mergeGeometries([long, dock]);
}

type Patch = { turf: THREE.InstancedMesh; rough: THREE.InstancedMesh; flowers: THREE.InstancedMesh; all: number[]; at: { x: number; z: number } };
/**
 * Grass round you on grassy ground, blade by blade: a ring of patches, used again as you go, not made afresh or laid
 * over the county. `thickness`: clumps to a patch, times the standard (Video Settings: Ground cover, dense 1.7);
 * `compact`: natively, where a patch is planted over as many frames as it needs.
 */
export function meadow(scene: THREE.Object3D, world: Ground, blocked: (x: number, z: number) => boolean, thickness = 1, compact = false) {
  const shapes = [turf(), rough(), wildflowers()];
  const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, vertexColors: true, roughness: 0.91 });
  material.userData.detailKind = 30;
  const feet = { value: new THREE.Vector4(0, -1e4, 0, RANGE) };
  material.onBeforeCompile = shader => {
    shader.uniforms.windTime = windTime;
    shader.uniforms.turfFeet = feet;
    // (what a clump has of its own is in the row of its matrix that says nothing: taken out before it's used as one)
    shader.vertexShader = `uniform float windTime; uniform vec4 turfFeet;
      vec2 turfOwn() { return vec2(instanceMatrix[0].w, instanceMatrix[1].w); }
      mat4 turfMatrix() { mat4 m = instanceMatrix; m[0].w = 0.0; m[1].w = 0.0; return m; }
      #define instanceMatrix turfMatrix()
      ${TURF_GLSL}\n` + shader.vertexShader.replace("#include <begin_vertex>", `
      #include <begin_vertex>
      vec3 turfRoot = instanceMatrix[3].xyz;
      transformed = turfStand(transformed, turfOwn(), distance(cameraPosition.xz, turfRoot.xz), turfFeet.w);
      vec3 turfAt = (instanceMatrix * vec4(transformed, 1.0)).xyz;
      vec3 turfBy = turfLean(turfRoot.xz, turfAt.xz, transformed.y * length(instanceMatrix[1].xyz), turfFeet, turfRoot.y, windTime);
      vColor.rgb *= turfShine(turfRoot.xz, transformed.y, windTime);
    `).replace("#include <project_vertex>", `
      vec4 mvPosition = viewMatrix * modelMatrix * vec4(turfAt + turfBy, 1.0);
      gl_Position = projectionMatrix * mvPosition;
    `);
    // (lit as the ground it stands on, from either side)
    shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize(vNormal);");
  };
  const cells = new Map<string, Patch>();
  const pool: Patch[] = [];
  const side = Math.max(3, Math.round(SITES * Math.sqrt(thickness)));
  const most = [side * side + 160, Math.round(16 * thickness), Math.round(12 * thickness)];
  const patch = (): Patch => {
    const meshes = shapes.map((shape, k) => {
      const mesh = new THREE.InstancedMesh(shape, material, most[k]);
      mesh.name = "meadow";
      if (compact) mesh.userData.still = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false; // (its own place, below: three.js would read a clump's own two numbers as part of where it is)
      mesh.visible = false;
      return mesh;
    });
    scene.add(...meshes);
    return { turf: meshes[0], rough: meshes[1], flowers: meshes[2], all: [0, 0, 0], at: { x: 0, z: 0 } };
  };
  const m = new THREE.Matrix4(), c = new THREE.Color();
  const each = (cell: Patch) => [cell.turf, cell.rough, cell.flowers];
  /** As many of a patch's clumps as can be seen from (x, z), a few more at a time as you come nearer: the furthest-seen are first. */
  function thin(cell: Patch, x: number, z: number, range: number, amount: number) {
    const d = Math.hypot(Math.max(0, Math.abs(x - cell.at.x) - CELL / 2), Math.max(0, Math.abs(z - cell.at.z) - CELL / 2));
    const share = d > range ? 0 : Math.min(1, Math.ceil(Math.min(1, (NEAR / Math.max(NEAR, d - 0.5)) ** 2) * 8) / 8);
    each(cell).forEach((mesh, k) => {
      const n = Math.ceil(cell.all[k] * share * amount);
      if (mesh.count !== n) mesh.count = n;
      mesh.visible = n > 0;
    });
  }
  /** Plants a patch, stopping between clumps for the caller to go on with next frame if it's had its time. */
  function* populate(cell: Patch, cx: number, cz: number) {
    const rand = seeded(Math.imul(cx, 19349663) ^ Math.imul(cz, 73856093));
    cell.at = { x: (cx + 0.5) * CELL, z: (cz + 0.5) * CELL };
    for (const mesh of each(cell)) (mesh.count = 0), (mesh.visible = false); // (till it's all there)
    // (by a kerb or a wall none leans over it either; out in a field there's nothing to look for)
    let by = false;
    for (let j = 0; j <= CELL && !by; j++) {
      for (let i = 0; i <= CELL && !by; i++) by = blocked(cx * CELL + i, cz * CELL + j);
      yield;
    }
    const over = (x: number, z: number, r: number) => blocked(x - r, z) || blocked(x + r, z) || blocked(x, z - r) || blocked(x, z + r);
    const count = [0, 0, 0];
    /** One down at (x, z), `size` across and `tall` up, sheared to the slope it's on. */
    const put = (mesh: THREE.InstancedMesh, k: number, x: number, z: number, size: number, tall: number, spreads: boolean, hue: (c: THREE.Color) => void) => {
      if (count[k] >= most[k]) return;
      const y = world.groundHeight(x, z), dx = (world.groundHeight(x + 0.4, z) - y) / 0.4, dz = (world.groundHeight(x, z + 0.4) - y) / 0.4;
      if (y < 1.4 || Math.abs(dx) > 0.82 || Math.abs(dz) > 0.82) return;
      const a = rand() * Math.PI * 2, s = Math.sin(a) * size, co = Math.cos(a) * size;
      m.set(co, 0, s, x, dx * co - dz * s, tall, dx * s + dz * co, y, -s, 0, co, z, 0, spreads ? 1 : 0, 0, 1);
      m.toArray(mesh.instanceMatrix.array, count[k] * 16);
      hue(c);
      mesh.setColorAt(count[k]++, c);
    };
    // (every site, in no order: fewer of them is still the whole of the ground)
    const sites = Array.from({ length: side * side }, (_, i) => i);
    for (let i = sites.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)), t = sites[i]; (sites[i] = sites[j]), (sites[j] = t); }
    for (let i = 0; i < sites.length; i++) {
      if (i % 4 === 3) yield;
      const x = (cx + ((sites[i] % side) + 0.1 + 0.8 * rand()) / side) * CELL, z = (cz + (Math.floor(sites[i] / side) + 0.1 + 0.8 * rand()) / side) * CELL;
      const cover = world.coverAt(x, z), height = cover && density[cover];
      if (!height) continue;
      // (longer and shorter, and drier, in the same broad swaths as the ground's own light: grassLight.ts)
      const p = x * 0.46 + z * 0.32, q = z * 0.37 - x * 0.19, swath = Math.sin(p * 0.31 + Math.sin(q * 0.47)) * Math.cos(q * 0.23 + Math.sin(p));
      const dry = THREE.MathUtils.smoothstep(swath, 0.12, 0.95), long = 0.82 + 0.5 * swath + rand() * 0.5;
      const green = (c: THREE.Color) => c.setRGB(0.2 + 0.1 * dry, 0.335 - 0.015 * dry, 0.062 + 0.012 * dry).multiplyScalar(0.86 + rand() * 0.3);
      const tall = Math.max(0.3, height * long * 1.15);
      const edged = by && (blocked(x, z) || over(x, z, REACH));
      if (!edged) put(cell.turf, 0, x, z, 0.9 + rand() * 0.25, tall, true, green);
      else for (let k = 0; k < 5; k++) {
        // (by a kerb: small ones, wherever there's room for them)
        const ex = x + (k ? rand() - 0.5 : 0), ez = z + (k ? rand() - 0.5 : 0);
        if (!blocked(ex, ez) && !over(ex, ez, REACH * EDGING)) put(cell.turf, 0, ex, ez, EDGING, tall * 0.85, false, green);
      }
      if (edged) continue;
      if (rand() < 0.05 + 0.09 * swath) put(cell.rough, 1, x, z, 0.7 + rand() * 0.4, height * (0.9 + rand() * 0.6), false, (c) => c.setHex(dry > 0.4 ? 0xa7a451 : 0x79933e).multiplyScalar(0.8 + rand() * 0.4));
      else if (rand() < (Math.sin(x * 0.21 - 1.3) * Math.sin(z * 0.17 + 0.6) > 0.25 ? 0.16 : 0.012)) put(cell.flowers, 2, x, z, 0.9 + rand() * 0.2, Math.max(0.6, tall * 1.25), false, (c) => c.setRGB(1, 1, 1));
    }
    each(cell).forEach((mesh, k) => {
      const n = (cell.all[k] = count[k]), of = mesh.instanceMatrix.array;
      // (how far off each is gone by: as it's thinned, by the square of how far)
      for (let i = 0; i < n; i++) of[i * 16 + 3] = NEAR / Math.sqrt((i + 0.5) / n);
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      if (compact) mesh.userData.cullAt = cell.at;
    });
  }
  const offsets = Array.from({length:121},(_,i)=>[i%11-5,Math.floor(i/11)-5])
    .sort(([a,b], [x,z]) => a*a+b*b-x*x-z*z);
  let last = "", version = -1;
  const keep = new Set<string>();
  let queue: number[][] = [];
  let planting: { cx: number; cz: number; cell: Patch; job: Generator<void> } | undefined;
  /**
   * `eye`: where it's round; `from`: where it's seen from, if that's somewhere else; `feet`: yours, that it bends from;
   * `reach`: how much of the way out there's any, none to all (it sinks away as you drive off); `amount`: how much of it (Video Settings).
   */
  const step = (eye: THREE.Vector3, enabled: boolean, distance = 1, o: { from?: { x: number; z: number }; feet?: { x: number; y: number; z: number }; reach?: number; amount?: number } = {}) => {
    const scale = THREE.MathUtils.clamp(distance,0.5,1.5), range = Math.max(0.01, RANGE * scale * (o.reach ?? 1)), from = o.from ?? eye;
    feet.value.set(o.feet?.x ?? 0, o.feet?.y ?? -1e4, o.feet?.z ?? 0, range);
    const x = Math.floor(eye.x / CELL), z = Math.floor(eye.z / CELL);
    const centre = enabled && eye.y < world.groundHeight(eye.x, eye.z) + 37 ? `${x}:${z}:${scale}` : "";
    if (last !== centre || version !== world.layersVersion()) {
      last = centre;
      keep.clear();
      queue = [];
      const radius=(compact ? 3 : 3.5)*scale;
      const nextVersion=world.layersVersion();
      // (one half planted is finished if it's still wanted, and dropped if you've run on past it)
      const half = planting && `${planting.cx}:${planting.cz}`;
      if (centre) for (const offset of offsets) {
        const [dx,dz]=offset;
        if (dx*dx+dz*dz>radius*radius) break;
        const id=`${x+dx}:${z+dz}`;
        keep.add(id);
        if ((!cells.has(id) || version !== nextVersion) && (id !== half || version !== nextVersion)) queue.push(offset);
      }
      if (planting && (!keep.has(half!) || version !== nextVersion)) {
        pool.push(planting.cell);
        planting = undefined;
      }
      for (const [id, cell] of cells) if (!keep.has(id) || version !== nextVersion) {
        cells.delete(id);
        for (const mesh of each(cell)) mesh.visible = false;
        pool.push(cell);
      }
      version = nextVersion;
    }
    // natively a patch can take tens of milliseconds: it's planted over as many frames as that needs
    const until = compact ? Date.now() + PLANTING_MS : Infinity;
    for (let i = 0; i < (compact ? 1 : 3) && (planting || queue.length); i++) {
      if (!planting) {
        const [dx, dz] = queue.shift()!, cell = pool.pop() ?? patch();
        planting = { cx: x + dx, cz: z + dz, cell, job: populate(cell, x + dx, z + dz) };
      }
      const { cx, cz, cell, job } = planting;
      let done = job.next().done;
      while (!done && Date.now() < until) done = job.next().done;
      if (!done) break;
      cells.set(`${cx}:${cz}`, cell);
      planting = undefined;
    }
    for (const cell of cells.values()) thin(cell, from.x, from.z, range, o.amount ?? 1);
  };
  return Object.assign(step, { feet: feet.value });
}
