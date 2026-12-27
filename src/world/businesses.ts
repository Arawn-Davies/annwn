import type { Building } from "./buildings";

/**
 * What trades in each building, from OpenStreetMap: regions/<id>/businesses.json, by the building's id (OpenStreetMap's own),
 * made by scripts/businesses.mjs. The bake keeps only what a building is ("yes", "retail"), not the shop in it.
 */
type Listed = Record<string, [kind: string, name: string]>;
const FILES = import.meta.glob("../../regions/*/businesses.json", { eager: true, import: "default" }) as Record<string, Listed>;
const LISTS = Object.values(FILES);

/** The building with its business on it, if it has one: its kind is the shop's (bank, car_repair, hairdresser...), its name the shop's. */
export function trading(b: Building, lists: Listed[] = LISTS): Building {
  for (const list of lists) {
    const one = Object.hasOwn(list, b.id) ? list[b.id] : undefined;
    if (!one) continue;
    b.kind = /^(bar|nightclub|biergarten)$/.test(one[0]) ? "pub" : one[0];
    if (one[1]) b.name = one[1];
    break;
  }
  return b;
}
