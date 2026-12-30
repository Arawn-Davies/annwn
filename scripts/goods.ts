// Draws public/goods.jpg: the printed fronts of everything on the shops' shelves (src/world/goods.ts), a cell each.
//   node scripts/goods.ts            (macOS, with Chrome: it draws the page this writes, and sips makes the JPEG)
// Every name and picture on them is made up here: nobody's brand, and nobody's artwork.
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { GOODS, GOODS_ACROSS, GOOD_NAMES, PLAIN, PLAIN_CELL, type Good, type GoodName } from "../src/world/goods.ts";

/** Its ground (one colour, or two down it), what it's called, in what ink, a line under that, a picture, and the band behind the name. */
export type Art = { ground: string[]; name: string[]; ink?: string; line?: string; picture?: string; tint?: string; band?: string; look?: "pack" | "label" | "magazine" | "paper" | "wine"; font?: string };
const a = (ground: string, name: string, picture: string, tint: string, more: Partial<Art> = {}): Art => ({ ground: ground.split(">"), name: name.split("|"), picture, tint, ...more });

export const ART: Record<GoodName, Art> = {
  cornflakes: a("#f6c637>#f09a1c", "BORE|DA", "bowl", "#f0a92c", { ink: "#b3201b", line: "CORN FLAKES", band: "#fff6dc" }),
  muesli: a("#e8d9b8>#c9a56a", "MYNYDD|MUESLI", "hills", "#6f8f4a", { ink: "#4a2f18", line: "fruit, nuts and oats" }),
  hoops: a("#6a2f8a>#3f1a5c", "CHOCO|HOOPS", "hoops", "#8a4a22", { ink: "#ffd83a", line: "a chocolatey crunch" }),
  oats: a("#24508c>#17335c", "UWD", "wheat", "#e8c66a", { ink: "#ffffff", line: "PORRIDGE OATS 1kg" }),
  tea: a("#b3261e>#7f1713", "PANED", "cup", "#f4e6c8", { ink: "#ffe9b0", line: "80 TEA BAGS" }),
  crackers: a("#f4ecd8", "CREAM CRACKERS", "wheat", "#c98f3a", { ink: "#1f4a86", band: "#e2b552" }),
  shortbread: a("#8c1f2a>#5f121b", "SHORTBREAD", "tartan", "#d8a24a", { ink: "#f7e3b2", line: "all butter fingers" }),
  baraBrith: a("#2f5a3c>#1d3b27", "BARA BRITH", "loaf", "#6a3a1c", { ink: "#fff1cf", line: "a rich fruit tea loaf" }),
  washing: a("#1c6fc0>#0f3f86", "GWYN", "bubbles", "#9fd8f4", { ink: "#ffffff", line: "BIO WASHING POWDER", band: "#e23a2c" }),
  tablets: a("#d9eef7>#8fc6de", "SPARKLE", "stars", "#2f7fb8", { ink: "#174a86", line: "40 dishwasher tablets" }),
  fishFingers: a("#1f8fb0>#0d4f78", "FISH FINGERS", "fish", "#f6d27a", { ink: "#ffffff", line: "10 from the bay" }),
  pizza: a("#2b2b2e", "MARGHERITA", "pizza", "#c8322a", { ink: "#ffffff", line: "stone baked" }),
  rice: a("#f7f3e6", "LONG GRAIN", "grains", "#d9c79a", { ink: "#2f7a4a", line: "RICE 1kg", band: "#f2c33a" }),
  penne: a("#1f4f94", "PENNE", "pasta", "#f0c45a", { ink: "#ffffff", line: "durum wheat pasta" }),
  flour: a("#f3efe2", "PLAIN|FLOUR", "wheat", "#c89a4a", { ink: "#a3281f", line: "stoneground 1.5kg" }),
  sugar: a("#fafafa", "SIWGR", "stars", "#3a78c0", { ink: "#1f4f94", line: "granulated sugar 1kg", band: "#cfe3f4" }),
  readySalted: a("#c22a22>#8f1512", "CREISION", "crisps", "#f3cf6a", { ink: "#ffffff", line: "ready salted", band: "#7a100d" }),
  cheeseOnion: a("#2f8a46>#17552a", "CREISION", "crisps", "#f3cf6a", { ink: "#ffffff", line: "cheese and onion", band: "#134522" }),
  saltVinegar: a("#2a62b4>#163a78", "CREISION", "crisps", "#f3cf6a", { ink: "#ffffff", line: "salt and vinegar", band: "#0f2c5c" }),
  chilli: a("#7a2a86>#47134f", "CREISION", "crisps", "#f3a04a", { ink: "#ffffff", line: "sweet chilli", band: "#350c3c" }),
  peanuts: a("#143a70", "PEANUTS", "nuts", "#d9a45a", { ink: "#ffd23a", line: "salted" }),
  toffees: a("#d8a23a>#a8701c", "TAFFI", "sweets", "#7a3f16", { ink: "#5a2a0e", line: "treacle toffees" }),
  mints: a("#e6f6ee>#9fd9bd", "MINTYS", "sweets", "#ffffff", { ink: "#1f7a52", line: "extra strong mints" }),
  beans: a("#1f8f9a", "BAKED|BEANS", "beans", "#d9652a", { ink: "#ffffff", line: "in tomato sauce", look: "label" }),
  tomatoSoup: a("#c22a20", "TOMATO|SOUP", "tomato", "#e0432e", { ink: "#ffffff", line: "cream of", look: "label", band: "#f4ead2" }),
  tomatoes: a("#f0e6cc", "CHOPPED|TOMATOES", "tomato", "#cf2f22", { ink: "#a3201a", look: "label" }),
  sweetcorn: a("#2f7f42", "SWEET|CORN", "corn", "#f4cd38", { ink: "#ffe45a", look: "label" }),
  tuna: a("#163f80", "TUNA CHUNKS", "fish", "#9fc6e4", { ink: "#ffffff", look: "label" }),
  peaches: a("#f4a84a", "PEACH|SLICES", "peach", "#f07a3a", { ink: "#8a2f10", line: "in juice", look: "label" }),
  dogFood: a("#8a5a24", "GELERT", "paw", "#f4e2b8", { ink: "#ffffff", line: "beef in gravy", look: "label" }),
  peas: a("#dfeccf", "MUSHY|PEAS", "peas", "#5f9a34", { ink: "#2a6a22", look: "label" }),
  custard: a("#f7dc6a", "CWSTARD", "cup", "#f4c430", { ink: "#2a4a94", line: "ready to eat", look: "label" }),
  jam: a("#fdf8ec", "STRAWBERRY|JAM", "berries", "#c8243a", { ink: "#9a1a2c", look: "label" }),
  marmalade: a("#fdf8ec", "MARMALADE", "orange", "#ee8a1c", { ink: "#a8520c", line: "thick cut", look: "label" }),
  honey: a("#fff2c8", "MÊL", "bee", "#e0a01c", { ink: "#7a4a0c", line: "heather honey", look: "label" }),
  coffee: a("#7a1f1a", "COFI", "cup", "#e8d0a0", { ink: "#ffe2a4", line: "rich roast instant", look: "label" }),
  pastaSauce: a("#f3ead0", "TOMATO|& BASIL", "tomato", "#cf2f22", { ink: "#2f6a34", line: "pasta sauce", look: "label" }),
  pickle: a("#3a2a1a", "PICKLE", "onion", "#d8b87a", { ink: "#f4dca0", line: "sweet and chunky", look: "label" }),
  mayo: a("#ffffff", "MAYO", "egg", "#f4c63a", { ink: "#1f4f94", line: "real mayonnaise", look: "label", band: "#bfe0f2" }),
  ketchup: a("#fdfbf4", "KETCHUP", "tomato", "#d0281e", { ink: "#a81f18", look: "label" }),
  cola: a("#4a1c10>#2a0e08", "KOLA", "bubbles", "#e8a04a", { ink: "#ffcf7a", line: "2 litres", look: "label" }),
  orangeade: a("#f07a1a", "OREN", "orange", "#ffb03a", { ink: "#ffffff", line: "orangeade", look: "label" }),
  lemonade: a("#f4e23a", "LEMWN", "lemon", "#fff08a", { ink: "#1f6a34", line: "lemonade", look: "label" }),
  water: a("#d9eefa", "DŴR", "hills", "#4a8fc0", { ink: "#174a86", line: "spring water", look: "label" }),
  squash: a("#f7a02a", "ORANGE|SQUASH", "orange", "#ffcf4a", { ink: "#ffffff", line: "no added sugar", look: "label" }),
  colaCan: a("#4a1c10>#2a0e08", "KOLA", "bubbles", "#e8a04a", { ink: "#ffcf7a", look: "label" }),
  energy: a("#24408c>#3a1f6a", "MELLT", "bolt", "#ffd23a", { ink: "#ffffff", line: "energy", look: "label" }),
  lager: a("#e9ecee>#aeb6bc", "LAGER", "hops", "#3f7a3a", { ink: "#17355e", line: "4% vol", look: "label" }),
  ale: a("#f0dfb0", "CWRW|CASTELL", "castle", "#6a3a1a", { ink: "#5a1f14", line: "ruby ale", look: "label" }),
  cider: a("#f6ecc8", "SEIDR", "apple", "#b8322a", { ink: "#2f5a24", line: "medium dry", look: "label" }),
  redWine: a("#f5efdf", "Clos Ddu", "vines", "#5a1626", { ink: "#3a0f1a", line: "Merlot", look: "wine" }),
  whiteWine: a("#f7f5ea", "Clos Gwyn", "vines", "#8a9a4a", { ink: "#3a4a24", line: "Sauvignon Blanc", look: "wine" }),
  whisky: a("#1c1a18", "Yr Hen Ddraig", "castle", "#c8a24a", { ink: "#e2c06a", line: "single malt, 10 years", look: "wine" }),
  gin: a("#e4f0ee", "Jin y Môr", "waves", "#2f8f8c", { ink: "#1a4a4c", line: "coastal gin", look: "wine" }),
  milk: a("#ffffff", "LLAETH", "cow", "#2a2a2c", { ink: "#2f7a3f", line: "semi skimmed 2 litres", look: "label", band: "#cfe8c8" }),
  juice: a("#fff6e0", "SUDD", "orange", "#f08a1c", { ink: "#d0560c", line: "pure orange juice" }),
  bleach: a("#f4e03a", "BLEACH", "drops", "#1f5fb0", { ink: "#1c3f86", line: "thick, kills germs", look: "label" }),
  washingUp: a("#ffffff", "SEBON", "bubbles", "#6ac07a", { ink: "#2f7a3f", line: "washing up liquid", look: "label" }),
  toiletRoll: a("#dfeaf6", "CWMWL", "rolls", "#ffffff", { ink: "#3a62a4", line: "9 soft rolls" }),
  kitchenRoll: a("#eaf4e2", "SYCHU", "rolls", "#ffffff", { ink: "#3f7a34", line: "kitchen towel" }),
  shampoo: a("#eafaf8", "TONNAU", "waves", "#2f9a98", { ink: "#17605e", line: "shampoo", look: "label" }),
  toothpaste: a("#ffffff", "FRESH MINT", "swirl", "#2a9ad0", { ink: "#c2261e", band: "#d9f0fa" }),
  painkillers: a("#ffffff", "PARACETAMOL", "cross", "#2f8f4a", { ink: "#17355e", line: "16 tablets 500mg" }),
  plasters: a("#f6d9b8", "PLASTERS", "cross", "#c22a22", { ink: "#8a2a1c", line: "40 assorted" }),
  coughSyrup: a("#ffffff", "COUGH|SYRUP", "drops", "#8a2a5a", { ink: "#7a1f4a", look: "label" }),
  vitamins: a("#f47a1c", "VITAMIN C", "orange", "#ffcf4a", { ink: "#ffffff", line: "60 tablets", look: "label" }),
  sunCream: a("#fff2b8", "HAUL", "sun", "#f4a01c", { ink: "#c8560c", line: "factor 30", look: "label" }),
  soap: a("#e6d9f0>#b8a0d0", "LAVENDER", "flowers", "#7a5aa8", { ink: "#4a2f74", line: "soap" }),
  bulbs: a("#ffd23a>#f0a41c", "GOLAU", "bulb", "#fff6c8", { ink: "#1c1d20", line: "60W" }),
  batteries: a("#1c1d20", "PŴER", "bolt", "#f0a41c", { ink: "#f0a41c", line: "AA x 8" }),
  screws: a("#c8a06a", "WOOD SCREWS", "screw", "#6d7278", { ink: "#2a1c10", line: "4 x 40mm, 200" }),
  glue: a("#d9281e", "GLUD", "drops", "#ffffff", { ink: "#ffffff", line: "sticks" }),
  tape: a("#24508c", "DUCT TAPE", "hoops", "#b8bec4", { ink: "#ffffff", line: "50 metres" }),
  paintWhite: a("#ffffff", "MATT|EMULSION", "brush", "#f2f0e6", { ink: "#24508c", line: "Eira white 2.5 litres", look: "label", band: "#d8dee4" }),
  paintBlue: a("#ffffff", "MATT|EMULSION", "brush", "#3a78a8", { ink: "#24508c", line: "Bae blue 2.5 litres", look: "label", band: "#3a78a8" }),
  paintGreen: a("#ffffff", "MATT|EMULSION", "brush", "#7a9a5a", { ink: "#24508c", line: "Rhedyn green 2.5 litres", look: "label", band: "#7a9a5a" }),
  varnish: a("#6a3a1a", "VARNISH", "grain", "#c8864a", { ink: "#ffe2b0", line: "clear satin", look: "label" }),
  engineOil: a("#1f2226", "OLEW", "drops", "#e8b02c", { ink: "#ffd23a", line: "5W-30 4 litres", band: "#c22a22" }),
  screenwash: a("#d9eefa", "SCREEN|WASH", "drops", "#2a7ac0", { ink: "#174a86", line: "ready mixed", look: "label" }),
  newspaper: a("#ebe6d8", "Y Dydd", "photo", "#7a8a94", { ink: "#17181a", line: "CASTLE REOPENS AFTER REPAIRS", look: "paper" }),
  tabloid: a("#f1eee6", "THE COAST", "photo", "#5a7a94", { ink: "#ffffff", band: "#c2221c", line: "GULLS STOLE MY CHIPS", look: "paper" }),
  magWalks: a("#7ab0d8>#4a7a3a", "WALKS", "hills", "#3a6a3a", { ink: "#ffffff", line: "20 routes for winter|Boots tested|Free map", look: "magazine" }),
  magCars: a("#3a3f45>#14161a", "MOTORS", "car", "#c8281e", { ink: "#ffd23a", line: "First drive|Used bargains|Van of the year", look: "magazine" }),
  magFood: a("#f4e6d0>#d8a25a", "COOK", "pie", "#a8561c", { ink: "#a3281f", line: "Cawl for a cold night|30 quick suppers", look: "magazine" }),
  magGarden: a("#cfe8b8>#5f9a44", "GARDEN", "flowers", "#d84a7a", { ink: "#245a2a", line: "Bulbs to plant now|Winter colour", look: "magazine" }),
  magRugby: a("#a81c1c>#4a0c0c", "RUGBY", "ball", "#7a3f1c", { ink: "#ffffff", line: "Six Nations preview|The front row", look: "magazine" }),
  chocMilk: a("#1f7f8c", "SIOCLED", "squares", "#8a5228", { ink: "#ffffff", line: "milk chocolate" }),
  chocDark: a("#1f1512", "SIOCLED", "squares", "#3a1f14", { ink: "#e2b45a", line: "dark, 70% cocoa" }),
  chocOrange: a("#d8641a", "SIOCLED", "squares", "#7a3f1c", { ink: "#ffffff", line: "with orange" }),
  loafWhite: a("#f4e2c0", "BARA GWYN", "loaf", "#d8a25a", { ink: "#1f4f94", line: "medium sliced", band: "#ffffff" }),
  loafBrown: a("#d8b888", "BARA BROWN", "loaf", "#8a5228", { ink: "#5a2a0e", line: "wholemeal", band: "#fff1d0" }),
  eggs: a("#b8b0a0", "6 WYAU", "eggs", "#d8a070", { ink: "#3a3228", line: "free range", band: "#f4e8a0" }),
  butter: a("#f0cf4a", "MENYN", "cow", "#ffffff", { ink: "#1f4a86", line: "salted Welsh butter" }),
  cheese: a("#e8b04a", "CHEDDAR", "cheese", "#f4c868", { ink: "#7a1f1a", line: "mature" }),
  yoghurt: a("#ffffff", "IOGWRT", "berries", "#c83a6a", { ink: "#9a1f4a", line: "strawberry", look: "label" }),
  noodles: a("#f0b01c", "NOODLES", "bowl", "#c22a20", { ink: "#a81f18", line: "chicken flavour", look: "label" }),
  biscuits: a("#2a4f94", "DIGESTIVES", "biscuits", "#d8a25a", { ink: "#ffffff" }),
  birdSeed: a("#7ab0c8>#4a7a4a", "BIRD SEED", "bird", "#d8523a", { ink: "#ffffff", line: "for garden birds 5kg" }),
  candles: a("#f4ecd8", "VANILLA", "flame", "#f0a41c", { ink: "#7a5a2a", line: "scented candle", look: "label" }),
};

