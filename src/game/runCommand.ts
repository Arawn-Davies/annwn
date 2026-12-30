import { REBUILT } from "./godMenu";
import { SPAWNS, spawnNamed } from "./spawnKinds";
import { debugCommand, type DebugControls } from "./debugCommand";
import { destinations } from "../region/active";
import { WEAPONS } from "../combat/weapons";
import { SUBSTANCES, type SubstanceId, findSubstance, substance } from "../items/substances";
import { clockText } from "../world/sky";
import { COMMANDS, parseCommand } from "./commands";

/** What `spawn` (and God Mode) puts beside you, or, the jetpack, on you. */
/** One of SPAWNS (spawnKinds.ts). */
export type SpawnKind = string;
export type DisasterKind = "surge" | "earthquake" | "gale";
type Switch = { on: () => boolean; set: (on: boolean) => void };
type Spot = { name: string; x: number; z: number };

/**
 * What the console's commands work on. The web game passes everything; a port passes what it has (a
 * command whose system isn't given says so).
 */
export type CommandDeps = {
  /** Put you at (x, z), out of whatever you were in. */
  travelTo?: (to: string, label: string) => boolean;
  teleport: (x: number, z: number) => void;
  /** The places you can go by name (towns, villages, stations, the airfield). */
  spots: () => Spot[];
  spawn?: (kind: SpawnKind) => string;
  combat: {
    give(id: string): boolean;
    equip(id: string): unknown;
    current(): { id: string; name: string };
    setHealth(h: number): void;
    setWanted(level: number): void;
    view(): { health: number; wanted: number };
  };
  habit: { sanity: number; craving?: number; stash: Record<SubstanceId, number>; active: unknown[] };
  wallet: { cash: number };
  clock: { minutes: number };
  weather?: { kind: string; next: string; blend: number };
  /** Start one: false if refused (one's already on, and it said so). */
  debug?: DebugControls & { drunk: { units: number }; repairCar: () => boolean | void };
  disaster?: (kind: DisasterKind, magnitude?: number) => boolean | void;
  /** Put back what a bomb's laid waste: false if nothing has been. */
  rebuild?: () => boolean;
  god: { on: () => boolean; set: (on: boolean) => void };
  /** Into the free camera. */
  refuel?: () => string;
  fly?: Switch;
  /** The box of figures in the corner. */
  info?: Switch;
  /** Where you are; and where you were before you were last taken somewhere else, kept here for /back. */
  back?: { here: () => { x: number; z: number }; at?: { x: number; z: number } };
  /** Whoever's playing with you: what you're called, to them (false: that's no name), and who's on. */
  players?: { call: (name: string) => boolean; who: () => string; names?: () => string[]; tell?: (to: string, text: string) => void };
  /** Empty the console's lines. */
  clear?: () => void;
  /** The keys named in what's said back (the web game's; a port names its buttons). */
  keys?: { take: string; walk: string };
};

