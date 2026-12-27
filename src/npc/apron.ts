import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Appearance } from "./appearance";
import { HIP, bodyForm } from "./body";

const TOP = 0.4, WAIST = 0.1, FOOT = -0.44; // metres over the hips: the bib's top, where the skirt of it starts, its hem

/** `cloth` (what someone's wearing, avatar.ts), with an apron over it: a bib and its skirt, hanging down their front, moving with their body. */
export function withApron(cloth: T.BufferGeometry | undefined, who: Appearance, colour: number): T.BufferGeometry {
  const form = bodyForm(who.sex, who.build), position: number[] = [], index: number[] = [];
  /** A piece of it `rows` by `across`, between `left` and `right` of the middle at each height. */
  const panel = (y0: number, y1: number, rows: number, across: number, left: (y: number) => number, right: (y: number) => number, proud: number) => {
    const from = position.length / 3;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= across; i++) {
      const y = y1 + ((y0 - y1) * j) / rows, x = left(y) + ((right(y) - left(y)) * i) / across;
      const fold = y < WAIST ? 0.005 * Math.sin(x * 58) * T.MathUtils.smoothstep(WAIST - y, 0, 0.3) : 0;
      position.push(x, y + HIP, Math.min(-0.03, form.hang(Math.abs(x), y)) - proud - fold);
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < across; i++) {
      const a = from + j * (across + 1) + i, b = a + 1, c = a + across + 1, d = c + 1;
      index.push(a, b, d, a, d, c); // (facing out ahead: the figure looks along -z)
    }
  };
  const half = (y: number) => 0.112 + 0.075 * (1 - T.MathUtils.smoothstep(y, WAIST - 0.03, WAIST + 0.12));
  panel(FOOT, TOP, 34, 14, (y) => -half(y), half, 0.02);
  for (const s of [-1, 1]) {
    // its strap, from the corner of the bib up beside the neck
    const at = (y: number) => s * T.MathUtils.mapLinear(y, TOP, 0.545, 0.1, 0.078);
    panel(TOP - 0.01, 0.545, 6, 1, (y) => at(y) - 0.009, (y) => at(y) + 0.009, 0.019);
  }
  const g = new T.BufferGeometry(), n = position.length / 3, c = new T.Color(colour), rgb = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) c.toArray(rgb, 3 * i);
  g.setAttribute("position", new T.BufferAttribute(new Float32Array(position), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  g.setAttribute("color", new T.BufferAttribute(rgb, 3));
  const share = new Float32Array(4 * n);
  for (let i = 0; i < n; i++) share[4 * i] = 1;
  g.setAttribute("skinIndex", new T.BufferAttribute(new Uint16Array(4 * n), 4)); // (the body's own bone)
  g.setAttribute("skinWeight", new T.BufferAttribute(share, 4));
  return cloth ? mergeGeometries([cloth, g])! : g;
}
