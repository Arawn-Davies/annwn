import * as T from "three";
import { closeDetail } from "../render/closeDetail";
import { CROWD_BONES, type Likeness, REACHES } from "./likeness";

/**
 * Everybody in the crowd, each one of a few looks (likeness.ts) in colours of their own: a look's shapes are on the
 * graphics card once, and each person's a place, a pose and four colours. The bones are read from a texture there, so it
 * costs the game no more to draw somebody fully dressed than a plain figure.
 */
/** A row of the poses' texture holds so many bones, three dots each (ports/core/src/body.h has the same). */
const PER_ROW = 256, ACROSS = 3 * PER_ROW;
/** The most of one look drawn at one level of detail, and the most poses at once that aren't in a stride's. */
const ROOM = 48, LIMP = 64;
/** Metres off that what somebody's carrying is drawn to. */
const GUN_REACH = 120;

const BENT = /* glsl */ `
attribute vec4 bone;
attribute vec4 share;
attribute float takes;
attribute float aPose;
attribute vec4 aCloth;
uniform highp sampler2D uStill;
uniform highp sampler2D uMoving;
void crowdBones(int from, float much, inout vec4 x, inout vec4 y, inout vec4 z) {
  for (int k = 0; k < 4; ++k) {
    float s = share[k] * much;
    if (s <= 0.0) continue;
    int b = from + int(bone[k] + 0.5);
    ivec2 at = ivec2((b & ${PER_ROW - 1}) * 3, b >> 8);
    if (aPose < 0.0) {
      x += s * texelFetch(uStill, at, 0); y += s * texelFetch(uStill, at + ivec2(1, 0), 0); z += s * texelFetch(uStill, at + ivec2(2, 0), 0);
    } else {
      x += s * texelFetch(uMoving, at, 0); y += s * texelFetch(uMoving, at + ivec2(1, 0), 0); z += s * texelFetch(uMoving, at + ivec2(2, 0), 0);
    }
  }
}
void crowdBent(out vec3 place, out vec3 facing) {
  float v = aPose < 0.0 ? -aPose - 1.0 : aPose, on = v - floor(v);
  vec4 x = vec4(0.0), y = x, z = x;
  crowdBones(int(v) * ${CROWD_BONES}, 1.0 - on, x, y, z);
  if (on > 0.0) crowdBones((int(v) + 1) * ${CROWD_BONES}, on, x, y, z);
  vec4 p = vec4(position, 1.0);
  place = vec3(dot(x, p), dot(y, p), dot(z, p));
  facing = vec3(dot(x.xyz, normal), dot(y.xyz, normal), dot(z.xyz, normal));
}
vec3 crowdCloth() {
  if (takes < 0.5) return vec3(1.0);
  float h = aCloth[int(takes + 0.5) - 1];
  vec3 c = vec3(floor(h / 65536.0), mod(floor(h / 256.0), 256.0), mod(h, 256.0)) / 255.0;
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
`;
function bentBy<M extends T.Material>(material: M, uniforms: Record<string, T.IUniform>): M {
  const before = material.onBeforeCompile.bind(material), key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = BENT + shader.vertexShader
      .replace("#include <beginnormal_vertex>", "vec3 crowdPlace, objectNormal;\ncrowdBent(crowdPlace, objectNormal);")
      .replace("#include <begin_vertex>", "vec3 transformed, crowdFacing;\ncrowdBent(transformed, crowdFacing);")
      .replace("#include <color_vertex>", "#include <color_vertex>\nvColor.rgb *= crowdCloth();");
  };
  material.customProgramCacheKey = () => `crowd ${key}`;
  return material;
}

/** One shape of one look: what it's drawn with for each person, besides the shape. */
export type Piece = T.InstancedMesh<T.BufferGeometry, T.MeshStandardMaterial> & { userData: { look: number; /** How finely, of those there are of it (throng.ts's REACHES), or what they carry (-1). */ level: number; poses: T.InstancedBufferAttribute; cloth: T.InstancedBufferAttribute } };
type Kind = "skin" | "cloth" | "both" | "gun";
const MADE_OF: Record<Kind, T.MeshStandardMaterialParameters> = { skin: { roughness: 0.61 }, cloth: { roughness: 0.82 }, both: { roughness: 0.74 }, gun: { roughness: 0.5, metalness: 0.3 } };

