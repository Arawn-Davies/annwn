import { region } from "../region/active";
import type { Building } from "./buildings";

/**
 * What a building is used for: most of the map's are only "yes", and what they are is in their name (a health
 * centre, a Co-op, a village hall). It decides the rooms inside, who's there and what you're told as you go in.
 */
export type Use =
  | "home" | "shop" | "cafe" | "pub" | "chapel" | "mosque" | "clinic" | "office" | "school" | "library"
  | "hall" | "workshop" | "hotel" | "station" | "store" | Trade;
/** The places with money in the till: each fitted out, signed and marked on the map as what it is. */
export type Trade = "bank" | "supermarket" | "offlicence" | "petrol" | "fastfood" | "jeweller" | "pawn";
export const TRADES: readonly Trade[] = ["bank", "supermarket", "offlicence", "petrol", "fastfood", "jeweller", "pawn"];
const isTrade = (use: Use): use is Trade => (TRADES as readonly Use[]).includes(use);

const KINDS: [RegExp, Use][] = [
  [/^(pub|bar|nightclub)$/, "pub"],
  [/^(hotel|hostel|guest_house|dormitory)$/, "hotel"],
  [/^(house|detached|semidetached_house|terrace|apartments|flats|bungalow|farm|cottage|cabin|chalet|static_caravan|mobile_home|park_home|houseboat|residential)$/, "home"],
  [/^supermarket$/, "supermarket"],
  [/^bank$/, "bank"],
  [/^fuel$/, "petrol"],
  [/^fast_food$/, "fastfood"],
  [/^(retail|shop|kiosk)$/, "shop"],
  [/^(restaurant|cafe)$/, "cafe"],
  [/^(church|chapel|cathedral|monastery)$/, "chapel"],
  [/^mosque$/, "mosque"],
  [/^(hospital|clinic|doctors)$/, "clinic"],
  [/^(school|college|university|kindergarten)$/, "school"],
  [/^library$/, "library"],
  [/^(hall|pavilion|community_centre|sports_centre|sports_hall|grandstand|student_union)$/, "hall"],
  [/^(industrial|warehouse|manufacture|factory|hangar|fire_station)$/, "workshop"],
  [/^train_station$/, "station"],
  [/^(office|government|civic|public|commercial|service)$/, "office"],
  [/^(garages?|shed|hut|barn|farm_auxiliary|agricultural|stable|cowshed|sty|outbuilding|greenhouse|conservatory|ruins|bunker|storage_tank|tank|silo|toilets|carport|roof|construction|collapsed|shelter|boathouse)$/, "store"],
];

