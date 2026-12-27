import type { GodState } from "./god";

export type Tank = { fuel?: number; unlimitedFuel?: boolean; pedal?: boolean; kind?: string; speed: number; grounded?: boolean; boosting?: boolean };
/** How much faster fuel goes while nitrous burns (`boosting`): a whole tank of it, six seconds, is a twentieth of a car's. */
const NITROUS_THIRST = 10;
export const motorised = (v: Tank) => !v.pedal && v.kind !== "rowing";
export function fuelRules(v: Tank | undefined, god: GodState) {
  if (v) v.unlimitedFuel = god.on && god.infiniteFuel;
}

/** Tanks are fractions, with old saves starting full. Only an engine under load burns fuel. */
export function powered(v: Tank, load: number, dt: number, minutes: number) {
  if (v.unlimitedFuel || !motorised(v)) return true;
  const remaining = v.fuel ?? 1;
  if (remaining <= 0) return false;
  if (load > 0 && dt > 0) v.fuel = Math.max(0, remaining - (Math.min(1, load) * (v.boosting ? NITROUS_THIRST : 1) * dt) / (minutes * 60));
  return true;
}

export function fuelText(v?: Tank) {
  if (!v || !motorised(v)) return "";
  if (v.unlimitedFuel) return " · Fuel ∞";
  const pct = Math.ceil((v.fuel ?? 1) * 100);
  return " · Fuel " + pct + "%" + (pct <= 10 ? " · Stop and /refuel" : "");
}

export function refuel(v: Tank | undefined, wallet: { cash: number }, god: GodState) {
  if (!v || !motorised(v)) return "! Enter a motor vehicle first.";
  if (Math.abs(v.speed) > 0.3 || v.grounded === false) return "! Stop before refuelling.";
  if (god.on && god.infiniteFuel) return "Unlimited fuel is on.";
  const remaining = v.fuel ?? 1;
  if (remaining >= 1) return "Tank already full.";
  const free = god.on && god.infiniteMoney;
  const price = v.kind === "jetpack" ? 25 : v.grounded !== undefined ? 200 : 70;
  const due = Math.ceil((1 - remaining) * price * 100);
  const paid = free ? due : Math.min(due, Math.floor(wallet.cash * 100 + 0.00001));
  if (paid <= 0) return "! Not enough cash for fuel.";
  v.fuel = paid === due ? 1 : remaining + paid / (100 * price);
  if (!free) wallet.cash = Math.round(wallet.cash * 100 - paid) / 100;
  return "Refuelled" + (free ? "" : " for £" + (paid / 100).toFixed(2)) + fuelText(v);
}

const TANK = 70; // pounds, a car's
const FILLS = 9; // seconds at the pump, from empty
/** Someone at a pump: how long they've been stopped there, how much of a tank they've had, and whether that's all. */
export type Filling = { tank: Tank; still: number; taken: number; done: boolean };
const cost = (taken: number) => Math.round(taken * TANK * 100) / 100;
/** What's owed, taken: the message for it, if there was any. */
export function settle(f: Filling, wallet: { cash: number }, god: GodState): string | undefined {
  const due = cost(f.taken), free = god.on && god.infiniteMoney;
  f.taken = 0;
  if (!due) return undefined;
  if (!free) wallet.cash = Math.max(0, Math.round((wallet.cash - due) * 100) / 100);
  return free ? "Filled up" : `Filled up: £${due.toFixed(2)}`;
}
/** `dt` seconds stopped at a pump: after a moment it's filled, as far as your money goes. */
export function fillUp(f: Filling, v: Tank, dt: number, wallet: { cash: number }, god: GodState): string | undefined {
  if (f.done || !motorised(v) || (god.on && god.infiniteFuel)) return undefined;
  const was = f.still;
  f.still += dt;
  if (f.still < 1) return undefined;
  const free = god.on && god.infiniteMoney, had = v.fuel ?? 1;
  if (was < 1) {
    if (had > 0.98) return void (f.done = true);
    if (!free && wallet.cash < 1) return (f.done = true), "! Not enough cash for fuel.";
  }
  const most = free ? Infinity : wallet.cash / TANK - f.taken, more = Math.min(1 - had, dt / FILLS, Math.max(0, most));
  v.fuel = had + more;
  f.taken += more;
  if (v.fuel < 0.9999 && more >= dt / FILLS - 1e-9) return was < 1 ? "Filling up · drive off when you've had enough" : undefined;
  if (v.fuel >= 0.9999) v.fuel = 1;
  f.done = true;
  return settle(f, wallet, god);
}
