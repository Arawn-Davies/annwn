import { GOD_DEFAULTS, LIMITS, WEATHERS, type GodState, type GodWeather } from "./god";
import type { GodDeps } from "./godMenu";

export type DebugControls = Pick<GodDeps, "god" | "set">;
const keys = Object.keys(GOD_DEFAULTS) as (keyof GodState)[];
const name = (key: keyof GodState) => key === "on" ? "enabled" : key.toLowerCase();
/** What works whether God Mode's on or not. */
const ALWAYS: (keyof GodState)[] = ["on", "superJump", "moonGravity", "nukeMiles"];

/** Every setting's name, as it's typed; and how each is used: a switch, a range or a choice. */
export const DEBUG_SETTINGS: readonly { name: string; takes: string; switch: boolean }[] = keys.map((k) => ({
  name: name(k),
  takes: k === "weather" ? WEATHERS.join("|") : Object.hasOwn(LIMITS, k) ? `<${LIMITS[k as keyof typeof LIMITS].join("-")}>` : "[on|off]",
  switch: typeof GOD_DEFAULTS[k] === "boolean",
}));

/** A switch by its name alone goes the other way; a number by its name alone says what it is, and what it can be. */
export function debugCommand(args: string[], controls: DebugControls, typed = "/debug "): string[] {
  const { god, set } = controls;
  const [option, value] = args.map(s => s.toLowerCase());
  const status = (k: keyof GodState) => {
    const v = god()[k];
    return name(k) + " " + (typeof v === "boolean" ? v ? "on" : "off" : v);
  };
  if (!option) return keys.map(k => "/debug " + status(k));
  const key = keys.find(k => name(k) === option);
  if (!key || args.length > 2) return ["! Use /debug to list settings."];
  let range = "";
  if (key === "weather") {
    if (value !== undefined && !WEATHERS.includes(value as GodWeather)) return ["! /debug weather " + WEATHERS.join("|")];
    if (value !== undefined) set(key)(value as GodWeather);
  } else if (Object.hasOwn(LIMITS, key)) {
    const k = key as keyof typeof LIMITS;
    const [lo, hi] = LIMITS[k];
    if (value === undefined) range = ` (${lo} to ${hi})`;
    else {
      const n = Number(value);
      if (!value.trim() || !Number.isFinite(n) || n < lo || n > hi || (k === "wantedLock" && !Number.isInteger(n)))
        return ["! " + typed + option + " " + lo + " to " + hi];
      set(k)(n);
    }
  } else {
    if (value !== undefined && value !== "on" && value !== "off") return ["! " + typed + option + " on|off"];
    set(key)(value === undefined ? !god()[key] : value === "on");
  }
  return [status(key) + range + (!god().on && !ALWAYS.includes(key) ? " · only while God Mode's on: /god" : "")];
}
