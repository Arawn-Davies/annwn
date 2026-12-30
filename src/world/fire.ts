/**
 * What flames, smoke and dust are drawn with: no hard edges. A flame's brightest where you look through the most of it
 * and it licks about in the shader (one shape a fire, nothing moved by hand); smoke and dust thin out to nothing at
 * their edges. The GLSL is the web game's and the ports' both: a shape says which it is by its material's detailKind.
 */
import * as THREE from "three";

/** (after the close details' own numbers, closeDetail.ts, and the lamps', lampPools.ts) */
export const FLAMES = 12, SOFT = 13, SMOKE = 14, JET = 15;

export const FIRE_GLSL = `
/** A flame's corner (its foot at 0, a metre or two tall), licking about: \`at\` where the fire is. */
vec3 flameLick(vec3 p, vec2 at, float time) {
  float s = dot(at, vec2(6.1, 3.7));
  p.y *= 0.78 + 0.3 * sin(time * 8.3 + s + p.x * 5.0) * sin(time * 5.9 + s * 1.7 + p.z * 6.0);
  p.xz += vec2(sin(time * 6.1 - p.y * 4.2 + s), cos(time * 5.3 - p.y * 3.7 + s * 1.3)) * 0.1 * p.y;
  return p;
}
/** Its colour and how thick it is: \`up\` it from its foot to its tip, \`facing\` 1 through its middle, 0 at its edge. */
vec4 flameShade(float up, float facing) {
  float heat = facing * (1.15 - 0.85 * up);
  vec3 c = mix(vec3(0.62, 0.035, 0.0), vec3(1.0, 0.2, 0.01), smoothstep(0.1, 0.5, heat));
  c = mix(c, vec3(1.0, 0.72, 0.2), smoothstep(0.45, 0.95, heat));
  return vec4(c, smoothstep(0.22, 0.95, facing) * (1.0 - 0.8 * up * up) * smoothstep(-0.02, 0.1, up));
}
/** How thick smoke is, by the same. */
float softEdge(float facing) { return smoothstep(0.3, 1.0, facing); }
/** A puff of smoke or dust: how light it is in \`puff.r\` (from about 0.3 it is dust, and
 * brown; from 0.6 steam, and white), how thick in .g, and how
 * much fire's still in it in .b. */
vec4 smokeShade(vec3 puff, float facing, float night) {
  vec3 c = puff.r * mix(vec3(1.0), vec3(1.1, 0.95, 0.76), smoothstep(0.16, 0.32, puff.r) * (1.0 - smoothstep(0.45, 0.6, puff.r))) * (1.0 - 0.86 * night);
  return vec4(c + vec3(1.0, 0.24, 0.02) * puff.b, puff.g * softEdge(facing));
}
/** Flame rolling over on itself: about -1 to 1, at \`p\`. */
float boiling(vec3 p, float time) {
  float n = 0.0, by = 0.62;
  for (int i = 0; i < 3; i++) {
    n += by * dot(sin(p + time * 1.3), cos(p.zxy * 1.31 - time)) * 0.6;
    p = p.yzx * 1.93 + n * 0.8;
    by *= 0.55;
  }
  return n;
}
/** A lick of a flamethrower's stream (combat/flameJet.ts), \`at\` in its own ball: how burnt out it is in \`lick.r\` (0 as
 * it leaves the nozzle), how thick in .g, and which it is in .b. */
vec4 jetShade(vec3 lick, float facing, vec3 at, float time) {
  float old = lick.r, torn = boiling(at * vec3(2.8, 2.8, 1.6) + lick.b * 40.0, time * 7.0 + lick.b * 9.0);
  float there = facing + torn * mix(0.28, 0.62, smoothstep(0.02, 0.35, old));
  float heat = there * 1.12 - old * 1.05;
  vec3 c = mix(vec3(0.3, 0.012, 0.0), vec3(1.0, 0.13, 0.006), smoothstep(-0.12, 0.3, heat));
  c = mix(c, vec3(1.0, 0.42, 0.04), smoothstep(0.25, 0.62, heat));
  c = mix(c, vec3(1.0, 0.8, 0.36), smoothstep(0.72, 1.3, heat));
  c = mix(c, vec3(0.02, 0.016, 0.014), smoothstep(0.62, 0.95, old + 0.25 * torn) * 0.85);
  return vec4(c, lick.g * smoothstep(0.12, 0.95, there));
}
`;

