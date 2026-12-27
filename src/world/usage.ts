import { region } from "../region/active";
import type { Building } from "./buildings";

/**
 * What a building is used for: most of the map's are only "yes", and what they are is in their name (a health
 * centre, a Co-op, a village hall). It decides the rooms inside, who's there and what you're told as you go in.
 */
export type Use =
  | "home" | "shop" | "cafe" | "pub" | "chapel" | "mosque" | "clinic" | "office" | "school" | "library"
  | "hall" | "workshop" | "hotel" | "station" | "store" | Retail | Trade;
/** Shops that are fitted out as what they sell. */
export type Retail = "garage" | "showroom" | "salon" | "clothes" | "chemist" | "baker" | "butcher" | "florist" | "hardware" | "furniture" | "bookmaker";
/** The places with money in the till: each fitted out, signed and marked on the map as what it is. */
export type Trade = "bank" | "supermarket" | "offlicence" | "petrol" | "fastfood" | "jeweller" | "pawn";
/** What the maps mark and their key lists: the trades, and every other business by the sort of place it is. */
export type Listed = Trade | "garage" | "showroom" | "shop" | "cafe" | "pub";
export const RETAIL: readonly Use[] = ["garage", "showroom", "salon", "clothes", "chemist", "baker", "butcher", "florist", "hardware", "furniture", "bookmaker"];
export const TRADES: readonly Trade[] = ["bank", "supermarket", "offlicence", "petrol", "fastfood", "jeweller", "pawn"];
export const LISTED: readonly Listed[] = [...TRADES, "garage", "showroom", "shop", "cafe", "pub"];
const isTrade = (use: Use): use is Trade => (TRADES as readonly Use[]).includes(use);

