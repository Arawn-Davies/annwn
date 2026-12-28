import type { Appearance } from "./appearance";
import { pedestrianLook } from "./human";

/**
 * Everyone clothes are made for, by number: the ten you pass in the street (0 to 9, human.ts pedestrianLook), and from
 * LIGHT on the people in rooms, made with fewer triangles (lighter.ts): those ten again, then two of each kind of
 * staff, in what they'd wear to work.
 */
export const LIGHT = 100;
const STREET = 10;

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

/** All of them, in the order they're wanted: the street's before anyone's gone in anywhere. */
export const TAILORED = [
  ...Array.from({ length: STREET }, (_, k) => k),
  SHAGGY,
  ...Array.from({ length: 2 * WORKS.length }, (_, k) => LIGHT + STREET + k),
  ...Array.from({ length: STREET }, (_, k) => LIGHT + k),
];
