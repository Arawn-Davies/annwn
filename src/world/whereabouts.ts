import type { Lang } from "../ui/lang";
import { type RoadIndex, roadsRound } from "./roadIndex";
import type { Road } from "./roads";

// The line under the minimap: the road or street you're on or beside, by its name or its number; where there's none, the
// place (districts.ts). Each game asks as often as it likes: it's worked out afresh a few times a second.

const BESIDE = 14; // metres from a road's edge you're still on it: its pavement, a front garden, a shop on it
const HOLD = 3; // metres past its edge the road you're on is kept: crossing another doesn't change the name
const AGAIN = 0.25; // seconds between looks

/** A road's name and number, in the chosen language; undefined for one with neither. */
export function roadTitle(r: Pick<Road, "name" | "nameCy" | "ref">, language: Lang): string | undefined {
  const name = (language === "cy" && r.nameCy) || r.name || r.nameCy;
  const ref = r.ref?.split(";").map((s) => s.trim()).filter(Boolean).join(" / ");
  return name && ref && name !== ref ? `${name} · ${ref}` : name || ref || undefined;
}

/** The road at (x, z): `was` while you're still on it, else the nearest with a name within BESIDE of its edge. */
export function roadAt(index: RoadIndex, x: number, z: number, language: Lang, was?: string): string | undefined {
  let best: string | undefined, least = BESIDE;
  for (const s of roadsRound(x, z, index)) {
    if (!s.road.name && !s.road.nameCy && !s.road.ref) continue;
    const ex = s.bx - s.ax, ez = s.bz - s.az, len2 = ex * ex + ez * ez;
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - s.ax) * ex + (z - s.az) * ez) / len2));
    const off = Math.hypot(x - s.ax - ex * t, z - s.az - ez * t) - s.half;
    if (off >= least && off > HOLD) continue;
    const title = roadTitle(s.road, language);
    if (title === was && off <= HOLD) return was;
    if (off < least) (least = off), (best = title);
  }
  return best;
}

export function createWhereabouts() {
  let looked = -Infinity, line = "", road: string | undefined, spoken: Lang | undefined;
  return {
    /** The line for (x, z) at `now` seconds: `index` undefined when you're up in the air over the roads (or there are none yet). */
    at(x: number, z: number, now: number, index: RoadIndex | undefined, language: Lang, place: () => string): string {
      if (now >= looked && now - looked < AGAIN && language === spoken) return line;
      looked = now;
      spoken = language;
      road = index && roadAt(index, x, z, language, road);
      return (line = road ?? place());
    },
  };
}
