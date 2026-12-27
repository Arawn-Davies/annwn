import * as THREE from "three";
import { type Front, SIGN_HEIGHT, type Sign, signsNear } from "./shopFronts";
import { signBoard } from "./signBoard";

const RANGE = 150; // metres: past this a name can't be read
const MOST = 40;
const REPICK = 15; // metres you go before they're picked again
const css = (hex: number) => `#${hex.toString(16).padStart(6, "0")}`;

function paint(s: Sign): THREE.Group {
  const c = document.createElement("canvas");
  const W = (c.width = Math.round(s.width * 256));
  c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = css(s.board);
  g.fillRect(0, 0, W, 128);
  g.fillStyle = css(s.stripe);
  g.fillRect(0, 108, W, 20);
  g.fillStyle = css(s.ink);
  let px = 64;
  g.font = `bold ${px}px Helvetica, Arial, sans-serif`;
  while (g.measureText(s.name).width > W - 44 && px > 16) g.font = `bold ${(px -= 4)}px Helvetica, Arial, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(s.name, W / 2, 56, W - 24);
  const sign = signBoard(new THREE.CanvasTexture(c), s.width, SIGN_HEIGHT, { facing: s.facing, bottom: 0, posts: false });
  sign.position.set(s.x, s.y, s.z);
  sign.name = `sign:${s.name}`;
  return sign;
}

/** The web game's shop signs: those near you, painted one a frame as you come to them and let go behind you. */
export function createShopSigns(add: (o: THREE.Object3D) => void, remove: (o: THREE.Object3D) => void, ground: (x: number, z: number) => number) {
  let fronts: Front[] = [], wanted: Sign[] = [];
  let at = { x: Infinity, z: Infinity }, age = 0;
  const up = new Map<number, THREE.Group>();
  let shown = true;
  const drop = (id: number) => {
    const sign = up.get(id)!;
    up.delete(id);
    remove(sign);
    // (its board, edge and painted name are its own)
    sign.traverse((o) => {
      const m = o as THREE.Mesh, mat = m.material as THREE.MeshBasicMaterial | undefined;
      m.geometry?.dispose();
      mat?.map?.dispose();
      mat?.dispose?.();
    });
  };
  return {
    fronts: () => fronts,
    set(list: Front[]) {
      fronts = list;
      at = { x: Infinity, z: Infinity };
    },
    /** Not seen from inside a building. */
    show(on: boolean) {
      shown = on;
      for (const sign of up.values()) sign.visible = on;
    },
    update(x: number, z: number, dt: number) {
      age += dt;
      // (and every two seconds where you stand: one may have come down)
      if (Math.hypot(x - at.x, z - at.z) > REPICK || age > 2) {
        at = { x, z };
        age = 0;
        wanted = signsNear(fronts, x, z, RANGE, MOST, ground);
        const keep = new Set(wanted.map((s) => s.id));
        for (const id of [...up.keys()]) if (!keep.has(id)) drop(id);
      }
      const next = wanted.find((s) => !up.has(s.id));
      if (!next) return;
      const sign = paint(next);
      sign.visible = shown;
      up.set(next.id, sign);
      add(sign);
    },
  };
}
