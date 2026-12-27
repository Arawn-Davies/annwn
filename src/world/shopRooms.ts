import type { Part, Thing } from "./fitParts";
import * as T from "./shopThings";
import type { Use } from "./usage";

/**
 * How each kind of shop, and a pub, is laid out: what stands where (shopThings.ts), who's in it and what lights it.
 * x runs along the room towards the end the door isn't at (`head`), z across it; what doesn't fit is left out.
 */
export type Role = "till" | "counter" | "floor" | "kitchen" | "customer" | "seated";
/** `turn`: which way a thing's front faces: 0 to +z, 1 back towards the door's end... as Turn has them. */
export const Turn = { across: 0, back: 1, towards: 2, away: 3 } as const;
export type Room = {
  use: Use; seed: number;
  /** Half its length, half its depth, and how high its ceiling is. */
  L: number; H: number; tall: number;
  door: { x: number; z: number };
  /** Puts a thing down: whether it fitted. */
  put(thing: Thing, x: number, z: number, turn: number): boolean;
  /** On a wall: nothing stands there, and not over a window. */
  hang(thing: Thing, x: number, z: number, turn: number): boolean;
  /** A counter with somebody `back` metres behind it; where it can't go there, wherever it can, narrower if need be. */
  serve(make: (w: number) => Thing, w: number, x: number, z: number, turn: number, o?: { back?: number; role?: Role; must?: boolean }): boolean;
  person(role: Role, x: number, z: number, turn: number, seat?: number): void;
  light(kind: "pendant" | "strip" | "spot", x: number, z: number): void;
  table(x: number, z: number): void;
};
const { across, back, towards, away } = Turn;

/** Things side by side along a line, from `from` to `to`. */
const line = (from: number, to: number, w: number, f: (at: number, i: number) => void) => {
  const n = Math.floor((to - from) / w + 1e-6), pad = (to - from - n * w) / 2;
  for (let i = 0; i < n; i++) f(from + pad + (i + 0.5) * w, i);
};
/** Both long walls: `thing(i)`, `w` wide. */
const sides = (c: Room, w: number, from: number, to: number, thing: (i: number) => Thing) => {
  for (const e of [-1, 1]) line(from, to, w, (x, i) => { const t = thing(i * 2 + (e > 0 ? 1 : 0)); c.put(t, x, e * (c.H - t.d / 2 - 0.05), e < 0 ? across : towards); });
};
const posters = (c: Room, hexes?: number[]) => { for (const e of [-1, 1]) line(-c.L + 0.6, c.L - 0.6, 2.2, (x, i) => c.hang(T.poster(c.seed + i * 2 + e, hexes), x, e * (c.H - 0.05), e < 0 ? across : towards)); };
/** The far wall, behind the counter. */
const behind = (c: Room, w: number, thing: (i: number) => Thing) => line(-c.H + 0.1, c.H - 0.1, w, (z, i) => { const t = thing(i); c.put(t, c.L - t.d / 2 - 0.05, z, back); });
const lights = (c: Room, kind: "pendant" | "strip" | "spot", gap = 3) => {
  const step = Math.max(gap, Math.sqrt((c.L * c.H * 4) / 48)), nx = Math.max(1, Math.round((c.L * 2) / step)), nz = Math.max(1, Math.round((c.H * 2) / step));
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) c.light(kind, ((i + 0.5) / nx - 0.5) * c.L * 2, ((j + 0.5) / nz - 0.5) * c.H * 2);
};
/** Rows of things in the middle of the floor, with ways through between them. */
const middle = (c: Room, from: number, to: number, w: number, d: number, gap: number, thing: (i: number) => Thing, edge = 1.7, turn = 0, breaks = Infinity) => {
  const rows = Math.floor((c.H * 2 - edge * 2 + gap) / (d + gap) + 1e-6);
  for (let j = 0, i = 0; j < rows; j++) {
    const z = (j - (rows - 1) / 2) * (d + gap);
    for (let x = from + w / 2, n = 0; x + w / 2 <= to; x += w + (++n % breaks ? 0.02 : 2.4)) c.put(thing(i++), x, z, turn);
  }
};
/** The counter at the far end, facing you as you come in. */
const counterAt = (c: Room, front: number, kind: Parameters<typeof T.shopCounter>[2] = "plain", what?: (seed: number, i: number) => Part[], room = 1.9, most = 3.6) =>
  c.serve((w) => T.shopCounter(w, front, kind, what, c.seed), Math.min(most, c.H * 2 - 1.5), c.L - room, 0, back, { must: true });

