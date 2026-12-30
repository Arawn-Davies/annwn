import type { SoundName } from "../audio/catalogue";

/**
 * Weapons, in slots as on a weapon wheel: melee (the real and the
 * ridiculous), pistols, shotguns, submachine guns, rifles, and what's thrown
 * or launched. You start with fists and a pistol and pick the rest up off the
 * streets.
 */

export const SLOTS = ["melee", "pistol", "shotgun", "smg", "rifle", "heavy"] as const;
export type Slot = (typeof SLOTS)[number];
/** What flies from the hand, or from a launcher, instead of a bullet (mounted.ts HAND_ROUNDS). */
export type HandRound = "rocket" | "missile" | "shell40" | "grenade" | "petrol" | "flame" | "mine" | "nuke";

export type Weapon = {
  id: string;
  name: string;
  slot: Slot;
  /** Health taken from whoever is hit (per pellet for a shotgun). */
  damage: number;
  /** Metres. */
  range: number;
  /** Seconds before it can be used again. */
  cooldown: number;
  /** Radians of random aim error. */
  spread: number;
  /** Whether using it is heard across the street. */
  loud: boolean;
  /** Shots fired at once (a shotgun's pellets). */
  pellets?: number;
  /** Not something you would find in a real armoury. */
  silly?: boolean;
  /** What happens when it lands, for the silly ones. */
  hitLine?: string;
  /** Rounds a gun holds (shells for a shotgun); none for melee. */
  magazine?: number;
  /** Seconds to reload. */
  reload?: number;
  /** Magazines that come with it, past the one in it (PICKUP_MAGS, if not said). */
  spares?: number;
  /** Through its telescopic sight: how much of the view is left. */
  zoom?: number;
  /** What it sends flying, if not a bullet. */
  round?: HandRound;
  /** What it fires goes after what you aimed it near (mounted.ts `locked`). */
  homes?: boolean;
  /** Its own sound, if not its slot's. */
  sound?: SoundName;
  /** One roar for as long as it's going (audio/scene.ts), not a sound each shot. */
  roars?: boolean;
};

