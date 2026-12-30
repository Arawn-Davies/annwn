/**
 * What's on a shop's shelves under ERYRI: packets, tins, jars, bottles and bags the size they really are, each with its
 * own printed front. The names are all made up. The prints are one picture (public/goods.jpg, drawn by scripts/goods.ts),
 * a square cell each; a point's colour says which cell and where in it (`GOODS_GLSL`), so a whole shop's goods are one
 * mesh, in both versions. Classic's shelves are shopThings.ts's plain blocks, as they were.
 */
export const GOODS_ACROSS = 10; // cells along the picture, and down it
export const PLAIN_CELL = GOODS_ACROSS * GOODS_ACROSS - 1; // the last: plain colours, 8 by 8
/** The colours in it, for caps, lids, glass and what's in a bottle. */
export const PLAIN = {
  white: 0xf1f1ec, black: 0x1c1d20, tinplate: 0xb9bec2, red: 0xb8281f, blue: 0x24509a, green: 0x2f7a3f, yellow: 0xe8c22c, orange: 0xe07a22,
  brown: 0x4a2716, amber: 0x7a4313, bottleGreen: 0x1f3d29, clear: 0xb8cfd6, water: 0xa9cdd9, cola: 0x2a120a, orangeade: 0xe5791a, lemon: 0xdde3b4, milk: 0xf6f4ea,
  wine: 0x3a0d18, straw: 0xd8c87a, whisky: 0xa8611c, jam: 0x7c1420, honey: 0xc98518, coffee: 0x3a2113, sauce: 0xa3260f, pickle: 0x5a3a1c, gold: 0xc8a24a, pink: 0xd98aa0,
  teal: 0x2f8f8c, purple: 0x5e3a86, cream: 0xe9dfc6, paper: 0xddd8ca, grey: 0x7d8489,
} as const;
export type Plain = keyof typeof PLAIN;
const PLAINS = Object.keys(PLAIN) as Plain[];

/**
 * `box`: w, h, d. `bag`: the same, but it bulges. `flat`: a magazine, leaning back. `tin` and `can`: w across, h high,
 * the print all round. `jar`: the print a band round it, `of` what shows above and below, `cap` its lid. `bottle`: as
 * a jar, with shoulders and a neck.
 */
export type Good = { kind: "box" | "bag" | "flat" | "tin" | "can" | "jar" | "bottle"; w: number; h: number; d: number; of?: Plain; cap?: Plain };
const box = (w: number, h: number, d: number): Good => ({ kind: "box", w, h, d });
const bag = (w: number, h: number, d: number): Good => ({ kind: "bag", w, h, d });
const flat = (w: number, h: number): Good => ({ kind: "flat", w, h, d: 0.012 });
const tin = (w: number, h: number): Good => ({ kind: "tin", w, h, d: w });
const can = (w: number, h: number): Good => ({ kind: "can", w, h, d: w });
const jar = (w: number, h: number, of: Plain, cap: Plain): Good => ({ kind: "jar", w, h, d: w, of, cap });
const bottle = (w: number, h: number, of: Plain, cap: Plain): Good => ({ kind: "bottle", w, h, d: w, of, cap });

