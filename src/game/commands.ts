/** The command console's commands (cheats included): what they're called, how to use them, what they do. */

import { destinations } from "../region/active";
import { SPAWNS } from "./spawnKinds";
import { WEAPONS } from "../combat/weapons";
import { SUBSTANCE_IDS } from "../items/substances";
import { DEBUG_SETTINGS } from "./debugCommand";

const DEBUG_WORDS = DEBUG_SETTINGS.map((s) => s.name);

export type Command = { name: string; usage: string; help: string };

/** The debug settings that aren't commands already: each by its own name, for short. */
const SHORT = () => DEBUG_SETTINGS.filter((s) => s.name !== "enabled" && !COMMANDS.some((c) => c.name === s.name));

export const COMMANDS: Command[] = [
  { name: "help", usage: "help", help: "this list" },
  { name: "tp", usage: "tp <place> | tp <x> <z>", help: `go to a place or coordinates. Region shortcuts: ${destinations.map(p=>"/tp "+p.shortcut).join(", ")}` },
  { name: "back", usage: "back", help: "to where you were before the last /tp, or where you died" },
  { name: "spawn", usage: `spawn ${SPAWNS.join("|")}`, help: "a vehicle beside you: yours from the garage (car), any other by name (plane: light aircraft; jet: twin-jet airliner; widebody: tri-jet; vtol or jumpjet: a jump jet that hovers), or a boat on the water nearby" },
  { name: "give", usage: "give <weapon>|all|ammo|<drug> [n]|drugs", help: "a weapon (all: every one; ammo: full ammunition), or a substance (n of it, default 5; drugs: five of each)" },
  { name: "money", usage: "money <pounds>", help: "set the cash in your pocket" },
  { name: "health", usage: "health <0-100>", help: "set your health" },
  { name: "refuel", usage: "refuel", help: "buy fuel while stopped" },
  { name: "heal", usage: "heal", help: "full health and sanity, nothing in your system" },
  { name: "sanity", usage: "sanity <0-100>", help: "set your sanity" },
  { name: "wanted", usage: "wanted <0-5>", help: "set the wanted level" },
  { name: "time", usage: "time <hh:mm|dawn|morning|noon|afternoon|evening|dusk|night|midnight>", help: "set the time of day" },
  { name: "weather", usage: "weather clear|cloudy|rain|fog|snow|thunderstorm", help: "change the weather" },
  { name: "disaster", usage: "disaster surge|earthquake [1-10]|gale", help: "start a natural disaster" },
  { name: "debug", usage: "debug [setting] [value]", help: "list, inspect or change debug settings; each goes by its own name too (/walkpace 5, /rapidfire)" },
  { name: "debuginfo", usage: "debuginfo [on|off]", help: "the box of figures in the corner (F3)" },
  { name: "superjump", usage: "superjump [on|off]", help: "triple jump speed" },
  { name: "moongravity", usage: "moongravity [on|off]", help: "one-sixth gravity on foot" },
  { name: "repair", usage: "repair", help: "repair your car" },
  { name: "rebuild", usage: "rebuild", help: "undo a nuclear bomb, and bring back anyone with a name who's died" },
  { name: "drink", usage: "drink <0-30>", help: "set alcohol units" },
  { name: "sober", usage: "sober", help: "clear alcohol and substance effects" },
  { name: "bonus", usage: "bonus", help: "add £1,000" },
  { name: "earthquake", usage: "earthquake [1-10]", help: "start a quake of the given magnitude" },
  { name: "god", usage: "god [on|off]", help: "enable invincibility or disable debug effects" },
  { name: "fly", usage: "fly [on|off]", help: "the free camera" },
  { name: "clear", usage: "clear", help: "clear the chat" },
  { name: "name", usage: "name <what you're to be called>", help: "your name, to whoever's playing with you" },
  { name: "who", usage: "who", help: "who's on your server" },
  { name: "msg", usage: "msg <player> <what to say>", help: "say something to one of them, that nobody else sees" },
];