export const WEAPONS: Weapon[] = [
  { id: "fists", name: "Fists", slot: "melee", damage: 15, range: 1.6, cooldown: 0.45, spread: 0, loud: false },
  { id: "cricket_bat", name: "Cricket bat", slot: "melee", damage: 30, range: 2.0, cooldown: 0.7, spread: 0, loud: false },
  { id: "crowbar", name: "Crowbar", slot: "melee", damage: 34, range: 1.9, cooldown: 0.65, spread: 0, loud: false },
  { id: "golf_club", name: "Golf club", slot: "melee", damage: 28, range: 2.2, cooldown: 0.75, spread: 0, loud: false },
  { id: "hammer", name: "Claw hammer", slot: "melee", damage: 32, range: 1.7, cooldown: 0.55, spread: 0, loud: false },
  { id: "machete", name: "Machete", slot: "melee", damage: 45, range: 1.9, cooldown: 0.6, spread: 0, loud: false },
  { id: "leek", name: "Frozen leek", slot: "melee", damage: 26, range: 1.9, cooldown: 0.5, spread: 0, loud: false, silly: true, hitLine: "Thwack. Frozen solid, that leek." },
  { id: "love_spoon", name: "Giant love spoon", slot: "melee", damage: 38, range: 2.4, cooldown: 0.9, spread: 0, loud: false, silly: true, hitLine: "Carved with love. Swung with less." },
  { id: "daffodil", name: "Inflatable daffodil", slot: "melee", damage: 4, range: 2.3, cooldown: 0.3, spread: 0, loud: false, silly: true, hitLine: "Boing." },
  { id: "wet_fish", name: "Wet fish", slot: "melee", damage: 12, range: 1.8, cooldown: 0.4, spread: 0, loud: false, silly: true, hitLine: "A wet slap of mackerel." },
  { id: "slate", name: "Slab of Blaenau slate", slot: "melee", damage: 55, range: 1.6, cooldown: 1.3, spread: 0, loud: false, silly: true, hitLine: "Two hundred years of quarrying, right in the face." },
  { id: "pistol", name: "Pistol", slot: "pistol", damage: 34, range: 60, cooldown: 0.35, spread: 0.012, loud: true , magazine: 12, reload: 1.4 },
  { id: "revolver", name: "Revolver", slot: "pistol", damage: 55, range: 70, cooldown: 0.8, spread: 0.008, loud: true , magazine: 6, reload: 2.2 },
  { id: "flare_gun", name: "Flare gun", slot: "pistol", damage: 40, range: 45, cooldown: 1.5, spread: 0.03, loud: true, silly: true , magazine: 1, reload: 2.0 },
  { id: "shotgun", name: "Pump shotgun", slot: "shotgun", damage: 14, range: 30, cooldown: 0.9, spread: 0.07, loud: true, pellets: 8 , magazine: 6, reload: 2.6 },
  { id: "sawn_off", name: "Sawn-off shotgun", slot: "shotgun", damage: 16, range: 18, cooldown: 0.6, spread: 0.12, loud: true, pellets: 10 , magazine: 2, reload: 1.8 },
  { id: "smg", name: "Submachine gun", slot: "smg", damage: 16, range: 55, cooldown: 0.09, spread: 0.03, loud: true , magazine: 30, reload: 2.0 },
  { id: "rifle", name: "Hunting rifle", slot: "rifle", damage: 90, range: 220, cooldown: 1.3, spread: 0.002, loud: true , magazine: 5, reload: 2.5, zoom: 0.3 },
  { id: "air_rifle", name: "Air rifle", slot: "rifle", damage: 8, range: 80, cooldown: 0.5, spread: 0.004, loud: false , magazine: 10, reload: 1.5, zoom: 0.3 },
  // (a saved game has its weapon by its number here: new ones go at the end)
  { id: "knife", name: "Kitchen knife", slot: "melee", damage: 40, range: 1.5, cooldown: 0.4, spread: 0, loud: false },
  { id: "baton", name: "Police baton", slot: "melee", damage: 27, range: 1.9, cooldown: 0.45, spread: 0, loud: false },
  { id: "axe", name: "Fire axe", slot: "melee", damage: 60, range: 2.1, cooldown: 1.0, spread: 0, loud: false },
  { id: "spade", name: "Garden spade", slot: "melee", damage: 36, range: 2.3, cooldown: 0.85, spread: 0, loud: false },
  { id: "crook", name: "Shepherd's crook", slot: "melee", damage: 24, range: 2.7, cooldown: 0.7, spread: 0, loud: false, silly: true, hitLine: "Come by!" },
  { id: "bara_brith", name: "Stale bara brith", slot: "melee", damage: 33, range: 1.5, cooldown: 0.6, spread: 0, loud: false, silly: true, hitLine: "Nain's recipe. Best before 1987." },
  { id: "heavy_pistol", name: "Heavy pistol", slot: "pistol", damage: 62, range: 75, cooldown: 0.55, spread: 0.014, loud: true, magazine: 7, reload: 1.7 },
  { id: "stun_gun", name: "Stun gun", slot: "pistol", damage: 100, range: 14, cooldown: 1.2, spread: 0.004, loud: false, magazine: 1, reload: 2.4, sound: "click" },
  { id: "double_barrel", name: "Farmer's shotgun", slot: "shotgun", damage: 17, range: 38, cooldown: 0.35, spread: 0.05, loud: true, pellets: 9, magazine: 2, reload: 2.2 },
  { id: "combat_shotgun", name: "Combat shotgun", slot: "shotgun", damage: 12, range: 32, cooldown: 0.34, spread: 0.075, loud: true, pellets: 8, magazine: 8, reload: 3.0 },
  { id: "machine_pistol", name: "Machine pistol", slot: "smg", damage: 13, range: 40, cooldown: 0.06, spread: 0.05, loud: true, magazine: 25, reload: 1.6 },
  { id: "police_smg", name: "Police submachine gun", slot: "smg", damage: 19, range: 70, cooldown: 0.085, spread: 0.018, loud: true, magazine: 30, reload: 2.1 },
  { id: "assault_rifle", name: "Army rifle", slot: "rifle", damage: 30, range: 180, cooldown: 0.1, spread: 0.014, loud: true, magazine: 30, reload: 2.4 },
  { id: "carbine", name: "Police carbine", slot: "rifle", damage: 34, range: 150, cooldown: 0.14, spread: 0.009, loud: true, magazine: 30, reload: 2.2 },
  { id: "sniper", name: "Sniper rifle", slot: "rifle", damage: 160, range: 500, cooldown: 1.7, spread: 0.0008, loud: true, magazine: 5, reload: 3.0, zoom: 0.16 },
  { id: "machine_gun", name: "Light machine gun", slot: "rifle", damage: 28, range: 200, cooldown: 0.08, spread: 0.024, loud: true, magazine: 100, reload: 4.5 },
  // (their harm is the burst's own: mounted.ts)
  { id: "grenade", name: "Hand grenade", slot: "heavy", damage: 0, range: 40, cooldown: 0.9, spread: 0, loud: false, magazine: 3, reload: 1.0, round: "grenade", sound: "swing" },
  { id: "petrol_bomb", name: "Petrol bomb", slot: "heavy", damage: 0, range: 35, cooldown: 1.0, spread: 0, loud: false, magazine: 3, reload: 1.2, round: "petrol", sound: "swing" },
  { id: "grenade_launcher", name: "Grenade launcher", slot: "heavy", damage: 0, range: 250, cooldown: 0.8, spread: 0, loud: true, magazine: 6, reload: 3.4, round: "shell40", sound: "chute" },
  { id: "rocket_launcher", name: "Rocket launcher", slot: "heavy", damage: 0, range: 600, cooldown: 1.2, spread: 0, loud: true, magazine: 1, reload: 3.0, round: "rocket", sound: "chute" },
  { id: "homing_launcher", name: "Homing launcher", slot: "heavy", damage: 0, range: 900, cooldown: 1.2, spread: 0, loud: true, magazine: 1, reload: 2.6, round: "missile", homes: true, sound: "chute" },
  { id: "minigun", name: "Minigun", slot: "heavy", damage: 22, range: 180, cooldown: 0.045, spread: 0.028, loud: true, magazine: 300, reload: 5.0, sound: "smg" },
  { id: "flamethrower", name: "Flamethrower", slot: "heavy", damage: 0, range: 14, cooldown: 0.07, spread: 0, loud: false, magazine: 150, reload: 3.5, round: "flame", roars: true },
  { id: "mine", name: "Proximity mine", slot: "heavy", damage: 0, range: 8, cooldown: 0.9, spread: 0, loud: false, magazine: 4, reload: 1.0, round: "mine", sound: "swing" },
  { id: "heavy_sniper", name: "Heavy sniper rifle", slot: "rifle", damage: 330, range: 900, cooldown: 1.9, spread: 0.0005, loud: true, magazine: 5, reload: 3.4, zoom: 0.12 },
  { id: "marksman", name: "Marksman rifle", slot: "rifle", damage: 68, range: 380, cooldown: 0.28, spread: 0.0025, loud: true, magazine: 10, reload: 2.4, zoom: 0.24 },
  { id: "crossbow", name: "Crossbow", slot: "rifle", damage: 130, range: 110, cooldown: 0.5, spread: 0.002, loud: false, magazine: 1, reload: 1.8, zoom: 0.45 },
  // (one shot, and that's all there is: what it does is world/devastation.ts and combat/nuke.ts)
  { id: "nuke", name: "Nuclear launcher", slot: "heavy", damage: 0, range: 2500, cooldown: 20, spread: 0, loud: true, magazine: 1, reload: 45, spares: 0, round: "nuke", sound: "chute" },
];

