import type { Job } from "../shared/slices";
import { finish } from "../shared/slices";
import { type Building, isShopName } from "./buildings";
import { devastated } from "./devastation";
import { isRuined } from "./ruins";
import { type Listed, RETAIL, type Trade, listedAs, nameOf, tradeOf, useOf } from "./usage";

/**
 * The shops' fronts: a sign over each one's door, in its trade's colours, and its mark on the map. Shared by the web
 * game (shopSigns.ts draws them) and the native ports (App::drawBoards).
 */
export type Front = { building: Building; name: string; trade?: Trade; listed?: Listed; door: [number, number]; facing: number; /** Its wall, metres either side of the door as you face it. */ left: number; right: number };
/** A sign as it's drawn: `width` by 0.5 m, its foot's middle at (x, y, z), facing `facing` (radians, 0 faces +z). */
export type Sign = { id: number; x: number; y: number; z: number; facing: number; name: string; board: number; ink: number; stripe: number; width: number };

export const SIGN_WIDTH = 4; // at the most: no wider than the wall it's on
export const SIGN_HEIGHT = 0.5;
/** The board, its letters and the stripe along its foot (sRGB). */
const COLOURS: Record<Trade | "shop" | "pub", [number, number, number]> = {
  pub: [0x1d2a1f, 0xe8c66a, 0xc9a24a],
  shop: [0xf3f1ea, 0x1d1d1d, 0x1b4f8a],
  bank: [0x16304f, 0xf4f4f0, 0xc9a24a],
  supermarket: [0x2f7d3a, 0xffffff, 0xe8d44a],
  offlicence: [0x5a1f2e, 0xf6e7c8, 0xc9a24a],
  petrol: [0xf4f4f0, 0xb3261e, 0xb3261e],
  fastfood: [0xb3261e, 0xffe27a, 0xffc72c],
  jeweller: [0x17171c, 0xe2c26a, 0xe2c26a],
  pawn: [0xffd21f, 0x17171c, 0x17171c],
};
/** The trades' colours on the maps. */
export const TRADE_MARKS: Record<Listed, { colour: string; text: string; shape?: "pint" }> = {
  bank: { colour: "#5b8fd6", text: "Bank" },
  supermarket: { colour: "#57b05f", text: "Supermarket" },
  offlicence: { colour: "#b0486a", text: "Off-licence" },
  petrol: { colour: "#ff7a3c", text: "Petrol station" },
  fastfood: { colour: "#ffc72c", text: "Fast food" },
  jeweller: { colour: "#e6eef2", text: "Jeweller" },
  pawn: { colour: "#d8b400", text: "Fast cash and pawnbroker" },
  garage: { colour: "#8fa3b5", text: "Garage" },
  showroom: { colour: "#4fd0c8", text: "Car dealer" },
  shop: { colour: "#c9a2e8", text: "Other shops" },
  cafe: { colour: "#d99a6c", text: "Café or restaurant" },
  pub: { colour: "#e0a020", text: "Pub or bar", shape: "pint" },
};

/** The wall a building's door is in: which way it faces, and how far it goes either side of the door (to the left and the
 * right of it, seen from outside), past a corner that's hardly one. */
export function doorWall(b: Building): { facing: number; left: number; right: number } {
  const p = b.points, n = p.length / 2, [x, z] = b.door!;
  let best = Infinity, wall = 0, along = 0, twice = 0;
  const edge = (i: number) => {
    const k = ((i % n) + n) % n, j = (k + 1) % n, dx = p[j * 2] - p[k * 2], dz = p[j * 2 + 1] - p[k * 2 + 1];
    return { dx, dz, long: Math.hypot(dx, dz) };
  };
  for (let i = 0; i < n; i++) {
    const { dx, dz, long } = edge(i), ax = p[i * 2], az = p[i * 2 + 1], j = (i + 1) % n;
    twice += ax * p[j * 2 + 1] - p[j * 2] * az;
    if (!long) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (long * long))), d = Math.hypot(ax + t * dx - x, az + t * dz - z);
    if (d < best) (best = d), (wall = i), (along = t * long);
  }
  const { dx, dz, long } = edge(wall);
  const reach = (step: 1 | -1) => {
    let more = 0;
    for (let i = 1; i < n; i++) {
      const e = edge(wall + i * step);
      if (e.long && (e.dx * dx + e.dz * dz) / (e.long * long) < 0.995) break;
      more += e.long;
    }
    return more;
  };
  const back = along + reach(-1), on = long - along + reach(1), facing = Math.atan2(dz, -dx);
  return twice > 0 ? { facing, left: on, right: back } : { facing: facing + Math.PI, left: back, right: on };
}

export const shopFronts = (buildings: Building[]): Front[] => finish(shopFrontsJob(buildings));
/** shopFronts a few hundred buildings at a time (slices.ts). */
export function* shopFrontsJob(buildings: Building[]): Job<Front[]> {
  const out: Front[] = [];
  for (const [i, b] of buildings.entries()) {
    if (i % 400 === 399) yield;
    if (!b.door) continue;
    const trade = tradeOf(b);
    // (a shop or a café by what it is or what it's called, if it has a name to put up)
    if (!trade && !(b.name && (isShopName(b.name) || ["shop", "cafe", "pub", ...RETAIL].includes(useOf(b))))) continue;
    out.push({ building: b, name: nameOf(b)!, trade, listed: listedAs(b), door: b.door, ...doorWall(b) });
  }
  return out;
}

/** The signs within `range` metres of (x, z), the nearest `max`; none on a building that's come down. */
export function signsNear(fronts: Front[], x: number, z: number, range: number, max: number, ground: (x: number, z: number) => number): Sign[] {
  const away = (f: Front) => Math.hypot(f.door[0] - x, f.door[1] - z);
  return fronts
    .filter((f) => away(f) < range && !isRuined(f.building) && !devastated(f.door[0], f.door[1]))
    .sort((a, b) => away(a) - away(b))
    .slice(0, max)
    .map((f) => {
      const [board, ink, stripe] = COLOURS[f.trade ?? (f.building.kind === "pub" ? "pub" : "shop")], b = f.building, [dx, dz] = f.door;
      const g = ground(dx, dz);
      // over the door, or as near as it can be and stay on its own wall
      const width = Math.min(SIGN_WIDTH, Math.max(1, f.left + f.right - 0.2)), room = Math.max(0, (f.left + f.right - width) / 2 - 0.1);
      const aside = Math.max(-room, Math.min(room, -(f.right - f.left) / 2)) + (f.right - f.left) / 2; // to the right of the door, from in front
      // (flat on the wall, over the door: that's at its floor's level, up a step or two on a slope)
      return { id: b.id, x: dx + Math.sin(f.facing) * 0.08 + Math.cos(f.facing) * aside, y: Math.max(Number.isFinite(g) ? g : b.base, b.base, b.floor ?? -Infinity) + 2.5, z: dz + Math.cos(f.facing) * 0.08 - Math.sin(f.facing) * aside, facing: f.facing, name: f.name, board, ink, stripe, width };
    });
}

/** What the maps mark: the businesses' doors, those still standing. */
export const tradeMarks = (fronts: Front[]) =>
  fronts.flatMap((f) => (f.listed && !isRuined(f.building) ? [{ x: f.door[0], z: f.door[1], colour: TRADE_MARKS[f.listed].colour, kind: f.listed as string, shape: TRADE_MARKS[f.listed].shape, label: f.listed === "pub" ? f.name : undefined }] : []));
