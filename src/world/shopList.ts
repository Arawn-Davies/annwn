import type { Join } from "../region/joins";
import { LISTED, type Listed } from "./usage";

/**
 * Every bank, garage, pub, petrol station... on the whole map, for its key: the buildings themselves are only held near you.
 * regions/<id>/shops.json, made from the baked world by scripts/shops.mjs.
 */
type Lists = Record<Listed, [x: number, z: number, name: string][]>;
const FILES = import.meta.glob("../../regions/*/shops.json", { eager: true, import: "default" }) as Record<string, Lists>;
const LISTS = new Map(Object.entries(FILES).map(([path, list]) => [path.split("/").at(-2)!, list]));

export type ListedShop = { x: number; z: number; trade: Listed; name: string };

/** The shops of a region, and of those joined on to it where they stand there (one on the border, in both, once). */
export function shopList(region: string, joins: Join[], lists: Map<string, Lists> = LISTS): ListedShop[] {
  const out = new Map<string, ListedShop>();
  for (const j of [{ region, x: 0, z: 0 }, ...joins]) {
    const list = lists.get(j.region);
    for (const trade of list ? LISTED : [])
      for (const [x, z, name] of list![trade]) {
        const key = `${trade}/${x + j.x}/${z + j.z}`;
        if (!out.has(key)) out.set(key, { x: x + j.x, z: z + j.z, trade, name });
      }
  }
  return [...out.values()];
}