// (OpenStreetMap's own words for a business too: shop=, amenity= and craft=, businesses.ts)
const KINDS: [RegExp, Use][] = [
  [/^(car_repair|tyres|car_parts|motorcycle_repair|car_wash|repair)$/, "garage"],
  [/^(car|motorcycle|caravan|car_rental|truck|boat)$/, "showroom"],
  [/^(hairdresser|beauty|massage|tattoo|cosmetics|perfumery|hairdresser_supply|nails)$/, "salon"],
  [/^(clothes|shoes|boutique|fashion|fashion_accessories|bag|charity|second_hand|tailor|baby_goods|outdoor|sports|fabric|dry_cleaning|laundry)$/, "clothes"],
  [/^(pharmacy|chemist|optician|medical_supply|hearing_aids|health_food|nutrition_supplements|mobility|herbalist)$/, "chemist"],
  [/^(bakery|pastry|confectionery|chocolate|deli|cheese)$/, "baker"],
  [/^(butcher|seafood)$/, "butcher"],
  [/^(florist|garden_centre|garden_furniture)$/, "florist"],
  [/^(doityourself|hardware|trade|paint|tool_hire|electrical|locksmith|agrarian|builder|building_materials|plumber|craft|fireplace|glaziery)$/, "hardware"],
  [/^(furniture|kitchen|bed|carpet|flooring|tiles|interior_decoration|houseware|curtain|window_blind|bathroom_furnishing|antiques|lighting|appliance|frame)$/, "furniture"],
  [/^(bookmaker|gambling|lottery|amusement_arcade)$/, "bookmaker"],
  [/^(alcohol|wine|beverages)$/, "offlicence"],
  [/^(jewelry|watches)$/, "jeweller"],
  [/^(pawnbroker|money_lender|gold_buyer|bureau_de_change)$/, "pawn"],
  [/^(dentist|veterinary)$/, "clinic"],
  [/^(cinema)$/, "hall"],
  [/^(estate_agent|travel_agency|funeral_directors|ticket|employment_agency|insurance)$/, "office"],
  [/^(storage_rental|wholesale)$/, "workshop"],
  [/^(coffee|tea|ice_cream)$/, "cafe"],
  [/^(pub|bar|nightclub)$/, "pub"],
  [/^(hotel|hostel|guest_house|dormitory)$/, "hotel"],
  [/^(house|detached|semidetached_house|terrace|apartments|flats|bungalow|farm|cottage|cabin|chalet|static_caravan|mobile_home|park_home|houseboat|residential)$/, "home"],
  [/^supermarket$/, "supermarket"],
  [/^bank$/, "bank"],
  [/^fuel$/, "petrol"],
  [/^fast_food$/, "fastfood"],
  [/^(retail|shop|kiosk|convenience|newsagent|variety_store|general|department_store|mall|frozen_food|greengrocer|farm|food|grocery|gift|books|stationery|toys|games|model|music|musical_instrument|hifi|video_games|video|electronics|computer|mobile_phone|photo|copyshop|art|craft_supplies|pottery|pet|pet_grooming|bicycle|e-cigarette|tobacco|cannabis|post_office|party|trophy|collector|sewing|fishing|hunting|catalogue|mobility_scooter|religion|souvenir|rental)$/, "shop"],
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

export function useOf(b: Known): Use {
  const kind = b.kind ?? "yes";
  const named = b.name && VAGUE.has(kind) ? NAMES.find(([k]) => k.test(b.name!.toLowerCase()))?.[1] : undefined;
  if (named) return named === "supermarket" && footprint(b.points) < SUPER ? "shop" : named;
  const known = KINDS.find(([k]) => k.test(kind))?.[1];
  if (known) return known;
  return footprint(b.points) > BIG ? "office" : "home";
}

const CALLED: Record<Use, string> = {
  home: "a house", shop: "a shop", cafe: "a café", pub: "a pub", chapel: "a chapel", mosque: "a mosque", clinic: "a surgery",
  office: "offices", school: "a school", library: "a library", hall: "a hall", workshop: "a workshop", hotel: "a hotel",
  station: "a station", store: "a store", bank: "a bank", supermarket: "a supermarket", offlicence: "an off-licence",
  petrol: "a petrol station", fastfood: "a takeaway", jeweller: "a jeweller's", pawn: "a pawnbroker's",
  garage: "a garage", showroom: "a car showroom", salon: "a hairdresser's", clothes: "a clothes shop", chemist: "a chemist's", baker: "a baker's",
  butcher: "a butcher's", florist: "a florist's", hardware: "a hardware shop", furniture: "a furniture shop", bookmaker: "a bookmaker's",
};

/** The trade a building's in, if it's one of them. Quick for the thousands that aren't. */
export function tradeOf(b: Known): Trade | undefined {
  if (!b.name && (!b.kind || b.kind === "yes" || b.kind === "house")) return undefined;
  const use = useOf(b);
  return isTrade(use) ? use : undefined;
}

/** What the map's key has a building under, if it's a business. */
export function listedAs(b: Known): Listed | undefined {
  if (!b.name && (!b.kind || b.kind === "yes" || b.kind === "house")) return undefined;
  const use = useOf(b);
  return (LISTED as readonly Use[]).includes(use) ? (use as Listed) : RETAIL.includes(use) ? "shop" : undefined;
}

/** What goes over the door where the map has no name for it: what it is, in Welsh in the north-west and English anywhere else. */
const PLAIN: Record<Trade, { cy: string; en: string }> = {
  bank: { cy: "Banc", en: "Bank" }, supermarket: { cy: "Archfarchnad", en: "Supermarket" }, offlicence: { cy: "Gwinoedd a Chwrw", en: "Off-licence" },
  petrol: { cy: "Petrol", en: "Petrol" }, fastfood: { cy: "Bwyd Parod", en: "Takeaway" }, jeweller: { cy: "Gemydd", en: "Jeweller" }, pawn: { cy: "Gwystlwr", en: "Pawnbroker" },
};
/** A building's name: the map's, or for a trade with none, what it is. */
export function nameOf(b: Known): string | undefined {
  if (b.name) return b.name;
  const trade = tradeOf(b);
  return trade && PLAIN[trade][(b.region ?? region().id) === "gogledd-cymru" ? "cy" : "en"];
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
