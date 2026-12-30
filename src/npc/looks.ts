import { type Appearance, fabric, hairDyes, tones } from "./appearance";
import { pedestrianLook } from "./human";
import { type Service, UNIFORMS } from "./uniforms";

/**
 * Everyone clothes are made for, by number: the ten you pass in the street (0 to 9, human.ts pedestrianLook) as they'd be
 * whole; from LIGHT on the people in rooms, made with fewer triangles (lighter.ts): those ten again, then two of each kind
 * of staff, in what they'd wear to work; and from CROWD on everybody out of doors.
 */
export const LIGHT = 100;
export const STREET = 10;

type Dress = { wears: Partial<Appearance>; apron?: number };
const DRESSES = {
  bar: { wears: { top: "Shirt", topColour: "Black", legs: "Chinos", legColour: "Black", shoes: "Court trainers", shoeColour: "Black", accessory: "None" }, apron: 0x2b2a2c },
  kitchen: { wears: { top: "T-shirt", topColour: "White", legs: "Chinos", legColour: "Charcoal", shoes: "Court trainers", shoeColour: "Black", accessory: "None", hat: "Baseball cap", accent: "Red" }, apron: 0x9c2a2c },
  shop: { wears: { top: "Polo", topColour: "Forest", legs: "Chinos", legColour: "Black", shoes: "Trainers", shoeColour: "Black", accessory: "None" } },
  office: { wears: { top: "Shirt", topColour: "White", legs: "Suit trousers", legColour: "Navy", shoes: "Dress shoes", shoeColour: "Black", accessory: "Tie", accent: "Navy" } },
  garage: { wears: { top: "Long sleeve tee", topColour: "Slate", legs: "Cargo trousers", legColour: "Navy", shoes: "Boots", shoeColour: "Black", accessory: "None" } },
  clinic: { wears: { top: "Polo", topColour: "White", legs: "Chinos", legColour: "Navy", shoes: "Trainers", shoeColour: "White", accessory: "None" } },
  grocer: { wears: { top: "Polo", topColour: "Navy", legs: "Jeans", legColour: "Denim", shoes: "Trainers", shoeColour: "White", accessory: "None" }, apron: 0x35563c },
} satisfies Record<string, Dress>;
type Work = keyof typeof DRESSES;
const WORKS = Object.keys(DRESSES) as Work[];

/** What's worn to work where: by the building's use (world/usage.ts), and any not here as in a shop. */
const AT: Record<string, Work> = {
  pub: "bar", cafe: "bar", hotel: "office", fastfood: "kitchen", baker: "kitchen", butcher: "kitchen",
  bank: "office", office: "office", jeweller: "office", pawn: "office", bookmaker: "office", showroom: "office", school: "office",
  library: "office", station: "office", chapel: "office", mosque: "office", hall: "office",
  garage: "garage", workshop: "garage", petrol: "shop", hardware: "garage", clinic: "clinic", chemist: "clinic", salon: "bar",
  offlicence: "grocer", florist: "grocer", shop: "grocer",
};

/** The `n`th member of staff in a building used as `use`. */
export const staffLook = (use: string, n: number) => LIGHT + STREET + 2 * WORKS.indexOf(AT[use] ?? "shop") + (n & 1);
/** Somebody in for a drink, or shopping. */
export const customerLook = (seed: number) => LIGHT + (Math.abs(seed) % STREET);

/** Who number `id` is. */
export function lookOf(id: number): { who: Appearance; apron?: number } {
  const k = id - LIGHT;
  if (k < STREET) return { who: pedestrianLook(k < 0 ? id : k) };
  const work = Math.floor((k - STREET) / 2), dress: Dress = DRESSES[WORKS[work]];
  // (one of each, and not the same two at every counter)
  const who = pedestrianLook((work * 3 + 2 * (work % 2)) % 10 + ((k & 1) !== ((work * 3 + 2 * (work % 2)) & 1) ? 1 : 0));
  return { who: { ...who, outerwear: "None", hat: "None", glasses: (work + k) % 5 === 0 ? "Spectacles" : "None", ...dress.wears }, apron: dress.apron };
}

