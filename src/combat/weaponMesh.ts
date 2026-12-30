import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { outline, type Grip } from "../npc/hands";
import { WEAPONS } from "./weapons";

/**
 * A model of each weapon to hold in the hand. Built in the hand's frame: the
 * grip at the origin, a gun's barrel along -Z (forward when the arm is raised
 * to aim), a melee weapon's length along -Y (down the arm, swung over).
 * Sizes in metres at full scale; figures are drawn at their own scale.
 *
 * Each is cut out as it's drawn from the side (`plate`), turned (`tube`, `lathe`) or bent from a rod (`bent`), with its
 * colours on its points; then it's all one or two pieces: what shines, and what doesn't.
 */
type G = THREE.BufferGeometry;
type P = readonly (readonly [number, number])[];

const STEEL = 0x565b61, BLUED = 0x3a4048, BRIGHT = 0xb9bdc2, CHROME = 0xd6d9dc, POLYMER = 0x333538, RUBBER = 0x202123, BRASS = 0xb08a3c;
const WALNUT = 0x5f3a20, BEECH = 0x9a6a3c, ASH = 0xc9a876, OLIVE = 0x4d5138, GREEN = 0x5b6141, HOLE = 0x08090a, GLASS = 0x26384a;

class Bench {
  metal: G[] = [];
  matte: G[] = [];
  /** Metres ahead of the grip that the other hand holds it, if it takes two. */
  fore?: number;
  /** The other hand's on a post under it there, not under the barrel. */
  post = false;
  /** Where the first hand goes, if it isn't round the middle: how far forward and up, and how far it leans forward (radians). */
  held?: [f: number, y: number, lean: number];
  /** Where a finger pulls it. */
  pull?: [number, number, number];
  /** The trigger and its guard: not what a hand closes on. */
  aside = new Set<G>();

  private put(g: G, colour: number, shines: boolean) {
    const own = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(own.attributes)) if (name !== "position" && name !== "normal") own.deleteAttribute(name);
    const c = new THREE.Color(colour), n = own.getAttribute("position").count, all = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) all.set([c.r, c.g, c.b], i * 3);
    own.setAttribute("color", new THREE.BufferAttribute(all, 3));
    (shines ? this.metal : this.matte).push(own);
    return this;
  }
  /** Cut from sheet: its outline from the side, [forward, up], `thick` across, its edges eased; `x`: off the middle. */
  plate(outline: P, thick: number, colour: number, shines = false, { x = 0, ease = Math.min(0.0025, thick * 0.2), holes = [] as P[] } = {}) {
    const path = (points: P) => points.map(([f, y]) => new THREE.Vector2(f, y));
    const shape = new THREE.Shape(path(outline));
    for (const h of holes) shape.holes.push(new THREE.Path(path(h)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: thick - 2 * ease, bevelEnabled: ease > 0, bevelSize: ease, bevelThickness: ease, bevelOffset: -ease, bevelSegments: 1, steps: 1 });
    return this.put(g.translate(0, 0, ease - thick / 2).rotateY(Math.PI / 2).translate(x, 0, 0), colour, shines);
  }
  /** A box: how wide, tall and long, and its middle at [across, up, forward]. */
  box(w: number, h: number, l: number, [x, y, f]: readonly [number, number, number], colour: number, shines = false, lean = 0) {
    return this.put(new THREE.BoxGeometry(w, h, l).rotateX(lean).translate(x, y, -f), colour, shines);
  }
  /** A round bar or barrel from `f0` forward to `f1`; `bore`: hollow at the front. */
  tube(f0: number, f1: number, y: number, r: number, colour: number, { r2 = r, x = 0, sides = 14, bore = 0, shines = true } = {}) {
    const g = new THREE.CylinderGeometry(r2, r, f1 - f0, sides).rotateX(-Math.PI / 2).translate(x, y, -(f0 + f1) / 2);
    this.put(g, colour, shines);
    if (bore) this.put(new THREE.CircleGeometry(bore, 12).rotateY(Math.PI).translate(x, y, -f1 - 0.0004), HOLE, false);
    return this;
  }
  /** Turned on a lathe, [radius, how far down] from the hand. */
  lathe(points: P, colour: number, shines = false, sides = 14, at: readonly [number, number] = [0, 0]) {
    const g = new THREE.LatheGeometry(points.map(([r, d]) => new THREE.Vector2(r, -d)).reverse(), sides);
    return this.put(g.translate(at[0], 0, at[1]), colour, shines);
  }
  /** Turned on a lathe lying forward: [radius, how far forward]. */
  spun(points: P, y: number, colour: number, shines = false, sides = 16, x = 0) {
    return this.put(new THREE.LatheGeometry(points.map(([r, f]) => new THREE.Vector2(r, f)), sides).rotateX(-Math.PI / 2).translate(x, y, 0), colour, shines);
  }
  /** Bent from a rod, through [across, up, forward]. */
  bent(through: readonly (readonly [number, number, number])[], r: number, colour: number, shines = false, steps = 24, sides = 8) {
    const curve = new THREE.CatmullRomCurve3(through.map(([x, y, f]) => new THREE.Vector3(x, y, -f)));
    return this.put(new THREE.TubeGeometry(curve, steps, r, sides), colour, shines);
  }
  ball(at: readonly [number, number, number], size: readonly [number, number, number], colour: number, shines = false, sides = 10) {
    return this.put(new THREE.SphereGeometry(1, sides, Math.ceil(sides * 0.7)).scale(size[0], size[1], size[2]).translate(at[0], at[1], -at[2]), colour, shines);
  }
  add(g: G, colour: number, shines = false) {
    return this.put(g, colour, shines);
  }

  // --- what guns have in common
  /** The trigger in its guard, `f` ahead of the grip. */
  trigger(f: number, y: number, wide = 0.024, colour = BLUED) {
    this.pull = [0.002, y - 0.002, -(f + 0.006)];
    this.put(new THREE.TorusGeometry(1, 0.13, 5, 14).rotateY(Math.PI / 2).scale(0.02, 0.02, wide).translate(0, y, -f), colour, true);
    this.aside.add(this.metal[this.metal.length - 1]);
    return this.plate([[f - 0.004, y + 0.02], [f + 0.004, y + 0.02], [f + 0.003, y - 0.004], [f + 0.009, y - 0.013], [f + 0.004, y - 0.014], [f - 0.002, y - 0.002]], 0.006, BRIGHT, true, { ease: 0 });
  }
  /** A pistol grip: raked back from under `y`. */
  grip(colour: number, { top = 0.035, foot = -0.09, wide = 0.03, long = 0.046, rake = 0.03, f = -0.02 } = {}) {
    this.plate([[f + long / 2, top], [f + long / 2 - rake * 0.4, (top + foot) / 2], [f + long / 2 - rake, foot], [f - long / 2 - rake, foot + 0.006], [f - long / 2 - rake * 0.55, (top + foot) / 2 + 0.01], [f - long / 2, top]], wide, colour, false, { ease: 0.006 });
    this.held = [f - rake * 0.45, -0.018, Math.atan2(rake, top - foot)];
    // (chequering, where the palm goes)
    for (let k = 0; k < 5; k++) this.box(wide + 0.0016, 0.004, long * 0.62, [0, top - 0.03 - k * 0.0145, f - rake * (0.2 + k * 0.13)], RUBBER);
    return this;
  }
  /** A telescopic sight on its rings. */
  scope(f0: number, f1: number, y: number, r: number, colour = BLUED, turrets = true) {
    const mid = (f0 + f1) / 2, l = f1 - f0;
    this.spun([[0, f0], [r * 1.25, f0], [r * 1.3, f0 + l * 0.2], [r * 0.8, f0 + l * 0.27], [r * 0.8, f0 + l * 0.68], [r * 1.5, f0 + l * 0.8], [r * 1.5, f1], [0, f1]], y, colour, true);
    this.put(new THREE.CircleGeometry(r * 1.32, 14).rotateY(Math.PI).translate(0, y, -f1 - 0.0005), GLASS, true);
    this.put(new THREE.CircleGeometry(r * 1.05, 14).translate(0, y, -f0 + 0.0005), GLASS, true);
    for (const f of [f0 + l * 0.36, f0 + l * 0.6]) this.tube(f - 0.007, f + 0.007, y, r * 0.98, STEEL).box(0.012, r * 1.5, 0.014, [0, y - r * 1.2, f], STEEL, true);
    if (turrets) this.put(new THREE.CylinderGeometry(r * 0.55, r * 0.6, r * 1.5, 10).translate(0, y + r * 1.2, -mid), colour, true).put(new THREE.CylinderGeometry(r * 0.55, r * 0.6, r * 1.5, 10).rotateZ(Math.PI / 2).translate(r * 1.2, y, -mid), colour, true);
    return this;
  }
  /** A box magazine, curved forward by `bend`. */
  magazine(f: number, top: number, foot: number, long: number, wide: number, colour: number, bend = 0, shines = true) {
    const mid = (top + foot) / 2;
    this.plate([[f + long / 2, top], [f + long / 2 + bend * 0.35, mid], [f + long / 2 + bend, foot], [f - long / 2 + bend, foot - bend * 0.25], [f - long / 2 + bend * 0.35, mid - bend * 0.1], [f - long / 2, top]], wide, colour, shines);
    for (const k of [0.3, 0.55]) this.box(wide + 0.0015, 0.003, long * 0.7, [0, top + (foot - top) * k, f + bend * k * 0.9], HOLE);
    return this;
  }
  /** Slots along a rail or a fore-end, both sides. */
  slots(f0: number, f1: number, n: number, y: number, wide: number, h = 0.006, l = 0.012) {
    for (let k = 0; k < n; k++) this.box(wide + 0.0012, h, l, [0, y, f0 + ((f1 - f0) * (k + 0.5)) / n], HOLE);
    return this;
  }
  /** A rail on top, notched. */
  rail(f0: number, f1: number, y: number, colour = BLUED) {
    this.box(0.02, 0.006, f1 - f0, [0, y, (f0 + f1) / 2], colour, true);
    for (let f = f0 + 0.006; f < f1 - 0.004; f += 0.014) this.box(0.0208, 0.004, 0.007, [0, y + 0.004, f], colour, true);
    return this;
  }
  /** Two legs, folded forward under the barrel, or `down`. */
  bipod(f: number, y: number, long: number, colour = BLUED) {
    for (const s of [-1, 1]) this.bent([[s * 0.008, y, f], [s * 0.016, y - 0.012, f + long * 0.5], [s * 0.02, y - 0.016, f + long]], 0.0045, colour, true, 6, 6).ball([s * 0.02, y - 0.016, f + long], [0.007, 0.007, 0.009], RUBBER);
    return this;
  }
}