const FRESH = [0xe9e9e4, 0x9fc9d8, 0x6fae8f, 0xd9a0b0, 0x4f86b8, 0xf2e6c8];
const FLOOR = { front: 1.2 };

function pub(c: Room) {
  const { L, H, seed } = c, deep = H * 2 >= 5, side = c.door.z > 0 ? -1 : 1, w = Math.min(deep ? L * 1.05 : H * 2 - 1.4, 6);
  const face = side < 0 ? across : towards;
  // the bar: down the long wall across from the door, or over the far end of a narrow one
  if (deep) {
    if (c.serve((bw) => T.barRun(bw, seed), w, 0, side * (H - 1.85), face, { back: 0.8, role: "counter", must: true })) {
      c.put(T.backBar(w, seed), 0, side * (H - 0.3), face);
      line(-w / 2, w / 2, 0.85, (x, i) => { if (c.put(T.barStool, x, side * (H - 2.75), face) && i % 3 === 1) c.person("seated", x, side * (H - 2.75), side < 0 ? towards : across, 0.78); });
      line(-w / 2, w / 2, 1.5, (x) => c.light("pendant", x, side * (H - 1.8)));
    }
  } else if (c.serve((bw) => T.barRun(bw, seed), w, L - 1.85, 0, back, { back: 0.8, role: "counter", must: true })) c.put(T.backBar(w, seed), L - 0.3, 0, back), c.light("pendant", L - 1.8, 0);
  c.put(T.fireplace, L - 0.42, deep ? -side * Math.min(1, H - 1.2) : 0, back);
  c.put(T.fruitMachine(seed), -L + 0.45, side * (H - 0.9), away);
  c.hang(T.dartboard, -L + 0.06, 0, away);
  if (L * 2 > 12 && H * 2 > 7.5) c.put(T.poolTable, -L + 2.4, side * (H - 2.6), across), c.light("pendant", -L + 2.4, side * (H - 2.6));
  // settles down the other wall with their tables, then tables about the floor
  const set = (x: number, z: number, i: number, chairs: number[][]) => {
    if (!c.put(T.pubTable(seed + i), x, z, across)) return;
    c.table(x, z);
    chairs.forEach(([dx, dz, turn], j) => { if (c.put(T.pubChair, x + dx, z + dz, turn) && (i * 3 + j * 5 + seed) % 7 < 2) c.person("seated", x + dx, z + dz, turn, 0.46); });
  };
  const wall = -side * (H - 0.38), into = side < 0 ? towards : across;
  line(-L + 0.8, L - 0.8, 2.3, (x, i) => {
    const settle = c.put(T.settle(1.7), x, wall, into);
    if (settle && (i + seed) % 3 === 0) c.person("seated", x - 0.4, wall, into, 0.47);
    set(x, -side * (H - 1.25), i, [[0, side * 0.72, side < 0 ? across : towards]]);
    if (i % 2 === 0) c.light("pendant", x, -side * (H - 1.25));
  });
  const free = H * 2 - 3.2 - 2.4; // (between the bar's stools and the settles' tables)
  if (free > 1.9) line(-side * (H - 2.4) < 0 ? -(H - 2.4) : -(H - 3.2), -side * (H - 2.4) < 0 ? H - 3.2 : H - 2.4, 2.1, (z, j) => line(-L + 0.9, L - 1.4, 2.4, (x, i) => set(x + (j % 2) * 0.4, z, 20 + j * 9 + i, [[-0.7, 0, away], [0.7, 0, back]])));
  for (const e of [-1, 1]) line(-L + 0.5, L - 0.5, 1.6, (x, i) => c.hang(T.picture(seed + i * 2 + e), x, e * (H - 0.05), e < 0 ? across : towards));
  c.hang(T.chalkboard(), L - 0.06, side * (H - 0.8), back);
}

