import * as THREE from "three";
import { WASTE, WASTE_GLSL, type WasteKind, devastation, wasteData, wasteKind } from "./devastation";
import { WASTE_WINDOW_SIZE, WASTE_WINDOW_STEP } from "../shared/look";
import { type GroundWindow, WATER, groundWindow, windowStale } from "./waterLook";

/** How the web game draws what's been laid waste: devastation.ts's shader, let into the world's own materials. */
const nothing = () => {
  const t = new THREE.DataTexture(new Float32Array([-10000]), 1, 1, THREE.RedFormat, THREE.FloatType);
  t.needsUpdate = true;
  return t;
};
const uniforms = {
  uWaste: { value: new Float32Array(32) },
  uWasteCount: { value: 0 },
  uWasteGround: { value: nothing() as THREE.Texture },
  uWasteGroundK: { value: new THREE.Vector4(0, 0, 1, 1) },
  uFarGround: WATER.uGround,
  uFarGroundK: WATER.uGroundK,
};

const taught = new WeakSet<THREE.Material>();
/** Let what's drawn in `material` be laid waste, once. */
export function addWaste<M extends THREE.Material>(material: M, kind: WasteKind): M {
  if (kind === WASTE.none || taught.has(material)) return material;
  taught.add(material);
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before?.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${WASTE_GLSL}\nvarying vec3 vWaste;`)
      .replace("#include <project_vertex>", `#include <project_vertex>
vWaste = vec3(0.0);
if (uWasteCount > 0) {
  mat4 wasteStands = modelMatrix;
#ifdef USE_INSTANCING
  wasteStands = modelMatrix * instanceMatrix;
#endif
  vec3 wasteWas = (wasteStands * vec4(transformed, 1.0)).xyz, wasteFoot = wasteStands[3].xyz;
  vWaste = vec3(wasteWas.xz, wasteBurnt(${kind === WASTE.tree ? "wasteFoot.xz" : "wasteWas.xz"}));
  mvPosition = viewMatrix * vec4(wastePlace(wasteWas, wasteFoot, ${kind}), 1.0);
  gl_Position = projectionMatrix * mvPosition;
}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${WASTE_GLSL}\nvarying vec3 vWaste;`)
      .replace("#include <color_fragment>", `#include <color_fragment>\nif (vWaste.z > 0.0) diffuseColor.rgb = wasteColour(diffuseColor.rgb, vWaste.xy, ${kind}, vWaste.z);`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= 1.0 - vWaste.z;");
  };
  const key = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${key()}|waste${kind}`;
  return material;
}

const shadows = new Map<WasteKind, THREE.MeshDepthMaterial>();
const shadowOf = (kind: WasteKind) => {
  let m = shadows.get(kind);
  if (!m) shadows.set(kind, (m = addWaste(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), kind)));
  return m;
};
/** A mesh of the world's, and the shadow it casts (unless it's a shadow of its own, which is taught instead). */
export function wasteMesh(o: THREE.Mesh, name: string): void {
  const kind = wasteKind(name);
  if (kind === WASTE.none) return;
  for (const m of Array.isArray(o.material) ? o.material : [o.material]) addWaste(m, kind);
  if (o.customDepthMaterial) addWaste(o.customDepthMaterial, kind);
  else if (o.castShadow) o.customDepthMaterial = shadowOf(kind);
}

let near: GroundWindow | undefined;
/** Each frame: the fronts as far as they've got, and the ground round the camera, for the rubble to lie on. */
export function drawWaste(cx: number, cz: number, ground: (x: number, z: number) => number): void {
  const data = wasteData();
  uniforms.uWasteCount.value = devastation().length;
  if (!data) return;
  uniforms.uWaste.value.set(data);
  if (!windowStale(near, cx, cz)) return;
  near = groundWindow(cx, cz, ground, WASTE_WINDOW_SIZE, WASTE_WINDOW_STEP);
  const t = new THREE.DataTexture(near.data, near.size, near.size, THREE.RedFormat, THREE.FloatType);
  t.needsUpdate = true;
  uniforms.uWasteGround.value.dispose();
  uniforms.uWasteGround.value = t;
  uniforms.uWasteGroundK.value.set(near.x0, near.z0, 1 / near.step, near.size);
}