/** How each is made. */
const MAKE: Record<string, (b: Bench) => unknown> = {
  // --- swung
  cricket_bat: (b) => {
    b.lathe([[0, -0.05], [0.016, -0.05], [0.017, 0.05], [0.016, 0.22], [0.013, 0.26], [0, 0.26]], 0x2a3f7a);
    for (let k = 0; k < 9; k++) b.lathe([[0.0178, -0.04 + k * 0.027], [0.0188, -0.034 + k * 0.027], [0.0178, -0.028 + k * 0.027]], 0x1d2c58, false, 10);
    // (the face to the front, flat; the spine behind)
    const face = new THREE.Shape([[-0.016, -0.2], [-0.03, -0.235], [-0.053, -0.262], [-0.054, -0.76], [-0.045, -0.785], [-0.02, -0.797], [0.02, -0.797], [0.045, -0.785], [0.054, -0.76], [0.053, -0.262], [0.03, -0.235], [0.016, -0.2]].map(([x, y]) => new THREE.Vector2(x, y)));
    b.add(new THREE.ExtrudeGeometry(face, { depth: 0.012, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelOffset: -0.004, bevelSegments: 1 }).translate(0, 0, -0.016), 0xdcc48e);
    b.add(new THREE.CylinderGeometry(0.022, 0.044, 0.5, 3, 1).scale(1, 1, 0.5).translate(0, -0.53, 0.006), 0xd2b87e);
    b.box(0.05, 0.11, 0.001, [0, -0.36, 0.0205], 0xb3202c).box(0.034, 0.05, 0.001, [0, -0.36, 0.0212], 0xf2efe6);
  },
  crowbar: (b) => {
    b.bent([[0, 0.09, 0], [0, -0.1, 0], [0, -0.45, 0], [0, -0.6, 0.004], [0, -0.67, 0.03], [0, -0.675, 0.075], [0, -0.63, 0.1]], 0.0115, 0xa3231f, true, 40, 6);
    b.plate([[0.088, -0.645], [0.112, -0.64], [0.121, -0.575], [0.115, -0.573]], 0.027, 0xa3231f, true, { ease: 0.001 }).box(0.028, 0.07, 0.007, [0, 0.115, -0.005], STEEL, true, -0.12);
  },
  golf_club: (b) => {
    b.lathe([[0, -0.08], [0.0135, -0.08], [0.012, 0.0], [0.0105, 0.18], [0, 0.18]], RUBBER);
    b.lathe([[0.0085, 0.18], [0.0062, 0.6], [0.005, 0.9], [0, 0.9]], CHROME, true, 10);
    for (const d of [0.4, 0.55, 0.7, 0.8]) b.lathe([[0.0078, d], [0.0084, d + 0.003], [0.0078, d + 0.006]], BRIGHT, true, 10);
    b.plate([[-0.012, -0.89], [0.012, -0.875], [0.075, -0.868], [0.092, -0.885], [0.088, -0.925], [0.06, -0.94], [-0.008, -0.93]], 0.012, CHROME, true);
    for (let k = 0; k < 5; k++) b.box(0.0128, 0.0016, 0.052, [0, -0.888 - k * 0.009, 0.045], STEEL, true);
  },
  hammer: (b) => {
    b.lathe([[0, -0.08], [0.016, -0.08], [0.018, -0.02], [0.014, 0.06], [0.0115, 0.16], [0.012, 0.24], [0, 0.24]], BEECH);
    b.lathe([[0.0185, -0.076], [0.0195, -0.03], [0.0165, 0.05], [0.015, 0.05]], 0xc8372b);
    b.box(0.026, 0.034, 0.04, [0, -0.245, 0.004], STEEL, true);
    b.spun([[0, 0.02], [0.011, 0.02], [0.011, 0.04], [0.0155, 0.046], [0.0155, 0.066], [0, 0.068]], -0.245, BRIGHT, true);
    for (const x of [-0.007, 0.007]) b.plate([[-0.014, -0.232], [-0.05, -0.232], [-0.085, -0.262], [-0.088, -0.268], [-0.05, -0.248], [-0.014, -0.26]], 0.009, STEEL, true, { x });
  },
  machete: (b) => {
    b.plate([[-0.02, 0.075], [0.014, 0.08], [0.016, 0.02], [0.012, -0.045], [-0.018, -0.045], [-0.014, 0.01]], 0.024, POLYMER, false, { ease: 0.005 });
    for (const y of [0.05, 0.005, -0.03]) b.add(new THREE.CylinderGeometry(0.004, 0.004, 0.0255, 8).rotateZ(Math.PI / 2).translate(0, y, 0), BRASS, true);
    b.plate([[-0.014, -0.045], [0.012, -0.045], [0.022, -0.2], [0.042, -0.38], [0.044, -0.47], [0.02, -0.52], [-0.012, -0.5], [-0.017, -0.3]], 0.0045, 0x7d8288, true, { ease: 0.0012 });
    b.plate([[0.012, -0.06], [0.0135, -0.06], [0.0235, -0.2], [0.0435, -0.38], [0.0455, -0.47], [0.021, -0.522], [0.016, -0.517], [0.038, -0.468], [0.036, -0.38], [0.016, -0.2]], 0.0025, CHROME, true, { ease: 0 });
  },
  leek: (b) => {
    b.lathe([[0, -0.07], [0.02, -0.065], [0.026, -0.05], [0.023, -0.02], [0.022, 0.14], [0.024, 0.26], [0, 0.26]], 0xeef3e4, false, 16);
    for (let k = 0; k < 9; k++) b.bent([[Math.cos(k * 0.7) * 0.012, 0.062, Math.sin(k * 0.7) * 0.012], [Math.cos(k * 0.7) * 0.022, 0.085, Math.sin(k * 0.7) * 0.022], [Math.cos(k * 0.7) * 0.02, 0.105, Math.sin(k * 0.7) * 0.026]], 0.0012, 0xe0d9bd, false, 4, 4);
    b.lathe([[0.0235, 0.2], [0.027, 0.27], [0.03, 0.36], [0.02, 0.38], [0, 0.38]], 0xa9c97f, false, 16);
    // the leaves, folded in and fanning out, frost on them
    for (const [turn, tip, colour] of [[0, 0.72, 0x3f7a3a], [2.1, 0.67, 0x4d8a45], [4.2, 0.7, 0x35692f], [1.05, 0.61, 0x5a9750], [3.15, 0.63, 0x47803e], [5.2, 0.58, 0x5a9750]] as const) {
      const leaf = new THREE.PlaneGeometry(0.056, tip - 0.3, 2, 6).translate(0, -(tip + 0.3) / 2, 0), at = leaf.getAttribute("position");
      for (let i = 0; i < at.count; i++) {
        const d = (-at.getY(i) - 0.3) / (tip - 0.3), x = at.getX(i);
        at.setXYZ(i, x * (1 - d * d * 0.85), at.getY(i), 0.014 + 0.075 * d * d - Math.abs(x) * 0.5);
      }
      leaf.computeVertexNormals();
      const back = leaf.clone();
      back.index!.array.reverse();
      back.computeVertexNormals();
      b.add(leaf.rotateY(turn), colour).add(back.rotateY(turn), 0x9fc3a4);
    }
  },
  love_spoon: (b) => {
    // carved from one piece: a wheel at the top, two hearts, a twisted stem, the bowl
    const heart = (y: number, s: number): [number, number][] => ([[0, -0.9], [0.55, -0.35], [0.95, 0.2], [0.8, 0.75], [0.4, 0.85], [0, 0.5], [-0.4, 0.85], [-0.8, 0.75], [-0.95, 0.2], [-0.55, -0.35]] as [number, number][]).map(([f, u]) => [f * s, y + u * s]);
    b.plate([[-0.04, 0.1], [0.04, 0.1], [0.055, 0.02], [0.05, -0.12], [0.075, -0.19], [0.075, -0.3], [0.03, -0.37], [-0.03, -0.37], [-0.075, -0.3], [-0.075, -0.19], [-0.05, -0.12], [-0.055, 0.02]], 0.02, 0xb7864f, false, { ease: 0.004, holes: [heart(-0.055, 0.026), heart(-0.245, 0.042)] });
    for (let k = 0; k < 10; k++) b.add(new THREE.BoxGeometry(0.03, 0.016, 0.02).rotateY(k * 0.5).translate(0, -0.375 - k * 0.015, 0), k % 2 ? 0xa9763f : 0xb7864f);
    b.ball([0, -0.6, 0], [0.019, 0.092, 0.064], 0xb7864f, false, 18).ball([0.009, -0.602, 0], [0.0125, 0.076, 0.05], 0x80552c, false, 16);
    b.add(new THREE.TorusGeometry(0.02, 0.005, 6, 14).rotateY(Math.PI / 2).translate(0, 0.118, 0), 0xa9763f);
  },
  daffodil: (b) => {
    b.lathe([[0, -0.07], [0.028, -0.068], [0.032, 0], [0.03, 0.25], [0.026, 0.5], [0, 0.52]], 0x57a83f, false, 14).add(new THREE.CylinderGeometry(0.006, 0.006, 0.016, 8).translate(0, 0.075, 0), 0xf5f5f0);
    for (const s of [-1, 1]) b.bent([[0, 0, s * 0.02], [0, -0.2, s * 0.07], [0, -0.36, s * 0.11]], 0.016, 0x4c9637, false, 10, 8);
    for (let k = 0; k < 6; k++) b.add(new THREE.SphereGeometry(1, 10, 7).scale(0.045, 0.017, 0.085).translate(0, 0, 0.085).rotateX(0.18).rotateY((k * Math.PI) / 3).translate(0, -0.545, 0), k % 2 ? 0xffe14a : 0xffec7d);
    b.lathe([[0.03, 0.53], [0.036, 0.56], [0.044, 0.6], [0.062, 0.635], [0.066, 0.628], [0.046, 0.592], [0.036, 0.555], [0, 0.55]], 0xf59a1c, false, 18);
  },
  wet_fish: (b) => {
    // held by the tail, nose down
    b.lathe([[0, 0.0], [0.011, 0.0], [0.022, 0.08], [0.035, 0.17], [0.04, 0.25], [0.034, 0.33], [0.018, 0.4], [0, 0.42]], 0xc9d3d6, true, 16);
    const back = new THREE.LatheGeometry([[0.0112, 0], [0.0225, 0.08], [0.0356, 0.17], [0.0407, 0.25], [0.0346, 0.33], [0.0186, 0.4], [0, 0.421]].map(([r, d]) => new THREE.Vector2(r, -d)).reverse(), 9, 0.25 * Math.PI, Math.PI * 1.5);
    b.add(back, 0x2f5d6b, true);
    const outline = [[0, 0.0112], [0.08, 0.0225], [0.17, 0.0356], [0.25, 0.0407], [0.33, 0.0346], [0.4, 0.0186]];
    const thick = (d: number) => {
      const k = outline.findIndex(([to]) => to >= d), [d0, r0] = outline[k - 1], [d1, r1] = outline[k];
      return r0 + ((r1 - r0) * (d - d0)) / (d1 - d0);
    };
    for (let k = 0; k < 9; k++) b.add(new THREE.TorusGeometry(thick(0.07 + k * 0.033) - 0.0006, 0.0016, 4, 9, 1.9).rotateZ(Math.PI / 2 - 0.95).rotateX(-Math.PI / 2).translate(0, -0.07 - k * 0.033, 0), 0x12303b, true);
    b.plate([[0.004, 0.01], [0.055, 0.075], [0.03, 0.045], [0, 0.03], [-0.03, 0.045], [-0.055, 0.075], [-0.004, 0.01]], 0.005, 0x355e6c, true, { ease: 0 });
    b.plate([[0.03, -0.15], [0.058, -0.17], [0.036, -0.23]], 0.004, 0x2c515e, true, { ease: 0 }).plate([[-0.032, -0.2], [-0.052, -0.19], [-0.036, -0.26]], 0.004, 0x8ea3a8, true, { ease: 0 });
    for (const x of [-1, 1]) b.ball([x * 0.0215, -0.365, 0.004], [0.004, 0.0085, 0.0085], 0xe9dfa0).ball([x * 0.0238, -0.365, 0.004], [0.003, 0.005, 0.005], HOLE);
  },
  slate: (b) => {
    const slab = (s: number, colour: number, x: number, thick: number) => b.plate(([[-0.14, 0.05], [0.13, 0.06], [0.15, -0.08], [0.142, -0.3], [0.1, -0.385], [0.02, -0.36], [-0.09, -0.39], [-0.15, -0.31], [-0.145, -0.12]] as [number, number][]).map(([f, y]) => [f * s, -0.17 + (y + 0.17) * s]), thick, colour, false, { x, ease: 0.001 });
    slab(1, 0x3b4453, 0, 0.012);
    slab(0.95, 0x465063, 0.0095, 0.008);
    slab(0.9, 0x353d4a, -0.0095, 0.008);
    slab(0.72, 0x4c566a, 0.0145, 0.004);
    for (const f of [-0.08, 0.08]) b.add(new THREE.CylinderGeometry(0.006, 0.006, 0.034, 8).rotateZ(Math.PI / 2).translate(0, 0.02, -f), HOLE);
  },
  knife: (b) => {
    b.plate([[-0.012, 0.07], [0.012, 0.072], [0.014, 0.0], [0.011, -0.05], [-0.012, -0.05], [-0.01, 0.01]], 0.018, 0x1a1a1c, false, { ease: 0.004 });
    for (const y of [0.045, 0.01, -0.025]) b.add(new THREE.CylinderGeometry(0.0035, 0.0035, 0.0188, 8).rotateZ(Math.PI / 2).translate(0, y, 0), BRIGHT, true);
    b.box(0.017, 0.012, 0.026, [0, -0.055, 0], BRIGHT, true);
    b.plate([[-0.011, -0.06], [0.024, -0.062], [0.026, -0.1], [0.018, -0.2], [-0.004, -0.265], [-0.011, -0.272]], 0.003, CHROME, true, { ease: 0.0008 });
  },
  baton: (b) => {
    b.lathe([[0, -0.085], [0.0155, -0.085], [0.016, 0.06], [0.0135, 0.07], [0, 0.07]], RUBBER);
    for (let k = 0; k < 8; k++) b.lathe([[0.016, -0.075 + k * 0.016], [0.0172, -0.071 + k * 0.016], [0.016, -0.067 + k * 0.016]], POLYMER, false, 12);
    b.lathe([[0.0115, 0.07], [0.0115, 0.22], [0.009, 0.222], [0.009, 0.37], [0.0068, 0.372], [0.0068, 0.5], [0, 0.5]], STEEL, true, 12).ball([0, -0.505, 0], [0.0105, 0.011, 0.0105], BRIGHT, true);
  },
  axe: (b) => {
    b.plate([[-0.016, 0.1], [0.02, 0.105], [0.016, 0.03], [0.012, -0.2], [0.014, -0.5], [0.016, -0.64], [-0.016, -0.64], [-0.012, -0.5], [-0.014, -0.2], [-0.012, 0.02]], 0.022, ASH, false, { ease: 0.006 });
    b.plate([[-0.03, -0.55], [0.03, -0.55], [0.085, -0.52], [0.13, -0.5], [0.142, -0.58], [0.13, -0.665], [0.085, -0.635], [0.03, -0.615], [-0.03, -0.615], [-0.075, -0.6], [-0.095, -0.583], [-0.075, -0.565]], 0.03, 0xb1201c, true, { ease: 0.009 });
    b.plate([[0.118, -0.507], [0.133, -0.499], [0.146, -0.58], [0.133, -0.667], [0.118, -0.658], [0.126, -0.58]], 0.009, CHROME, true, { ease: 0.003 });
    b.box(0.0235, 0.05, 0.031, [0, -0.03, 0.002], 0x1b1b1b).box(0.0235, 0.05, 0.029, [0, 0.03, 0.002], 0x1b1b1b);
  },
  spade: (b) => {
    b.lathe([[0.0165, -0.03], [0.0165, 0.35], [0.018, 0.52], [0, 0.52]], ASH, false, 12);
    b.plate([[-0.055, 0.15], [0.055, 0.15], [0.05, 0.1], [0.018, 0.03], [0.014, -0.01], [-0.014, -0.01], [-0.018, 0.03], [-0.05, 0.1]], 0.022, WALNUT, false, { ease: 0.005, holes: [[[-0.036, 0.128], [0.036, 0.128], [0.03, 0.095], [0.008, 0.055], [-0.008, 0.055], [-0.03, 0.095]]] });
    b.lathe([[0.0195, 0.4], [0.021, 0.53], [0.024, 0.58], [0, 0.58]], STEEL, true, 12);
    const blade = new THREE.PlaneGeometry(0.19, 0.29, 8, 8).translate(0, -0.725, 0), at = blade.getAttribute("position");
    for (let i = 0; i < at.count; i++) {
      const x = at.getX(i), low = Math.max(0, (-at.getY(i) - 0.8) / 0.07);
      at.setXYZ(i, x * (1 - low * 0.12), at.getY(i) + Math.abs(x) * low * 0.12, 1.6 * x * x - 0.004);
    }
    blade.computeVertexNormals();
    const back = blade.clone();
    back.index!.array.reverse();
    back.computeVertexNormals();
    b.add(blade, 0x8d9298, true).add(back, 0x6a6f75, true).box(0.19, 0.007, 0.016, [0, -0.582, 0], STEEL, true);
  },
  crook: (b) => {
    b.lathe([[0.012, -0.32], [0.0125, 0.0], [0.0115, 0.45], [0.011, 0.56], [0, 0.56]], 0x7a5230, false, 10).lathe([[0.0125, 0.54], [0.0125, 0.58], [0.006, 0.6], [0, 0.6]], BRASS, true, 10);
    // (the horn head, up behind the hand, curled round to its nose)
    b.bent([[0, 0.31, 0], [0, 0.4, 0.002], [0, 0.465, 0.03], [0, 0.485, 0.075], [0, 0.455, 0.115], [0, 0.4, 0.12], [0, 0.365, 0.098], [0, 0.372, 0.078]], 0.0135, 0xcbb78e, false, 36, 9);
    b.lathe([[0.0145, -0.33], [0.0155, -0.318], [0.0145, -0.305]], BRASS, true, 10);
  },
  bara_brith: (b) => {
    // a tin loaf, held by one end, a slice off the other
    b.plate([[-0.05, 0.05], [0.045, 0.05], [0.05, 0.02], [0.052, -0.19], [0.046, -0.215], [-0.05, -0.215], [-0.056, -0.19], [-0.055, 0.02]], 0.105, 0x4f2c17, false, { ease: 0.014 });
    b.plate([[0.03, 0.05], [0.056, 0.038], [0.066, -0.02], [0.07, -0.085], [0.066, -0.15], [0.056, -0.2], [0.03, -0.214]], 0.1, 0x3d2010, false, { ease: 0.016 });
    b.box(0.088, 0.002, 0.084, [0, -0.2158, -0.004], 0x8a5a33);
    let s = 7;
    const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 34; k++) {
      const x = (next() - 0.5) * 0.09, d = 0.03 - next() * 0.23, f = (next() - 0.5) * 0.085, side = k % 4, c = [0x1d0d08, 0x7a2412, 0x2a120a][k % 3];
      if (side === 0) b.ball([0.052, d, f], [0.003, 0.0065, 0.005], c, false, 6);
      else if (side === 1) b.ball([-0.052, d, f], [0.003, 0.005, 0.0065], c, false, 6);
      else if (side === 2) b.ball([x * 0.85, -0.2165, f], [0.006, 0.002, 0.005], c, false, 6);
      else b.ball([x, d, -0.0545], [0.006, 0.005, 0.003], c, false, 6);
    }
  },

  // --- in one hand
  pistol: (b) => {
    b.grip(POLYMER);
    b.plate([[-0.052, 0.03], [-0.058, 0.044], [0.14, 0.046], [0.14, 0.034], [0.075, 0.029], [0.01, 0.027]], 0.026, POLYMER);
    b.plate([[-0.05, 0.047], [0.146, 0.047], [0.146, 0.07], [0.14, 0.077], [-0.046, 0.077], [-0.05, 0.072]], 0.027, STEEL, true);
    for (let k = 0; k < 6; k++) b.box(0.0282, 0.022, 0.0022, [0, 0.062, -0.042 + k * 0.0065], HOLE);
    b.box(0.0282, 0.012, 0.034, [0.0002, 0.0705, 0.05], BRIGHT, true).tube(0.14, 0.151, 0.063, 0.0078, STEEL, { bore: 0.0045 });
    b.box(0.004, 0.006, 0.006, [0, 0.08, 0.137], STEEL, true).box(0.018, 0.007, 0.006, [0, 0.08, -0.04], STEEL, true).box(0.0036, 0.004, 0.0065, [0, 0.082, -0.0402], HOLE);
    b.trigger(0.034, 0.012).box(0.031, 0.007, 0.05, [0, -0.091, -0.05], RUBBER);
  },
  heavy_pistol: (b) => {
    b.grip(RUBBER, { long: 0.054, wide: 0.034, foot: -0.1 });
    b.plate([[-0.06, 0.03], [-0.064, 0.05], [0.2, 0.05], [0.2, 0.036], [0.09, 0.028], [0.012, 0.026]], 0.03, 0x9da1a6, true);
    b.plate([[-0.058, 0.05], [0.06, 0.05], [0.06, 0.088], [-0.045, 0.088], [-0.058, 0.075]], 0.034, CHROME, true, { ease: 0.004 });
    b.plate([[0.062, 0.05], [0.215, 0.05], [0.215, 0.085], [0.205, 0.092], [0.062, 0.092]], 0.03, CHROME, true, { ease: 0.007 }).tube(0.2, 0.218, 0.07, 0.0115, STEEL, { bore: 0.0068 });
    for (let k = 0; k < 7; k++) b.box(0.0352, 0.02, 0.0024, [0, 0.07, -0.05 + k * 0.007], STEEL);
    b.rail(0.075, 0.19, 0.094, 0x8b9096).box(0.004, 0.009, 0.01, [0, 0.099, 0.205], STEEL, true).box(0.02, 0.009, 0.008, [0, 0.092, -0.044], STEEL, true);
    b.trigger(0.04, 0.008, 0.028, 0x9da1a6).box(0.034, 0.008, 0.056, [0, -0.101, -0.05], STEEL, true);
  },
  revolver: (b) => {
    b.held = [-0.031, -0.03, 0.27];
    b.plate([[0.002, 0.036], [0.004, 0.0], [-0.018, -0.05], [-0.02, -0.088], [-0.058, -0.094], [-0.062, -0.07], [-0.05, -0.02], [-0.05, 0.03], [-0.038, 0.046]], 0.03, WALNUT, false, { ease: 0.008 });
    b.add(new THREE.CylinderGeometry(0.005, 0.005, 0.032, 8).rotateZ(Math.PI / 2).translate(0, -0.02, 0.024), BRASS, true);
    b.plate([[-0.045, 0.03], [-0.04, 0.074], [-0.02, 0.084], [0.072, 0.084], [0.075, 0.03], [0.02, 0.022]], 0.018, BLUED, true, { holes: [[[0.004, 0.036], [0.054, 0.036], [0.054, 0.078], [0.004, 0.078]]] });
    b.tube(0.006, 0.052, 0.057, 0.0215, STEEL, { sides: 18 });
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3 + 0.52;
      b.tube(0.02, 0.0526, 0.057 + Math.sin(a) * 0.0205, 0.0045, HOLE, { x: Math.cos(a) * 0.0205, sides: 7, shines: false }).tube(0.05, 0.0528, 0.057 + Math.sin(a + 0.52) * 0.0135, 0.0045, BRASS, { x: Math.cos(a + 0.52) * 0.0135, sides: 8 });
    }
    b.tube(0.07, 0.222, 0.068, 0.0095, BLUED, { bore: 0.0056 }).plate([[0.072, 0.036], [0.15, 0.042], [0.212, 0.052], [0.212, 0.066], [0.072, 0.066]], 0.014, BLUED, true).plate([[0.03, 0.082], [0.216, 0.079], [0.216, 0.0845], [0.206, 0.0905], [0.03, 0.0865]], 0.008, BLUED, true);
    b.plate([[-0.04, 0.066], [-0.062, 0.082], [-0.058, 0.09], [-0.034, 0.078]], 0.008, STEEL, true).trigger(0.028, 0.008, 0.024);
  },
  flare_gun: (b) => {
    b.grip(0xd9541a, { wide: 0.032, rake: 0.022 });
    b.plate([[-0.05, 0.03], [-0.054, 0.075], [0.02, 0.082], [0.03, 0.03]], 0.032, 0xe8611c, false, { ease: 0.004 });
    b.tube(0.02, 0.15, 0.06, 0.0225, 0xe8611c, { shines: false, sides: 18 }).tube(0.135, 0.151, 0.06, 0.025, 0xc24a12, { shines: false, sides: 18, bore: 0.017 }).tube(0.02, 0.03, 0.06, 0.025, 0xc24a12, { shines: false, sides: 18 });
    b.box(0.006, 0.006, 0.09, [0, 0.085, 0.085], 0xc24a12).plate([[-0.052, 0.07], [-0.07, 0.086], [-0.063, 0.092], [-0.044, 0.08]], 0.009, STEEL, true).trigger(0.026, 0.01, 0.022, 0xd9541a).box(0.0335, 0.012, 0.03, [0, 0.055, -0.02], 0xf4efe2);
  },
  stun_gun: (b) => {
    b.grip(POLYMER, { wide: 0.032, rake: 0.02 });
    b.plate([[-0.05, 0.03], [-0.056, 0.05], [-0.045, 0.084], [0.07, 0.086], [0.09, 0.076], [0.09, 0.038], [0.06, 0.028]], 0.036, 0xf2c516, false, { ease: 0.007 });
    b.plate([[0.09, 0.04], [0.125, 0.042], [0.125, 0.076], [0.09, 0.076]], 0.034, POLYMER, false, { ease: 0.003 });
    for (const y of [0.05, 0.068]) b.tube(0.124, 0.13, y, 0.0045, BRIGHT, { bore: 0.0025 });
    b.box(0.0368, 0.018, 0.05, [0, 0.06, 0.01], POLYMER).box(0.018, 0.005, 0.06, [0, 0.088, 0.01], POLYMER).tube(0.12, 0.128, 0.034, 0.004, 0xd1201c, { shines: false }).trigger(0.03, 0.012, 0.022);
  },
  machine_pistol: (b) => {
    b.grip(POLYMER, { rake: 0.004, wide: 0.034, long: 0.05, f: -0.01, foot: -0.085 }).magazine(-0.012, -0.08, -0.2, 0.032, 0.024, BLUED);
    b.plate([[-0.1, 0.032], [-0.1, 0.085], [-0.09, 0.092], [0.13, 0.092], [0.14, 0.084], [0.14, 0.032]], 0.046, STEEL, true, { ease: 0.004 });
    b.tube(0.14, 0.2, 0.064, 0.0125, BLUED, { bore: 0.0055 }).tube(0.14, 0.155, 0.064, 0.018, STEEL);
    b.slots(-0.08, 0.0, 6, 0.05, 0.046, 0.024, 0.004).box(0.0012, 0.018, 0.06, [0.0234, 0.07, 0.03], HOLE).box(0.02, 0.012, 0.018, [0, 0.098, 0.03], BLUED, true);
    b.box(0.005, 0.014, 0.008, [0, 0.1, 0.12], BLUED, true).box(0.02, 0.012, 0.007, [0, 0.098, -0.085], BLUED, true).trigger(0.04, 0.012, 0.028);
    b.bent([[0.018, 0.045, -0.1], [0.018, 0.04, -0.16], [0, 0.036, -0.175], [-0.018, 0.04, -0.16], [-0.018, 0.045, -0.1]], 0.0035, BLUED, true, 18, 6);
  },
  sawn_off: (b) => {
    b.held = [-0.049, -0.028, 0.55];
    b.plate([[0.03, 0.03], [0.0, 0.012], [-0.03, -0.04], [-0.045, -0.09], [-0.085, -0.085], [-0.08, -0.05], [-0.06, 0.01], [-0.045, 0.052], [0.02, 0.055]], 0.034, WALNUT, false, { ease: 0.009 });
    for (const x of [-0.0125, 0.0125]) b.tube(0.06, 0.36, 0.058, 0.0125, BLUED, { x, bore: 0.0092 });
    b.plate([[-0.03, 0.03], [-0.035, 0.066], [0.0, 0.076], [0.075, 0.074], [0.08, 0.036], [0.05, 0.026]], 0.044, 0x787c82, true, { ease: 0.004 });
    b.plate([[0.08, 0.052], [0.23, 0.052], [0.22, 0.03], [0.09, 0.026]], 0.044, WALNUT, false, { ease: 0.008 }).box(0.007, 0.004, 0.27, [0, 0.0665, 0.21], BLUED, true);
    for (const x of [-0.011, 0.011]) b.plate([[-0.03, 0.068], [-0.052, 0.082], [-0.046, 0.09], [-0.02, 0.078]], 0.008, STEEL, true, { x });
    b.trigger(0.018, 0.01, 0.03).add(new THREE.CylinderGeometry(0.004, 0.004, 0.046, 8).rotateZ(Math.PI / 2).translate(0, 0.036, -0.066), BRIGHT, true);
  },

  // --- in both
  shotgun: (b) => {
    b.held = [-0.062, 0.02, 0.55];
    b.fore = 0.295;
    b.plate([[0.0, 0.05], [0.0, 0.012], [-0.03, -0.02], [-0.08, -0.03], [-0.16, -0.028], [-0.34, -0.075], [-0.345, 0.045], [-0.2, 0.034], [-0.08, 0.018], [-0.045, 0.05]], 0.036, WALNUT, false, { ease: 0.01 }).plate([[-0.343, -0.077], [-0.358, -0.077], [-0.362, 0.046], [-0.346, 0.046]], 0.036, RUBBER, false, { ease: 0.004 });
    b.plate([[-0.05, 0.03], [-0.045, 0.066], [-0.02, 0.078], [0.14, 0.078], [0.15, 0.07], [0.15, 0.022], [0.0, 0.016]], 0.036, BLUED, true, { ease: 0.005 }).box(0.0368, 0.016, 0.062, [0.0004, 0.06, 0.08], 0x8b9096, true);
    b.tube(0.15, 0.78, 0.066, 0.0112, BLUED, { bore: 0.0088 }).tube(0.15, 0.62, 0.038, 0.0125, BLUED).tube(0.62, 0.636, 0.038, 0.014, STEEL).plate([[0.585, 0.03], [0.605, 0.03], [0.605, 0.074], [0.585, 0.074]], 0.014, BLUED, true).ball([0, 0.079, 0.77], [0.0026, 0.0026, 0.0026], BRASS, true, 6);
    b.spun([[0, 0.27], [0.019, 0.27], [0.0215, 0.28], [0.0215, 0.43], [0.019, 0.44], [0, 0.44]], 0.036, WALNUT);
    for (let k = 0; k < 8; k++) b.spun([[0.0212, 0.29 + k * 0.0175], [0.023, 0.294 + k * 0.0175], [0.0212, 0.298 + k * 0.0175]], 0.036, 0x4a2c17);
    b.trigger(0.04, 0.0);
  },
  double_barrel: (b) => {
    b.held = [-0.08, 0.03, 0.7];
    b.fore = 0.22;
    b.plate([[0.0, 0.05], [0.0, 0.012], [-0.05, -0.006], [-0.12, -0.022], [-0.36, -0.085], [-0.366, 0.04], [-0.2, 0.034], [-0.06, 0.04], [-0.03, 0.055]], 0.036, WALNUT, false, { ease: 0.011 }).plate([[-0.364, -0.087], [-0.376, -0.087], [-0.381, 0.041], [-0.367, 0.041]], 0.036, RUBBER, false, { ease: 0.004 });
    for (const x of [-0.0118, 0.0118]) b.tube(0.07, 0.78, 0.06, 0.0125, BLUED, { r2: 0.0108, x, bore: 0.0088 });
    b.plate([[-0.035, 0.024], [-0.04, 0.062], [0.0, 0.076], [0.075, 0.074], [0.08, 0.034], [0.05, 0.02]], 0.044, 0x9a9ea4, true, { ease: 0.004 }).box(0.0448, 0.018, 0.05, [0, 0.046, 0.03], 0x7c8086, true);
    b.plate([[0.085, 0.052], [0.34, 0.052], [0.35, 0.046], [0.32, 0.03], [0.1, 0.022]], 0.042, WALNUT, false, { ease: 0.009 }).box(0.007, 0.004, 0.7, [0, 0.0712, 0.43], BLUED, true).ball([0, 0.076, 0.77], [0.003, 0.003, 0.003], BRASS, true, 6).box(0.01, 0.005, 0.03, [0, 0.0765, -0.02], STEEL, true);
    b.trigger(0.022, 0.0, 0.032).box(0.004, 0.02, 0.004, [0, 0.0, 0.008], BRIGHT, true);
  },
  combat_shotgun: (b) => {
    b.fore = 0.25;
    b.grip(POLYMER).plate([[-0.05, 0.03], [-0.09, 0.02], [-0.18, 0.005], [-0.32, -0.055], [-0.325, 0.06], [-0.16, 0.062], [-0.05, 0.066]], 0.034, POLYMER, false, { ease: 0.008 }).plate([[-0.323, -0.056], [-0.34, -0.056], [-0.343, 0.061], [-0.325, 0.061]], 0.036, RUBBER, false, { ease: 0.004 });
    b.plate([[-0.06, 0.032], [-0.055, 0.075], [-0.04, 0.084], [0.17, 0.084], [0.18, 0.076], [0.18, 0.03], [0.0, 0.026]], 0.038, BLUED, true, { ease: 0.005 }).box(0.0388, 0.016, 0.06, [0.0004, 0.066, 0.1], STEEL, true).tube(0.06, 0.075, 0.066, 0.0045, BRIGHT, { x: 0.026 }).box(0.016, 0.005, 0.008, [0.024, 0.066, 0.07], BRIGHT, true);
    b.tube(0.18, 0.68, 0.068, 0.0115, BLUED, { bore: 0.0088 }).tube(0.18, 0.64, 0.04, 0.0135, BLUED).tube(0.64, 0.655, 0.04, 0.0155, STEEL).plate([[0.6, 0.03], [0.62, 0.03], [0.62, 0.078], [0.6, 0.078]], 0.018, BLUED, true);
    b.plate([[0.18, 0.082], [0.43, 0.08], [0.44, 0.07], [0.42, 0.022], [0.2, 0.018], [0.18, 0.028]], 0.046, POLYMER, false, { ease: 0.01 }).slots(0.22, 0.41, 7, 0.046, 0.046, 0.026, 0.006);
    b.rail(-0.03, 0.15, 0.087).add(new THREE.TorusGeometry(0.009, 0.0025, 6, 12).translate(0, 0.103, 0.02), BLUED, true).plate([[0.65, 0.076], [0.675, 0.076], [0.668, 0.1], [0.66, 0.1]], 0.004, BLUED, true).trigger(0.034, 0.006);
  },
  smg: (b) => {
    // (the British Army's old one: a tube, its jacket full of holes, the magazine out to the left)
    b.fore = 0.2;
    b.grip(POLYMER, { rake: 0.016 });
    b.tube(-0.16, 0.31, 0.06, 0.0195, STEEL, { sides: 18, bore: 0.006 }).tube(-0.172, -0.16, 0.06, 0.021, BLUED, { sides: 18 }).tube(0.31, 0.318, 0.06, 0.014, BLUED, { bore: 0.006 });
    for (let row = 0; row < 6; row++) for (let k = 0; k < 6; k++) {
      const a = (row * Math.PI) / 3 + (k % 2 ? 0.52 : 0);
      b.add(new THREE.CircleGeometry(0.0062, 8).rotateY(Math.PI / 2).translate(0.01985, 0, 0).rotateZ(a).translate(0, 0.06, -(0.16 + k * 0.025)), HOLE);
    }
    b.add(new THREE.BoxGeometry(0.05, 0.028, 0.058).translate(-0.036, 0.06, -0.085), BLUED, true);
    b.bent([[-0.05, 0.06, 0.085], [-0.13, 0.06, 0.09], [-0.19, 0.06, 0.106]], 0.0165, STEEL, true, 8, 4);
    b.plate([[-0.15, 0.036], [-0.14, 0.022], [0.12, 0.016], [0.24, 0.02], [0.25, 0.03], [0.12, 0.034]], 0.016, BLUED, true).plate([[-0.05, 0.034], [-0.05, 0.02], [0.06, 0.02], [0.06, 0.034]], 0.028, POLYMER);
    b.plate([[0.285, 0.078], [0.3, 0.078], [0.297, 0.1], [0.288, 0.1]], 0.004, BLUED, true).box(0.014, 0.016, 0.005, [0, 0.086, -0.12], BLUED, true).tube(-0.02, -0.01, 0.075, 0.004, BRIGHT, { x: 0.024 }).trigger(0.034, 0.0);
  },
  police_smg: (b) => {
    b.fore = 0.2;
    b.grip(POLYMER, { rake: 0.026 }).magazine(0.09, 0.03, -0.17, 0.034, 0.024, BLUED, 0.034);
    b.plate([[-0.15, 0.036], [-0.155, 0.08], [-0.14, 0.088], [0.13, 0.088], [0.14, 0.08], [0.14, 0.03], [0.06, 0.024], [-0.05, 0.026]], 0.04, BLUED, true, { ease: 0.007 });
    b.plate([[0.13, 0.076], [0.3, 0.07], [0.31, 0.05], [0.29, 0.022], [0.15, 0.024]], 0.044, POLYMER, false, { ease: 0.01 }).slots(0.16, 0.28, 7, 0.036, 0.044, 0.004, 0.009).tube(0.13, 0.29, 0.088, 0.0095, BLUED).box(0.02, 0.006, 0.02, [-0.016, 0.092, 0.23], BLUED, true);
    b.tube(0.3, 0.36, 0.062, 0.0085, STEEL, { bore: 0.005 }).add(new THREE.TorusGeometry(0.012, 0.0028, 6, 14).translate(0, 0.096, -0.3), BLUED, true).box(0.0025, 0.012, 0.004, [0, 0.092, 0.3], BLUED, true).tube(-0.13, -0.105, 0.098, 0.0095, BLUED, { bore: 0.004 });
    for (const x of [-0.021, 0.021]) b.tube(-0.35, -0.13, 0.058, 0.0045, STEEL, { x, sides: 8 });
    b.plate([[-0.35, 0.08], [-0.366, 0.082], [-0.37, -0.03], [-0.356, -0.03]], 0.046, RUBBER, false, { ease: 0.005 }).box(0.0412, 0.014, 0.05, [0.0004, 0.07, 0.04], STEEL, true).trigger(0.036, 0.004);
  },
  rifle: (b) => {
    b.held = [-0.062, 0.01, 0.42];
    b.fore = 0.24;
    b.plate([[0.42, 0.045], [0.43, 0.034], [0.4, 0.018], [0.1, 0.006], [0.02, 0.004], [-0.01, -0.012], [-0.03, -0.045], [-0.07, -0.05], [-0.1, -0.026], [-0.18, -0.03], [-0.36, -0.08], [-0.366, 0.04], [-0.32, 0.046], [-0.15, 0.052], [-0.1, 0.03], [-0.05, 0.03], [-0.03, 0.05]], 0.038, WALNUT, false, { ease: 0.011 });
    b.plate([[-0.364, -0.082], [-0.378, -0.082], [-0.383, 0.041], [-0.367, 0.041]], 0.036, RUBBER, false, { ease: 0.004 }).plate([[0.41, 0.045], [0.434, 0.034], [0.402, 0.017], [0.385, 0.018]], 0.036, 0x1c120b, false, { ease: 0.009 });
    b.tube(-0.05, 0.16, 0.056, 0.0145, BLUED).tube(0.16, 0.72, 0.056, 0.0122, BLUED, { r2: 0.0078, bore: 0.0042 });
    b.bent([[0.012, 0.056, -0.03], [0.034, 0.046, -0.032], [0.05, 0.026, -0.03]], 0.004, BRIGHT, true, 8, 7).ball([0.054, 0.019, -0.03], [0.0085, 0.0085, 0.0085], BLUED, true).box(0.0298, 0.012, 0.07, [0.0004, 0.06, 0.06], BRIGHT, true);
    b.scope(-0.08, 0.2, 0.108, 0.015).trigger(0.018, -0.006, 0.024).plate([[0.045, 0.01], [0.13, 0.012], [0.12, -0.012], [0.05, -0.012]], 0.022, BLUED, true);
  },
  air_rifle: (b) => {
    b.held = [-0.062, 0.01, 0.42];
    b.fore = 0.24;
    b.plate([[0.34, 0.042], [0.34, 0.02], [0.1, 0.004], [0.02, 0.002], [-0.02, -0.02], [-0.045, -0.052], [-0.085, -0.05], [-0.1, -0.022], [-0.18, -0.026], [-0.35, -0.07], [-0.355, 0.036], [-0.2, 0.042], [-0.1, 0.026], [-0.05, 0.028], [-0.04, 0.046]], 0.04, BEECH, false, { ease: 0.012 }).plate([[-0.353, -0.072], [-0.364, -0.072], [-0.368, 0.037], [-0.356, 0.037]], 0.036, RUBBER, false, { ease: 0.004 });
    b.tube(-0.06, 0.32, 0.058, 0.0155, BLUED).plate([[0.32, 0.04], [0.37, 0.042], [0.37, 0.072], [0.32, 0.074]], 0.026, BLUED, true).tube(0.37, 0.74, 0.058, 0.0078, BLUED, { bore: 0.003 }).tube(0.72, 0.745, 0.058, 0.011, POLYMER, { shines: false, bore: 0.004 });
    b.plate([[0.715, 0.066], [0.738, 0.066], [0.732, 0.086], [0.724, 0.086]], 0.004, POLYMER).scope(-0.05, 0.16, 0.1, 0.011, BLUED, false).trigger(0.014, -0.006, 0.024);
  },
  assault_rifle: (b) => {
    // (the British Army's: its magazine behind the grip, its sight on top, green furniture)
    b.fore = 0.19;
    b.grip(GREEN, { rake: 0.02, wide: 0.032 }).magazine(-0.16, 0.03, -0.135, 0.056, 0.024, 0x3b3f42, 0.02);
    b.plate([[-0.37, -0.03], [-0.375, 0.085], [-0.3, 0.092], [0.06, 0.092], [0.075, 0.08], [0.075, 0.03], [-0.12, 0.022], [-0.24, 0.012]], 0.042, 0x3a3d38, true, { ease: 0.006 }).plate([[-0.368, -0.032], [-0.384, -0.032], [-0.39, 0.086], [-0.373, 0.086]], 0.042, RUBBER, false, { ease: 0.005 }).plate([[-0.34, 0.082], [-0.33, 0.1], [-0.18, 0.1], [-0.17, 0.082]], 0.036, GREEN, false, { ease: 0.007 });
    b.plate([[0.07, 0.086], [0.285, 0.084], [0.295, 0.07], [0.29, 0.03], [0.09, 0.02], [0.07, 0.03]], 0.05, GREEN, false, { ease: 0.011 }).slots(0.1, 0.28, 6, 0.074, 0.05, 0.006, 0.018).slots(0.1, 0.28, 6, 0.04, 0.05, 0.005, 0.018);
    b.tube(0.29, 0.42, 0.06, 0.0085, BLUED).tube(0.4, 0.452, 0.06, 0.0112, STEEL, { bore: 0.0045 }).slots(0.408, 0.446, 3, 0.06, 0.0222, 0.004, 0.006).tube(0.29, 0.34, 0.082, 0.007, BLUED).plate([[0.32, 0.068], [0.342, 0.068], [0.337, 0.112], [0.327, 0.112]], 0.006, BLUED, true);
    b.rail(-0.12, 0.05, 0.095).spun([[0, -0.09], [0.017, -0.09], [0.017, -0.05], [0.013, -0.035], [0.013, 0.0], [0.0205, 0.02], [0.0205, 0.045], [0, 0.045]], 0.128, 0x2c2e2f, true).box(0.024, 0.02, 0.07, [0, 0.107, -0.02], 0x2c2e2f, true);
    b.add(new THREE.CircleGeometry(0.018, 14).rotateY(Math.PI).translate(0, 0.128, -0.0456), GLASS, true).box(0.0428, 0.018, 0.055, [0.0004, 0.07, -0.13], BLUED, true).tube(-0.1, -0.088, 0.07, 0.004, BRIGHT, { x: 0.027 }).trigger(0.032, 0.006);
  },
  carbine: (b) => {
    b.fore = 0.22;
    b.grip(POLYMER, { rake: 0.028 }).magazine(0.075, 0.03, -0.14, 0.056, 0.024, 0x26282b, 0.022);
    b.plate([[-0.08, 0.034], [-0.085, 0.07], [-0.07, 0.09], [0.13, 0.09], [0.13, 0.04], [0.105, 0.012], [0.045, 0.012], [0.03, 0.028]], 0.036, BLUED, true, { ease: 0.005 });
    b.tube(-0.24, -0.08, 0.064, 0.0145, STEEL).plate([[-0.15, 0.084], [-0.31, 0.09], [-0.325, 0.08], [-0.328, -0.035], [-0.3, -0.035], [-0.26, 0.02], [-0.16, 0.044]], 0.034, POLYMER, false, { ease: 0.007 }).plate([[-0.326, -0.037], [-0.34, -0.036], [-0.343, 0.082], [-0.327, 0.082]], 0.036, RUBBER, false, { ease: 0.004 });
    b.plate([[0.13, 0.09], [0.38, 0.09], [0.385, 0.08], [0.385, 0.04], [0.375, 0.032], [0.13, 0.032]], 0.04, POLYMER, false, { ease: 0.006 }).slots(0.15, 0.37, 7, 0.06, 0.04, 0.009, 0.02).slots(0.15, 0.37, 7, 0.078, 0.04, 0.004, 0.02).rail(-0.06, 0.375, 0.093);
    b.tube(0.385, 0.48, 0.062, 0.008, STEEL).tube(0.47, 0.52, 0.062, 0.0112, BLUED, { bore: 0.0045 }).slots(0.478, 0.514, 3, 0.062, 0.0222, 0.004, 0.006);
    // a red dot sight, a torch
    b.box(0.03, 0.012, 0.05, [0, 0.104, 0.02], BLUED, true).tube(-0.01, 0.05, 0.13, 0.019, BLUED, { sides: 16 }).add(new THREE.CircleGeometry(0.016, 14).rotateY(Math.PI).translate(0, 0.13, -0.0505), 0x5a2030, true).add(new THREE.CircleGeometry(0.016, 14).translate(0, 0.13, 0.0105), GLASS, true).tube(0.3, 0.4, 0.056, 0.011, BLUED, { x: -0.032, bore: 0.009 });
    b.plate([[0.355, 0.095], [0.37, 0.095], [0.367, 0.118], [0.358, 0.118]], 0.005, BLUED, true).box(0.0368, 0.014, 0.05, [0.0004, 0.072, 0.05], STEEL, true).trigger(0.022, 0.006);
  },
  sniper: (b) => {
    b.held = [-0.033, -0.028, 0.3];
    b.fore = 0.215;
    b.plate([[0.36, 0.05], [0.36, 0.022], [0.17, 0.01], [0.03, 0.008], [0.0, -0.01], [-0.03, -0.095], [-0.07, -0.09], [-0.075, -0.06], [-0.1, -0.052], [-0.2, -0.05], [-0.36, -0.085], [-0.365, 0.05], [-0.33, 0.066], [-0.19, 0.066], [-0.17, 0.05], [-0.03, 0.05]], 0.044, OLIVE, false, { ease: 0.01, holes: [[[-0.055, 0.024], [-0.13, 0.024], [-0.14, 0.0], [-0.12, -0.024], [-0.075, -0.03], [-0.05, -0.008]]] });
    b.plate([[-0.363, -0.087], [-0.385, -0.087], [-0.39, 0.051], [-0.366, 0.051]], 0.044, RUBBER, false, { ease: 0.006 }).plate([[-0.32, 0.064], [-0.31, 0.084], [-0.2, 0.084], [-0.19, 0.064]], 0.034, OLIVE, false, { ease: 0.008 });
    b.tube(-0.06, 0.18, 0.06, 0.0165, BLUED).tube(0.18, 0.72, 0.06, 0.0142, BLUED, { r2: 0.0115 }).tube(0.72, 0.79, 0.06, 0.0165, STEEL, { bore: 0.0062 }).slots(0.728, 0.782, 3, 0.06, 0.0335, 0.012, 0.009);
    b.bent([[0.014, 0.06, -0.04], [0.038, 0.052, -0.042], [0.06, 0.03, -0.04]], 0.0045, BRIGHT, true, 8, 7).ball([0.064, 0.022, -0.04], [0.011, 0.011, 0.011], RUBBER).rail(-0.05, 0.16, 0.08).scope(-0.12, 0.24, 0.124, 0.019).box(0.0338, 0.014, 0.075, [0.0004, 0.064, 0.06], BRIGHT, true);
    b.magazine(0.09, 0.014, -0.055, 0.082, 0.03, BLUED).bipod(0.33, 0.018, 0.24).trigger(0.02, -0.008, 0.026);
  },
  machine_gun: (b) => {
    b.fore = 0.24;
    b.grip(POLYMER, { rake: 0.026 });
    b.plate([[-0.12, 0.03], [-0.125, 0.082], [-0.1, 0.098], [0.17, 0.098], [0.18, 0.088], [0.18, 0.032], [0.04, 0.024]], 0.048, BLUED, true, { ease: 0.005 }).plate([[-0.09, 0.096], [-0.085, 0.108], [0.1, 0.108], [0.11, 0.096]], 0.044, 0x2b2e31, true, { ease: 0.004 });
    b.plate([[-0.12, 0.08], [-0.33, 0.09], [-0.34, 0.08], [-0.345, -0.045], [-0.31, -0.045], [-0.24, 0.02], [-0.12, 0.038]], 0.038, POLYMER, false, { ease: 0.008 }).plate([[-0.343, -0.047], [-0.358, -0.046], [-0.361, 0.082], [-0.343, 0.082]], 0.04, RUBBER, false, { ease: 0.005 });
    b.plate([[0.18, 0.05], [0.38, 0.05], [0.37, 0.02], [0.2, 0.016]], 0.048, GREEN, false, { ease: 0.01 }).tube(0.18, 0.62, 0.07, 0.0115, BLUED, { r2: 0.0095 }).tube(0.18, 0.44, 0.044, 0.008, STEEL).tube(0.6, 0.665, 0.07, 0.0135, STEEL, { bore: 0.005 }).slots(0.61, 0.655, 3, 0.07, 0.027, 0.005, 0.007);
    b.bent([[0.004, 0.088, 0.2], [0.012, 0.13, 0.215], [0.012, 0.136, 0.28], [0.012, 0.13, 0.315]], 0.0065, BLUED, true, 14, 8).plate([[0.5, 0.076], [0.52, 0.076], [0.515, 0.112], [0.506, 0.112]], 0.005, BLUED, true).bipod(0.42, 0.034, 0.2);
    // its box of rounds, and the belt up into it
    b.box(0.07, 0.115, 0.105, [-0.016, -0.045, 0.1], OLIVE).box(0.0715, 0.012, 0.107, [-0.016, 0.004, 0.1], 0x3a3e29);
    for (let k = 0; k < 6; k++) b.tube(0.075, 0.122, 0.018 + k * 0.0115, 0.0045, BRASS, { x: -0.034 + k * 0.0016, r2: 0.0028, sides: 7 });
    b.trigger(0.034, 0.004);
  },
  grenade_launcher: (b) => {
    b.fore = 0.265;
    b.post = true;
    b.grip(POLYMER, { rake: 0.022, wide: 0.032 });
    b.tube(0.045, 0.165, 0.06, 0.053, 0x33363a, { sides: 24 });
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3 + 0.52, x = Math.cos(a) * 0.031, y = 0.06 + Math.sin(a) * 0.031;
      b.add(new THREE.CircleGeometry(0.0145, 12).rotateY(Math.PI).translate(x, y, -0.1656), HOLE).tube(0.15, 0.1652, y, 0.0165, STEEL, { x, sides: 12 });
      b.tube(0.05, 0.16, 0.06 + Math.sin(a + 0.52) * 0.053, 0.006, HOLE, { x: Math.cos(a + 0.52) * 0.053, sides: 6, shines: false });
    }
    b.plate([[-0.06, 0.03], [-0.065, 0.1], [-0.04, 0.118], [0.045, 0.118], [0.045, 0.02], [0.02, 0.022]], 0.05, BLUED, true, { ease: 0.006 }).plate([[0.03, 0.112], [0.19, 0.112], [0.19, 0.124], [0.03, 0.124]], 0.028, BLUED, true).plate([[0.165, 0.118], [0.185, 0.122], [0.185, 0.0], [0.165, 0.002]], 0.05, BLUED, true, { ease: 0.005 });
    b.tube(0.185, 0.39, 0.091, 0.024, BLUED, { sides: 20, bore: 0.0195 }).tube(0.375, 0.392, 0.091, 0.0265, STEEL, { sides: 20 });
    b.plate([[0.245, 0.07], [0.285, 0.07], [0.28, -0.03], [0.25, -0.03]], 0.032, POLYMER, false, { ease: 0.008 }).box(0.03, 0.012, 0.12, [0, 0.064, 0.26], BLUED, true);
    b.tube(-0.24, -0.06, 0.08, 0.011, STEEL).plate([[-0.24, 0.102], [-0.262, 0.104], [-0.266, -0.03], [-0.244, -0.03]], 0.04, RUBBER, false, { ease: 0.006 }).rail(-0.04, 0.12, 0.128).tube(0.0, 0.06, 0.152, 0.016, BLUED, { sides: 14 }).add(new THREE.CircleGeometry(0.0135, 12).rotateY(Math.PI).translate(0, 0.152, -0.0605), GLASS, true).trigger(0.03, 0.006);
  },
  rocket_launcher: (b) => {
    // (reloaded, not thrown away: a tube on the shoulder, flared behind for its blast)
    b.fore = 0.2;
    b.post = true;
    b.grip(POLYMER, { rake: 0.014, top: 0.06, foot: -0.075 });
    b.spun([[0.05, -0.56], [0.072, -0.62], [0.066, -0.62], [0.046, -0.56]], 0.115, STEEL, true, 22).spun([[0, -0.555], [0.05, -0.56], [0.052, -0.46], [0.047, -0.44], [0.047, 0.42], [0.052, 0.43], [0.052, 0.47], [0.043, 0.47], [0.043, 0.4], [0, 0.4]], 0.115, OLIVE, false, 22);
    b.add(new THREE.CircleGeometry(0.043, 20).rotateY(Math.PI).translate(0, 0.115, -0.402), HOLE).add(new THREE.CircleGeometry(0.046, 20).translate(0, 0.115, 0.5605), HOLE);
    for (const f of [-0.3, -0.1, 0.1, 0.3]) b.spun([[0.0468, f - 0.009], [0.0498, f - 0.007], [0.0498, f + 0.007], [0.0468, f + 0.009]], 0.115, 0x2f3325, false, 22);
    b.plate([[0.18, 0.075], [0.22, 0.075], [0.212, -0.03], [0.182, -0.03]], 0.032, POLYMER, false, { ease: 0.008 }).plate([[-0.2, 0.072], [-0.2, 0.046], [-0.08, 0.04], [-0.06, 0.072]], 0.06, RUBBER, false, { ease: 0.01 }).plate([[-0.05, 0.075], [0.09, 0.075], [0.08, 0.055], [-0.045, 0.055]], 0.034, BLUED, true);
    b.box(0.012, 0.03, 0.03, [-0.05, 0.155, 0.04], BLUED, true).spun([[0, -0.04], [0.015, -0.04], [0.014, 0.03], [0.02, 0.05], [0.02, 0.11], [0, 0.11]], 0.18, BLUED, true, 14, -0.058).add(new THREE.CircleGeometry(0.0175, 12).rotateY(Math.PI).translate(-0.058, 0.18, -0.1105), GLASS, true);
    b.box(0.0012, 0.012, 0.1, [0.0476, 0.12, -0.2], 0xe5c22a).box(0.0012, 0.02, 0.05, [0.0476, 0.12, 0.2], 0xd9d6c8).trigger(0.035, 0.03);
  },
  homing_launcher: (b) => {
    // (a slim tube on the shoulder, the seeker's glass at its mouth, its folding aerial and the battery under it)
    b.fore = 0.2;
    b.post = true;
    b.grip(POLYMER, { rake: 0.014, top: 0.06, foot: -0.075 });
    b.spun([[0, -0.6], [0.05, -0.6], [0.052, -0.585], [0.05, -0.55], [0.039, -0.535], [0.039, 0.5], [0.049, 0.515], [0.052, 0.53], [0.052, 0.585], [0.044, 0.59], [0.042, 0.56], [0, 0.56]], 0.112, GREEN, false, 22);
    b.ball([0, 0.112, 0.556], [0.033, 0.033, 0.03], 0x7a3f1c, true, 14).spun([[0.036, 0.552], [0.041, 0.556], [0.036, 0.562]], 0.112, BRIGHT, true, 18).add(new THREE.CircleGeometry(0.046, 20).translate(0, 0.112, 0.6005), HOLE);
    for (const f of [-0.42, -0.24, 0.02, 0.24, 0.42]) b.spun([[0.039, f - 0.012], [0.0425, f - 0.009], [0.0425, f + 0.009], [0.039, f + 0.012]], 0.112, 0x3d4330, false, 20);
    b.spun([[0.0395, 0.33], [0.0403, 0.332], [0.0403, 0.352], [0.0395, 0.354]], 0.112, 0xe0b922, false, 20);
    b.plate([[-0.09, 0.075], [0.24, 0.075], [0.25, 0.052], [0.22, 0.036], [-0.06, 0.036], [-0.09, 0.05]], 0.052, POLYMER, false, { ease: 0.008 }).tube(0.2, 0.31, 0.035, 0.023, 0x8c8f86, { sides: 16 }).tube(0.3, 0.318, 0.035, 0.018, BLUED);
    b.plate([[0.18, 0.05], [0.22, 0.05], [0.212, -0.04], [0.182, -0.04]], 0.032, POLYMER, false, { ease: 0.008 }).plate([[-0.24, 0.076], [-0.24, 0.05], [-0.12, 0.044], [-0.1, 0.076]], 0.058, RUBBER, false, { ease: 0.01 });
    // the aerial, opened out to the right, and the sight on the left
    for (let k = 0; k < 5; k++) b.box(0.075, 0.0025, 0.0025, [0.082, 0.085 + k * 0.022, 0.16], BRIGHT, true);
    for (const x of [0.046, 0.082, 0.118]) b.box(0.003, 0.094, 0.003, [x, 0.129, 0.16], BRIGHT, true);
    b.box(0.012, 0.05, 0.014, [-0.044, 0.15, 0.02], BLUED, true).box(0.012, 0.05, 0.014, [-0.044, 0.15, 0.3], BLUED, true).box(0.006, 0.006, 0.3, [-0.05, 0.172, 0.16], BLUED, true);
    b.add(new THREE.TorusGeometry(0.015, 0.003, 6, 16).translate(-0.05, 0.192, -0.3), BLUED, true).add(new THREE.TorusGeometry(0.008, 0.0025, 6, 12).translate(-0.05, 0.188, -0.02), BLUED, true).trigger(0.035, 0.03);
  },
  nuke: (b) => {
    // (a recoilless tube, and the bomb sat on the end of it, too big to go in: olive, a yellow band, four fins)
    b.fore = 0.2;
    b.post = true;
    b.grip(POLYMER, { rake: 0.014, top: 0.06, foot: -0.075 });
    b.spun([[0, -0.42], [0.062, -0.42], [0.064, -0.4], [0.052, -0.36], [0.04, -0.33], [0.04, 0.4], [0.046, 0.41], [0.046, 0.44], [0, 0.44]], 0.112, 0x3d4330, false, 22);
    b.spun([[0, 0.42], [0.03, 0.42], [0.05, 0.47], [0.088, 0.54], [0.1, 0.62], [0.094, 0.7], [0.066, 0.78], [0.03, 0.83], [0, 0.842]], 0.112, OLIVE, false, 26);
    b.spun([[0.1002, 0.6], [0.1012, 0.605], [0.1012, 0.635], [0.1002, 0.64]], 0.112, 0xe0b922, false, 26).spun([[0.031, 0.829], [0.033, 0.833], [0.012, 0.846], [0, 0.848]], 0.112, 0xb4231a, true, 16);
    for (let k = 0; k < 4; k++) b.add(new THREE.BoxGeometry(0.004, 0.06, 0.09).translate(0, 0.082, 0).rotateZ((k * Math.PI) / 2 + Math.PI / 4).translate(0, 0.112, -0.28), 0x4a5236);
    for (const f of [-0.14, 0.1, 0.32]) b.spun([[0.04, f - 0.012], [0.0435, f - 0.009], [0.0435, f + 0.009], [0.04, f + 0.012]], 0.112, BLUED, true, 20);
    b.plate([[-0.09, 0.075], [0.24, 0.075], [0.25, 0.052], [0.22, 0.036], [-0.06, 0.036], [-0.09, 0.05]], 0.052, POLYMER, false, { ease: 0.008 }).plate([[0.18, 0.05], [0.22, 0.05], [0.212, -0.04], [0.182, -0.04]], 0.032, POLYMER, false, { ease: 0.008 });
    b.box(0.012, 0.05, 0.014, [-0.044, 0.15, 0.02], BLUED, true).box(0.006, 0.05, 0.04, [-0.05, 0.19, 0.02], BLUED, true).trigger(0.035, 0.03);
  },
  minigun: (b) => {
    b.fore = 0.2;
    b.post = true;
    b.grip(POLYMER, { rake: 0.026 });
    const y = 0.108;
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3 + 0.26;
      b.tube(0.1, 0.72, y + Math.sin(a) * 0.027, 0.0092, BLUED, { x: Math.cos(a) * 0.027, bore: 0.0045, sides: 10 });
    }
    for (const [f, r] of [[0.13, 0.043], [0.34, 0.04], [0.52, 0.04], [0.685, 0.041]]) b.spun([[0, f - 0.012], [r, f - 0.012], [r + 0.002, f], [r, f + 0.012], [0, f + 0.012]], y, STEEL, true, 20);
    b.spun([[0, -0.2], [0.03, -0.2], [0.05, -0.185], [0.056, -0.16], [0.056, 0.06], [0.05, 0.085], [0.038, 0.1], [0, 0.1]], y, 0x43484d, true, 24);
    for (const f of [-0.12, -0.05, 0.02]) b.spun([[0.056, f - 0.006], [0.0595, f - 0.004], [0.0595, f + 0.004], [0.056, f + 0.006]], y, BLUED, true, 24);
    b.tube(-0.16, 0.0, y + 0.062, 0.026, POLYMER, { sides: 16 }).tube(-0.175, -0.16, y + 0.062, 0.021, BRIGHT).box(0.03, 0.03, 0.05, [0, y + 0.07, 0.03], BLUED, true);
    // the carrying handle over it, the front one under
    b.bent([[0, y + 0.05, 0.075], [0, y + 0.12, 0.085], [0, y + 0.128, 0.16], [0, y + 0.115, 0.22], [0, y + 0.04, 0.235]], 0.0095, RUBBER, false, 20, 8);
    b.plate([[0.18, 0.062], [0.222, 0.062], [0.215, -0.05], [0.185, -0.05]], 0.032, POLYMER, false, { ease: 0.008 }).box(0.04, 0.014, 0.07, [0, 0.058, 0.2], BLUED, true).box(0.03, 0.024, 0.11, [0, 0.046, -0.1], BLUED, true);
    // its rounds: a drum under the back, and the belt up into it
    b.add(new THREE.CylinderGeometry(0.066, 0.066, 0.12, 20).rotateZ(Math.PI / 2).translate(0, -0.016, 0.21), OLIVE).add(new THREE.CylinderGeometry(0.028, 0.028, 0.124, 14).rotateZ(Math.PI / 2).translate(0, -0.016, 0.21), 0x3a3e29);
    for (let k = 0; k < 7; k++) b.add(new THREE.CylinderGeometry(0.0055, 0.0035, 0.05, 7).rotateZ(Math.PI / 2).translate(0.045, 0.03 + k * 0.01, 0.15 - k * 0.012), BRASS, true);
    b.trigger(0.032, 0.0);
  },
  flamethrower: (b) => {
    b.fore = 0.24;
    b.post = true;
    b.grip(POLYMER, { rake: 0.022 });
    b.plate([[-0.14, 0.03], [-0.145, 0.075], [-0.12, 0.09], [0.12, 0.09], [0.14, 0.075], [0.14, 0.03]], 0.046, 0x7d2a20, true, { ease: 0.006 }).tube(0.14, 0.56, 0.062, 0.0125, STEEL).tube(0.2, 0.46, 0.062, 0.0225, BLUED, { sides: 16 });
    for (let k = 0; k < 7; k++) b.box(0.0465, 0.008, 0.016, [0, 0.062, 0.225 + k * 0.034], HOLE).box(0.008, 0.0465, 0.016, [0, 0.062, 0.225 + k * 0.034], HOLE);
    b.spun([[0.0125, 0.54], [0.018, 0.55], [0.03, 0.62], [0.027, 0.62], [0.012, 0.56]], 0.062, BLUED, true, 18).add(new THREE.CircleGeometry(0.0125, 12).rotateY(Math.PI).translate(0, 0.062, -0.565), HOLE);
    // the pilot light on its pipe
    b.bent([[0, 0.03, 0.14], [0, 0.022, 0.24], [0, 0.022, 0.5], [0, 0.03, 0.6]], 0.0045, BRASS, true, 14, 7).lathe([[0, -0.066], [0.004, -0.052], [0.008, -0.04], [0.005, -0.03], [0, -0.028]], 0xffa32e, false, 9, [0, -0.606]).lathe([[0.0082, -0.04], [0.0088, -0.036], [0.0055, -0.03], [0, -0.027]], 0x5fa8ff, false, 8, [0, -0.606]);
    // the fuel, in a bottle behind that's its stock too, and its hose
    b.spun([[0, -0.37], [0.03, -0.365], [0.046, -0.345], [0.048, -0.18], [0.036, -0.15], [0.016, -0.138], [0, -0.138]], 0.055, 0xb0392b, true, 20).spun([[0.0482, -0.29], [0.0492, -0.286], [0.0492, -0.26], [0.0482, -0.256]], 0.055, 0xe8c93a, false, 20);
    b.bent([[0.03, 0.06, -0.17], [0.045, 0.07, -0.13], [0.04, 0.075, 0.0], [0.03, 0.068, 0.12], [0.012, 0.06, 0.19]], 0.0075, RUBBER, false, 18, 8).box(0.1, 0.014, 0.014, [0, 0.103, -0.22], BLUED, true).box(0.014, 0.1, 0.014, [0, 0.055, -0.36], BLUED, true);
    b.plate([[0.222, 0.044], [0.262, 0.044], [0.255, -0.05], [0.228, -0.05]], 0.032, POLYMER, false, { ease: 0.008 });
    b.plate([[-0.362, 0.105], [-0.38, 0.106], [-0.384, 0.004], [-0.366, 0.005]], 0.07, RUBBER, false, { ease: 0.008 }).spun([[0, -0.015], [0.018, -0.015], [0.018, 0.0], [0, 0.0]], 0.104, BRIGHT, true, 14).trigger(0.036, 0.0);
  },
  heavy_sniper: (b) => {
    b.held = [-0.033, -0.018, 0.22];
    b.fore = 0.235;
    b.grip(POLYMER, { rake: 0.026, wide: 0.034 });
    b.plate([[-0.1, 0.026], [-0.105, 0.088], [-0.08, 0.1], [0.24, 0.1], [0.25, 0.088], [0.25, 0.03], [0.05, 0.02]], 0.05, 0x3c4147, true, { ease: 0.006 }).plate([[0.25, 0.092], [0.42, 0.088], [0.43, 0.076], [0.42, 0.036], [0.25, 0.034]], 0.052, 0x3c4147, true, { ease: 0.008 }).slots(0.27, 0.41, 5, 0.066, 0.052, 0.014, 0.018);
    b.tube(0.42, 0.79, 0.064, 0.0158, BLUED, { r2: 0.0135 });
    for (let k = 0; k < 5; k++) b.tube(0.45 + k * 0.06, 0.475 + k * 0.06, 0.064, 0.0178 - k * 0.0004, STEEL);
    // the great brake at its mouth: an arrowhead with ports each side
    b.plate([[0.78, 0.082], [0.87, 0.082], [0.87, 0.046], [0.78, 0.046]], 0.044, BLUED, true, { ease: 0.004 }).slots(0.79, 0.865, 2, 0.064, 0.044, 0.02, 0.02).add(new THREE.CircleGeometry(0.0075, 12).rotateY(Math.PI).translate(0, 0.064, -0.8706), HOLE);
    // a stock that's a frame, a cheek on it
    b.tube(-0.34, -0.1, 0.074, 0.013, STEEL).plate([[-0.34, 0.0], [-0.1, 0.036], [-0.1, 0.022], [-0.34, -0.018]], 0.026, 0x3c4147, true).plate([[-0.34, 0.092], [-0.372, 0.094], [-0.378, -0.062], [-0.344, -0.06]], 0.044, RUBBER, false, { ease: 0.008 }).plate([[-0.3, 0.086], [-0.29, 0.106], [-0.16, 0.106], [-0.15, 0.086]], 0.034, POLYMER, false, { ease: 0.008 });
    b.bent([[0.02, 0.07, -0.02], [0.045, 0.062, -0.022], [0.068, 0.038, -0.02]], 0.0055, BRIGHT, true, 8, 7).ball([0.072, 0.028, -0.02], [0.013, 0.013, 0.013], RUBBER);
    b.magazine(0.12, 0.026, -0.085, 0.1, 0.036, BLUED).rail(-0.06, 0.22, 0.103).scope(-0.14, 0.26, 0.152, 0.022).bipod(0.36, 0.034, 0.28).trigger(0.034, 0.0, 0.026);
  },
  marksman: (b) => {
    b.fore = 0.25;
    b.grip(0x9a855f, { rake: 0.026, wide: 0.032 }).magazine(0.09, 0.026, -0.105, 0.078, 0.026, 0x2d3033, 0.012);
    b.plate([[-0.08, 0.03], [-0.085, 0.076], [-0.06, 0.094], [0.15, 0.094], [0.155, 0.034], [0.05, 0.016], [0.03, 0.026]], 0.038, 0xa08c66, true, { ease: 0.005 });
    b.plate([[0.155, 0.094], [0.42, 0.094], [0.425, 0.084], [0.425, 0.042], [0.41, 0.034], [0.155, 0.034]], 0.042, 0x9a855f, false, { ease: 0.007 }).slots(0.18, 0.41, 7, 0.062, 0.042, 0.01, 0.021);
    b.tube(0.425, 0.66, 0.064, 0.0105, BLUED).tube(0.65, 0.715, 0.064, 0.0135, STEEL, { bore: 0.0055 }).slots(0.66, 0.708, 4, 0.064, 0.0268, 0.005, 0.006);
    b.plate([[-0.08, 0.084], [-0.3, 0.092], [-0.335, 0.08], [-0.34, -0.05], [-0.31, -0.052], [-0.235, 0.008], [-0.08, 0.036]], 0.036, 0x9a855f, false, { ease: 0.008, holes: [[[-0.13, 0.05], [-0.22, 0.042], [-0.27, 0.0], [-0.275, 0.052]]] });
    b.plate([[-0.338, -0.052], [-0.356, -0.052], [-0.36, 0.082], [-0.336, 0.082]], 0.038, RUBBER, false, { ease: 0.005 }).rail(-0.05, 0.4, 0.096).scope(-0.1, 0.16, 0.14, 0.0175).bipod(0.36, 0.034, 0.2).box(0.0388, 0.014, 0.05, [0.0004, 0.074, 0.05], STEEL, true).trigger(0.026, 0.0);
  },
  crossbow: (b) => {
    b.fore = 0.2;
    b.grip(POLYMER, { rake: 0.024 });
    b.plate([[-0.08, 0.022], [-0.085, 0.056], [0.36, 0.056], [0.38, 0.044], [0.36, 0.026], [0.05, 0.014]], 0.036, 0x474f3a, false, { ease: 0.006 }).box(0.014, 0.008, 0.43, [0, 0.06, 0.14], BLUED, true);
    b.plate([[-0.08, 0.052], [-0.28, 0.062], [-0.31, 0.05], [-0.315, -0.06], [-0.285, -0.06], [-0.21, -0.004], [-0.08, 0.02]], 0.034, 0x474f3a, false, { ease: 0.008 }).plate([[-0.313, -0.062], [-0.33, -0.062], [-0.333, 0.052], [-0.311, 0.052]], 0.036, RUBBER, false, { ease: 0.005 });
    // its limbs, bent back; the wheels at their ends; the string drawn to the lock
    for (const s of [-1, 1]) {
      b.bent([[s * 0.012, 0.05, 0.37], [s * 0.07, 0.05, 0.385], [s * 0.135, 0.05, 0.35], [s * 0.178, 0.05, 0.27]], 0.0088, 0x23262a, false, 16, 6);
      b.add(new THREE.CylinderGeometry(0.018, 0.018, 0.009, 16).translate(s * 0.176, 0.052, -0.265), STEEL, true).add(new THREE.CylinderGeometry(0.005, 0.005, 0.014, 8).translate(s * 0.176, 0.052, -0.265), BRIGHT, true);
      b.bent([[s * 0.176, 0.062, 0.25], [s * 0.09, 0.064, 0.13], [0, 0.0655, 0.0]], 0.0016, 0xe6dfc8, false, 6, 5).bent([[s * 0.176, 0.054, 0.28], [s * 0.05, 0.047, 0.23], [-s * 0.15, 0.047, 0.29]], 0.0013, 0xe6dfc8, false, 8, 5);
    }
    b.plate([[0.34, 0.066], [0.39, 0.066], [0.39, 0.022], [0.34, 0.022]], 0.05, BLUED, true, { ease: 0.005 }).bent([[0.03, 0.03, 0.39], [0.03, 0.0, 0.43], [-0.03, 0.0, 0.43], [-0.03, 0.03, 0.39]], 0.005, STEEL, true, 14, 7);
    // the bolt in its groove, its flights and its point
    b.tube(0.01, 0.36, 0.069, 0.0036, 0x1f2123, { shines: false, sides: 8 }).spun([[0.0036, 0.36], [0.0062, 0.366], [0.0045, 0.38], [0, 0.402]], 0.069, BRIGHT, true, 8).plate([[0.015, 0.071], [0.055, 0.071], [0.045, 0.084], [0.015, 0.084]], 0.0014, 0xd8452e, false, { ease: 0 });
    for (const x of [-0.0065, 0.0065]) b.box(0.009, 0.0014, 0.04, [x, 0.068, 0.035], 0xefe9d8);
    b.rail(-0.05, 0.05, 0.075).scope(-0.06, 0.1, 0.112, 0.0135).trigger(0.03, -0.002);
  },

  // --- thrown
  mine: (b) => {
    // (the size of a hand: closed round its rim to throw)
    b.lathe([[0, -0.036], [0.018, -0.036], [0.032, -0.03], [0.036, -0.018], [0.036, 0.03], [0.032, 0.04], [0, 0.04]], OLIVE, false, 24).lathe([[0.0361, 0.002], [0.0372, 0.007], [0.0361, 0.012]], 0x2b2e20, false, 24);
    b.lathe([[0, -0.052], [0.012, -0.052], [0.016, -0.046], [0.017, -0.034], [0, -0.034]], 0x33362a, false, 18).lathe([[0, -0.062], [0.005, -0.06], [0.0075, -0.052], [0, -0.052]], 0xff2a1c, true, 10);
    for (let k = 0; k < 6; k++) b.add(new THREE.BoxGeometry(0.005, 0.005, 0.014).translate(0, 0.036, -0.024).rotateY((k * Math.PI) / 3), 0x3d4130);
  },
  grenade: (b) => {
    b.lathe([[0, -0.035], [0.012, -0.034], [0.024, -0.022], [0.0305, 0.0], [0.0305, 0.024], [0.024, 0.046], [0.012, 0.056], [0, 0.057]], 0x4a5236, false, 18).lathe([[0.0306, 0.002], [0.0312, 0.007], [0.0306, 0.012]], 0xe0b922, false, 18);
    b.lathe([[0.0105, -0.034], [0.0105, -0.052], [0.008, -0.058], [0, -0.058]], 0x8d9196, true, 12);
    b.bent([[0, 0.058, 0.0], [0, 0.056, 0.016], [0, 0.03, 0.03], [0, -0.01, 0.0365], [0, -0.04, 0.033]], 0.0042, 0x9da2a6, true, 14, 5).add(new THREE.TorusGeometry(0.0115, 0.0016, 6, 14).rotateY(0.4).translate(-0.02, 0.052, 0), BRIGHT, true);
  },
  petrol_bomb: (b) => {
    b.lathe([[0.0125, -0.17], [0.0125, -0.115], [0.02, -0.085], [0.034, -0.055], [0.0355, -0.03], [0.0355, 0.075], [0.032, 0.082], [0, 0.082]], 0x3f7a45, true, 18).lathe([[0.0357, 0.0], [0.0359, 0.03], [0.0357, 0.06]], 0xf0ead8, false, 18).lathe([[0.0145, -0.172], [0.0145, -0.16]], 0x3f7a45, true, 14);
    b.lathe([[0, -0.2], [0.008, -0.196], [0.0115, -0.17], [0.0115, -0.16]], 0xd8d0bd, false, 8).bent([[0.006, 0.19, 0], [0.018, 0.2, 0.006], [0.026, 0.185, 0.012], [0.024, 0.165, 0.016]], 0.006, 0xcfc6b0, false, 8, 6);
    b.lathe([[0, -0.262], [0.007, -0.24], [0.013, -0.215], [0.01, -0.196], [0, -0.194]], 0xff9a1f, false, 9).lathe([[0, -0.236], [0.004, -0.222], [0.006, -0.208], [0, -0.198]], 0xffe27a, false, 8);
  },
};

