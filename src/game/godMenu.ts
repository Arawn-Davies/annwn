import type { SpawnKind } from "./runCommand";
import { WEAPONS } from "../combat/weapons";
import { SUBSTANCES, type SubstanceId, substance } from "../items/substances";
import { t } from "../ui/lang";
import type { UI } from "../ui/menuModel";
import { type GodState, type GodWeather, LIMITS, WEATHERS, wholeMiles } from "./god";

export const REBUILT = "Everything's being put back as it was.";

/**
 * What God Mode works on. The web game passes everything; a port passes what it has (an action whose
 * system isn't given isn't offered).
 */
export type GodDeps = {
  god: () => GodState;
  set: <K extends keyof GodState>(k: K) => (v: GodState[K]) => void;
  clock: { minutes: number };
  combat: { view(): { health: number }; setHealth(h: number): void; give(id: string): boolean };
  habit: { sanity: number; craving?: number; stash: Record<SubstanceId, number>; active: unknown[] };
  wallet: { cash: number };
  say: (text: string) => void;
  close: () => void;
  drunk?: { units: number };
  spawn?: (kind: SpawnKind) => string;
  disaster?: () => void;
  repairCar?: () => void;
  /** Put back what a nuclear bomb's laid waste: false if nothing has been. */
  rebuild?: () => boolean;
  teleport?: { targets: () => { name: string; x: number; z: number }[]; go: (t: { name: string; x: number; z: number }) => void };
};

