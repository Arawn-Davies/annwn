import type { Underpass } from "./underpass";

/**
 * The light in an underpass. There are no shadows cast natively, so the sun came through its lid on to the walls: here it
 * only comes as far in at a mouth as its height lets it, the daylight fades from there, and the lamps along the ceiling do
 * the rest, day and night. Shared by the web game and the ports' own shader.
 */

/** How far in the daylight goes (metres, to a third of it), and what of it there always is. */
const REACH = 5, LEFT = 0.05;
/** Its lamps' light on what faces up to them, and on what faces down (off the road). Even all along: the pools under them are
 * in its own colours (underpass.ts), and between them it's nearly as light. */
const LAMPS = 0.78, BACK = 0.3;
/** Half as thick as the wall between its carriageways, and how far over its ceiling is still in it (its lid's thicker). */
const WALL = 0.2, OVER = 0.3;
/** How far in from a mouth it begins: the ends of its walls and lid are outside. */
const IN = 0.03;

/** It as the shader takes it, three vec4s: its first mouth (x, z, the floor) and half its width; which way it runs (x, z),
 * how long and how high it is; how much it climbs a metre, and 1 if there's a wall between. */
export function underNumbers(u: Underpass): number[] {
  const x = u.to[0] - u.from[0], z = u.to[1] - u.from[1], length = Math.hypot(x, z);
  return [u.from[0], u.from[1], u.from[2], u.half, x / length, z / length, length, u.headroom, (u.to[2] - u.from[2]) / length, u.divided ? 1 : 0, 0, 0];
}

const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** How much of the sun and of the daylight reach a point facing `n`, and how much light its lamps give it. `sun`: the way to it. */
export function underLight(k: readonly number[], p: readonly number[], n: readonly number[], sun: readonly number[]): { sun: number; sky: number; lamps: number } {
  const out = { sun: 1, sky: 1, lamps: 0 };
  if (k[6] <= 0) return out;
  const dx = p[0] - k[0], dz = p[2] - k[1], along = dx * k[4] + dz * k[5], across = dz * k[4] - dx * k[5], up = p[1] - k[2] - k[8] * along;
  if (along < IN || along > k[6] - IN || Math.abs(across) > k[3] + 0.05 || up > k[7] + OVER || up < -1) return out;
  // the sun: whether the way to it's out of a mouth before it's into the ceiling or a wall
  const sa = sun[0] * k[4] + sun[2] * k[5], sc = sun[2] * k[4] - sun[0] * k[5], side = sc * across < 0 ? -1 : 1;
  const mouth = (sa > 0 ? k[6] - along : along) / Math.max(Math.abs(sa), 1e-4);
  const ceiling = Math.max(k[7] - up, 0) / Math.max(sun[1], 1e-4);
  const wall = Math.max(side > 0 || k[9] < 0.5 ? k[3] - side * Math.abs(across) : Math.abs(across) - WALL, 0) / Math.max(Math.abs(sc), 1e-4);
  const soft = 0.05 + 0.02 * mouth;
  out.sun = smooth(-soft, soft, Math.min(ceiling, wall) - mouth);
  out.sky = Math.min(1, LEFT + (1 - LEFT) * (Math.exp(-along / REACH) + Math.exp((along - k[6]) / REACH)));
  out.lamps = BACK + (LAMPS - BACK) * (0.5 + 0.5 * n[1]);
  return out;
}

/** The same, in GLSL: x the sun, y the daylight, z the lamps. (`p` and the first mouth both from the camera: a county away
 * from the map's middle, a place across a long wall is only good to centimetres.) */
export const UNDER_GLSL = `
vec3 underLight(vec4 k0, vec4 k1, vec4 k2, vec3 p, vec3 n, vec3 sun) {
  if (k1.z <= 0.0) return vec3(1.0, 1.0, 0.0);
  vec2 d = p.xz - k0.xy;
  float along = dot(d, k1.xy), across = d.y * k1.x - d.x * k1.y, up = p.y - k0.z - k2.x * along;
  if (along < ${IN.toFixed(3)} || along > k1.z - ${IN.toFixed(3)} || abs(across) > k0.w + 0.05 || up > k1.w + ${OVER.toFixed(2)} || up < -1.0) return vec3(1.0, 1.0, 0.0);
  float sa = dot(sun.xz, k1.xy), sc = sun.z * k1.x - sun.x * k1.y, side = sc * across < 0.0 ? -1.0 : 1.0;
  float mouth = (sa > 0.0 ? k1.z - along : along) / max(abs(sa), 1e-4);
  float ceiling = max(k1.w - up, 0.0) / max(sun.y, 1e-4);
  float wall = max(side > 0.0 || k2.y < 0.5 ? k0.w - side * abs(across) : abs(across) - ${WALL.toFixed(2)}, 0.0) / max(abs(sc), 1e-4);
  float soft = 0.05 + 0.02 * mouth;
  vec3 light = vec3(smoothstep(-soft, soft, min(ceiling, wall) - mouth), 0.0, 0.0);
  light.y = min(1.0, ${LEFT.toFixed(3)} + ${(1 - LEFT).toFixed(3)} * (exp(-along / ${REACH.toFixed(1)}) + exp((along - k1.z) / ${REACH.toFixed(1)})));
  light.z = ${BACK.toFixed(2)} + ${(LAMPS - BACK).toFixed(2)} * (0.5 + 0.5 * n.y);
  return light;
}
`;
