/**
 * Buildings brought down (upheaval.ts). They're drawn from the map's own shapes, a tile's houses in one: so where one
 * has come down is told to the shaders, which bring every corner in its footprint down to a heap of what it was.
 */
import * as THREE from "three";
import { type Building, roofOf } from "./buildings";
import { devastated } from "./devastation";

export const RUINS_MAX = 12; // as many as the shaders are told of at once: the first down is stood up again for a 13th
const HEAP = 2; // metres: about how high what's left stands

type Ruin = { b: Building; x: number; z: number; along: number; across: number; ux: number; uz: number; high: number; age: number };
const ruins: Ruin[] = [];
const ids = new Set<number>();
/** Two vec4 a ruin: its middle (x, z) and half its length and width; which way its length runs, its foot, and how many
 * metres it's come down by now. */
const data = new Float32Array(RUINS_MAX * 8);
const uniforms = { uFallen: { value: data }, uFallenCount: { value: 0 } };

/** Whether a building's down (in an earthquake, or a bomb's been over it): no way in, no rooms to see into, no panes to break. */
export const isRuined = (b: { id: number; points: number[] }): boolean => ids.has(b.id) || devastated(b.points[0], b.points[1]);
export const ruinCount = (): number => ruins.length;
/** The ruins for a shader, or undefined with none. */
export const ruinData = (): Float32Array | undefined => (ruins.length ? data.subarray(0, ruins.length * 8) : undefined);
/** How high above its foot a ruin's heap stands. */
export const heapTop = (b: Building): number => (b.floor ?? b.base) + HEAP;

/** Bring a building down, from now. The one stood up again for it, if there were too many. */
export function ruin(b: Building): Building | undefined {
  if (ids.has(b.id)) return undefined;
  const { rect } = roofOf(b), [x, , z] = rect.at((rect.a0 + rect.a1) / 2, (rect.b0 + rect.b1) / 2, 0);
  const gone = ruins.length === RUINS_MAX ? ruins.shift()!.b : undefined;
  if (gone) ids.delete(gone.id);
  ids.add(b.id);
  ruins.push({ b, x, z, along: (rect.a1 - rect.a0) / 2, across: (rect.b1 - rect.b0) / 2, ux: rect.u[0], uz: rect.u[2], high: b.top - b.base, age: 0 });
  stepRuins(0);
  return gone;
}

/** A ruined building read again, as its square of the map comes back: the same ruin. Whether it's one. */
export function rehouse(b: Building): boolean {
  const r = ruins.find((r) => r.b.id === b.id);
  if (r) r.b = b;
  return !!r;
}
/** One stood up again; false if it wasn't down. */
export function raise(b: Building): boolean {
  const i = ruins.findIndex((r) => r.b.id === b.id);
  if (i < 0) return false;
  ids.delete(b.id);
  ruins.splice(i, 1);
  stepRuins(0);
  return true;
}
/** What's down. */
export const fallen = (): Building[] => ruins.map((r) => r.b);

export function stepRuins(dt: number): void {
  if (!ruins.length && !uniforms.uFallenCount.value) return;
  ruins.forEach((r, i) => {
    r.age += dt;
    // (it hangs a moment, then goes: not as fast as a stone, its walls giving way under it)
    const fallen = Math.min(r.high + 1, 0.5 * 5.5 * Math.max(0, r.age - 0.15) ** 2);
    data.set([r.x, r.z, r.along, r.across, r.ux, r.uz, r.b.floor ?? r.b.base, fallen], i * 8);
  });
  uniforms.uFallenCount.value = ruins.length;
}

/** All of them stood up again (a new game). */
export function clearRuins(): Building[] {
  const all = ruins.splice(0).map((r) => r.b);
  ids.clear();
  uniforms.uFallenCount.value = 0;
  return all;
}

export const FALLEN_GLSL = `
uniform vec4 uFallen[${RUINS_MAX * 2}];
uniform int uFallenCount;
/** Where a building's corner is in the world, now that it's come down (or as it was). */
vec3 fallenPlace(vec3 w) {
  for (int i = 0; i < uFallenCount; ++i) {
    vec4 a = uFallen[i * 2], b = uFallen[i * 2 + 1];
    vec2 d = w.xz - a.xy;
    vec2 within = a.zw - abs(vec2(dot(d, b.xy), dot(d, vec2(-b.y, b.x))));
    float inside = min(within.x, within.y);
    if (inside < -0.42) continue;
    float h = w.y - b.z;
    if (h < 0.25) return w;
    vec2 cell = fract((floor(w.xz * 0.8) + floor(h * 0.7) * 7.0) * vec2(0.1031, 0.1130));
    cell += dot(cell, cell.yx + 33.33);
    float n = fract((cell.x + cell.y) * cell.x);
    float heap = 0.25 + 1.1 * n + 0.16 * clamp(inside, 0.0, 4.0);
    float y = max(min(h, heap), h - b.w);
    w.xz += d / (length(d) + 0.01) * (n - 0.2) * min(h - y, 7.0) * 0.17;
    w.y = b.z + y;
    return w;
  }
  return w;
}
`;

/** Let what's drawn in `material` come down with its building (the web game's; the ports' own shader has it always). */
export function addFallen<M extends THREE.Material>(material: M): M {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${FALLEN_GLSL}`)
      // (tiles are moved, never turned: a move in the world is the same move in the tile)
      .replace("#include <project_vertex>", "if (uFallenCount > 0) { vec3 stood = (modelMatrix * vec4(transformed, 1.0)).xyz; transformed += fallenPlace(stood) - stood; }\n#include <project_vertex>");
  };
  const key = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${key()}|fallen`;
  return material;
}

let shadow: THREE.MeshDepthMaterial | undefined;
/** The shadow of a building that may have come down. */
export const fallenShadow = (): THREE.MeshDepthMaterial => (shadow ??= addFallen(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })));