/** Not clothes: a great shaggy man (shaggy.ts), made on the same thread. */
export const SHAGGY = 200;

/**
 * From here on, whoever's met out of doors, made to be drawn any number at once (likeness.ts): the street's ten, in
 * colours of their own (`coloursOf`); then a man and a woman of each uniform, and two who deal.
 */
export const CROWD = 300;
/** And from here on, whoever else is playing (tailor.ts dressPlayer): a number each, for the looks they've chosen. */
export const PLAYERS = 100000;
const SERVICES: Service[] = ["police", "swat", "army", "raf"], DEALERS = CROWD + STREET + 2 * SERVICES.length;
export const streetLook = (seed: number) => CROWD + (Math.abs(seed) % STREET);
export const serviceLook = (service: Service, seed: number) => CROWD + STREET + 2 * SERVICES.indexOf(service) + (seed & 1);
export const dealerLook = (seed: number) => DEALERS + (seed & 1);
/** What each is made in: whoever wears it has skin and hair of their own, and these two are never taken for each other, nor for lips or eyes. */
const MADE = { skin: "Peach", dye: "Copper" } as const;
export function crowdLook(id: number): { who: Appearance; service?: Service } {
  if (id < CROWD + STREET) return { who: { ...pedestrianLook(id - CROWD), ...MADE } };
  if (id >= DEALERS) return { who: { ...pedestrianLook(id === DEALERS ? 0 : 3), ...MADE, top: "Hoodie", topColour: "Black", legs: "Joggers", legColour: "Slate", shoes: "Trainers", shoeColour: "Black" } };
  const k = id - CROWD - STREET, service = SERVICES[k >> 1], her = k & 1;
  // (hair that goes under a hat)
  return { who: { ...pedestrianLook(4 + her), hair: her ? "Bun" : "Crop", ...UNIFORMS[service], ...MADE }, service };
}

const WARM: (keyof typeof hairDyes)[] = ["Brown", "Chestnut", "Blonde", "Espresso", "Auburn", "Black", "Honey", "Copper", "Silver", "Brown"];
const DARK: (keyof typeof hairDyes)[] = ["Black", "Espresso", "Black", "Brown"];
const SKINS: (keyof typeof tones)[] = ["Fair", "Peach", "Porcelain", "Fair", "Olive", "Peach", "Tan", "Walnut", "Fair", "Caramel", "Peach", "Umber", "Espresso"];
const TOPS: (keyof typeof fabric)[] = ["Navy", "Forest", "Graphite", "Red", "Ivory", "Plum", "Teal", "Ochre", "Slate", "Rust", "Black", "Ice", "Moss", "White", "Cobalt", "Sage", "Clay", "Charcoal", "Lilac"];
const TROUSERS: (keyof typeof fabric)[] = ["Denim", "Navy", "Graphite", "Black", "Slate", "Sand", "Denim", "Charcoal", "Moss"];
/** The skin, hair, top and trousers of the `seed`th person: colours, for what takes them. */
export function coloursOf(seed: number): [skin: number, hair: number, top: number, legs: number] {
  const n = Math.abs(seed), pick = <T,>(list: readonly T[], by: number, from: number) => list[Math.floor(n * by + from) % list.length];
  const skin = pick(SKINS, 7.31, 3);
  return [tones[skin], hairDyes[pick(["Walnut", "Umber", "Espresso", "Caramel", "Tan"].includes(skin) ? DARK : WARM, 3.17, 1)], fabric[pick(TOPS, 11.7, 5)], fabric[pick(TROUSERS, 5.3, 2)]];
}

/** All of them, in the order they're wanted: the street's before anyone's gone in anywhere. */
export const TAILORED = [
  ...Array.from({ length: STREET + 2 }, (_, k) => CROWD + k),
  SHAGGY,
  ...Array.from({ length: 2 * SERVICES.length }, (_, k) => CROWD + STREET + 2 + k), // (the rest of them, and the dealers)
  ...Array.from({ length: 2 * WORKS.length }, (_, k) => LIGHT + STREET + k),
  ...Array.from({ length: STREET }, (_, k) => LIGHT + k),
];