/** What's swung, not aimed. */
const SWUNG = new Set(WEAPONS.filter((w) => w.slot === "melee").map((w) => w.id));
/** A grip with its outline: what's cut by three planes across it, as far out as `reach` from its middle. */
function gripped(all: G[], grip: Omit<Grip, "round">, reach: number, left = false): Grip {
  const [cx, cy, cz] = grip.at, l = Math.hypot(...grip.along), [ax, ay, az] = grip.along.map((v) => v / l), out: number[] = [];
  for (const g of all) {
    const p = g.getAttribute("position").array;
    for (let i = 0; i < p.length; i += 9) for (const off of [-0.022, 0, 0.022]) for (let k = 0; k < 3; k++) {
      const a = i + 3 * k, b = i + 3 * ((k + 1) % 3);
      const da = (p[a] - cx) * ax + (p[a + 1] - cy) * ay + (p[a + 2] - cz) * az - off, db = (p[b] - cx) * ax + (p[b + 1] - cy) * ay + (p[b + 2] - cz) * az - off;
      if (da > 0 === db > 0) continue;
      const t = da / (da - db), x = p[a] + (p[b] - p[a]) * t, y = p[a + 1] + (p[b + 1] - p[a + 1]) * t, z = p[a + 2] + (p[b + 2] - p[a + 2]) * t;
      if (Math.hypot(x - cx - ax * off, y - cy - ay * off, z - cz - az * off) < reach) out.push(x - ax * off, y - ay * off, z - az * off);
    }
  }
  return { ...grip, round: outline(out, grip, left) };
}

