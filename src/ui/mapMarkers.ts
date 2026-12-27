import { region } from "../region/active";
import { devastated } from "../world/devastation";
import { namedKind } from "./mapKey";
import type { MapMarker } from "./minimap";

type At = { x: number; z: number };

/** What the maps mark: each source optional (a version passes what it has). */
export type MarkerSources = {
  pubs?: { name: string; door?: [number, number] }[];
  /** The banks, supermarkets, jewellers...: each its trade's colour. */
  shops?: (At & { colour: string; kind?: string })[];
  packets?: (At & { taken?: boolean; colour: string })[];
  weapons?: (At & { taken?: boolean })[];
  cash?: (At & { taken?: boolean })[];
  bikes?: (At & { shown: boolean })[];
  busStops?: At[];
  airfield?: At; // where to name it
  parkedAircraft?: At[];
  coaches?: At[];
  dealers?: At[];
  police?: At[];
  radar?: MapMarker[];
  stations?: (At & { name: string })[];
  trains?: At[];
  traffic?: At[];
  flights?: At[];
  /** Your car, when you're not in it. */
  car?: At;
  /** The region's named characters, wherever they've got to: a big footprint each, in their colour. */
  named?: { at: At; name: string; colour: string }[];
};

/** The markers on the corner map and the large map, in the web game's colours and shapes. */
export function mapMarkers(s: MarkerSources): MapMarker[] {
  const marks: MapMarker[] = [...(s.radar ?? [])];
  for (const pub of s.pubs ?? []) if (pub.door && !devastated(...pub.door)) marks.push({ kind: "pub", x: pub.door[0], z: pub.door[1], colour: "#e0a020", size: 4, shape: "pint", label: pub.name });
  for (const shop of s.shops ?? []) if (!devastated(shop.x, shop.z)) marks.push({ kind: shop.kind, x: shop.x, z: shop.z, colour: shop.colour, size: 3.2, shape: "till" });
  for (const p of s.packets ?? []) if (!p.taken) marks.push({ kind: "packet", x: p.x, z: p.z, colour: p.colour, size: 2.5 });
  for (const p of s.weapons ?? []) if (!p.taken) marks.push({ kind: "weapon", x: p.x, z: p.z, colour: "#ff3b3b", size: 3, shape: "weapon" });
  for (const d of s.cash ?? []) if (!d.taken) marks.push({ kind: "cash", x: d.x, z: d.z, colour: "#7ee07a", size: 2.5, shape: "square" });
  for (const b of s.bikes ?? []) if (b.shown) marks.push({ kind: "bike", x: b.x, z: b.z, colour: "#5ab0ff", size: 2.5, shape: "bike" });
  for (const b of s.busStops ?? []) if (!devastated(b.x, b.z)) marks.push({ kind: "busStop", x: b.x, z: b.z, colour: "#ffd23f", size: 3, shape: "square" });
  if (s.airfield) marks.push({ x: s.airfield.x, z: s.airfield.z, colour: "#9fe3ff", size: 0.1, label: region().airfield?.name ?? "Airfield" });
  for (const a of s.parkedAircraft ?? []) marks.push({ kind: "aircraft", x: a.x, z: a.z, colour: "#9fe3ff", size: 4.5, shape: "plane" });
  for (const c of s.coaches ?? []) marks.push({ kind: "coach", x: c.x, z: c.z, colour: "#c8102e", size: 4, shape: "square" });
  for (const d of s.dealers ?? []) marks.push({ kind: "dealer", x: d.x, z: d.z, colour: "#c8ff3c", size: 4, shape: "diamond" });
  for (const p of s.police ?? []) marks.push({ kind: "police", x: p.x, z: p.z, colour: "#1c3fb0", size: 3.5, shape: "pig" });
  for (const st of s.stations ?? []) marks.push({ kind: "station", x: st.x, z: st.z, colour: "#ffffff", size: 3, shape: "square", label: st.name });
  for (const t of s.trains ?? []) marks.push({ kind: "train", x: t.x, z: t.z, colour: "#f2c21a", size: 4, shape: "diamond" });
  for (const p of s.traffic ?? []) marks.push({ kind: "traffic", x: p.x, z: p.z, colour: "#c9ccd0", size: 2 });
  for (const f of s.flights ?? []) marks.push({ kind: "flight", x: f.x, z: f.z, colour: "#ffffff", size: 3.5, shape: "plane" });
  if (s.car) marks.push({ kind: "car", x: s.car.x, z: s.car.z, colour: "#d02a30", size: 3, shape: "square" });
  for (const c of s.named ?? []) marks.push({ kind: namedKind(c.name), x: c.at.x, z: c.at.z, colour: c.colour, size: 6, shape: "footprint", label: c.name });
  return marks;
}