/** A line split into a command and its arguments (quotes keep spaces together), or why it can't be. */
export function parseCommand(line: string): { name: string; args: string[] } | { error: string } | undefined {
  const parts = line.trim().match(/"[^"]*"|\S+/g);
  if (!parts) return undefined;
  const name = parts[0].replace(/^\//, "").toLowerCase();
  if (SHORT().some((s) => s.name === name)) return { name: "debug", args: [name, ...parts.slice(1)] };
  if (!COMMANDS.some((c) => c.name === name)) return { error: `No such command "${parts[0]}". Type /help for the list.` };
  return { name, args: parts.slice(1).map((a) => a.replace(/^"|"$/g, "")) };
}

/** What each command's first word can be; `debug`'s second as well. */
const words: Record<string, () => readonly string[]> = {
  spawn: () => SPAWNS,
  give: () => ["all", "ammo", "drugs", ...WEAPONS.map((w) => w.id), ...SUBSTANCE_IDS],
  time: () => ["dawn", "morning", "noon", "afternoon", "evening", "dusk", "night", "midnight"],
  weather: () => ["clear", "cloudy", "rain", "fog", "snow", "thunderstorm"],
  disaster: () => ["surge", "earthquake", "gale"],
  wanted: () => ["0", "1", "2", "3", "4", "5"],
  superjump: () => ["on", "off"],
  moongravity: () => ["on", "off"],
  god: () => ["on", "off"],
  fly: () => ["on", "off"],
  debuginfo: () => ["on", "off"],
  debug: () => DEBUG_WORDS,
};

/**
 * What a command half typed could be finished as, best first: each the word itself and the whole line with it in.
 * `places`: the names /tp knows; `players`: whoever's on. Nothing for ordinary chat (no slash).
 */
export function completions(typed: string, places: readonly string[] = [], players: readonly string[] = []): { word: string; line: string }[] {
  if (!typed.startsWith("/")) return [];
  const fits = (of: readonly string[], want: string) => {
    const w = want.toLowerCase(), all = [...new Set(of)];
    return [...all.filter((x) => x.toLowerCase().startsWith(w)), ...all.filter((x) => w && !x.toLowerCase().startsWith(w) && x.toLowerCase().includes(w))];
  };
  const m = /^\/(\S*)$/.exec(typed);
  if (m) return fits([...COMMANDS, ...SHORT()].map((c) => c.name), m[1]).filter((n) => n.startsWith(m[1].toLowerCase())).map((word) => ({ word: "/" + word, line: `/${word} ` }));
  const [, name, rest] = /^\/(\S+)\s+(.*)$/.exec(typed) ?? [];
  if (name === undefined) return [];
  const command = name.toLowerCase();
  // (a place's name can be several words: all that's typed is the one name)
  if (command === "tp") return /^-?\d/.test(rest) ? [] : fits([...destinations.map((p) => p.shortcut), ...places], rest).map((word) => ({ word, line: `/${name} ${word}` }));
  if (command === "msg") return players.some((p) => rest.toLowerCase().startsWith(`${p.toLowerCase()} `)) ? [] : fits(players, rest).map((word) => ({ word, line: `/${name} ${word} ` }));
  const parts = rest.split(/\s+/), last = parts[parts.length - 1];
  const values = (setting: string) => (setting === "weather" ? words.weather() : DEBUG_SETTINGS.find((s) => s.name === setting)?.switch ? ["on", "off"] : undefined);
  const of = parts.length === 1 ? words[command]?.() ?? values(command) : command === "debug" && parts.length === 2 ? values(parts[0].toLowerCase()) : undefined;
  return of ? fits(of, last).map((word) => ({ word, line: `/${[name, ...parts.slice(0, -1), word].join(" ")} ` })) : [];
}

/** How the command being typed is used, once its name's all there. */
export function usageOf(typed: string): string {
  const name = /^\/(\S+)/.exec(typed)?.[1].toLowerCase();
  const c = COMMANDS.find((x) => x.name === name), s = SHORT().find((x) => x.name === name);
  if (s) return `/${s.name} ${s.takes}`;
  if (!c) return "";
  // (a long list of kinds is what Tab's for)
  return "/" + (c.name === "spawn" ? "spawn <vehicle>" : c.usage);
}

/**
 * Tab in the chat: the first press finishes the word with the best completion, each one after goes on to the next
 * (Shift: back), as in Minecraft. `typing`: something else was typed.
 */
export function createCompleter(places: () => readonly string[], players: () => readonly string[] = () => []) {
  let from: string | undefined, given = "", at = 0;
  return {
    typing: () => void (from = undefined),
    /** What fits what was typed, and which of them is in the line now (-1: none yet). */
    offers: (line: string) => (from === undefined || line !== given ? { all: completions(line, places(), players()), at: -1 } : { all: completions(from, places(), players()), at }),
    tab(line: string, back = false): string {
      if (line !== given) from = undefined;
      const start = from === undefined, all = completions(from ?? line, places(), players());
      if (!all.length) return line;
      if (start) (from = line), (at = back ? all.length - 1 : 0);
      else at = (at + (back ? -1 : 1) + all.length) % all.length;
      given = all[at].line;
      if (all.length === 1) from = undefined; // (the only one: Tab again goes on to the next word)
      return given;
    },
  };
}