const METAL = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.55 });
const MATTE = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 });
type Made = { metal?: G; matte?: G; fore?: number; grip: Grip; other?: Grip; butt: number; muzzle?: [number, number, number] };
const made = new Map<string, Made>();
/** The middle of its front end, where a shot leaves it (its barrel's along -z). */
function frontOf(all: G[]): [number, number, number] {
  const box = new THREE.Box3(), at = new THREE.Vector3(), front = new THREE.Vector3();
  for (const g of all) box.union(new THREE.Box3().setFromBufferAttribute(g.getAttribute("position") as THREE.BufferAttribute));
  const least = box.min.z;
  box.makeEmpty();
  for (const g of all) {
    const p = g.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) if (at.fromBufferAttribute(p, i).z < least + 0.012) box.expandByPoint(at);
  }
  box.getCenter(front);
  return [front.x, front.y, least];
}
/** Each made once, the first time it's wanted. */
function make(id: string): Made | undefined {
  if (id === "fists") return undefined;
  let kept = made.get(id);
  if (!kept) {
    const b = new Bench();
    (MAKE[id] ?? MAKE.crowbar)(b);
    const one = (all: G[]) => (all.length ? mergeGeometries(all) : undefined);
    const [f, y, lean] = b.held ?? [0, 0, 0], all = [...b.metal, ...b.matte].filter((g) => !b.aside.has(g)), swung = SWUNG.has(id);
    // the palm against its right side, turned in a little behind it; the thumb's side up, or towards the business end of what's swung
    const grip = gripped(all, { at: [0, y, -f], along: swung ? [0, -1, 0] : [0, Math.cos(lean), -Math.sin(lean)], palm: [-1, 0, 0], slant: swung ? 0.3 : 0, trigger: b.pull }, swung ? 0.1 : 0.05);
    const other = b.fore === undefined ? undefined
      : b.post ? gripped(all, { at: [0, 0.0, -b.fore], along: [0, 1, 0], palm: [0.8, 0, 0.6] }, 0.04, true)
      // (from under it: the fingers up its far side and a little forward, the thumb up the near one)
      : gripped(all, { at: [0, 0.045, -b.fore], along: [0, 0, -1], palm: [-0.55, 0.83, 0], slant: -0.5, seat: 0.86 }, 0.07, true);
    made.set(id, (kept = { metal: one(b.metal), matte: one(b.matte), muzzle: swung ? undefined : frontOf(all), fore: b.fore, grip, other, butt: all.reduce((far, g) => { const p = g.getAttribute("position").array; for (let i = 2; i < p.length; i += 3) far = Math.max(far, p[i]); return far; }, 0) }));
  }
  return kept;
}