function takeaway(c: Room) {
  const { L, H, seed } = c, w = Math.min(4.6, H * 2 - 1.2);
  if (c.serve((cw) => T.shopCounter(cw, 0xb3261e, "hot", T.chips, seed), w, L - 2.7, 0, back, { must: true })) c.person("kitchen", L - 1.5, Math.min(1, H - 0.8), away);
  behind(c, 2.25, () => T.fryRange);
  c.hang(T.menuLights(Math.max(0.9, w * 0.9)), L - 1.02, 0, back);
  c.put(T.drinksFridge(0.75, seed), L - 3.8, -H + 0.45, across);
  if (L * 2 > 7) middle(c, -L + 1, L - 4.4, 1.25, 1.8, 0.7, () => T.boothTable(0xb3261e), 0.2);
  if (L * 2 > 7) c.person("seated", -L + 1.62, 0.6, across, 0.48);
  c.person("customer", L - 3.7, 0.3, away);
  posters(c, [0xb3261e, 0xe0a83a, 0x2f7a45]);
  lights(c, "strip");
}

function garage(c: Room) {
  const { L, H, seed } = c;
  c.serve((w) => T.shopCounter(w, 0x3a4a5a, "plain", undefined, seed), Math.min(2, H * 2 - 1.4), L - 1.7, H - 1.6, back, { must: true });
  if (H * 2 > 5.4) line(-L + 0.8, L - 3.2, 4, (x, i) => { if (c.put(T.carLift(seed + i), x, 0, i % 2 ? across : towards) && i < 2) c.person("floor", x + 1.9, 0.6, back); });
  line(-L + 0.4, L - 0.6, 2.6, (x, i) => c.put(i % 3 === 2 ? T.tyreRack(2.4) : T.pegboard(2.4, seed + i), x, -H + 0.45, across));
  line(-L + 0.4, L - 3, 2.6, (x, i) => { if (i % 2) c.put(T.tyreRack(2.4), x, H - 0.42, towards); else c.put(T.toolChest(i % 4 ? 0x24508c : 0xb3261e), x - 0.8, H - 0.4, towards), c.put(T.drums, x + 0.5, H - 0.45, towards); });
  for (const [x, z] of [[-L + 0.6, 1.4], [-L + 0.6, -1.4]]) c.put(T.tyres(3 + (seed % 3)), x, z, across);
  posters(c, [0x24508c, 0xe8c02c, 0xb3261e]);
  lights(c, "strip", 3.4);
}

const produceEnd = 7.5;
function supermarket(c: Room) {
  const { L, H, seed } = c, coarse = L * H * 4 > 350, lanes = Math.max(1, Math.min(8, Math.floor((H * 2 - 2) / 3)));
  for (let i = 0; i < lanes; i++) c.serve((w) => T.shopCounter(w, 0x2f7a45, "plain", undefined, seed + i), 2.2, -L + 3, (i - (lanes - 1) / 2) * 3 + 0.4, back, { role: "till", must: !i });
  line(-H + 1.4, H - 1, 1.9, (z, i) => c.put(T.produceStand(seed + i), -L + 5.6, z, away));
  const w = coarse ? 3.6 : 2.4;
  middle(c, -L + produceEnd, L - 2.6, w, 0.95, coarse ? 2.4 : 1.6, (i) => T.island(w, seed + i, (["packets", "tins", "bottles", "small"] as const)[i % 4], undefined, coarse), 2.1, 0, 3);
  behind(c, 1.8, (i) => T.drinksFridge(1.76, seed + i, coarse));
  sides(c, coarse ? 3 : 1.8, -L + 7, L - 1.2, (i) => (i % 2 ? T.drinksFridge(coarse ? 2.9 : 1.76, seed + i, coarse) : T.wallShelves(coarse ? 2.9 : 1.76, seed + i, "packets", undefined, undefined, coarse)));
  c.person("customer", -L + produceEnd - 0.7, 0.9, across);
  c.person("floor", L - 2, 0.6, away);
  lights(c, "strip", 3.2);
}