/** Run a console line: what it says back, a line each ("!" first: it went wrong). Shared by the web game and the ports. */
export function runCommand(line: string, d: CommandDeps): string[] {
  const c = parseCommand(line);
  if (!c) return [];
  if ("error" in c) return [`! ${c.error}`];
  const [a0, a1] = c.args;
  const n = (v: string | undefined) => (v === undefined ? NaN : Number(v));
  const keys = d.keys ?? { take: "U to choose it, G to take it", walk: "F to walk again" };
  /** On or off as it's said, or else the other way; undefined: something else was said. */
  const flick = (now: boolean) => (a0 === undefined ? !now : a0 === "on" ? true : a0 === "off" ? false : undefined);
  const go = (x: number, z: number) => {
    const from = d.back?.here();
    d.teleport(x, z);
    if (d.back) d.back.at = from;
  };
  switch (c.name) {
    case "debug":
    case "superjump":
    case "moongravity":
      return d.debug ? debugCommand(c.name === "debug" ? c.args : [c.name, ...c.args], d.debug, /^\s*\/?debug\b/i.test(line) ? "/debug " : "/") : ["! Debug unavailable."];
    case "repair":
      return !d.debug || d.debug.repairCar() === false ? ["! No car."] : ["Repaired"];
    case "rebuild":
      return d.rebuild?.() ? [REBUILT] : ["! There's nothing to put back."];
    case "bonus":
      d.wallet.cash += 1000;
      return ["+£1,000"];
    case "sober":
      d.habit.active = [];
      d.habit.craving = 0;
      if (d.debug) d.debug.drunk.units = 0;
      return ["Sober"];
    case "drink":
      if (!d.debug || c.args.length !== 1 || !a0.trim() || !(n(a0) >= 0 && n(a0) <= 30)) return ["! /drink 0-30"];
      d.debug.drunk.units = n(a0);
      return [a0 + " units"];
    case "help":
      return COMMANDS.map((x) => `/${x.name === "spawn" ? "spawn <vehicle>" : x.usage.replace(" | tp ", " | /tp ")}: ${x.help}`);
    case "clear":
      d.clear?.();
      return [];
    case "name":
      return !d.players?.call(c.args.join(" ")) ? ["! /name <what you're to be called>"] : [`You're ${c.args.join(" ").trim().slice(0, 20)} from now on`];
    case "who":
      return [d.players?.who() ?? "Multiplayer (no server)"];
    case "msg": {
      const names = d.players?.names?.() ?? [], said = c.args.join(" ");
      if (!d.players?.tell) return ["! Multiplayer (no server)"];
      // (the longest name that fits: "Gwen 2" isn't Gwen, being told "2")
      const to = names.filter((n) => `${said.toLowerCase()} `.startsWith(`${n.toLowerCase()} `)).sort((a, b) => b.length - a.length)[0];
      const text = to === undefined ? "" : said.slice(to.length).trim();
      if (c.args.length < 2 || (to !== undefined && !text)) return ["! /msg <player> <what to say>"];
      if (to === undefined) return ["! Nobody called that is here. Type /who."];
      d.players.tell(to, text);
      return [`To ${to}: ${text}`];
    }
    case "back": {
      const to = d.back?.at;
      if (!to) return ["! Nowhere to go back to yet."];
      go(to.x, to.z);
      return ["Back where you were."];
    }
    case "tp": {
      const want = c.args.join(" ").toLowerCase();
      const destination = destinations.find(p => p.names.some(name => name.toLowerCase() === want));
      if (destination) {
        const { label } = destination;
        return [d.travelTo?.(destination.id,label) ? `Travelling to ${label}.` : `! ${label} is unavailable.`];
      }
      if (Number.isFinite(n(a0)) && Number.isFinite(n(a1))) {
        go(n(a0), n(a1));
        return [`At ${a0}, ${a1}.`];
      }
      if (!want) return ["! /tp <place> | /tp <x> <z>"];
      const spots = d.spots();
      const hit =
        spots.find((p) => p.name.toLowerCase() === want) ??
        spots.find((p) => p.name.toLowerCase().startsWith(want)) ??
        spots.find((p) => p.name.toLowerCase().includes(want));
      if (!hit) return [`! Nowhere called "${c.args.join(" ")}".`];
      go(hit.x, hit.z);
      return [`Arrived at ${hit.name}`];
    }
    case "spawn":
      if (!d.spawn) return ["! Nothing to spawn here."];
      {
        const what = spawnNamed(c.args);
        return what ? [d.spawn(what)] : [`! /spawn <vehicle>: ${SPAWNS.join(", ")}`];
      }
    case "give": {
      if (!a0) return ["! /give <weapon>|all|ammo|<drug> [n]|drugs"]; // (an empty name matches every weapon)
      // substances: give drugs (five of each), or give <substance> [how many]
      if (a0 === "drugs") {
        for (const sub of SUBSTANCES) d.habit.stash[sub.id] += 5;
        return ["Five of everything"];
      }
      const sub = a0 ? findSubstance(a0) : undefined;
      if (sub) {
        const count = Number.isFinite(n(a1)) ? Math.max(1, Math.min(99, Math.round(n(a1)))) : 5;
        d.habit.stash[sub] += count;
        return [`${count} × ${substance(sub).name}. ${keys.take}.`];
      }
      if (a0 === "all") {
        for (const w of WEAPONS) d.combat.give(w.id);
        return ["All weapons"];
      }
      if (a0 === "ammo") {
        d.combat.give(d.combat.current().id);
        return [`More ammunition for the ${d.combat.current().name.toLowerCase()}.`];
      }
      const w = WEAPONS.find((x) => x.id === a0 || x.name.toLowerCase().includes(c.args.join(" ").toLowerCase()));
      if (!w) return [`! No weapon "${c.args.join(" ")}". Try: ${WEAPONS.map((x) => x.id).join(", ")}`];
      d.combat.give(w.id);
      d.combat.equip(w.id);
      return [`${w.name}, in your hand.`];
    }
    case "money":
      if (!Number.isFinite(n(a0))) return ["! /money <pounds>"];
      d.wallet.cash = Math.max(0, Math.round(n(a0) * 100) / 100);
      return [`£${d.wallet.cash.toFixed(2)} in your pocket.`];
    case "health":
      if (!Number.isFinite(n(a0))) return ["! /health <0-100>"];
      d.combat.setHealth(n(a0));
      return [`Health ${Math.round(d.combat.view().health)}.`];
    case "refuel": return [d.refuel?.() ?? "! No vehicle here."];
    case "heal":
      d.combat.setHealth(100);
      d.habit.sanity = 100;
      d.habit.active = [];
      d.habit.craving = 0;
      return ["Right as rain."];
    case "sanity":
      if (!Number.isFinite(n(a0))) return ["! /sanity <0-100>"];
      d.habit.sanity = Math.max(0, Math.min(100, n(a0)));
      return [`Sanity ${d.habit.sanity}.`];
    case "wanted":
      if (!Number.isFinite(n(a0))) return ["! /wanted <0-5>"];
      d.combat.setWanted(n(a0));
      return [`Wanted level ${d.combat.view().wanted}.`];
    case "time": {
      const hours = new Map(Object.entries({ midnight: 0, dawn: 5, sunrise: 6, morning: 8, midday: 12, noon: 12,
        afternoon: 15, evening: 18, sunset: 19, dusk: 20, night: 22 }));
      const hour = hours.get(a0?.toLowerCase());
      const m = /^(\d{1,2})(?::?(\d{2}))?$/.exec(hour === undefined ? a0 ?? "" : String(hour));
      if (a1 || !m || Number(m[1]) > 23 || Number(m[2] ?? 0) > 59) return ["! /" + COMMANDS.find(c => c.name === "time")!.usage];
      d.clock.minutes = Number(m[1]) * 60 + Number(m[2] ?? 0);
      return [`It's ${clockText(d.clock.minutes)}.`];
    }
    case "weather": {
      if (a0 !== "clear" && a0 !== "cloudy" && a0 !== "rain" && a0 !== "fog" && a0 !== "snow" && a0 !== "thunderstorm") return ["! /weather clear|cloudy|rain|fog|snow|thunderstorm"];
      if (!d.weather) return ["! No weather here."];
      d.weather.kind = d.weather.next = a0;
      d.weather.blend = 1;
      return [`The weather: ${a0}.`];
    }
    case "earthquake":
    case "disaster": {
      const [kind, magnitude, ...extra] = c.name === "earthquake" ? ["earthquake", ...c.args] : c.args;
      if (kind !== "surge" && kind !== "earthquake" && kind !== "gale") return ["! /disaster surge|earthquake [1-10]|gale"];
      if (extra.length || (magnitude !== undefined && (kind !== "earthquake" || !(n(magnitude) >= 1 && n(magnitude) <= 10))))
        return ["! Only earthquakes take a magnitude (1-10)."];
      if (!d.disaster) return ["! No disasters here yet."];
      if (d.disaster(kind, magnitude === undefined ? undefined : n(magnitude)) === false) return [];
      return [kind === "earthquake" ? "Earthquake M" + (magnitude ?? 6) : kind === "surge" ? "A storm surge." : "A gale."];
    }
    case "god":
    case "debuginfo":
    case "fly": {
      const it = { god: d.god, debuginfo: d.info, fly: d.fly }[c.name as "god" | "debuginfo" | "fly"];
      if (!it) return ["! Not here."];
      const on = flick(it.on());
      if (on === undefined) return [`! /${c.name} on|off (it's ${it.on() ? "on" : "off"})`];
      if (on !== it.on()) it.set(on);
      if (c.name === "fly" && it.on() !== on) return ["! Only from on foot."];
      if (c.name === "fly") return [on ? `The free camera. ${keys.walk}.` : "Walking again."];
      return [`${c.name === "god" ? "God Mode" : "Debug info"} ${on ? "on" : "off"}.`];
    }
  }
  return [];
}
