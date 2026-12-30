import * as THREE from "three";
import { expect, test } from "vitest";
import { type RoomLight, ROOM_LAMPS, ROOM_NUMBERS, roomNumbers } from "../world/roomLight";
import { closeDetail } from "./closeDetail";
import { beforeTones, litByRoom } from "./roomLit";

/** three.js's film tones (tonemapping_pars_fragment), as the picture goes through them after. */
function tones(c: THREE.Vector3, exposure: number) {
  const fit = (v: number) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
  const v = c.clone().multiplyScalar(exposure / 0.6).applyMatrix3(new THREE.Matrix3(0.59719, 0.35458, 0.04823, 0.076, 0.90834, 0.01566, 0.0284, 0.13383, 0.83777));
  return v.set(fit(v.x), fit(v.y), fit(v.z)).applyMatrix3(new THREE.Matrix3(1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602));
}

test("a room's colours come out of the picture's film tones as they were meant", () => {
  for (const exposure of [0.9, 1.1])
    for (const c of [[0.02, 0.02, 0.02], [0.2, 0.2, 0.2], [0.8, 0.8, 0.8], [0.5, 0.3, 0.15], [0.1, 0.2, 0.45]]) {
      const got = tones(beforeTones(new THREE.Vector3(...c), exposure), exposure);
      c.forEach((v, k) => expect(got.toArray()[k]).toBeCloseTo(v, 3));
    }
});

test("the room's numbers measured from the camera are the same places", () => {
  const box = { cx: 130007, cz: 16005, ux: 1, uz: 0, hu: 7, hv: 5, floor: 60 };
  const light = {
    lamps: [{ x: 130003, y: 62.4, z: 16003, colour: 0xffffff, power: 1, reach: 7 }],
    windows: [{ x: 130000, y: 61.5, z: 16005, ux: 0, uz: 1, nx: 1, nz: 0, w: 1.2, h: 1.4 }],
    box, top: 62.7, mean: [0.1, 0.1, 0.1], day: 0.05, given: true,
  } as unknown as RoomLight;
  const eye = { x: 130010.25, y: 61.7, z: 16002.5 }, n = roomNumbers(light, eye, new Float32Array(ROOM_NUMBERS), eye), whole = roomNumbers(light, eye);
  const lamp = 16, window = 16 + ROOM_LAMPS * 8;
  expect([n[4], n[5], n[10], n[11]].map((v) => +v.toFixed(3))).toEqual([-3.25, 2.5, -1.7, 1]);
  expect([n[lamp], n[lamp + 1], n[lamp + 2]].map((v) => +v.toFixed(3))).toEqual([-7.25, 0.7, 0.5]);
  expect([n[window], n[window + 1], n[window + 2]].map((v) => +v.toFixed(3))).toEqual([-10.25, -0.2, 2.5]);
  // (and nothing else about it is changed)
  for (const k of [0, 1, 2, 3, 6, 7, 8, 9, 12, 13, 14, 15, lamp + 3, lamp + 4, window + 3, window + 4, window + 7]) expect(n[k]).toBe(whole[k]);
});

test("what you see through a pane of glass isn't drowned by the light on it", () => {
  const glass = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.18 }), wall = new THREE.MeshStandardMaterial(), faded = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.9 });
  const most = (m: THREE.Material) => {
    litByRoom(new THREE.Mesh(new THREE.BufferGeometry(), m));
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} as Record<string, { value: number }> };
    m.onBeforeCompile(shader as never, undefined as never);
    expect(shader.fragmentShader).toContain("vec3(uRoomMost)");
    return shader.uniforms.uRoomMost.value;
  };
  // (laid over the view in raw light, before the film's tones: a share of its brightest has to stay small beside a wall's)
  const over = beforeTones(new THREE.Vector3(0.74, 0.83, 1).clampScalar(0, most(glass)), 1).multiplyScalar(glass.opacity);
  expect(Math.max(...over.toArray())).toBeLessThan(0.12);
  expect(Math.max(...over.toArray()) / Math.min(...over.toArray())).toBeLessThan(1.4); // (and clear, not blue)
  expect(most(wall)).toBe(1);
  expect(most(faded)).toBe(1);
});

test("the light goes in once, after whatever's in a material's shader already, and what it needs is there once", () => {
  const cloth = closeDetail(new THREE.MeshStandardMaterial(), "twill"), bare = new THREE.MeshStandardMaterial(), panel = new THREE.MeshBasicMaterial();
  const room = new THREE.Group().add(...[cloth, bare, panel].map((m) => new THREE.Mesh(new THREE.BufferGeometry(), m)));
  litByRoom(room);
  litByRoom(room);
  const made = (m: THREE.Material, from: { fragmentShader: string; vertexShader: string }) => {
    const shader = { uniforms: {} as Record<string, unknown>, ...from };
    m.onBeforeCompile(shader as never, undefined as never);
    return shader;
  };
  for (const m of [cloth, bare]) {
    const { fragmentShader: f, uniforms } = made(m, THREE.ShaderLib.standard);
    expect(f.split("float stoneGrain(")).toHaveLength(2);
    expect(f.split("roomLit(roomBase")).toHaveLength(2);
    expect(f.indexOf("float stoneGrain(")).toBeLessThan(f.indexOf("bool inRoom("));
    expect(uniforms).toHaveProperty("uRoom");
  }
  expect(made(cloth, THREE.ShaderLib.standard).fragmentShader).toContain("surfaceLight");
  expect(made(panel, THREE.ShaderLib.basic).fragmentShader).toContain("beforeTones(outgoingLight");
  // (a shader's shared by its name: these three aren't the same one)
  expect(new Set([cloth, bare, panel].map((m) => m.customProgramCacheKey())).size).toBe(3);
});