/** Shelves round the walls and down the middle, a counter at the far end: a shop that sells things off them. */
function shelved(c: Room, o: { front: number; sort?: "packets" | "tins" | "bottles" | "small"; hexes?: number[]; frame?: number; fridge?: boolean }) {
  const { L, H, seed } = c, big = L * H * 4 > 350;
  counterAt(c, o.front);
  behind(c, 1.3, (i) => T.wallShelves(1.28, seed + i + 60, "small", o.hexes, o.frame, big));
  if (o.fridge) line(-L + FLOOR.front, L - 3, 1.5, (x, i) => i < 3 && c.put(T.drinksFridge(1.45, seed + i), L - 3.2 - (x + L - FLOOR.front), -H + 0.45, across));
  sides(c, 1.5, -L + 0.3, L - 2.7, (i) => T.wallShelves(1.48, seed + i, o.sort, o.hexes, o.frame, big));
  middle(c, -L + 1.5, L - 3.2, big ? 3 : 1.8, 0.95, 1.25, (i) => T.island(big ? 3 : 1.8, seed + i, o.sort, o.hexes, big), 1.5, 0, 3);
  c.person("customer", -L + 1.4, 0.4, away);
  lights(c, "strip");
}

function cafe(c: Room) {
  const { L, H, seed } = c;
  counterAt(c, 0x3f5a4c, "glass", T.cakes, 1.95, 4);
  c.put(T.espresso, L - 0.35, -Math.min(1, H - 0.8), back);
  c.put(T.breadRack(1.3, seed), L - 0.32, Math.min(1, H - 0.8), back);
  c.hang(T.chalkboard(1.1), L - 0.06, 0, back);
  middle(c, -L + 0.9, L - 3.2, 1.1, 2, 0.6, (i) => T.cafeSet(seed + i), 0.35);
  c.person("seated", -L + 1.45, 0.68, towards, 0.46);
  for (const e of [-1, 1]) line(-L + 0.5, L - 0.5, 1.8, (x, i) => c.hang(T.picture(seed + i * 2 + e), x, e * (H - 0.05), e < 0 ? across : towards));
  c.put(T.plantPot(seed), -L + 0.4, H - 0.4, across);
  lights(c, "pendant", 2.4);
}

function bank(c: Room) {
  const { L, H, seed } = c, n = Math.max(1, Math.min(5, Math.floor((H * 2 - 1) / 2.15)));
  for (let i = 0; i < n; i++) c.serve((w) => T.shopCounter(w, 0x24405f, "screen", undefined, seed), 2.1, Math.min(L - 2, -L + 11), (i - (n - 1) / 2) * 2.15, back, { must: !i });
  c.put(T.vault, L - 0.3, 0, back);
  line(-(n * 2.15) / 2, (n * 2.15) / 2, 2.15, (z) => c.put(T.rope, Math.min(L - 2, -L + 11) - 2.2, z, across));
  line(-L + 0.4, Math.min(0, -L + 4), 0.95, (x) => c.put(T.cashpoint, x, -H + 0.35, across));
  line(-L + 0.4, Math.min(L - 3, -L + 8), 1.1, (x, i) => c.put(i % 4 === 3 ? T.leaflets(seed + i) : T.easyChair(0x2f5f9e), x, H - 0.42, towards));
  c.put(T.plantPot(seed), -L + 0.4, 0, across);
  posters(c, [0x24405f, 0x2f7a6a, 0x4f86b8]);
  lights(c, "strip");
}