// (in this order: "Church Farm" is a farm, "The Old Post Office Tearoom" a café, "Oadby Methodist Church Hall" a hall)
const NAMES: [RegExp, Use][] = [
  [/\bschool ?house$/, "home"],
  [/\b(public house|inn|arms|tavern|tafarn|brewery tap|taproom|sports bar|wine bar)\b/, "pub"],
  [/\b(hotel|guest ?house|hostel|gwesty|travelodge|premier inn|b ?& ?b)\b/, "hotel"],
  [/\b(day nursery|nursery school|pre-?school|playgroup|school|ysgol|academy|college|coleg|university|lecture theatre|faculty|kindergarten|sixth form)\b(?!.*\b(house|cottages?)$)/, "school"],
  [/\b(health|medical|surgery|surgeries|clinic|clinig|dental|dentists?|doctors?|hospital|ysbyty|meddygfa|iechyd|physio\w*|veterinary|vets?|opticians?|hospice)\b/, "clinic"],
  [/\b(library|llyfrgell)\b/, "library"],
  [/\b(masjid|mosque|islamic|jamia)\b/, "mosque"],
  [/\b(railway station|train station|bus station|gorsaf)\b/, "station"],
  // (the bank itself, not Bank Farm, Bank House or a bank's head office)
  [/\b(barclays|hsbc|natwest|lloyds bank|santander|halifax|tsb|nationwide$|handelsbanken|banking hub|co-operative bank|bank of (?!america)\w+|building society|banc)\b(?!.*\b(house|head office|farm|cottages?)\b)/, "bank"],
  [/\b(petrol|filling station|service station|texaco|esso|shell|bp)\b(?!.*\b(house|farm|cottages?|car wash)\b)/, "petrol"],
  [/\b(jewell?ers?|jewell?ery|goldsmiths?|gemydd(ion)?)\b(?!.*\bhouse$)/, "jeweller"],
  [/\b(pawn ?brokers?|cash converters|cash generator|cash (for|4) gold|(fast|quick|speedy) ?cash)\b(?!.*\bhead office\b)/, "pawn"],
  [/\b(off[- ]?licen[cs]es?|bargain booze|wines?|spirits)\b(?!.*\bbar\b)/, "offlicence"],
  [/\b(mcdonald'?s?|kfc|burgers?|burger king|subway|greggs|kebabs?|takeaway|take away|chippy|fish (&|and) chips?|chips|pizza|fried chicken)\b(?!.*\bcaf[eé]\b)/, "fastfood"],
  [/\b(caf[eé]|caffi|coffee|costa|starbucks|tea ?rooms?|tearoom|restaurant|bistro|pizza|pizzeria|grill|kebab|takeaway|chippy|fish (&|and) chips?|chips|mcdonald'?s?|kfc|burger king|subway|greggs|tandoori|balti|canteen|cafeteria)\b/, "cafe"],
  [/\b(village hall|church hall|parish hall|community|neuadd|canolfan|memorial hall|scouts?|guides?|social club|youth|sports?|leisure|cricket|football|rugby|bowls|tennis|golf|gym|theatre|theatr|cinema|pavilion|town hall|institute|army cadets?|legion)\b/, "hall"],
  [/\b(farm|cottages?|villas?|bungalow|fferm|bwthyn|care home|nursing home|residential home|almshouses|halls? of residence)$/, "home"],
  [/\b(church|chapel|capel|eglwys|cathedral|saints?|st\.? \w+'?s?$|methodist|baptist|catholic|gurdwara|mandir|temple|synagogue|kingdom hall|meeting house)\b/, "chapel"],
  [/\b(tesco|aldi|lidl|asda|morrisons|sainsbury'?s?|iceland|waitrose|co-?op(erative)? food|supermarket|archfarchnad)\b(?!.*\b(car (park|wash)|distribution|warehouse|funeral\w*|travel|pharmacy)\b)/, "supermarket"],
  [/\b(shop|siop|stores?|spar|co-?op(erative)?|tesco|aldi|lidl|asda|morrisons|sainsbury'?s?|iceland|waitrose|premier|londis|nisa|costcutter|b ?& ?m|boots|pharmacy|fferyllfa|chemist|post office|swyddfa'?r post|supermarket|express|hair\w*|barbers?|beauty|bakery|butchers?|florist|off licence|newsagents?|market|bank|halfords|argos|wickes|screwfix|food ?hall)\b/, "shop"],
  [/\b(garage|motors?|tyres?|mot|autos?|car|works|gwaith|workshops?|ltd|limited|engineering|depot|warehouse|unit|industrial|mill|foundry|fire station|recycling|plant|hangar|factory)\b/, "workshop"],
  [/\b(offices?|swyddfa|police|heddlu|council|cyngor|court house|magistrates|telephone exchange|centre|building|chambers|headquarters|hq|services|hub)\b/, "office"],
  [/\b(mineshaft|shaft|containers?|hide|hut|shed|barn|shelter|bunker|substation|sub-station|pump ?house|toilets?|tower|castle|ruins?)\b/, "store"],
];

/** Kinds that say little or nothing: the name, where there is one, says more. */
const VAGUE = new Set(["yes", "public", "civic", "commercial", "service", "building", "retail", "residential", "shop"]);
const BIG = 420; // square metres: nobody's house, past this

function footprint(points: number[]) {
  let s = 0;
  const n = points.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) s += points[j * 2] * points[i * 2 + 1] - points[i * 2] * points[j * 2 + 1];
  return Math.abs(s) / 2;
}

type Known = Pick<Building, "kind" | "name" | "points"> & { id?: number; region?: string };
const SUPER = 280; // square metres: a Tesco Express is a corner shop

/** 0 to 1, always the same for a building: in any order, whichever others are loaded. */
function lot(id: number, salt: number): number {
  let h = Math.imul((id % 0x7fffffff) ^ Math.imul(salt, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000;
}
/** How many in a hundred of the shops the map leaves unnamed are each trade, by size; the rest are just shops. */
const SMALL: [Trade, number][] = [["fastfood", 16], ["offlicence", 13], ["bank", 8], ["jeweller", 8], ["pawn", 8], ["petrol", 4]];
const LARGE: [Trade, number][] = [["supermarket", 60], ["bank", 15], ["petrol", 5]];
function supposed(b: Known): Use {
  const area = footprint(b.points);
  if (b.id === undefined || area < 25) return "shop";
  let n = lot(b.id, 1) * 100;
  for (const [trade, share] of area > SUPER ? LARGE : SMALL) if ((n -= share) < 0) return trade;
  return "shop";
}

export function useOf(b: Known): Use {
  const kind = b.kind ?? "yes";
  const named = b.name && VAGUE.has(kind) ? NAMES.find(([k]) => k.test(b.name!.toLowerCase()))?.[1] : undefined;
  if (named) return named === "supermarket" && footprint(b.points) < SUPER ? "shop" : named;
  const known = KINDS.find(([k]) => k.test(kind))?.[1];
  if (known === "shop" && !b.name && kind !== "kiosk") return supposed(b);
  if (known) return known;
  return footprint(b.points) > BIG ? "office" : "home";
}

const CALLED: Record<Use, string> = {
  home: "a house", shop: "a shop", cafe: "a café", pub: "a pub", chapel: "a chapel", mosque: "a mosque", clinic: "a surgery",
  office: "offices", school: "a school", library: "a library", hall: "a hall", workshop: "a workshop", hotel: "a hotel",
  station: "a station", store: "a store", bank: "a bank", supermarket: "a supermarket", offlicence: "an off-licence",
  petrol: "a petrol station", fastfood: "a takeaway", jeweller: "a jeweller's", pawn: "a pawnbroker's",
};

/** The trade a building's in, if it's one of them. Quick for the thousands that aren't. */
export function tradeOf(b: Known): Trade | undefined {
  if (!b.name && (!b.kind || b.kind === "yes" || b.kind === "house")) return undefined;
  const use = useOf(b);
  return isTrade(use) ? use : undefined;
}

/** Made-up names, for those the map gives none: in Gwynedd, and anywhere else. */
const NAMED: Record<Trade, { cy: string[]; en: string[] }> = {
  bank: { cy: ["Banc y Ddraig Werdd", "Banc Tair Afon", "Banc y Bobl Fach"], en: ["Three Rivers Bank", "Greenwyvern Bank", "Old Penny Building Society"] },
  supermarket: { cy: ["Basged Lawn", "Troli Mawr", "Digonedd"], en: ["Basket & Barrow", "Big Trolley", "Plentimart"] },
  offlicence: { cy: ["Y Botel Olaf", "Corcyn", "Diferyn Bach"], en: ["The Last Bottle", "Corks & Cans", "Wobbly Shelf Wines"] },
  petrol: { cy: ["Petrol Pen y Bryn", "Tanwydd y Ddraig", "Pwmp a Phaned"], en: ["Longmile Fuels", "Wyvern Petrol", "Pump & Pasty"] },
  fastfood: { cy: ["Byrgyrs Dai Mawr", "Sglods y Sgwâr", "Cyw Poeth"], en: ["Big Dai's Burgers", "Chips Ahoy There", "Cluck Yeah Chicken"] },
  jeweller: { cy: ["Tlysau Tegwen", "Aur ac Arian", "Gemau Gwenllian"], en: ["Carrington Carat", "Glint & Daughters", "The Gilded Magpie"] },
  pawn: { cy: ["Arian Sydyn", "Pres Poced", "Ail Gyfle"], en: ["Fast Cash Corner", "Dosh Today", "Second Chance Pawn"] },
};
/** A building's name: the map's, or a made-up one for a trade with none. */
export function nameOf(b: Known): string | undefined {
  if (b.name) return b.name;
  const trade = b.id === undefined ? undefined : tradeOf(b);
  if (!trade) return undefined;
  const names = NAMED[trade][(b.region ?? region().id) === "gogledd-cymru" ? "cy" : "en"];
  return names[Math.floor(lot(b.id!, 2) * names.length)];
}
/** What a building is called as you go in: its name, or what it is. */
export function calledOf(b: Known): string {
  const name = nameOf(b);
  if (name) return name;
  return !b.kind || VAGUE.has(b.kind) ? CALLED[useOf(b)] : b.kind.replace(/^semidetached_house$/, "semi-detached house").replace(/_/g, " ");
}

/** Who's there to talk to: someone at home, someone at work, or nobody. */
export function speakerIn(use: Use): "resident" | "worker" | undefined {
  return use === "home" ? "resident" : use === "store" ? undefined : "worker";
}

/** A shelter you wait under (a tram's, a bus's): a roof on posts, not a stone house with a front door. */
export const isWaitingShelter = (name: string | undefined) => !!name && /\b(tram|bus|coach|passenger|waiting|cycle|smoking|platform)\b.*\bshelters?\b/i.test(name);