/** The God Mode page: switches, sliders and one-press gifts, as the web game's. */
export function buildGodMode(ui: UI, d: GodDeps): void {
  const god = d.god;
  let substancePick: SubstanceId = "cannabis";
  let teleportPick = 0;
  const drunk = d.drunk;
  const spawn = d.spawn;
  const repair = d.repairCar;
  const disaster = d.disaster;
  ui.toggle("God mode", () => god().on, d.set("on"));
  ui.toggle("Super jump", () => god().superJump, d.set("superJump"));
  ui.toggle("Moon gravity", () => god().moonGravity, d.set("moonGravity"));
  // the quick actions first: what you reach for most, at the top, whether God mode is on or not
  ui.note("Quick actions");
  if (spawn) {
    ui.action("Spawn a car beside you", () => (d.close(), d.say(spawn("car"))));
    ui.action("Spawn a light aircraft in front of you", () => (d.close(), d.say(spawn("plane"))));
    ui.action("Spawn a twin-jet airliner in front of you", () => (d.close(), d.say(spawn("jet"))));
    ui.action("Spawn a tri-jet wide-body in front of you", () => (d.close(), d.say(spawn("widebody"))));
    ui.action("Spawn a fighter jet in front of you", () => (d.close(), d.say(spawn("fighter"))));
    ui.action("Spawn a VTOL jump jet in front of you", () => (d.close(), d.say(spawn("vtol"))));
    ui.action("Spawn a military helicopter in front of you", () => (d.close(), d.say(spawn("helicopter"))));
    ui.action("Spawn a helibike in front of you", () => (d.close(), d.say(spawn("helibike"))));
    ui.action("Spawn a bicycle beside you", () => (d.close(), d.say(spawn("bike"))));
    ui.action("Spawn a BMX beside you", () => (d.close(), d.say(spawn("bmx"))));
    ui.action("Jetpack on or off", () => (d.close(), d.say(spawn("jetpack"))));
  }
  ui.action("Give every weapon (and its ammo)", () => {
    for (const w of WEAPONS) d.combat.give(w.id);
    d.say("All weapons");
  });
  ui.action("Five of every substance", () => {
    for (const sub of SUBSTANCES) d.habit.stash[sub.id] += 5;
    d.say("Five of everything");
  });
  ui.action("Full health", () => {
    d.combat.setHealth(100);
    d.say("Full health");
  });
  ui.action("£1,000", () => {
    d.wallet.cash += 1000;
    d.say("+£1,000");
  });
  ui.action("Sober up", () => {
    d.habit.active = [];
    d.habit.craving = 0;
    if (drunk) drunk.units = 0;
    d.say("Sober");
  });
  if (repair) ui.action("Repair the car", repair);
  ui.slider("Nuke radius", LIMITS.nukeMiles[0], LIMITS.nukeMiles[1], 1, () => god().nukeMiles, (v) => d.set("nukeMiles")(wholeMiles(v)), (v) => (v === 1 ? "1 mile" : `${v} miles`));
  const rebuild = d.rebuild;
  if (rebuild) ui.action("Undo the nuke: put everything back", () => (d.say(rebuild() ? REBUILT : "There's nothing to put back."), d.close()));
  if (disaster) ui.action("Start a natural disaster", () => (disaster(), d.close()));
  // then the switches and sliders
  ui.note("Nothing below applies until God mode is on. Kept between visits.");
  ui.toggle("Infinite health", () => god().infiniteHealth, d.set("infiniteHealth"));
  ui.toggle("Infinite sanity", () => god().infiniteSanity, d.set("infiniteSanity"));
  ui.toggle("Infinite money", () => god().infiniteMoney, d.set("infiniteMoney"));
  ui.toggle("Infinite ammo", () => god().infiniteAmmo, d.set("infiniteAmmo"));
  ui.toggle("Rapid fire", () => god().rapidFire, d.set("rapidFire"));
  ui.toggle("Vehicles are indestructible", () => god().noCarDamage, d.set("noCarDamage"));
  ui.toggle("Unlimited fuel", () => god().infiniteFuel, d.set("infiniteFuel"));
  ui.toggle("Infinite nitrous", () => god().infiniteNitrous, d.set("infiniteNitrous"));
  ui.slider("Wanted level", LIMITS.wantedLock[0], LIMITS.wantedLock[1], 1, () => god().wantedLock, (v) => d.set("wantedLock")(Math.round(v)), (v) => t(v < 0 ? "as the game decides" : `held at ${v} ★`), 1);
  // (all of them the same way: none to twenty times the usual, a quarter at a time)
  const times = (label: string, k: "timeScale" | "walkPace" | "flySpeed" | "carPower" | "traffic") =>
    ui.slider(label, LIMITS[k][0], LIMITS[k][1], 0.25, () => god()[k], d.set(k), (v) => `${Number(v.toFixed(2))}x`, 1);
  times("Time speed", "timeScale");
  times("Walking speed", "walkPace");
  times("Fly speed", "flySpeed");
  times("Vehicle power", "carPower");
  times("Traffic", "traffic");
  ui.cycle<GodWeather>("Weather", WEATHERS, (v) => (v === "any" ? "changes as it will" : `held: ${v}`), () => god().weather, d.set("weather"));
  ui.slider("Time of day (hours)", 0, 23.99, 0.25, () => d.clock.minutes / 60, (h) => (d.clock.minutes = h * 60));
  ui.slider("Health", 1, 100, 1, () => d.combat.view().health, (h) => d.combat.setHealth(h));
  ui.slider("Sanity", 0, 100, 1, () => d.habit.sanity, (v) => (d.habit.sanity = v));
  if (drunk) ui.slider("Drink (units)", 0, 30, 0.5, () => drunk.units, (v) => (drunk.units = v));
  // or just the one substance: choose it, then give it
  ui.cycle("Substance", SUBSTANCES.map((sub) => sub.id), (id) => substance(id).name, () => substancePick, (id) => (substancePick = id));
  ui.action("Give five of it", () => {
    d.habit.stash[substancePick] += 5;
    d.say(`5 × ${substance(substancePick).name}`);
  });
  const tp = d.teleport;
  if (tp) {
    ui.cycle("Teleport to", Array.from({ length: 80 }, (_, i) => i), (i) => tp.targets()[i % Math.max(1, tp.targets().length)]?.name ?? "-", () => teleportPick, (i) => (teleportPick = i));
    ui.action("Go there", () => {
      const list = tp.targets();
      const t = list[teleportPick % Math.max(1, list.length)];
      if (!t) return;
      tp.go(t);
      d.close();
    });
  }
}
