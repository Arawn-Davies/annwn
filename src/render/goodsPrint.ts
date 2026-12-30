import * as THREE from "three";
import { GOODS_GLSL } from "../world/goods";

let picture: { value: THREE.Texture | null } | undefined;
/** The picture they're all printed from: fetched the first time the web draws any (the native ports have their own). */
function prints() {
  if (picture) return picture;
  picture = { value: null };
  const t = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}goods.jpg`);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.flipY = false;
  picture.value = t;
  return picture;
}

/** What a shop's goods are drawn with: a point's colour says which print, and where in it (world/goods.ts). */
export function goodsMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48 });
  m.userData.detailKind = 29;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uGoods = prints();
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform sampler2D uGoods;\n${GOODS_GLSL}`)
      .replace("#include <color_fragment>", "diffuseColor.rgb *= goodsColour(uGoods, vColor.rgb);");
  };
  return m;
}