/** A model of weapon `id` to hold, or undefined for bare fists. `userData.grip` and `other`: how each hand holds it (npc/hands.ts), the other only if it takes two; `fore`: how far along that one is; `butt`: how far back it goes. */
export function buildWeaponMesh(id: string): THREE.Group | undefined {
  const parts = make(id);
  if (!parts) return undefined;
  const g = new THREE.Group();
  g.name = `weapon:${id}`;
  g.userData.fore = parts.fore;
  g.userData.grip = parts.grip;
  g.userData.other = parts.other;
  g.userData.butt = parts.butt;
  g.userData.muzzle = parts.muzzle;
  for (const [shape, material] of [[parts.metal, METAL], [parts.matte, MATTE]] as const) {
    if (!shape) continue;
    const mesh = new THREE.Mesh(shape, material);
    mesh.castShadow = true;
    g.add(mesh);
  }
  return g;
}

/** All of weapon `id` in one piece, its colours on its points: to draw many of (npc/human.ts). */
export function weaponGeometry(id: string): G | undefined {
  const parts = make(id);
  return parts && mergeGeometries([parts.metal, parts.matte].filter((g): g is G => !!g));
}

/** Where the barrel ends, in the world, of the gun that's in `whose` hand (or of the gun itself); undefined if there's none. */
export function muzzleOf(whose: THREE.Object3D): THREE.Vector3 | undefined {
  let gun: THREE.Object3D | undefined;
  whose.traverseVisible((o) => { if (o.userData.muzzle) gun ??= o; });
  return gun?.localToWorld(new THREE.Vector3(...(gun.userData.muzzle as [number, number, number])));
}
