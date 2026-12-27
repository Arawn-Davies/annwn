import type { Character } from "../region/api";
import { TRADE_MARKS } from "../world/shopFronts";
import type { Trade } from "../world/usage";
import type { MapMarker, Shape } from "./minimap";
import type { ListedShop } from "../world/shopList";
import { devastated } from "../world/devastation";
import { distanceText } from "./waypoint";

/** The map's key, and what the maps show: one kind of thing and nothing else, or any of them on
 * or off, and from one of a kind to the next (K; D-pad down on the large map). */
export type KeyRow = { id: string; text: string; colour: string; shape: Shape };
export const MAP_KEY = "ardudwy-map-key";
/** How large a marker is when its kind's the only one shown: the large map draws one that size over the places' names
 * (app.cpp's drawMarks has the same number). */
export const LOOKED_FOR = 7;

const TRADES = Object.keys(TRADE_MARKS) as Trade[];
/** What a named character's marked as. */
export const namedKind = (name: string) => `named:${name}`;

export const keyRows = (characters: Character[]): KeyRow[] => [
  ...TRADES.map((id): KeyRow => ({ id, ...TRADE_MARKS[id], shape: "till" })),
  { id: "pub", colour: "#e0a020", shape: "pint", text: "Pub or bar" },
  { id: "weapon", colour: "#ff3b3b", shape: "weapon", text: "Weapon" },
  { id: "cash", colour: "#7ee07a", shape: "square", text: "Cash dropped" },
  { id: "packet", colour: "#ffffff", shape: "dot", text: "Drug packets" },
  { id: "dealer", colour: "#c8ff3c", shape: "diamond", text: "Dealer" },
  { id: "police", colour: "#1c3fb0", shape: "pig", text: "Police officer" },
  ...characters.map((c): KeyRow => ({ id: namedKind(c.name), colour: c.map.colour, shape: "footprint", text: c.map.key })),
  { id: "flight", colour: "#ffffff", shape: "plane", text: "Aircraft (flying)" },
  { id: "aircraft", colour: "#9fe3ff", shape: "plane", text: "Aircraft you can take (E)" },
  { id: "bike", colour: "#5ab0ff", shape: "bike", text: "Bicycle" },
  { id: "car", colour: "#d02a30", shape: "square", text: "Your car" },
  { id: "traffic", colour: "#c9ccd0", shape: "dot", text: "Traffic" },
  { id: "busStop", colour: "#ffd23f", shape: "square", text: "Bus stop (J: timetable)" },
  { id: "coach", colour: "#c8102e", shape: "square", text: "Rail replacement coach" },
  { id: "station", colour: "#ffffff", shape: "square", text: "Station" },
  { id: "train", colour: "#f2c21a", shape: "diamond", text: "Train" },
];

export type KeyCommand = "toggle" | "close" | "up" | "down" | "only" | "tick";
type Place = { x: number; z: number; name?: string };