export function weapon(id: string): Weapon {
  const w = WEAPONS.find((x) => x.id === id);
  if (!w) throw new Error(`no weapon ${id}`);
  return w;
}

export type Ammo = { mag: number; spare: number };
export type Arsenal = {
  current: Weapon;
  readyAt: number;
  owned: Set<string>;
  picked: Partial<Record<Slot, string>>;
  /** Rounds in each gun's magazine and spare, by weapon id. */
  ammo: Record<string, Ammo>;
  /** When the reload under way finishes; 0 when not reloading. */
  reloadingUntil: number;
};

const SPARE_MAGS = 3; // you start with the pistol's magazine and three more
const PICKUP_MAGS = 2; // a gun picked up comes with two magazines' worth

/** Everything taken off you: your bare hands again. */
export function strip(a: Arsenal): void {
  Object.assign(a, { ...newArsenal(), owned: new Set(["fists"]), picked: { melee: "fists" }, ammo: {} });
}

export function newArsenal(): Arsenal {
  const pistol = weapon("pistol").magazine!;
  return {
    current: WEAPONS[0],
    readyAt: 0,
    owned: new Set(["fists", "pistol"]),
    picked: { melee: "fists", pistol: "pistol" },
    ammo: { pistol: { mag: pistol, spare: pistol * SPARE_MAGS } },
    reloadingUntil: 0,
  };
}

/** The ammunition for gun `id`, or undefined for melee weapons and guns you haven't got. */
export function ammoOf(a: Arsenal, id: string): Ammo | undefined {
  return a.ammo[id] ? { ...a.ammo[id] } : undefined;
}