const fireTime = { value: 0 }, fireNight = { value: 0 };
/** How dark it is, 0 to 1: smoke's lit by the day. */
export const setFireNight = (night: number): void => void (fireNight.value = night);
/** The flames' own clock, seconds (the web game's; the ports' shaders have the time). */
export const setFireTime = (seconds: number): void => void (fireTime.value = seconds % 1000);

/** See-through, unlit, soft at the edges (SOFT), or a flame (FLAMES), or a flamethrower's (JET). */
export function fireMaterial(kind: typeof FLAMES | typeof SOFT | typeof SMOKE | typeof JET, of: THREE.MeshBasicMaterialParameters = {}): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.99, depthWrite: false, ...of }); // (under 1: the ports draw it see-through by that)
  m.userData.detailKind = kind;
  const flame = kind === FLAMES;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uFireTime = fireTime;
    shader.uniforms.uFireNight = fireNight;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nuniform float uFireTime;\nvarying float vFacing;\nvarying float vUp;\nvarying vec3 vWithin;\n${FIRE_GLSL}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vWithin = position;
        mat4 placed = modelMatrix;
        #ifdef USE_INSTANCING
          placed = modelMatrix * instanceMatrix;
        #endif
        ${flame ? "vUp = color.r;\ntransformed = flameLick(transformed, placed[3].xz, uFireTime);" : "vUp = 0.0;"}`)
      .replace("#include <project_vertex>", `#include <project_vertex>
        vFacing = abs(dot(normalize(mat3(viewMatrix) * mat3(placed) * normal), normalize(mvPosition.xyz)));`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float uFireNight;\nuniform float uFireTime;\nvarying float vFacing;\nvarying float vUp;\nvarying vec3 vWithin;\n${FIRE_GLSL}`)
      .replace("#include <opaque_fragment>", flame
        ? "vec4 flame = flameShade(vUp, vFacing);\noutgoingLight = flame.rgb;\ndiffuseColor.a *= flame.a;\n#include <opaque_fragment>"
        : kind === SMOKE
        ? "vec4 puff = smokeShade(vColor.rgb, vFacing, uFireNight);\noutgoingLight = puff.rgb;\ndiffuseColor.a = puff.a;\n#include <opaque_fragment>"
        : kind === JET
        ? "vec4 lick = jetShade(vColor.rgb, vFacing, vWithin, uFireTime);\noutgoingLight = lick.rgb * vec3(1.6, 0.8, 0.12); // (the web's film-like colours wash an orange out: it's put in deeper)\ndiffuseColor.a = lick.a;\n#include <opaque_fragment>"
        : "diffuseColor.a *= softEdge(vFacing);\n#include <opaque_fragment>");
  };
  m.customProgramCacheKey = () => `fire${kind}`;
  return m;
}

/** A fire one across: tongues of flame about a tall middle one, each corner's height up its tongue in its colour. */
export function flameShape(tongues = 10): THREE.BufferGeometry {
  const position: number[] = [], normal: number[] = [], colour: number[] = [], index: number[] = [];
  const one = new THREE.SphereGeometry(0.5, 9, 8), p = one.getAttribute("position"), n = one.getAttribute("normal");
  for (let k = 0; k < tongues; k++) {
    const a = k * 2.4, r = k ? 0.28 + 0.2 * Math.sin(k * 5.1) : 0, wide = k ? 0.36 + 0.1 * Math.sin(k * 3.3) : 0.5, high = k ? 0.95 + 0.45 * Math.sin(k * 7.7) : 1.75, from = position.length / 3;
    for (let i = 0; i < p.count; i++) {
      const t = p.getY(i) + 0.5, thin = (1 - t) ** 0.85 * 1.7 * Math.min(1, t * 2.4 + 0.5);
      position.push(Math.cos(a) * r + (p.getX(i) * thin + 0.09 * Math.sin(t * 5 + k)) * wide, t * high, Math.sin(a) * r + p.getZ(i) * thin * wide);
      normal.push(n.getX(i), n.getY(i) * 0.35, n.getZ(i));
      colour.push(t, t, t);
    }
    for (const i of Array.from(one.getIndex()!.array)) index.push(from + i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colour, 3));
  g.setIndex(index);
  return g;
}