/** The key: its rows (two at the top are for all of them), which are on, and moving about it. `open`: showing to begin with. */
export function createMapKey(characters: Character[], kept: () => string | null, keep: (text: string) => void, shops: () => ListedShop[], open = false) {
  const kinds = keyRows(characters);
  const total = kinds.length + 2;
  const isShop = (id: string) => id in TRADE_MARKS;
  let off: Set<string> | undefined, at = -1, version = 0;
  let step = -1, found = "";
  const hidden = () => {
    if (off) return off;
    off = new Set();
    try {
      const was: unknown = JSON.parse(kept() ?? "[]");
      if (Array.isArray(was)) off = new Set(kinds.filter((r) => was.includes(r.id)).map((r) => r.id));
    } catch {
      /* unreadable: all of them shown */
    }
    return off;
  };
  /** Whether a row's kind (`k` from the top) is all that's shown. */
  const only = (k: number) => {
    const h = hidden();
    return k === 0 ? h.size === 0 : kinds.every((r) => h.has(r.id) !== (k === 1 ? isShop(r.id) : r === kinds[k - 2]));
  };
  const show = (k: number) => {
    const h = hidden();
    h.clear();
    if (k > 0) for (const r of kinds) if (k === 1 ? !isShop(r.id) : r !== kinds[k - 2]) h.add(r.id);
  };
  const changed = () => {
    version++;
    keep(JSON.stringify([...hidden()]));
  };
  const pick = (k: number) => {
    if (k !== at) (step = -1), (found = "");
    at = k;
    version++;
  };
  /** The size of what's being looked for, one kind of thing or the shops, drawn however far the map's zoomed out; 0 with the lot shown. */
  const looking = () => (kinds.length - hidden().size === 1 ? LOOKED_FOR : only(1) ? 4.5 : 0);
  return {
    open: () => open,
    /** The row picked out (-1: none). */
    at: () => (open ? at : -1),
    /** Goes up with every change. */
    version: () => version,
    /** The one last gone to: "Halifax · 1.2 km · 3 of 102". */
    found: () => found,
    rows: () => {
      const h = hidden();
      return [
        { id: "all", text: "Show everything", on: only(0) },
        { id: "shops", text: "Shops only", on: only(1) },
        ...kinds.map((r) => ({ ...r, on: !h.has(r.id) })),
      ] as (Partial<KeyRow> & { id: string; text: string; on: boolean })[];
    },
    /** `row`: the one clicked on, else the one picked out. */
    command(c: KeyCommand, row = at) {
      if (c === "toggle") {
        const shut = open && at >= 0;
        open = !shut;
        pick(shut ? -1 : 0);
      } else if (c === "close") {
        open = false;
        pick(-1);
      } else if (c === "down" || c === "up") {
        pick(!open || at < 0 ? 0 : (at + (c === "down" ? 1 : total - 1)) % total);
        open = true;
      } else if ((c === "only" || c === "tick") && open && row >= 0 && row < total) {
        pick(row);
        if (c === "only" || row < 2) show(only(row) ? 0 : row);
        else {
          const h = hidden(), { id } = kinds[row - 2];
          if (!h.delete(id)) h.add(id);
        }
        changed();
      }
    },
    /** The next one (`dir` 1; -1 the last) of the kind picked out, the nearest to `you` first; undefined if there's none. */
    next(dir: number, you: { x: number; z: number }, marks: MapMarker[]): { x: number; z: number } | undefined {
      if (!open || at < 1) return undefined;
      const id = kinds[at - 2]?.id;
      const places: Place[] = at === 1 || isShop(id) ? shops().filter((s) => (at === 1 || s.trade === id) && !devastated(s.x, s.z)) : marks.filter((m) => m.kind === id).map((m) => ({ x: m.x, z: m.z, name: m.label }));
      version++;
      if (!places.length) {
        found = "None of them about";
        return undefined;
      }
      if (id && hidden().delete(id)) changed();
      const away = (p: Place) => Math.hypot(p.x - you.x, p.z - you.z);
      places.sort((a, b) => away(a) - away(b));
      step = step < 0 ? (dir > 0 ? 0 : places.length - 1) : (Math.min(step, places.length - 1) + dir + places.length) % places.length;
      const p = places[step];
      found = [p.name, distanceText(away(p)), `${step + 1} / ${places.length}`].filter(Boolean).join(" · ");
      return { x: p.x, z: p.z };
    },
    /** Only the markers of the kinds that are on (one of no kind, the police's search, always is), those looked for large. */
    shown(marks: MapMarker[]) {
      const h = hidden(), large = looking();
      return marks.filter((m) => !m.kind || !h.has(m.kind)).map((m) => (large && m.kind ? { ...m, size: Math.max(m.size, large) } : m));
    },
    /** The whole map's shops, those that are on: named once it's them that's looked for. */
    shops(): MapMarker[] {
      const h = hidden(), large = looking();
      return shops()
        .filter((s) => !h.has(s.trade) && !devastated(s.x, s.z))
        .map((s) => ({ kind: s.trade, x: s.x, z: s.z, colour: TRADE_MARKS[s.trade].colour, size: large || 3.2, shape: "till", label: large ? s.name : undefined }));
    },
  };
}
export type MapKey = ReturnType<typeof createMapKey>;