/** Each in its cell, in this order (a new one goes at the end, and scripts/goods.ts draws the picture again). */
export const GOODS = {
  cornflakes: box(0.19, 0.28, 0.07), muesli: box(0.19, 0.27, 0.07), hoops: box(0.19, 0.28, 0.07), oats: box(0.15, 0.23, 0.08), tea: box(0.15, 0.13, 0.08),
  crackers: box(0.2, 0.08, 0.07), shortbread: box(0.17, 0.12, 0.05), baraBrith: box(0.2, 0.09, 0.09), washing: box(0.17, 0.24, 0.09), tablets: box(0.17, 0.2, 0.07),
  fishFingers: box(0.2, 0.14, 0.05), pizza: box(0.27, 0.27, 0.04), rice: bag(0.13, 0.2, 0.06), penne: bag(0.15, 0.23, 0.07), flour: box(0.11, 0.17, 0.08),
  sugar: box(0.1, 0.15, 0.07), readySalted: bag(0.16, 0.22, 0.06), cheeseOnion: bag(0.16, 0.22, 0.06), saltVinegar: bag(0.16, 0.22, 0.06), chilli: bag(0.16, 0.22, 0.06),
  peanuts: bag(0.12, 0.17, 0.04), toffees: bag(0.14, 0.19, 0.05), mints: bag(0.13, 0.17, 0.04), beans: tin(0.075, 0.11), tomatoSoup: tin(0.075, 0.11),
  tomatoes: tin(0.075, 0.11), sweetcorn: tin(0.075, 0.095), tuna: tin(0.085, 0.045), peaches: tin(0.075, 0.11), dogFood: tin(0.085, 0.12),
  peas: tin(0.075, 0.11), custard: tin(0.075, 0.11), jam: jar(0.07, 0.115, "jam", "red"), marmalade: jar(0.07, 0.115, "honey", "gold"), honey: jar(0.07, 0.11, "honey", "yellow"),
  coffee: jar(0.085, 0.15, "coffee", "brown"), pastaSauce: jar(0.078, 0.15, "sauce", "green"), pickle: jar(0.075, 0.13, "pickle", "black"), mayo: jar(0.075, 0.14, "cream", "blue"), ketchup: bottle(0.07, 0.21, "red", "white"),
  cola: bottle(0.09, 0.31, "cola", "red"), orangeade: bottle(0.09, 0.31, "orangeade", "orange"), lemonade: bottle(0.09, 0.31, "lemon", "green"), water: bottle(0.066, 0.22, "water", "blue"), squash: bottle(0.085, 0.28, "orangeade", "white"),
  colaCan: can(0.066, 0.116), energy: can(0.056, 0.14), lager: can(0.066, 0.15), ale: bottle(0.062, 0.24, "amber", "gold"), cider: bottle(0.064, 0.25, "bottleGreen", "red"),
  redWine: bottle(0.075, 0.31, "wine", "black"), whiteWine: bottle(0.075, 0.31, "straw", "cream"), whisky: bottle(0.08, 0.28, "whisky", "black"), gin: bottle(0.08, 0.27, "clear", "teal"), milk: bottle(0.1, 0.25, "milk", "green"),
  juice: box(0.07, 0.22, 0.07), bleach: bottle(0.085, 0.27, "blue", "yellow"), washingUp: bottle(0.07, 0.22, "green", "white"), toiletRoll: bag(0.23, 0.21, 0.12), kitchenRoll: bag(0.23, 0.24, 0.12),
  shampoo: bottle(0.062, 0.2, "teal", "white"), toothpaste: box(0.19, 0.045, 0.04), painkillers: box(0.1, 0.055, 0.02), plasters: box(0.12, 0.08, 0.03), coughSyrup: bottle(0.055, 0.14, "amber", "white"),
  vitamins: jar(0.06, 0.1, "white", "orange"), sunCream: bottle(0.06, 0.18, "yellow", "orange"), soap: box(0.09, 0.06, 0.05), bulbs: box(0.07, 0.11, 0.07), batteries: box(0.1, 0.13, 0.02),
  screws: box(0.13, 0.08, 0.08), glue: box(0.05, 0.16, 0.04), tape: box(0.12, 0.12, 0.05), paintWhite: tin(0.17, 0.19), paintBlue: tin(0.17, 0.19),
  paintGreen: tin(0.17, 0.19), varnish: tin(0.11, 0.13), engineOil: box(0.17, 0.27, 0.09), screenwash: bottle(0.15, 0.3, "blue", "yellow"), newspaper: flat(0.29, 0.37),
  tabloid: flat(0.27, 0.35), magWalks: flat(0.21, 0.28), magCars: flat(0.21, 0.28), magFood: flat(0.21, 0.28), magGarden: flat(0.21, 0.28),
  magRugby: flat(0.21, 0.28), chocMilk: box(0.16, 0.075, 0.012), chocDark: box(0.16, 0.075, 0.012), chocOrange: box(0.16, 0.075, 0.012), loafWhite: bag(0.13, 0.16, 0.12),
  loafBrown: bag(0.13, 0.16, 0.12), eggs: box(0.2, 0.07, 0.1), butter: box(0.11, 0.06, 0.06), cheese: box(0.12, 0.08, 0.05), yoghurt: tin(0.09, 0.1),
  noodles: tin(0.1, 0.11), biscuits: box(0.2, 0.07, 0.07), birdSeed: bag(0.22, 0.32, 0.09), candles: jar(0.08, 0.09, "cream", "gold"),
} satisfies Record<string, Good>;
export type GoodName = keyof typeof GOODS;
export const GOOD_NAMES = Object.keys(GOODS) as GoodName[];