/**
 * Pull the trigger at `now`: "fired" (or swung), "reloading" (still at it),
 * "empty" (magazine out: a reload starts) or "dry" (nothing left at all).
 * With `infinite` the magazine never goes down.
 */
export function fireRound(a: Arsenal, now: number, infinite: boolean): "fired" | "reloading" | "empty" | "dry" {
  const w = a.current;
  if (!w.magazine) return "fired";
  if (a.reloadingUntil > now) return "reloading";
  if (infinite) return "fired";
  const am = (a.ammo[w.id] ??= { mag: 0, spare: 0 });
  if (am.mag > 0) {
    am.mag -= 1;
    return "fired";
  }
  if (am.spare > 0) {
    reload(a, now);
    return "empty";
  }
  return "dry";
}

/** Start reloading the current gun, if it needs it and there are spares. */
export function reload(a: Arsenal, now: number): boolean {
  const w = a.current;
  const am = a.ammo[w.id];
  if (!w.magazine || !am || am.mag >= w.magazine || am.spare <= 0 || a.reloadingUntil > now) return false;
  a.reloadingUntil = now + (w.reload ?? 2);
  return true;
}

/** Finish a reload once its time is up: the magazine filled from the spares. */
export function stepReload(a: Arsenal, now: number): void {
  if (!a.reloadingUntil || now < a.reloadingUntil) return;
  a.reloadingUntil = 0;
  const w = a.current;
  const am = a.ammo[w.id];
  if (!w.magazine || !am) return;
  const take = Math.min(am.spare, w.magazine - am.mag);
  am.mag += take;
  am.spare -= take;
}

/** Add a weapon; false if you already had it (a gun then gives you its ammunition instead). */
export function give(a: Arsenal, id: string): boolean {
  const w = weapon(id);
  if (a.owned.has(id)) {
    if (w.magazine) (a.ammo[id] ??= { mag: 0, spare: 0 }).spare += w.magazine * Math.max(1, w.spares ?? PICKUP_MAGS);
    return false;
  }
  a.owned.add(id);
  if (w.magazine) a.ammo[id] = { mag: w.magazine, spare: w.magazine * (w.spares ?? PICKUP_MAGS) };
  a.picked[w.slot] ??= id;
  return true;
}

/** Take up a weapon you own; false if you don't own it. */
export function equip(a: Arsenal, id: string): boolean {
  if (!a.owned.has(id)) return false;
  const w = weapon(id);
  if (w !== a.current) a.reloadingUntil = 0; // changing weapon abandons a reload
  a.current = w;
  a.picked[w.slot] = id;
  return true;
}

/** Switch to slot `n` (1 is melee), to the weapon last used in it; empty or unknown slots change nothing. */
export function select(a: Arsenal, n: number): void {
  const slot = SLOTS[n - 1];
  const id = slot && a.picked[slot];
  if (id) equip(a, id);
}

/** Every slot, with the weapons you own in it and the one it would give you. */
export function slotsOf(a: Arsenal): { slot: Slot; weapons: string[]; chosen?: string }[] {
  return SLOTS.map((slot) => ({
    slot,
    weapons: WEAPONS.filter((w) => w.slot === slot && a.owned.has(w.id)).map((w) => w.id),
    chosen: a.picked[slot],
  }));
}

/** Move the slot's choice to the next (dir 1) or previous (dir -1) weapon you own in it. */
export function cycle(a: Arsenal, slot: Slot, dir: number): void {
  const list = WEAPONS.filter((w) => w.slot === slot && a.owned.has(w.id)).map((w) => w.id);
  if (list.length === 0) return;
  const at = Math.max(0, list.indexOf(a.picked[slot] ?? list[0]));
  a.picked[slot] = list[(at + dir + list.length) % list.length];
}

/** Which of `n` wheel segments the pointer offset (dx, dy) points at, clockwise from the top; undefined near the centre. */
export function wheelPick(dx: number, dy: number, n: number): number | undefined {
  if (Math.hypot(dx, dy) < 20) return undefined;
  const angle = (Math.atan2(dx, -dy) + Math.PI * 2) % (Math.PI * 2);
  return Math.floor(((angle + Math.PI / n) % (Math.PI * 2)) / ((Math.PI * 2) / n)) % n;
}

export function canFire(a: Arsenal, now: number): boolean {
  return now >= a.readyAt;
}

/** Use the current weapon at time `now` (seconds); it is then unready for its cooldown. */
export function pull(a: Arsenal, now: number): void {
  a.readyAt = now + a.current.cooldown;
}