/** How much of a good its print goes over, in millimetres: a box's front, or half way round a tin or a bottle. */
function sizeOf(g: Good): [number, number] {
  const half = (g.w / 2) * Math.PI;
  const [w, h] = g.kind === "tin" ? [half, g.h * 0.9] : g.kind === "can" ? [half, g.h * 0.93] : g.kind === "jar" ? [half, g.h * 0.5] : g.kind === "bottle" ? [half, g.h * 0.4] : [g.w, g.h];
  return [w * 1000, h * 1000];
}

/* v8 ignore start: all below runs in the page */
/** Draws one, `W` by `H` millimetres. (Run in the page: nothing from outside it.) */
function draw(c: CanvasRenderingContext2D, art: Art, W: number, H: number, seed: number) {
  let s = seed * 7919 + 13;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const TAU = Math.PI * 2, tint = art.tint ?? "#888888", ink = art.ink ?? "#222222";
  const fill = (hex: string) => (c.fillStyle = hex), stroke = (hex: string, w: number) => ((c.strokeStyle = hex), (c.lineWidth = w));
  const shade = (hex: string, k: number) => { const n = parseInt(hex.slice(1), 16), f = (v: number) => Math.max(0, Math.min(255, Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k))); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };
  const disc = (x: number, y: number, r: number, hex: string, ry = r, turn = 0) => { fill(hex); c.beginPath(); c.ellipse(x, y, r, ry, turn, 0, TAU); c.fill(); };
  const ball = (x: number, y: number, r: number, hex: string) => { const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r); g.addColorStop(0, shade(hex, 0.55)); g.addColorStop(0.45, hex); g.addColorStop(1, shade(hex, -0.4)); c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); };
  const poly = (pts: number[][], hex: string) => { fill(hex); c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.fill(); };
  const leaf = (x: number, y: number, r: number, turn: number, hex: string) => { c.save(); c.translate(x, y); c.rotate(turn); fill(hex); c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(r * 0.5, -r * 0.45, r, 0); c.quadraticCurveTo(r * 0.5, r * 0.45, 0, 0); c.fill(); c.restore(); };
  /** Text no wider than `w` nor taller than `h`, its middle at (x, y). */
  const text = (t: string, x: number, y: number, w: number, h: number, hex: string, font: string, edge?: string) => {
    c.font = `${font.replace("%", "100px")}`;
    const wide = c.measureText(t).width, k = Math.min(w / wide, h / 74);
    c.save();
    c.translate(x, y);
    c.scale(k, k);
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    if (edge) (stroke(edge, 14), (c.lineJoin = "round"), c.strokeText(t, 0, 36));
    fill(hex);
    c.fillText(t, 0, 36);
    c.restore();
  };
  const HEAVY = "900 % 'Avenir Next Condensed', 'Arial Narrow', sans-serif", LIGHT = "600 % 'Avenir Next', Arial, sans-serif", SERIF = "italic 700 % Georgia, serif";

  // --- the pictures: each about (x, y), `r` across from its middle
  const pictures: Record<string, (x: number, y: number, r: number) => void> = {
    bowl(x, y, r) { for (let i = 0; i < 26; i++) disc(x + (rand() - 0.5) * r * 1.7, y - r * 0.1 - rand() * r * 0.35, r * 0.17, shade(tint, rand() * 0.5 - 0.1), r * 0.1, rand() * 3); fill("#f7fbff"); c.beginPath(); c.arc(x, y, r, 0, Math.PI); c.fill(); fill("#c9d8e8"); c.fillRect(x - r * 1.05, y - r * 0.05, r * 2.1, r * 0.1); fill("#3a78c0"); c.fillRect(x - r * 0.85, y + r * 0.36, r * 1.7, r * 0.07); },
    hills(x, y, r) { poly([[x - r * 1.4, y + r * 0.7], [x - r * 0.75, y - r * 0.35], [x - r * 0.4, y], [x, y - r * 0.8], [x + r * 0.45, y - r * 0.1], [x + r * 0.8, y - r * 0.45], [x + r * 1.4, y + r * 0.7]], shade(tint, -0.25)); poly([[x - r * 0.2, y - r * 0.45], [x, y - r * 0.8], [x + r * 0.22, y - r * 0.45], [x + r * 0.05, y - r * 0.35], [x - r * 0.08, y - r * 0.5]], "#ffffff"); poly([[x - r * 1.4, y + r * 0.8], [x - r * 0.6, y + r * 0.1], [x + r * 0.3, y + r * 0.5], [x + r * 0.9, y + r * 0.15], [x + r * 1.4, y + r * 0.8]], tint); },
    hoops(x, y, r) { for (let i = 0; i < 12; i++) { const px = x + (rand() - 0.5) * r * 1.9, py = y + (rand() - 0.5) * r * 1.2, q = r * 0.26; stroke(shade(tint, -0.35), q * 0.62); c.beginPath(); c.ellipse(px, py + q * 0.1, q, q * 0.8, rand(), 0, TAU); c.stroke(); stroke(shade(tint, rand() * 0.35), q * 0.45); c.beginPath(); c.ellipse(px, py, q, q * 0.8, rand(), 0, TAU); c.stroke(); } },
    wheat(x, y, r) { for (const e of [-0.45, 0, 0.45]) { c.save(); c.translate(x + e * r, y + r); c.rotate(e * 0.7); stroke(shade(tint, -0.2), r * 0.05); c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -r * 1.7); c.stroke(); for (let i = 0; i < 6; i++) for (const f of [-1, 1]) leaf(0, -r * (0.75 + i * 0.17), r * 0.34, -Math.PI / 2 + f * 0.6, tint); leaf(0, -r * 1.7, r * 0.34, -Math.PI / 2, tint); c.restore(); } },
    cup(x, y, r) { stroke(tint, r * 0.14); c.beginPath(); c.arc(x + r * 0.72, y + r * 0.1, r * 0.3, -1.4, 1.5); c.stroke(); fill(tint); c.beginPath(); c.moveTo(x - r * 0.75, y - r * 0.3); c.lineTo(x + r * 0.75, y - r * 0.3); c.quadraticCurveTo(x + r * 0.7, y + r * 0.7, x, y + r * 0.7); c.quadraticCurveTo(x - r * 0.7, y + r * 0.7, x - r * 0.75, y - r * 0.3); c.fill(); disc(x, y - r * 0.3, r * 0.75, shade(tint, -0.1), r * 0.16); disc(x, y - r * 0.28, r * 0.64, "#6a3416", r * 0.11); disc(x, y + r * 0.8, r * 1.05, shade(tint, -0.12), r * 0.12); stroke("rgba(255,255,255,0.6)", r * 0.06); for (const e of [-0.3, 0, 0.3]) { c.beginPath(); c.moveTo(x + e * r, y - r * 0.5); c.bezierCurveTo(x + (e + 0.2) * r, y - r * 0.7, x + (e - 0.2) * r, y - r * 0.85, x + e * r, y - r * 1.05); c.stroke(); } },
    tartan(x, y, r) { for (let i = -5; i <= 5; i++) { fill(i % 2 ? "rgba(30,60,40,0.55)" : "rgba(240,220,150,0.35)"); c.fillRect(x + i * r * 0.36, y - r * 2, r * (i % 2 ? 0.16 : 0.05), r * 4); c.fillRect(x - r * 3, y + i * r * 0.36, r * 6, r * (i % 2 ? 0.16 : 0.05)); } for (const e of [-0.6, 0, 0.6]) { c.save(); c.translate(x + e * r, y + r * 0.3); c.rotate(0.12 * e); fill("#eec98a"); c.fillRect(-r * 0.22, -r * 0.55, r * 0.44, r * 1.1); for (let i = 0; i < 4; i++) disc(0, -r * 0.38 + i * r * 0.25, r * 0.045, "#b98a4a"); c.restore(); } },
    loaf(x, y, r) { fill(shade(tint, -0.25)); c.beginPath(); c.roundRect(x - r, y - r * 0.35, r * 2, r * 0.9, r * 0.2); c.fill(); for (let i = 0; i < 4; i++) disc(x - r * 0.72 + i * r * 0.48, y - r * 0.3, r * 0.3, tint, r * 0.28); disc(x + r * 0.9, y + r * 0.08, r * 0.24, shade(tint, 0.45), r * 0.44); for (let i = 0; i < 6; i++) disc(x + r * 0.9 + (rand() - 0.5) * r * 0.3, y + (rand() - 0.4) * r * 0.6, r * 0.04, shade(tint, -0.4)); },
    bubbles(x, y, r) { for (let i = 0; i < 16; i++) { const px = x + (rand() - 0.5) * r * 2.4, py = y + (rand() - 0.5) * r * 1.6, q = r * (0.08 + rand() * 0.28); disc(px, py, q, "rgba(255,255,255,0.35)"); stroke(tint, q * 0.12); c.stroke(); disc(px - q * 0.35, py - q * 0.35, q * 0.2, "#ffffff"); } },
    stars(x, y, r) { for (let i = 0; i < 7; i++) { const px = x + (rand() - 0.5) * r * 2.2, py = y + (rand() - 0.5) * r * 1.5, q = r * (0.16 + rand() * 0.34); fill(i % 2 ? "#ffffff" : tint); c.beginPath(); for (let k = 0; k < 8; k++) { const l = k % 2 ? q * 0.22 : q; c.lineTo(px + Math.sin((k / 8) * TAU) * l, py - Math.cos((k / 8) * TAU) * l); } c.fill(); } },
    fish(x, y, r) { poly([[x + r * 0.6, y], [x + r * 1.15, y - r * 0.4], [x + r * 1.05, y], [x + r * 1.15, y + r * 0.4]], shade(tint, -0.15)); disc(x, y, r * 0.85, tint, r * 0.4); disc(x, y + r * 0.12, r * 0.7, shade(tint, 0.35), r * 0.22); disc(x - r * 0.55, y - r * 0.08, r * 0.09, "#ffffff"); disc(x - r * 0.55, y - r * 0.08, r * 0.045, "#101418"); stroke(shade(tint, -0.35), r * 0.035); for (let i = 0; i < 3; i++) { c.beginPath(); c.arc(x - r * 0.2 + i * r * 0.28, y, r * 0.24, -0.9, 0.9); c.stroke(); } },
    pizza(x, y, r) { ball(x, y, r, "#d9a45a"); disc(x, y, r * 0.87, "#c23a22"); disc(x, y, r * 0.82, "#e2743a"); for (let i = 0; i < 11; i++) { const g = rand() * TAU, l = Math.sqrt(rand()) * r * 0.65; disc(x + Math.cos(g) * l, y + Math.sin(g) * l, r * 0.15, "#fff1cf", r * 0.12, g); } for (let i = 0; i < 8; i++) { const g = rand() * TAU, l = Math.sqrt(rand()) * r * 0.65; leaf(x + Math.cos(g) * l, y + Math.sin(g) * l, r * 0.2, g, "#3f8a34"); } },
    grains(x, y, r) { for (let i = 0; i < 70; i++) disc(x + (rand() - 0.5) * r * 2.2, y + (rand() - 0.5) * r * 1.3, r * 0.12, shade(tint, rand() * 0.8), r * 0.035, rand() * 3); },
    pasta(x, y, r) { for (let i = 0; i < 26; i++) { c.save(); c.translate(x + (rand() - 0.5) * r * 2, y + (rand() - 0.5) * r * 1.5); c.rotate(rand() * 3); fill(shade(tint, rand() * 0.3 - 0.15)); c.fillRect(-r * 0.28, -r * 0.08, r * 0.56, r * 0.16); fill(shade(tint, -0.35)); c.fillRect(r * 0.24, -r * 0.06, r * 0.06, r * 0.12); c.restore(); } },
    crisps(x, y, r) { for (let i = 0; i < 9; i++) { const px = x + (rand() - 0.5) * r * 1.7, py = y + (rand() - 0.5) * r * 1.1, g = rand() * 3; disc(px, py + r * 0.04, r * 0.42, shade(tint, -0.4), r * 0.3, g); disc(px, py, r * 0.4, shade(tint, rand() * 0.25), r * 0.28, g); disc(px - r * 0.08, py - r * 0.05, r * 0.24, shade(tint, 0.35), r * 0.13, g); } },
    nuts(x, y, r) { for (let i = 0; i < 9; i++) { c.save(); c.translate(x + (rand() - 0.5) * r * 1.8, y + (rand() - 0.5) * r * 1.2); c.rotate(rand() * 3); ball(-r * 0.15, 0, r * 0.2, tint); ball(r * 0.17, 0, r * 0.23, tint); c.restore(); } },
    sweets(x, y, r) { for (let i = 0; i < 8; i++) { c.save(); c.translate(x + (rand() - 0.5) * r * 1.8, y + (rand() - 0.5) * r * 1.2); c.rotate(rand() * 3); for (const e of [-1, 1]) poly([[e * r * 0.18, 0], [e * r * 0.42, -r * 0.14], [e * r * 0.42, r * 0.14]], shade(tint, 0.3)); ball(0, 0, r * 0.2, tint); c.restore(); } },
    beans(x, y, r) { disc(x, y, r * 1.1, "#c8401c", r * 0.62); for (let i = 0; i < 24; i++) { const g = rand() * TAU, l = Math.sqrt(rand()); disc(x + Math.cos(g) * l * r * 0.95, y + Math.sin(g) * l * r * 0.48, r * 0.17, shade(tint, 0.15 + rand() * 0.35), r * 0.11, rand() * 3); } },
    tomato(x, y, r) { ball(x, y, r * 0.8, tint); for (let i = 0; i < 5; i++) leaf(x, y - r * 0.66, r * 0.5, (i / 5) * Math.PI + 0.3, "#3f8a34"); fill("#3f8a34"); c.fillRect(x - r * 0.05, y - r * 0.98, r * 0.1, r * 0.34); },
    corn(x, y, r) { c.save(); c.translate(x, y); c.rotate(0.5); disc(0, 0, r * 0.42, shade(tint, -0.2), r); for (let i = -7; i <= 7; i++) for (let k = -2; k <= 2; k++) if (Math.hypot(k / 3, i / 9) < 0.95) disc(k * r * 0.15, i * r * 0.125, r * 0.075, shade(tint, 0.15 + (k + 2) * 0.06)); leaf(0, r, r * 1.3, -2.1, "#6aa844"); leaf(0, r, r * 1.3, -1.05, "#4f8f34"); c.restore(); },
    peach(x, y, r) { ball(x, y, r * 0.8, tint); stroke(shade(tint, -0.3), r * 0.05); c.beginPath(); c.arc(x + r * 0.5, y, r * 0.8, 2.3, 4); c.stroke(); leaf(x, y - r * 0.75, r * 0.7, -0.5, "#4f8f34"); },
    paw(x, y, r) { disc(x, y + r * 0.35, r * 0.5, tint, r * 0.42); for (const [px, py] of [[-0.6, -0.15], [-0.22, -0.5], [0.22, -0.5], [0.6, -0.15]]) disc(x + px * r, y + py * r, r * 0.2, tint, r * 0.26); },
    peas(x, y, r) { c.save(); c.translate(x, y); c.rotate(-0.25); leaf(-r * 1.1, 0, r * 2.2, 0, shade(tint, -0.25)); for (let i = -2; i <= 2; i++) ball(i * r * 0.32, 0, r * (0.24 - Math.abs(i) * 0.03), tint); c.restore(); },
    berries(x, y, r) { for (const [px, py] of [[-0.55, 0.1], [0.5, 0], [0, 0.35]]) { const q = r * 0.55, bx = x + px * r, by = y + py * r; fill(tint); c.beginPath(); c.moveTo(bx, by + q); c.bezierCurveTo(bx - q * 1.3, by + q * 0.1, bx - q * 0.8, by - q * 0.9, bx, by - q * 0.55); c.bezierCurveTo(bx + q * 0.8, by - q * 0.9, bx + q * 1.3, by + q * 0.1, bx, by + q); c.fill(); for (let i = 0; i < 9; i++) disc(bx + (rand() - 0.5) * q * 1.1, by + (rand() - 0.5) * q * 0.9, q * 0.05, "#ffe08a"); for (let i = 0; i < 4; i++) leaf(bx, by - q * 0.5, q * 0.6, (i / 3) * Math.PI, "#4f9a3a"); } },
    orange(x, y, r) { ball(x, y, r * 0.8, tint); leaf(x, y - r * 0.7, r * 0.75, -0.6, "#4f8f34"); disc(x + r * 0.62, y + r * 0.35, r * 0.46, "#fff1d0"); disc(x + r * 0.62, y + r * 0.35, r * 0.42, tint); stroke("#fff1d0", r * 0.05); for (let i = 0; i < 8; i++) { c.beginPath(); c.moveTo(x + r * 0.62, y + r * 0.35); c.lineTo(x + r * 0.62 + Math.cos((i / 8) * TAU) * r * 0.4, y + r * 0.35 + Math.sin((i / 8) * TAU) * r * 0.4); c.stroke(); } },
    bee(x, y, r) { disc(x - r * 0.15, y - r * 0.45, r * 0.3, "rgba(255,255,255,0.85)", r * 0.5, -0.5); disc(x + r * 0.25, y - r * 0.45, r * 0.3, "rgba(255,255,255,0.85)", r * 0.5, 0.5); disc(x, y, r * 0.75, tint, r * 0.42); fill("#2a1c0c"); for (const e of [-0.25, 0.08, 0.42]) c.fillRect(x + e * r - r * 0.07, y - r * 0.4, r * 0.14, r * 0.8); disc(x - r * 0.75, y, r * 0.26, "#2a1c0c"); },
    onion(x, y, r) { ball(x, y + r * 0.1, r * 0.72, tint); stroke(shade(tint, -0.35), r * 0.035); for (const e of [-0.4, 0, 0.4]) { c.beginPath(); c.ellipse(x, y + r * 0.1, Math.abs(e) * r + 0.1, r * 0.7, 0, 0, TAU); c.stroke(); } poly([[x - r * 0.12, y - r * 0.55], [x, y - r * 1.05], [x + r * 0.14, y - r * 0.55]], shade(tint, -0.2)); },
    egg(x, y, r) { disc(x, y, r * 0.95, "#ffffff", r * 0.6); stroke("#d8dee4", r * 0.03); c.stroke(); ball(x + r * 0.1, y, r * 0.36, tint); },
    eggs(x, y, r) { for (let i = -2; i <= 2; i++) { const g = c.createRadialGradient(x + i * r * 0.5 - r * 0.1, y - r * 0.2, 0, x + i * r * 0.5, y, r * 0.42); g.addColorStop(0, shade(tint, 0.5)); g.addColorStop(1, shade(tint, -0.15)); c.fillStyle = g; c.beginPath(); c.ellipse(x + i * r * 0.5, y, r * 0.24, r * 0.34, 0, 0, TAU); c.fill(); } },
    swirl(x, y, r) { stroke(tint, r * 0.16); c.lineCap = "round"; for (const e of [0, 0.34]) { c.beginPath(); c.moveTo(x - r * 1.7, y + e * r); c.bezierCurveTo(x - r * 0.6, y - r * 0.9 + e * r, x + r * 0.5, y + r * 0.9 + e * r, x + r * 1.7, y - r * 0.1 + e * r); c.stroke(); } },
    lemon(x, y, r) { c.save(); c.translate(x, y); c.rotate(-0.4); disc(0, 0, r * 0.95, shade(tint, -0.15), r * 0.6); disc(-r * 0.08, -r * 0.08, r * 0.78, tint, r * 0.46); disc(r * 0.92, 0, r * 0.16, shade(tint, -0.15)); c.restore(); leaf(x - r * 0.5, y - r * 0.5, r * 0.7, -1, "#4f9a3a"); },
    bolt(x, y, r) { poly([[x + r * 0.25, y - r], [x - r * 0.55, y + r * 0.12], [x - r * 0.05, y + r * 0.12], [x - r * 0.25, y + r], [x + r * 0.55, y - r * 0.18], [x + r * 0.05, y - r * 0.18]], tint); },
    hops(x, y, r) { for (let i = 0; i < 5; i++) for (let k = -2; k <= 2; k++) if (Math.abs(k) <= 2 - Math.abs(i - 2) * 0.6) disc(x + k * r * 0.2, y - r * 0.5 + i * r * 0.27, r * 0.18, shade(tint, (i % 2) * 0.2 + (k + 2) * 0.07), r * 0.2); for (const e of [-1, 1]) leaf(x, y - r * 0.6, r * 0.9, e < 0 ? Math.PI + 0.4 : -0.4, shade(tint, -0.2)); },
    castle(x, y, r) { fill(tint); for (const e of [-1, 0, 1]) { const w = r * 0.5, h = r * (e ? 1.1 : 0.8), bx = x + e * r * 0.75; c.fillRect(bx - w / 2, y + r * 0.7 - h, w, h); for (let i = 0; i < 3; i++) c.fillRect(bx - w / 2 + (i * w) / 2.5, y + r * 0.7 - h - r * 0.12, w / 5, r * 0.13); } c.fillRect(x - r, y + r * 0.1, r * 2, r * 0.6); disc(x, y + r * 0.7, r * 0.16, shade(tint, 0.6), r * 0.3); },
    apple(x, y, r) { ball(x - r * 0.18, y + r * 0.08, r * 0.62, tint); ball(x + r * 0.2, y + r * 0.08, r * 0.62, tint); stroke("#5a3a1c", r * 0.08); c.beginPath(); c.moveTo(x, y - r * 0.45); c.lineTo(x + r * 0.1, y - r * 0.9); c.stroke(); leaf(x + r * 0.08, y - r * 0.7, r * 0.55, -0.3, "#4f9a3a"); },
    vines(x, y, r) { for (let i = 0; i < 4; i++) for (let k = 0; k < 4 - i; k++) ball(x + (k - (3 - i) / 2) * r * 0.32, y - r * 0.25 + i * r * 0.28, r * 0.17, tint); for (const e of [-1, 1]) leaf(x, y - r * 0.55, r * 0.8, e < 0 ? Math.PI + 0.35 : -0.35, "#5a7a3a"); },
    waves(x, y, r) { for (let k = 0; k < 4; k++) { stroke(shade(tint, k * 0.18), r * 0.12); c.beginPath(); for (let i = 0; i <= 24; i++) { const px = x - r * 1.5 + (i / 24) * r * 3; c.lineTo(px, y - r * 0.4 + k * r * 0.3 + Math.sin(i * 0.8 + k) * r * 0.12); } c.stroke(); } },
    cow(x, y, r) { disc(x, y, r * 0.55, "#ffffff", r * 0.65); for (const e of [-1, 1]) { disc(x + e * r * 0.68, y - r * 0.25, r * 0.3, tint === "#ffffff" ? "#3a2a1c" : tint, r * 0.15, e * 0.4); } disc(x - r * 0.3, y - r * 0.2, r * 0.26, tint === "#ffffff" ? "#3a2a1c" : tint, r * 0.34); disc(x, y + r * 0.42, r * 0.42, "#f0b0a8", r * 0.26); for (const e of [-1, 1]) { disc(x + e * r * 0.25, y - r * 0.12, r * 0.07, "#101418"); disc(x + e * r * 0.16, y + r * 0.42, r * 0.06, "#8a4a44"); } },
    drops(x, y, r) { for (const [px, py, q] of [[0, 0, 0.7], [-0.75, 0.25, 0.42], [0.75, 0.2, 0.46]]) { const bx = x + px * r, by = y + py * r, l = q * r; fill(tint); c.beginPath(); c.moveTo(bx, by - l * 1.2); c.bezierCurveTo(bx + l * 0.25, by - l * 0.6, bx + l * 0.75, by - l * 0.1, bx + l * 0.62, by + l * 0.35); c.arc(bx, by + l * 0.3, l * 0.62, 0.1, Math.PI - 0.1); c.bezierCurveTo(bx - l * 0.75, by - l * 0.1, bx - l * 0.25, by - l * 0.6, bx, by - l * 1.2); c.fill(); disc(bx - l * 0.25, by + l * 0.25, l * 0.12, "rgba(255,255,255,0.8)", l * 0.24, 0.3); } },
    rolls(x, y, r) { for (const [px, py] of [[-0.75, 0.25], [0, 0.25], [0.75, 0.25], [-0.38, -0.4], [0.38, -0.4]]) { disc(x + px * r, y + py * r, r * 0.38, "#b8c6d8"); disc(x + px * r, y + py * r, r * 0.35, tint); stroke("#c8d2de", r * 0.02); for (const q of [0.28, 0.2]) { c.beginPath(); c.arc(x + px * r, y + py * r, r * q, 0, TAU); c.stroke(); } disc(x + px * r, y + py * r, r * 0.12, "#a88a64"); } },
    cross(x, y, r) { fill(tint); c.fillRect(x - r * 0.22, y - r * 0.65, r * 0.44, r * 1.3); c.fillRect(x - r * 0.65, y - r * 0.22, r * 1.3, r * 0.44); },
    sun(x, y, r) { for (let i = 0; i < 12; i++) { c.save(); c.translate(x, y); c.rotate((i / 12) * TAU); poly([[-r * 0.1, -r * 0.62], [0, -r], [r * 0.1, -r * 0.62]], tint); c.restore(); } ball(x, y, r * 0.55, tint); },
    flowers(x, y, r) { for (const [px, py, q] of [[-0.6, 0.15, 0.5], [0.55, 0, 0.55], [0, 0.45, 0.42], [-0.05, -0.45, 0.46]]) { for (let i = 0; i < 7; i++) { const g = (i / 7) * TAU; disc(x + px * r + Math.cos(g) * q * r * 0.42, y + py * r + Math.sin(g) * q * r * 0.42, q * r * 0.34, shade(tint, (i % 2) * 0.2), q * r * 0.24, g); } disc(x + px * r, y + py * r, q * r * 0.25, "#f4cf3a"); } },
    bulb(x, y, r) { ball(x, y - r * 0.2, r * 0.6, tint); fill("#8a9096"); c.fillRect(x - r * 0.24, y + r * 0.36, r * 0.48, r * 0.42); stroke("#5a6066", r * 0.05); for (let i = 0; i < 3; i++) { c.beginPath(); c.moveTo(x - r * 0.26, y + r * (0.45 + i * 0.12)); c.lineTo(x + r * 0.26, y + r * (0.42 + i * 0.12)); c.stroke(); } },
    screw(x, y, r) { for (let k = -1; k <= 1; k++) { const by = y + k * r * 0.5; poly([[x - r * 1.1, by - r * 0.17], [x - r * 0.92, by - r * 0.08], [x + r * 0.9, by - r * 0.06], [x + r * 1.15, by], [x + r * 0.9, by + r * 0.06], [x - r * 0.92, by + r * 0.08], [x - r * 1.1, by + r * 0.17]], tint); stroke(shade(tint, 0.4), r * 0.03); for (let i = 0; i < 12; i++) { c.beginPath(); c.moveTo(x - r * 0.6 + i * r * 0.13, by - r * 0.09); c.lineTo(x - r * 0.54 + i * r * 0.13, by + r * 0.09); c.stroke(); } } },
    brush(x, y, r) { disc(x, y + r * 0.15, r * 1.15, shade(tint, -0.12), r * 0.5); disc(x, y + r * 0.1, r * 1.05, tint, r * 0.42); c.save(); c.translate(x + r * 0.2, y - r * 0.2); c.rotate(0.7); fill("#a8683a"); c.fillRect(-r * 0.08, -r * 0.95, r * 0.16, r * 0.6); fill("#8a9096"); c.fillRect(-r * 0.2, -r * 0.4, r * 0.4, r * 0.2); fill("#3a2a1c"); c.fillRect(-r * 0.2, -r * 0.2, r * 0.4, r * 0.32); c.restore(); },
    grain(x, y, r) { stroke(tint, r * 0.05); for (let i = -6; i <= 6; i++) { c.beginPath(); for (let k = 0; k <= 20; k++) c.lineTo(x - r * 2 + k * r * 0.2, y + i * r * 0.13 + Math.sin(k * 0.5 + i * 0.4) * r * 0.07); c.stroke(); } },
    car(x, y, r) { fill(tint); c.beginPath(); c.moveTo(x - r * 1.15, y + r * 0.25); c.quadraticCurveTo(x - r * 1.1, y - r * 0.12, x - r * 0.6, y - r * 0.15); c.quadraticCurveTo(x - r * 0.3, y - r * 0.55, x + r * 0.2, y - r * 0.52); c.quadraticCurveTo(x + r * 0.6, y - r * 0.45, x + r * 0.8, y - r * 0.12); c.quadraticCurveTo(x + r * 1.15, y - r * 0.08, x + r * 1.15, y + r * 0.28); c.closePath(); c.fill(); poly([[x - r * 0.42, y - r * 0.14], [x - r * 0.18, y - r * 0.42], [x + r * 0.2, y - r * 0.42], [x + r * 0.5, y - r * 0.14]], "#a8c8d8"); for (const e of [-0.65, 0.65]) { disc(x + e * r, y + r * 0.26, r * 0.25, "#0c0d0f"); disc(x + e * r, y + r * 0.26, r * 0.14, "#b8bec4"); } disc(x - r * 1.05, y + r * 0.06, r * 0.08, "#fff6c8"); },
    pie(x, y, r) { disc(x, y + r * 0.45, r * 1.1, "#f4f0e6", r * 0.3); fill(shade(tint, -0.1)); c.beginPath(); c.moveTo(x - r * 0.95, y); c.lineTo(x - r * 0.75, y + r * 0.45); c.lineTo(x + r * 0.75, y + r * 0.45); c.lineTo(x + r * 0.95, y); c.fill(); disc(x, y, r * 0.98, shade(tint, 0.25), r * 0.34); for (let i = -2; i <= 2; i++) { stroke(shade(tint, -0.15), r * 0.05); c.beginPath(); c.moveTo(x + i * r * 0.32 - r * 0.1, y - r * 0.2); c.lineTo(x + i * r * 0.32 + r * 0.1, y + r * 0.2); c.stroke(); } },
    ball(x, y, r) { c.save(); c.translate(x, y); c.rotate(-0.4); const g = c.createRadialGradient(-r * 0.3, -r * 0.2, 0, 0, 0, r); g.addColorStop(0, shade(tint, 0.4)); g.addColorStop(1, shade(tint, -0.35)); c.fillStyle = g; c.beginPath(); c.ellipse(0, 0, r, r * 0.6, 0, 0, TAU); c.fill(); stroke("#f4ead0", r * 0.05); c.beginPath(); c.moveTo(-r * 0.35, 0); c.lineTo(r * 0.35, 0); c.stroke(); for (let i = -3; i <= 3; i++) { c.beginPath(); c.moveTo(i * r * 0.1, -r * 0.08); c.lineTo(i * r * 0.1, r * 0.08); c.stroke(); } c.restore(); },
    squares(x, y, r) { c.save(); c.translate(x, y); c.rotate(-0.12); for (let i = -2; i < 3; i++) for (let k = -1; k < 1; k++) { fill(shade(tint, -0.25)); c.fillRect(i * r * 0.42 - r * 0.2, k * r * 0.42, r * 0.4, r * 0.4); fill(shade(tint, 0.12)); c.fillRect(i * r * 0.42 - r * 0.15, k * r * 0.42 + r * 0.05, r * 0.3, r * 0.28); } c.restore(); },
    cheese(x, y, r) { poly([[x - r, y + r * 0.1], [x + r * 0.7, y - r * 0.55], [x + r, y + r * 0.1]], shade(tint, 0.35)); poly([[x - r, y + r * 0.1], [x + r, y + r * 0.1], [x + r, y + r * 0.6], [x - r, y + r * 0.6]], tint); for (const [px, py, q] of [[-0.5, 0.35, 0.12], [0.1, 0.42, 0.09], [0.6, 0.3, 0.14]]) disc(x + px * r, y + py * r, q * r, shade(tint, -0.25)); },
    biscuits(x, y, r) { for (let i = -2; i <= 2; i++) { ball(x + i * r * 0.62, y, r * 0.5, tint); for (let k = 0; k < 7; k++) disc(x + i * r * 0.62 + Math.cos(k * 0.9) * r * 0.28, y + Math.sin(k * 0.9) * r * 0.28, r * 0.035, shade(tint, -0.4)); } },
    bird(x, y, r) { stroke("#5a3a1c", r * 0.1); c.beginPath(); c.moveTo(x - r * 1.2, y + r * 0.62); c.lineTo(x + r * 1.2, y + r * 0.5); c.stroke(); disc(x, y + r * 0.05, r * 0.55, "#7a5a3a", r * 0.48, -0.3); disc(x - r * 0.12, y + r * 0.16, r * 0.38, tint, r * 0.36); disc(x - r * 0.32, y - r * 0.38, r * 0.3, "#7a5a3a"); disc(x - r * 0.38, y - r * 0.26, r * 0.2, tint); disc(x - r * 0.4, y - r * 0.45, r * 0.05, "#101418"); poly([[x - r * 0.6, y - r * 0.42], [x - r * 0.85, y - r * 0.34], [x - r * 0.58, y - r * 0.3]], "#e0a03a"); poly([[x + r * 0.4, y], [x + r * 1.1, y - r * 0.25], [x + r * 1.05, y + r * 0.02], [x + r * 0.45, y + r * 0.25]], "#5a4028"); },
    flame(x, y, r) { for (const [q, hex] of [[1, tint], [0.6, "#fff1a8"]] as const) { fill(hex); c.beginPath(); c.moveTo(x, y - r * q); c.bezierCurveTo(x + r * 0.7 * q, y - r * 0.1, x + r * 0.5 * q, y + r * 0.7, x, y + r * 0.7); c.bezierCurveTo(x - r * 0.5 * q, y + r * 0.7, x - r * 0.5 * q, y, x, y - r * q); c.fill(); } },
    photo(x, y, r) { const g = c.createLinearGradient(0, y - r * 0.7, 0, y + r * 0.7); g.addColorStop(0, "#c8d4dc"); g.addColorStop(1, shade(tint, 0.2)); c.fillStyle = g; c.fillRect(x - r * 1.25, y - r * 0.7, r * 2.5, r * 1.4); c.save(); c.beginPath(); c.rect(x - r * 1.25, y - r * 0.7, r * 2.5, r * 1.4); c.clip(); pictures.hills(x, y + r * 0.35, r * 0.95); fill("#4a4f54"); for (const e of [-0.4, 0.05, 0.5]) { c.fillRect(x + e * r, y - r * 0.05, r * 0.2, r * 0.6); } c.restore(); },
  };
  const picture = (x: number, y: number, r: number) => pictures[art.picture ?? "stars"](x, y, r);

  // --- the ground
  const g = c.createLinearGradient(0, 0, 0, H);
  art.ground.forEach((hex, i) => g.addColorStop(art.ground.length > 1 ? i / (art.ground.length - 1) : 0, hex));
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  const lines = (art.line ?? "").split("|");
  const small = (y: number, h: number) => { if (!art.line) return; text(art.line, W / 2, y, W * 0.8, h, ink, LIGHT); };
  const M = Math.min(W, H);
  if (art.look === "paper") {
    if (art.band) (fill(art.band), c.fillRect(W * 0.04, H * 0.03, W * 0.92, H * 0.13), text(art.name[0], W / 2, H * 0.098, W * 0.84, H * 0.1, ink, HEAVY));
    else (text(art.name[0], W / 2, H * 0.09, W * 0.8, H * 0.1, ink, "700 % 'Times New Roman', serif"), stroke(ink, 0.7), c.beginPath(), c.moveTo(W * 0.05, H * 0.155), c.lineTo(W * 0.95, H * 0.155), c.stroke());
    const heads = (art.line ?? "").split(" "), half = Math.ceil(heads.length / 2);
    text(heads.slice(0, half).join(" "), W / 2, H * 0.215, W * 0.9, H * 0.075, "#17181a", art.band ? HEAVY : "700 % Georgia, serif");
    text(heads.slice(half).join(" "), W / 2, H * 0.305, W * 0.9, H * 0.075, "#17181a", art.band ? HEAVY : "700 % Georgia, serif");
    picture(W * 0.36, H * 0.53, W * 0.25);
    fill("#6a6a68");
    for (let k = 0; k < 4; k++) for (let i = 0; i < 26; i++) { const x = W * (0.05 + k * 0.228), y = H * (0.37 + i * 0.0225); if (k < 3 && y < H * 0.72) continue; c.fillRect(x, y, W * (i % 7 === 6 ? 0.12 : 0.21), H * 0.0085); }
  } else if (art.look === "magazine") {
    picture(W / 2, H * 0.6, W * 0.4);
    text(art.name[0], W / 2, H * 0.12, W * 0.92, H * 0.19, ink, HEAVY, "rgba(0,0,0,0.22)");
    lines.forEach((l, i) => text(l, W * 0.5, H * (0.8 + i * 0.065), W * 0.86, H * 0.042, i ? "#ffffff" : ink, "800 % 'Avenir Next', Arial, sans-serif", "rgba(0,0,0,0.35)"));
    fill("#ffffff");
    c.fillRect(W * 0.04, H * 0.93, W * 0.16, H * 0.055);
    fill("#17181a");
    for (let i = 0; i < 12; i++) c.fillRect(W * (0.05 + i * 0.0118), H * 0.936, W * (i % 3 ? 0.004 : 0.008), H * 0.043);
  } else if (art.look === "wine") {
    stroke(ink, W * 0.008);
    c.strokeRect(W * 0.06, H * 0.05, W * 0.88, H * 0.9);
    picture(W / 2, H * 0.3, M * 0.2);
    text(art.name[0], W / 2, H * 0.64, W * 0.8, H * 0.17, ink, SERIF);
    small(H * 0.83, H * 0.08);
  } else if (art.look === "label") {
    // (what shows from the front is its middle half)
    if (art.band) (fill(art.band), c.fillRect(0, 0, W, H * 0.16), c.fillRect(0, H * 0.84, W, H * 0.16));
    else (fill("rgba(255,255,255,0.2)"), c.fillRect(0, H * 0.03, W, H * 0.03), c.fillRect(0, H * 0.94, W, H * 0.03));
    const two = art.name.length > 1, side = W > H * 1.7;
    if (side) for (const x of [0.13, 0.87]) picture(W * x, H * 0.5, Math.min(H * 0.3, W * 0.115));
    else picture(W / 2, H * (two ? 0.76 : 0.72), Math.min(W * 0.26, H * (two ? 0.15 : 0.18)));
    const top = side ? (two ? 0.3 : 0.45) : two ? 0.21 : 0.3, tall = side ? 0.26 : two ? 0.17 : 0.24;
    art.name.forEach((n, i) => text(n, W / 2, H * (top + i * (tall + 0.03)), W * (side ? 0.48 : 0.66), H * tall, ink, art.font ?? HEAVY));
    if (art.line) text(art.line, W / 2, H * (side ? 0.83 : two ? 0.545 : 0.5), W * (side ? 0.42 : 0.6), H * (two && !side ? 0.07 : 0.085), ink, LIGHT);
  } else if (W > H * 1.9) {
    // long and low: the name along it, a picture at each end
    if (art.band) (fill(art.band), c.fillRect(0, H * 0.2, W, H * 0.6));
    if (art.picture === "tartan" || art.picture === "biscuits") picture(W / 2, H * 0.5, H * 0.5);
    else for (const x of [0.11, 0.89]) picture(W * x, H * 0.5, Math.min(H * 0.34, W * 0.095));
    text(art.name.join(" "), W / 2, H * (art.line ? 0.4 : 0.5), W * 0.62, H * 0.46, ink, HEAVY, art.picture === "biscuits" ? "#17335c" : undefined);
    if (art.line) text(art.line, W / 2, H * 0.77, W * 0.56, H * 0.18, ink, LIGHT);
  } else {
    const wide = W > H * 1.15, two = art.name.length > 1;
    if (art.picture === "tartan") picture(W / 2, H * 0.6, M * 0.42);
    else picture(wide ? W * 0.5 : W / 2, H * (wide ? 0.72 : 0.7), Math.min(W * 0.36, H * 0.22));
    if (art.band) { c.save(); c.translate(W / 2, H * 0.27); c.rotate(-0.05); fill(art.band); c.fillRect(-W, -H * (two ? 0.23 : 0.13), W * 2, H * (two ? 0.4 : 0.26)); c.restore(); }
    const tall = two ? 0.16 : 0.23;
    art.name.forEach((n, i) => text(n, W / 2, H * ((two ? 0.14 : 0.27) + i * 0.175), W * 0.86, H * tall, ink, HEAVY));
    small(H * (two ? 0.47 : 0.47), H * 0.06);
    // (what it weighs, down in the corner, and the light on a glossy front)
    fill("rgba(255,255,255,0.16)");
    c.beginPath(); c.moveTo(0, 0); c.lineTo(W * 0.42, 0); c.lineTo(W * 0.12, H); c.lineTo(0, H); c.fill();
  }
}
/* v8 ignore stop */