/** What goes together on a shelf, by the shop it's in: each bay of shelves is one of these. */
const TINS: GoodName[] = ["beans", "tomatoSoup", "tomatoes", "sweetcorn", "peas", "tuna", "peaches", "custard", "dogFood"];
const BREAKFAST: GoodName[] = ["cornflakes", "muesli", "hoops", "oats", "tea", "coffee", "honey", "jam", "marmalade"];
const CUPBOARD: GoodName[] = ["rice", "penne", "flour", "sugar", "pastaSauce", "ketchup", "mayo", "pickle", "noodles", "oats"];
const TREATS: GoodName[] = ["readySalted", "cheeseOnion", "saltVinegar", "chilli", "peanuts", "toffees", "mints", "shortbread", "biscuits", "baraBrith", "crackers", "chocMilk", "chocDark", "chocOrange"];
const HOUSE: GoodName[] = ["washing", "tablets", "bleach", "washingUp", "toiletRoll", "kitchenRoll", "bulbs", "batteries", "candles", "soap"];
const POP: GoodName[] = ["cola", "orangeade", "lemonade", "water", "squash", "colaCan", "energy"];
const CHILLED: GoodName[] = ["milk", "juice", "butter", "cheese", "yoghurt", "eggs", "fishFingers", "pizza", "milk", "colaCan", "water"];
const WINES: GoodName[] = ["redWine", "whiteWine", "redWine", "whisky", "gin", "whiteWine"];
const BEERS: GoodName[] = ["ale", "cider", "lager", "ale", "lager"];
const BATHROOM: GoodName[] = ["shampoo", "soap", "toothpaste", "sunCream", "toiletRoll", "candles"];
const MEDICINE: GoodName[] = ["painkillers", "plasters", "coughSyrup", "vitamins", "toothpaste"];
const TOOLS: GoodName[] = ["screws", "glue", "tape", "bulbs", "batteries", "varnish"];
export const PAINTS: GoodName[] = ["paintWhite", "paintBlue", "paintGreen", "varnish"];
const MOTOR: GoodName[] = ["engineOil", "screenwash", "batteries", "bulbs", "tape"];
const PETS: GoodName[] = ["dogFood", "birdSeed"];
const GROCER = [BREAKFAST, TINS, CUPBOARD, TREATS, HOUSE, BATHROOM, TINS, TREATS, PETS];
const BAYS: Record<string, GoodName[][]> = {
  supermarket: [...GROCER, WINES, BEERS], shop: GROCER, petrol: [TREATS, MOTOR, TREATS, HOUSE, BREAKFAST], offlicence: [WINES, BEERS, WINES, TREATS], chemist: [MEDICINE, BATHROOM, MEDICINE],
  hardware: [TOOLS, PAINTS, HOUSE], butcher: [CUPBOARD, TINS], pawn: [TOOLS], baker: [TREATS],
};
export const CHILL: Record<string, GoodName[][]> = { offlicence: [BEERS, WINES, POP], petrol: [POP, CHILLED], butcher: [CHILLED], supermarket: [CHILLED, POP, CHILLED] };
/** What's in the `n`th bay of a shop for `use`; `cold`: of its fridges. */
export function bayOf(use: string, n: number, cold = false): GoodName[] {
  const from = cold ? (CHILL[use] ?? [POP, CHILLED]) : (BAYS[use] ?? GROCER);
  return from[((n % from.length) + from.length) % from.length];
}

const cellOf = (name: GoodName) => GOOD_NAMES.indexOf(name);
/** A point's colour: `u`, `v` in the print (v up), and how bright, 0 to 1. */
export const printed = (cell: number, u: number, v: number, bright = 0.5): [number, number, number] => [u, v, cell + 0.1 + 0.8 * bright];
/** A point that's all one of PLAIN's colours. */
export const plain = (of: Plain, bright = 0.5): [number, number, number] => {
  const k = PLAINS.indexOf(of);
  return printed(PLAIN_CELL, ((k % 8) + 0.5) / 8, 1 - (Math.floor(k / 8) + 0.5) / 8, bright);
};
export const plainAt = (k: number) => PLAIN[PLAINS[k]];

