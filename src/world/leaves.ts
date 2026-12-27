/** The leaves' picture (foliage.ts) and what's cut out of it: the web game's trees, bushes and hedges. */
import * as THREE from "three";
import { FOLIAGE_GLSL, LEAF_ATLAS, leafAtlas } from "./foliage";
import { CLOSE_DETAIL_GLSL } from "../render/closeDetail";

/** The time the wind blows by, seconds (main.ts keeps it). */
export const windTime = { value: 0 };

let picture: THREE.DataTexture | undefined;
export function leafPicture(): THREE.DataTexture {
  if (picture) return picture;
  picture = new THREE.DataTexture(leafAtlas() as Uint8Array<ArrayBuffer>, LEAF_ATLAS, LEAF_ATLAS, THREE.RGBAFormat);
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.minFilter = THREE.LinearMipmapLinearFilter;
  picture.magFilter = THREE.LinearFilter;
  picture.generateMipmaps = true;
  picture.anisotropy = 4;
  picture.needsUpdate = true;
  return picture;
}

/**
 * Leaves: a plant's (its corners' codes as foliage.ts has them: a leafy card, the leaves behind them, bark), or a
 * hedge's sprays (`cards`: all of it cut out of the picture, by uv). Lit through as well as on.
 */
export function leafMaterial(cards = false): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: cards, side: THREE.DoubleSide, roughness: 1 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.leafPicture = { value: leafPicture() };
    shader.uniforms.windTime = windTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        uniform float windTime;
        ${cards ? "" : "attribute vec4 leaf;"}
        varying vec3 vLeaf;
        varying vec3 vLeafPos;
        varying vec3 vLeafNormal;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vLeafPos = position;
        vLeafNormal = normal;
        ${cards
          ? "vLeaf = vec3(uv, 1.0);"
          : `vLeaf = leaf.w > -1.5 ? vec3(leaf.xy, 1.0) : vec3(leaf.w < -2.2 && leaf.w > -2.7 ? 1.0 : 0.0, 0.0, leaf.w > -2.7 ? 2.0 : 3.0);
        #ifdef USE_INSTANCING
          vec3 leafScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
          vLeafPos = position * leafScale;
          vLeafNormal = normalize(normal / leafScale);
          if (vLeaf.z < 2.5) {
            float gust = dot(instanceMatrix[3].xz, vec2(0.57, 0.27)) + windTime * 1.7;
            transformed.x += position.y * 0.012 * (sin(gust) + 0.35 * sin(3.4 * gust + position.z * 21.0));
          }
        #endif`}`);
    if (!cards)
      shader.vertexShader = shader.vertexShader.replace("#include <color_vertex>", `#include <color_vertex>
        #ifdef USE_INSTANCING_COLOR
          // (a card's light is in its corners; its wood keeps its own colour)
          vColor.rgb = vLeaf.z > 2.5 ? leaf.rgb : vLeaf.z < 1.5 ? vColor.rgb * leaf.z : vColor.rgb * leaf.rgb;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform sampler2D leafPicture;
        varying vec3 vLeaf;
        varying vec3 vLeafPos;
        varying vec3 vLeafNormal;
        ${CLOSE_DETAIL_GLSL}${FOLIAGE_GLSL}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        float leafOff = length(vViewPosition);
        if (vLeaf.z < 1.5) {
          vec4 leafTexel = texture2D(leafPicture, vLeaf.xy);
          if (leafTexel.a < mix(0.5, 0.2, smoothstep(6.0, 70.0, leafOff))) discard;
          diffuseColor.rgb *= leafTexel.rgb * 2.9;
        } else if (vLeaf.z < 2.5) {
          diffuseColor.rgb *= 1.25 * leafMass(leafPicture, vLeaf.x, vLeafPos, normalize(vLeafNormal), leafOff);
        } else {
          diffuseColor.rgb *= 0.8 + 0.7 * stoneGrain(vec2((vLeafPos.x + vLeafPos.z) * 34.0, vLeafPos.y * 5.0));
        }`)
      // (lit by its side of the plant, whichever way the card itself faces)
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nif (!gl_FrontFacing) normal = -normal;")
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        if (vLeaf.z < 2.5) {
          // some of the sun comes through the leaves, and round the side of the plant
          vec3 leafSun = directionalLights[0].direction;
          float leafFacing = dot(normal, leafSun);
          float leafWrap = max(0.0, (leafFacing + 0.45) / 1.45) - max(0.0, leafFacing);
          float leafThrough = pow(max(0.0, dot(-normalize(vViewPosition), leafSun)), 4.0) * (0.55 + 0.45 * max(0.0, -leafFacing));
          reflectedLight.directDiffuse += BRDF_Lambert(diffuseColor.rgb) * directionalLights[0].color * 0.6 * (leafWrap + leafThrough * vec3(1.25, 1.2, 0.42) * 0.75);
          reflectedLight.indirectDiffuse *= 1.3;
        }
        #endif`);
  };
  m.customProgramCacheKey = () => `leaves${cards ? "|cards" : ""}`;
  return m;
}

let sprays: THREE.MeshStandardMaterial | undefined;
/** A hedge's leaves, standing out of it (dress.ts dressHedges). */
export const hedgeSprays = (): THREE.MeshStandardMaterial => (sprays ??= leafMaterial(true));