export type Throng = ReturnType<typeof createThrong>;
export function createThrong() {
  const group = new T.Group();
  group.name = "throng";
  const looks = new Map<number, { levels: Piece[][]; gun?: Piece }>();
  /** The poses that aren't in a stride's, whoever's they are now: LIMP of them. */
  const moving = { data: new Float32Array(Math.ceil((LIMP * CROWD_BONES) / PER_ROW) * ACROSS * 4), version: 0 };
  const texture = (data: Float32Array) => {
    const t = new T.DataTexture(data as Float32Array<ArrayBuffer>, ACROSS, data.length / 4 / ACROSS, T.RGBAFormat, T.FloatType);
    t.needsUpdate = true;
    return t;
  };
  const uMoving: T.IUniform<T.DataTexture> = { value: texture(moving.data) };
  const slots = Array.from({ length: LIMP }, () => ({ of: undefined as object | undefined, part: 0, as: new Float64Array(24).fill(NaN), used: false }));
  /** Each look's strides, for the native renderer to take (it has its own texture of them all). */
  const strides = new Map<number, Float32Array>();
  const all: Piece[] = [];
  /** Which looks have been made, by number (the native side asks too often to be told one by one). */
  const made = new Uint8Array(1024);
  /** Those with somebody in them this frame. */
  let used: Piece[] = [];

  return {
    group, pieces: all, strides, moving, made,
    /** The pieces with somebody in them. */
    used: (): readonly Piece[] => used,
    has: (look: number) => looks.has(look),
    /** `look`'s to be drawn from now on. */
    take(look: number, { levels, gun, poses }: Likeness) {
      const whole = new Float32Array(Math.ceil(poses.length / 4 / ACROSS) * ACROSS * 4);
      whole.set(poses);
      strides.set(look, whole);
      const uniforms = { uStill: { value: texture(whole) }, uMoving };
      const piece = (g: T.BufferGeometry, kind: Kind, level: number) => {
        const material = new T.MeshStandardMaterial({ vertexColors: true, ...MADE_OF[kind] });
        const mesh = new T.InstancedMesh(g, bentBy(kind === "cloth" ? closeDetail(material, "twill") : material, uniforms), ROOM) as unknown as Piece;
        const own = (size: number) => { const a = new T.InstancedBufferAttribute(new Float32Array(size * ROOM), size); a.setUsage(T.DynamicDrawUsage); return a; };
        mesh.userData = { look, level: kind === "gun" ? -1 : level, poses: own(1), cloth: own(4) };
        g.setAttribute("aPose", mesh.userData.poses);
        g.setAttribute("aCloth", mesh.userData.cloth);
        mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
        mesh.name = `throng:${look}:${level}:${kind}`;
        mesh.frustumCulled = false; // (they're all over the place, and each is somewhere else by the next frame)
        mesh.castShadow = level < 3;
        mesh.receiveShadow = true;
        mesh.customDepthMaterial = bentBy(new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking }), uniforms);
        mesh.count = 0;
        group.add(mesh);
        all.push(mesh);
        return mesh;
      };
      made[look] = 1;
      looks.set(look, {
        levels: levels.map((pieces, k) => pieces.map((g, j) => piece(g, pieces.length === 1 ? "both" : j ? "cloth" : "skin", k))),
        gun: gun && piece(gun.shape, "gun", 1),
      });
    },
    /** Nobody drawn yet, this frame. */
    begin() {
      for (const mesh of used) mesh.count = 0;
      used = [];
      for (const s of slots) s.used = false;
    },
    /**
     * Somebody drawn: their `look`, their place, which pose (poseAt's, or limp's), their skin's, hair's, top's and
     * trousers' colours, and how far off they are. False if there's no drawing them: it's not been made, or there's no room.
     */
    put(look: number, place: T.Matrix4, pose: number, cloth: ArrayLike<number>, away: number, armed = false): boolean {
      const one = looks.get(look);
      if (!one) return false;
      let level = REACHES.findIndex((r) => away < r);
      while (level < one.levels.length && one.levels[level][0].count >= ROOM) level++;
      if (level >= one.levels.length) return false;
      const add = (mesh: Piece) => {
        const n = mesh.count++;
        if (!n) used.push(mesh);
        place.toArray(mesh.instanceMatrix.array, 16 * n);
        // (between two poses only where it's near enough to see)
        mesh.userData.poses.array[n] = pose >= 0 ? -(level < 2 ? pose : Math.floor(pose)) - 1 : -pose - 1;
        for (let k = 0; k < 4; k++) mesh.userData.cloth.array[4 * n + k] = cloth[k];
      };
      one.levels[level].forEach(add);
      if (armed && one.gun && away < GUN_REACH && one.gun.count < ROOM) add(one.gun);
      return true;
    },
    /**
     * A pose that's nobody else's, for `put`: `who`'s, or that of a `part` of them; `as` (up to 24 numbers) is how they are, and `fill`
     * writes their bones when that's changed. Undefined with none left.
     */
    limp(who: object, part: number, as: ArrayLike<number>, fill: (into: Float32Array, pose: number) => void): number | undefined {
      let at = slots.findIndex((s) => s.of === who && s.part === part);
      if (at < 0) {
        at = slots.findIndex((s) => !s.used && !s.of);
        if (at < 0) at = slots.findIndex((s) => !s.used);
        if (at < 0) return undefined;
        slots[at].of = who;
        slots[at].part = part;
        slots[at].as.fill(NaN);
      }
      const s = slots[at];
      s.used = true;
      let same = true;
      for (let k = 0; k < Math.min(24, as.length); k++) if (!(Math.abs(s.as[k] - as[k]) < 1e-4)) { s.as[k] = as[k]; same = false; }
      if (!same) {
        fill(moving.data, at);
        moving.version++;
        uMoving.value.needsUpdate = true;
      }
      return -at - 1;
    },
    end() {
      for (const mesh of used) for (const a of [mesh.instanceMatrix, mesh.userData.poses, mesh.userData.cloth]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, mesh.count * a.itemSize);
        a.needsUpdate = true;
      }
      for (const s of slots) if (!s.used) s.of = undefined;
    },
  };
}