/** A shape's points: nine numbers each (place, normal, colour as `printed`), and its triangles. Its foot's middle at the origin, its front to +z. */
export type Shape = { points: number[]; faces: number[] };
type V3 = readonly [number, number, number];

function make(name: GoodName, plainer: boolean): Shape {
  const { kind, w, h, d, of, cap } = GOODS[name] as Good, cell = cellOf(name);
  const points: number[] = [], faces: number[] = [];
  const point = (p: V3, n: V3, c: readonly [number, number, number]) => (points.push(...p, ...n, ...c), points.length / 9 - 1);
  const quad = (at: readonly [V3, V3, V3, V3], n: V3, c: readonly (readonly [number, number, number])[]) => {
    const k = point(at[0], n, c[0]);
    for (let i = 1; i < 4; i++) point(at[i], n, c[i]);
    faces.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  /** Round, from (r0, y0) up to (r1, y1): its front half, or all of it. */
  const round = (r0: number, y0: number, r1: number, y1: number, all: boolean, colour: (across: number, up: number) => [number, number, number]) => {
    const sides = plainer ? 2 : all ? 8 : 5, span = all && !plainer ? Math.PI * 2 : Math.PI * (plainer ? 0.9 : 1.06), lean = (r0 - r1) / Math.hypot(r0 - r1, y1 - y0 || 1e-6), out = Math.sqrt(1 - lean * lean);
    const first = points.length / 9;
    for (let i = 0; i <= sides; i++) {
      const t = i / sides, a = (t - 0.5) * span, x = Math.sin(a), z = Math.cos(a), n: V3 = [x * out, lean, z * out];
      point([x * r0, y0, z * r0], n, colour(0.5 + a / Math.PI, 0));
      point([x * r1, y1, z * r1], n, colour(0.5 + a / Math.PI, 1));
      if (i < sides) faces.push(first + i * 2, first + i * 2 + 2, first + i * 2 + 3, first + i * 2, first + i * 2 + 3, first + i * 2 + 1);
    }
  };
  const lid = (r: number, y: number, c: [number, number, number]) => {
    const first = points.length / 9;
    for (let i = 0; i < 6; i++) point([Math.sin((i / 6) * Math.PI * 2) * r, y, Math.cos((i / 6) * Math.PI * 2) * r], [0, 1, 0], c);
    for (let i = 1; i < 5; i++) faces.push(first, first + i, first + i + 1);
  };
  const r = w / 2, x = w / 2, z = d / 2;
  if (kind === "box" || kind === "flat") {
    const back = kind === "flat" ? h * 0.22 : 0; // (a magazine leans against the rack)
    const n: V3 = kind === "flat" ? [0, 0.215, 0.977] : [0, 0, 1];
    quad([[-x, 0, z], [x, 0, z], [x, h, z - back], [-x, h, z - back]], n, [printed(cell, 0, 0), printed(cell, 1, 0), printed(cell, 1, 1), printed(cell, 0, 1)]);
    if (kind === "box" && plainer) quad([[-x, h, z], [x, h, z], [x, h, -z], [-x, h, -z]], [0, 1, 0], [printed(cell, 0, 0.97), printed(cell, 1, 0.97), printed(cell, 1, 0.97), printed(cell, 0, 0.97)]);
    else if (kind === "box") {
      // (its sides and its top go on from the edge of its front)
      const side = (e: number) => { const u = e < 0 ? 0.03 : 0.97; return [printed(cell, u, 0, 0.42), printed(cell, u, 0, 0.42), printed(cell, u, 1, 0.42), printed(cell, u, 1, 0.42)]; };
      quad([[-x, 0, -z], [-x, 0, z], [-x, h, z], [-x, h, -z]], [-1, 0, 0], side(-1));
      quad([[x, 0, z], [x, 0, -z], [x, h, -z], [x, h, z]], [1, 0, 0], side(1));
      quad([[-x, h, z], [x, h, z], [x, h, -z], [-x, h, -z]], [0, 1, 0], [printed(cell, 0, 0.97), printed(cell, 1, 0.97), printed(cell, 1, 0.97), printed(cell, 0, 0.97)]);
    }
  } else if (kind === "bag") {
    // (filled out in the middle, shut flat at its top and its foot)
    const across = plainer ? 2 : 4, up = plainer ? 1 : 3;
    for (let j = 0; j <= up; j++) for (let i = 0; i <= across; i++) {
      const u = i / across, v = j / up, round1 = Math.sin(Math.PI * u), tall = 0.35 + 0.65 * Math.sin(Math.PI * (0.12 + 0.76 * v));
      const nx = -Math.cos(Math.PI * u) * 0.75, ny = (v - 0.45) * 0.8, k = 1 / Math.hypot(nx, ny, 1);
      point([(u - 0.5) * w, v * h, -z + d * (0.15 + 0.85 * Math.sqrt(round1) * tall)], [nx * k, ny * k, k], printed(cell, u, v));
      if (i < across && j < up) { const a = j * (across + 1) + i, b = a + across + 1; faces.push(a, a + 1, b + 1, a, b + 1, b); }
    }
  } else if (kind === "tin" || kind === "can") {
    const rim = Math.min(0.006, h * 0.05), metal = plain("tinplate", 0.6);
    if (plainer) {
      round(r, 0, r, h, false, (u, v) => printed(cell, u, v));
      lid(r, h, metal);
    } else if (kind === "can") {
      round(r, 0, r, h * 0.93, false, (u, v) => printed(cell, u, v));
      round(r, h * 0.93, r * 0.86, h, true, () => metal);
      lid(r * 0.86, h, metal);
    } else {
      round(r, rim, r, h - rim, false, (u, v) => printed(cell, u, v));
      round(r * 1.02, h - rim, r * 1.02, h, false, () => metal);
      round(r * 1.02, 0, r * 1.02, rim, false, () => metal);
      lid(r * 1.01, h, metal);
    }
  } else if (kind === "jar") {
    const top = h * 0.84, glass = plain(of!);
    round(r, 0, r, h * 0.16, false, () => glass);
    round(r * 1.01, h * 0.16, r * 1.01, h * 0.66, false, (u, v) => printed(cell, u, v));
    round(r, h * 0.66, r * 0.88, top, true, () => glass);
    round(r * 0.9, top, r * 0.9, h, true, () => plain(cap!));
    lid(r * 0.9, h, plain(cap!, 0.6));
  } else {
    const glass = plain(of!), shoulder = h * 0.62, neck = h * 0.8;
    round(r, 0, r, h * 0.12, false, () => glass);
    round(r * 1.01, h * 0.12, r * 1.01, h * 0.52, false, (u, v) => printed(cell, u, v));
    round(r, h * 0.52, r, shoulder, false, () => glass);
    round(r, shoulder, r * 0.36, neck, true, () => glass);
    round(r * 0.34, neck, r * 0.32, h * 0.92, true, () => glass);
    round(r * 0.4, h * 0.92, r * 0.4, h, true, () => plain(cap!));
    lid(r * 0.4, h, plain(cap!, 0.6));
  }
  return { points, faces };
}
const made = [new Map<GoodName, Shape>(), new Map<GoodName, Shape>()];
/** `plainer`: with fewer sides, for a hall with miles of shelves. */
export function shapeOf(name: GoodName, plainer = false): Shape {
  const of = made[plainer ? 1 : 0];
  let s = of.get(name);
  if (!s) of.set(name, (s = make(name, plainer)));
  return s;
}
/** A point's colour out of the picture, for both versions' shaders: `c` as `printed` packed it. */
export const GOODS_GLSL = `
vec3 goodsColour(sampler2D goods, vec3 c) {
  float cell = floor(c.z), bright = 0.68 + 0.5 * (fract(c.z) - 0.1) / 0.8;
  vec2 in1 = fract(c.xy * 0.99999), across = abs(in1 - 0.5);
  vec2 at = (vec2(mod(cell, ${GOODS_ACROSS}.0), floor(cell / ${GOODS_ACROSS}.0)) + clamp(vec2(in1.x, 1.0 - in1.y), 0.012, 0.988)) / ${GOODS_ACROSS}.0;
  // (its own size of it, not the leap from one to the next beside it)
  vec3 inks = textureGrad(goods, at, dFdx(c.xy) / ${GOODS_ACROSS}.0, dFdy(c.xy) / ${GOODS_ACROSS}.0).rgb;
  // the dark between one and the next, and a little shade at every edge
  float edge = smoothstep(0.455, 0.5, max(across.x, across.y * 0.985));
  return inks * bright * (cell > ${PLAIN_CELL}.0 - 0.5 ? 1.0 : 1.0 - 0.34 * edge);
}
`;
