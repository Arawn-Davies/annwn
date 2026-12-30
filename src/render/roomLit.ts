import * as THREE from "three";
import { ROOM_NUMBERS, type RoomLight, roomNumbers } from "../world/roomLight";
import { CLOSE_DETAIL_GLSL } from "./closeDetail";
import { ROOM_GLSL } from "./roomShade";

/**
 * The web game's rooms lit as the native ones are: by their own lamps and the day in their windows (roomShade.ts), not
 * the open sky. `litByRoom` puts it in a thing's materials, which are as they were anywhere but in the room `showRoom`
 * was last given. The places in it are all from the camera: so far from the world's middle a shader's numbers are
 * centimetres apart.
 */
const uniforms = {
  uRoom: { value: new Float32Array(ROOM_NUMBERS) },
  uRoomSun: { value: new THREE.Vector3(0, 1, 0) },
  uRoomSky: { value: new THREE.Color() },
  uRoomLight: { value: new THREE.Vector2() },
  uRoomExposure: { value: 1 },
};

// The rules give what's to be on the screen; the web's picture goes through a film's tones after (three.js's ACES), so
// what's handed on is what comes out of those as it was.
const INTO = new THREE.Matrix3(0.59719, 0.35458, 0.04823, 0.076, 0.90834, 0.01566, 0.0284, 0.13383, 0.83777);
const OUT = new THREE.Matrix3(1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602);
const A = 0.0245786, B = 0.000090537, C = 0.983729, D = 0.432951, E = 0.238081, MOST = 0.95;
const backInto = INTO.clone().invert(), backOut = OUT.clone().invert();
const glsl = (m: THREE.Matrix3) => `mat3(${m.elements.map((v) => v.toFixed(7)).join(", ")})`;
const TONES_GLSL = `
vec3 beforeTones(vec3 c, float exposure) {
  vec3 y = clamp(${glsl(backOut)} * c, 0.0, ${MOST});
  vec3 a = 1.0 - ${C} * y, b = ${A} - ${D} * y, k = ${B.toFixed(9)} + ${E} * y;
  return max(${glsl(backInto)} * ((sqrt(b * b + 4.0 * a * k) - b) / (2.0 * a)), 0.0) * 0.6 / exposure;
}
`;
/** The same in numbers (its test). */
export function beforeTones(c: THREE.Vector3, exposure: number): THREE.Vector3 {
  const v = c.clone().applyMatrix3(backOut);
  const one = (y0: number) => {
    const y = Math.min(MOST, Math.max(0, y0)), a = 1 - C * y, b = A - D * y;
    return (Math.sqrt(b * b + 4 * a * (B + E * y)) - b) / (2 * a);
  };
  return v.set(one(v.x), one(v.y), one(v.z)).applyMatrix3(backInto).max(new THREE.Vector3()).multiplyScalar(0.6 / exposure);
}

/** A standard material's shader with the room's light in it, whatever's been put in it before. */
export function roomShader(fragment: string): string {
  const has = fragment.includes("float stoneGrain(");
  return fragment
    .replace("#include <common>", `#include <common>\nuniform vec3 uRoomSun, uRoomSky;\nuniform vec2 uRoomLight, uRoomOwn;\nuniform float uRoomExposure, uRoomMost;\n${has ? "" : CLOSE_DETAIL_GLSL}`)
    // (after everything before it has said what it says: what it uses may be theirs)
    .replace("void main() {", `${ROOM_GLSL}${TONES_GLSL}void main() {`)
    .replace("#include <opaque_fragment>", `{
      vec3 roomP = -vViewPosition * mat3(viewMatrix);
      if (inRoom(roomP)) {
        vec3 roomN = normalize(normal * mat3(viewMatrix)), roomBase = diffuseColor.rgb;
        float roomRough = roughnessFactor;
        if (uRoomOwn.x > 19.5) roomSurface(uRoomOwn.x, roomP, roomN, roomBase, roomRough);
        outgoingLight = beforeTones(min(roomLit(roomBase, roomN, roomP, vec3(0.0), roomRough, metalnessFactor, uRoomSun, uRoomSky, uRoomLight, uRoomOwn.y), vec3(uRoomMost)), uRoomExposure);
      }
    }
    #include <opaque_fragment>`);
}

/** One drawn in its own plain colour, whatever the light (a lamp's panel): that colour on the screen, in a room. */
export const plainShader = (fragment: string): string =>
  fragment
    .replace("void main() {", `uniform vec4 uRoom[${ROOM_NUMBERS / 4}];\nuniform float uRoomExposure;${TONES_GLSL}void main() {`)
    .replace("#include <opaque_fragment>", "if (uRoom[0].w > 0.0) outgoingLight = beforeTones(outgoingLight, uRoomExposure);\n#include <opaque_fragment>");

const done = new WeakSet<THREE.Material>();
/** Light everything in `thing` by the room it's in, when it's in one. Asked again and again, it does only what's new. */
export function litByRoom(thing: THREE.Object3D): void {
  thing.traverse((o) => {
    const of = (o as THREE.Mesh).material;
    for (const m of Array.isArray(of) ? of : of ? [of] : []) put(m);
  });
}
function put(m: THREE.Material): void {
  if (done.has(m)) return;
  done.add(m);
  const plain = (m as THREE.MeshBasicMaterial).isMeshBasicMaterial;
  if (!plain && !(m as THREE.MeshStandardMaterial).isMeshStandardMaterial) return;
  // (three.js knows a shader by its maker's text, unless it's given a name: this one's text is the same for all)
  const before = m.onBeforeCompile, name = m.customProgramCacheKey();
  m.onBeforeCompile = (shader, renderer) => {
    before.call(m, shader, renderer);
    const shines = !plain && (m as THREE.MeshStandardMaterial).emissive.getHex() !== 0;
    // (see-through things are laid over the view in raw light, before the film's tones, where the brightest colours are
    // many times what they look: a pane's few hundredths of that would drown the street)
    const clear = m.transparent && m.opacity < 0.5;
    Object.assign(shader.uniforms, uniforms, { uRoomMost: { value: clear ? 0.5 : 1 } }, { uRoomOwn: { value: new THREE.Vector2(m.userData.detailKind ?? 0, shines ? 1 : 0) } });
    shader.fragmentShader = plain ? plainShader(shader.fragmentShader) : roomShader(shader.fragmentShader);
  };
  m.customProgramCacheKey = () => name + (plain ? "|room plain" : "|room");
  m.needsUpdate = true;
}

/** The room you're in, for the next picture, seen from `eye`; or none. `sky` its colour, `light` the sun's strength
 * and the day's, `exposure` the picture's. */
export function showRoom(room: RoomLight | undefined, eye: THREE.Vector3, sun: THREE.Vector3, sky: THREE.Color, light: { sun: number; ambient: number }, exposure: number): void {
  const u = uniforms;
  if (!room) return void u.uRoom.value.fill(0);
  roomNumbers(room, eye, u.uRoom.value, eye);
  u.uRoomSun.value.copy(sun).normalize();
  u.uRoomSky.value.copy(sky);
  u.uRoomLight.value.set(light.sun, light.ambient);
  u.uRoomExposure.value = exposure;
}