function page(): string {
  const cells = GOOD_NAMES.map((name, k) => ({ k, art: ART[name], size: sizeOf(GOODS[name]) }));
  return `<!doctype html><meta charset="utf-8"><style>body{margin:0}canvas{display:block}</style><canvas id="c" width="2048" height="2048"></canvas><script>
const draw = ${draw.toString()};
const c = document.getElementById("c").getContext("2d"), N = ${GOODS_ACROSS}, S = 2048 / N;
c.fillStyle = "#777"; c.fillRect(0, 0, 2048, 2048);
for (const { k, art, size: [w, h] } of ${JSON.stringify(cells)}) {
  c.save(); c.translate((k % N) * S, Math.floor(k / N) * S); c.beginPath(); c.rect(0, 0, S, S); c.clip(); c.scale(S / w, S / h);
  draw(c, art, w, h, k + 1); c.restore();
}
${JSON.stringify(Object.values(PLAIN))}.forEach((hex, i) => { c.fillStyle = "#" + hex.toString(16).padStart(6, "0"); c.fillRect((${PLAIN_CELL} % N) * S + (i % 8) * S / 8, Math.floor(${PLAIN_CELL} / N) * S + Math.floor(i / 8) * S / 8, S / 8 + 1, S / 8 + 1); });
</script>`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const at = mkdtempSync(join(tmpdir(), "goods-")), html = join(at, "goods.html"), png = join(at, "goods.png");
  writeFileSync(html, page());
  execFileSync("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless", "--hide-scrollbars", "--force-device-scale-factor=1", "--window-size=2048,2048", `--user-data-dir=${join(at, "chrome")}`, `--screenshot=${png}`, pathToFileURL(html).href], { timeout: 40_000, stdio: "ignore" });
  execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "82", png, "--out", "public/goods.jpg"], { stdio: "ignore" });
  console.log(`public/goods.jpg: ${GOOD_NAMES.length} goods (${png})`);
}