const OAKS = 0x5a4632;
const ROOMS: Partial<Record<Use, (c: Room) => void>> = {
  pub, fastfood: takeaway, garage, supermarket, cafe, bank,
  shop: (c) => { c.put(T.papers(c.seed), -c.L + 1.6, -c.H + 0.3, across); shelved(c, { front: 0x2f5f9e, fridge: true }); },
  petrol: (c) => { c.put(T.espresso, c.L - 3.6, c.H - 0.4, towards); shelved(c, { front: 0xb3261e, fridge: true }); },
  offlicence: (c) => shelved(c, { front: 0x5a1f2e, sort: "bottles", hexes: [0x23422c, 0x5a1f2e, 0x7a5a24, 0xcfd8c2, 0x2b2b30], frame: OAKS, fridge: true }),
  chemist: (c) => { shelved(c, { front: 0x2f7a6a, sort: "small", hexes: FRESH }); c.person("counter", c.L - 1.1, -Math.min(1, c.H - 0.8), away); },
  hardware(c) {
    counterAt(c, 0xd9782f);
    behind(c, 1.6, (i) => T.paintWall(1.55, c.seed + i));
    sides(c, 1.9, -c.L + 0.3, c.L - 2.7, (i) => (i % 3 ? T.pegboard(1.85, c.seed + i) : T.paintWall(1.85, c.seed + i)));
    middle(c, -c.L + 2, c.L - 3.4, 1.8, 0.95, 1.35, (i) => T.island(1.8, c.seed + i, "tins", undefined, c.L * c.H > 90), 1.9, 0, 3);
    lights(c, "strip");
  },
  baker(c) {
    counterAt(c, 0xc9a877, "glass", T.cakes, 1.95, 4.5);
    behind(c, 1.4, (i) => T.breadRack(1.35, c.seed + i));
    c.hang(T.chalkboard(), c.L - 3.4, c.H - 0.05, towards);
    line(-c.L + 0.3, c.L - 4, 1.45, (x, i) => c.put(T.breadRack(1.4, c.seed + i + 9), x, c.H - 0.3, towards));
    middle(c, -c.L + 0.7, c.L - 3.6, 1.1, 2, 0.8, (i) => T.cafeSet(c.seed + i), 0.5);
    c.person("customer", c.L - 3, 0.3, away);
    lights(c, "pendant", 2.2);
  },
  butcher(c) {
    counterAt(c, 0xe9e9e4, "cold", T.meat, 1.95, 4.5);
    behind(c, 1.5, () => T.hangingMeat(1.45));
    sides(c, 1.4, -c.L + 0.8, c.L - 3, (i) => (i % 2 ? T.wallShelves(1.35, c.seed + i, "tins") : T.drinksFridge(1.35, c.seed + i)));
    c.person("customer", c.L - 3, 0.3, away);
    lights(c, "strip");
  },
  florist(c) {
    counterAt(c, 0x4f6b5a);
    sides(c, 1.55, -c.L + 0.3, c.L - 2.7, (i) => T.flowers(c.seed + i));
    middle(c, -c.L + 1.6, c.L - 3.2, 1.5, 0.95, 1.2, (i) => (i % 3 === 2 ? T.plantPot(c.seed + i) : T.flowers(c.seed + i + 30)), 2);
    lights(c, "pendant", 2.6);
  },
  salon(c) {
    c.serve((w) => T.shopCounter(w, 0x3a3440, "plain", undefined, c.seed), 1.6, -c.L + 2.2, c.H - 1.5, back, { must: true });
    line(-c.L + 0.6, c.L - 1.2, 1.45, (x, i) => { if (c.put(T.stylingChair, x, -c.H + 0.95, across) && i % 3 === 0) c.person("seated", x, -c.H + 1.15, towards, 0.52), c.person("floor", x + 0.1, -c.H + 1.85, towards); });
    line(-c.H + 0.5, c.H - 0.4, 0.95, (z, i) => i < 3 && c.put(T.backwash, c.L - 0.75, z, back));
    line(-c.L + 3.6, c.L - 1.8, 0.8, (x, i) => c.put(i % 4 === 3 ? T.plantPot(c.seed) : T.easyChair(0x5a3a52), x, c.H - 0.4, towards));
    posters(c, [0x5a3a52, 0xd9a0b0, 0x23262a]);
    lights(c, "spot", 1.9);
  },
  clothes(c) {
    c.serve((w) => T.shopCounter(w, 0x8a7a64, "plain", undefined, c.seed), Math.min(2.4, c.H * 2 - 1.4), c.L - 2.6, 0, back, { must: true });
    line(-c.H + 0.1, c.H - 0.1, 1.15, (z) => c.put(T.fittingRoom, c.L - 0.6, z, back));
    line(-c.H + 0.7, c.H - 0.5, 0.9, (z, i) => c.put(T.mannequin(c.seed + i), -c.L + 0.5, z, back));
    sides(c, 1.7, -c.L + 0.9, c.L - 1.4, (i) => T.clothesRail(1.6, c.seed + i));
    middle(c, -c.L + 1.7, c.L - 3.6, 1.6, 0.9, 1.15, (i) => (i % 2 ? T.clothesRail(1.5, c.seed + i + 40) : T.foldTable(c.seed + i)), 1.8);
    c.person("customer", -c.L + 1.4, 0.2, away);
    lights(c, "spot", 2);
  },
  furniture(c) {
    c.serve((w) => T.shopCounter(w, 0x6e4a2c, "plain", undefined, c.seed), 1.8, c.L - 1.7, 0, back, { must: true });
    line(-c.H + 0.2, c.H - 0.2, 2.3, (z, i) => c.put(T.carpetRolls(2.2, c.seed + i), c.L - 0.4, z, back));
    middle(c, -c.L + 0.6, c.L - 2.8, 2.7, 2.5, 0.9, (i) => (i % 3 === 2 ? T.bedSet(c.seed + i) : T.roomSet(c.seed + i)), 0.3);
    lights(c, "spot", 2.6);
  },
  showroom(c) {
    c.serve((w) => T.shopCounter(w, 0xe9e9e4, "plain", undefined, c.seed), 2, c.L - 1.6, 0, back, { must: true });
    middle(c, -c.L + 1, c.L - 3, 3.2, 4.6, 0.8, (i) => T.showCar(c.seed + i), 0.4);
    line(-c.L + 0.5, c.L - 3, 1.2, (x, i) => c.put(i % 3 ? T.easyChair(0x23262a) : T.plantPot(c.seed + i), x, c.H - 0.4, towards));
    posters(c, [0x23262a, 0xb3261e, 0x24508c]);
    lights(c, "spot", 2.4);
  },
  bookmaker(c) {
    c.serve((w) => T.shopCounter(w, 0x1f5a3a, "screen", undefined, c.seed), Math.min(2.4, c.H * 2 - 1.4), c.L - 1.6, 0, back, { must: true });
    sides(c, 2.1, -c.L + 0.6, c.L - 2.6, (i) => T.screens(2, c.seed + i));
    line(-c.L + 0.8, c.L - 3, 1.3, (x, i) => { for (const e of [-1, 1]) if (c.put(T.barStool, x, e * (c.H - 1.15), across) && i % 3 === 1 && e > 0) c.person("seated", x, e * (c.H - 1.15), across, 0.78); });
    line(-1.6, 1.6, 0.8, (z, i) => c.put(T.fruitMachine(c.seed + i), -c.L + 0.4, z, away));
    lights(c, "strip");
  },
  jeweller(c) {
    counterAt(c, OAKS, "glass", T.gems, 1.9, 4);
    c.put(T.vault, c.L - 0.3, 0, back);
    sides(c, 1.7, -c.L + 0.8, c.L - 2.8, (i) => T.shopCounter(1.65, OAKS, "glass", T.gems, c.seed + i, false));
    middle(c, -c.L + 2.2, c.L - 3.4, 1.7, 0.8, 1.3, (i) => T.shopCounter(1.65, OAKS, "glass", T.gems, c.seed + i + 20, false), 2.2);
    posters(c, [0x2a2438, 0xc9a24a]);
    lights(c, "spot", 1.7);
  },
  pawn(c) {
    c.serve((w) => T.shopCounter(w, 0x24405f, "screen", undefined, c.seed), Math.min(3, c.H * 2 - 1.4), c.L - 1.8, 0, back, { must: true });
    behind(c, 1.3, (i) => T.wallShelves(1.28, c.seed + i, "packets", [0x23262a, 0x6d7278, 0x8a5a24]));
    sides(c, 1.7, -c.L + 0.8, c.L - 2.8, (i) => (i % 3 === 2 ? T.wallShelves(1.6, c.seed + i, "packets", [0x23262a, 0x6d7278, 0x8a5a24, 0x9aa0a6]) : T.shopCounter(1.65, 0x24405f, "glass", T.pawned, c.seed + i, false)));
    middle(c, -c.L + 2.2, c.L - 3.4, 1.7, 0.8, 1.3, (i) => T.shopCounter(1.65, 0x24405f, "glass", T.pawned, c.seed + i + 20, false), 2.2);
    posters(c, [0xe8c02c, 0x24405f]);
    lights(c, "strip");
  },
};
/** Whether it has a room of its own here. */
export const hasRoom = (use: Use) => !!ROOMS[use];
export const layOut = (c: Room) => ROOMS[c.use]?.(c);

/** What a room's floor and walls are, by what it's for: a colour and the pattern on it (fitParts.ts MAT). */
export const FINISH: Partial<Record<Use, { floor: number; laid: number; walls: number }>> = {
  pub: { floor: 0x7a5434, laid: 20, walls: 0xd8c39a }, cafe: { floor: 0x9a7650, laid: 20, walls: 0xe6dfcf }, fastfood: { floor: 0xb9b4a8, laid: 21, walls: 0xf0ece0 },
  garage: { floor: 0x7d7f80, laid: 23, walls: 0xc9ccc9 }, workshop: { floor: 0x7d7f80, laid: 23, walls: 0xc9ccc9 }, showroom: { floor: 0xd5d6d4, laid: 21, walls: 0xf0f0ee },
  shop: { floor: 0xc2beb2, laid: 21, walls: 0xeceade }, petrol: { floor: 0xc2c2bd, laid: 21, walls: 0xf0f0ec }, supermarket: { floor: 0xcfcdc4, laid: 21, walls: 0xf0f0ec },
  offlicence: { floor: 0x8a6442, laid: 20, walls: 0xe0d6c2 }, chemist: { floor: 0xc9d0ce, laid: 21, walls: 0xf0f4f2 }, baker: { floor: 0xb99a78, laid: 21, walls: 0xf2e8d2 },
  butcher: { floor: 0xb8b8b4, laid: 21, walls: 0xf0f2f2 }, florist: { floor: 0x8f8778, laid: 21, walls: 0xe2e8da }, hardware: { floor: 0x9a968c, laid: 21, walls: 0xe4e0d4 },
  salon: { floor: 0x9d8a74, laid: 20, walls: 0xeee6e4 }, clothes: { floor: 0xa98a64, laid: 20, walls: 0xf0ece4 }, furniture: { floor: 0x8c8272, laid: 22, walls: 0xe8e2d6 },
  bookmaker: { floor: 0x2f4a3c, laid: 22, walls: 0xd9dcd2 }, bank: { floor: 0x5a6878, laid: 22, walls: 0xe8eaea }, jeweller: { floor: 0x4a3f52, laid: 22, walls: 0xe6dfd4 }, pawn: { floor: 0x59606a, laid: 22, walls: 0xe4e2d8 },
};
