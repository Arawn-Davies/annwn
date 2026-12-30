import { GOD_DEFAULTS, LIMITS, parseGod } from "./god";
import { expect, test } from "vitest";
import { newHabit } from "../items/substances";
import { type CommandDeps, runCommand } from "./runCommand";

const deps = () => {
  const at = { x: 0, z: 0 };
  let health = 50;
  let wanted = 0;
  let godOn = false;
  const given: string[] = [];
  const d: CommandDeps = {
    teleport: (x, z) => Object.assign(at, { x, z }),
    spots: () => [{ name: "Barmouth", x: 10, z: 20 }],
    combat: {
      give: (id) => (given.push(id), true),
      equip: () => true,
      current: () => ({ id: "pistol", name: "Pistol" }),
      setHealth: (h) => (health = h),
      setWanted: (l) => (wanted = l),
      view: () => ({ health, wanted }),
    },
    habit: newHabit(),
    wallet: { cash: 0 },
    clock: { minutes: 0 },
    god: { on: () => godOn, set: (on) => (godOn = on) },
  };
  return { d, at, given, god: () => godOn };
};

test("tp by name and by coordinates", () => {
  const { d, at } = deps();
  expect(runCommand("tp barm", d)).toEqual(["Arrived at Barmouth"]);
  expect(at).toEqual({ x: 10, z: 20 });
  runCommand("tp 5 -7", d);
  expect(at).toEqual({ x: 5, z: -7 });
});

test("money, time, god, and what a port lacks", () => {
  const { d, god } = deps();
  runCommand("money 12.5", d);
  expect(d.wallet.cash).toBe(12.5);
  runCommand("time 7:30", d);
  expect(d.clock.minutes).toBe(450);
  runCommand("god on", d);
  expect(god()).toBe(true);
  expect(runCommand("disaster gale", d)[0]).toMatch(/^!/);
  expect(runCommand("spawn car", d)[0]).toMatch(/^!/);
});

test("give all hands over every weapon", () => {
  const { d, given } = deps();
  runCommand("give all", d);
  expect(given.length).toBeGreaterThan(3);
});

test("a bare give says how to use it, and gives nothing", () => {
  const { d, given } = deps();
  expect(runCommand("give", d)[0]).toContain("! /give");
  expect(given).toEqual([]);
});

test("spawn motorbike puts a motorbike beside you", () => {
  const asked: string[] = [];
  const out = runCommand("spawn motorbike", { spawn: (k: string) => (asked.push(k), `a ${k}`) } as never);
  expect(asked).toEqual(["motorbike"]);
  expect(out).toEqual(["a motorbike"]);
});

test("tp leics accepts the slash and bypasses local place matching", () => {
  const { d, at } = deps();
  expect(runCommand("/tp leics",d)[0]).toContain("unavailable");
  let count = 0;
  d.travelTo = () => { count++; return true; };
  for (const line of ["/tp leics","tp LEICS","/tp Leicestershire"])
    expect(runCommand(line,d)[0]).toContain("Travelling");
  expect(count).toBe(3);
  runCommand("/tp 4 -8",d);
  expect(at).toEqual({x:4,z:-8});
});

test("named times, clock times and invalid times", () => {
  const { d } = deps();
  for (const [arg, minutes] of Object.entries({Morning:480,noon:720,afternoon:900,evening:1080,midnight:0,"21:05":1265,"0830":510})) {
    runCommand("/time "+arg,d);
    expect(d.clock.minutes).toBe(minutes);
  }
  for(const arg of ["25:10","12:60","dinertime","12:","noon extra"]) {
    expect(runCommand("/time "+arg,d)[0]).toContain("! /time");
    expect(d.clock.minutes).toBe(510);
  }
  expect(runCommand("/help",d).every(l => l.startsWith("/"))).toBe(true);
});

test("every debug setting can round trip through slash commands and saves", () => {
  const { d } = deps();
  const state = { ...GOD_DEFAULTS };
  d.debug = { god: () => state, set: k => v => { state[k] = v; }, drunk: { units: 0 }, repairCar: () => true };
  for (const [key, value] of Object.entries(state)) {
    const option = key === "on" ? "enabled" : key;
    const wanted = typeof value === "boolean" ? !value : key === "weather" ? "snow" : 2;
    const arg = typeof wanted === "boolean" ? wanted ? "on" : "off" : wanted;
    runCommand("/debug " + option + " " + arg, d);
    expect(parseGod(JSON.stringify(state))[key as keyof typeof state]).toBe(wanted);
  }
  runCommand("/superjump off", d);
  runCommand("/moongravity off", d);
  expect(state.superJump || state.moonGravity).toBe(false);
  expect(runCommand("/debug carpower Infinity", d)[0]).toMatch(/^!/);
  expect(state.carPower).toBe(2);
});

test("earthquake commands forward fractional magnitudes and reject invalid input", () => {
  const { d } = deps();
  const hits: unknown[] = [];
  d.disaster = (kind, magnitude) => { hits.push([kind, magnitude]); };
  for (const line of ["/earthquake 7.5", "/disaster earthquake 5", "/earthquake 12", "/disaster gale 3"]) runCommand(line, d);
  expect(hits).toEqual([["earthquake", 7.5], ["earthquake", 5]]);
});

const withDebug = () => {
  const all = deps(), state = { ...GOD_DEFAULTS };
  all.d.debug = { god: () => state, set: (k) => (v) => void (state[k] = v), drunk: { units: 0 }, repairCar: () => true };
  return { ...all, state };
};

test("a switch by its name alone goes the other way; on and off still say which", () => {
  const { d, state, god } = withDebug();
  expect(runCommand("/superjump", d)).toEqual(["superjump on"]);
  expect(state.superJump).toBe(true);
  expect(runCommand("/superjump", d)).toEqual(["superjump off"]);
  expect(state.superJump).toBe(false);
  runCommand("/moongravity on", d);
  runCommand("/moongravity on", d);
  expect(state.moonGravity).toBe(true);
  runCommand("/debug rapidfire", d);
  expect(state.rapidFire).toBe(true);
  expect(runCommand("/god", d)).toEqual(["God Mode on."]);
  expect(runCommand("/god", d)).toEqual(["God Mode off."]);
  expect(god()).toBe(false);
  expect(runCommand("/god sideways", d)[0]).toMatch(/^!/);
});

test("the debug settings go by their own names too, and one with a range says what it is", () => {
  const { d, state } = withDebug();
  runCommand("/walkpace 5", d);
  expect(state.walkPace).toBe(5);
  expect(runCommand("/walkpace", d)[0]).toContain("walkpace 5 (0 to 20)");
  expect(state.walkPace).toBe(5);
  expect(runCommand("/walkpace 21", d)).toEqual(["! /walkpace 0 to 20"]);
  runCommand("/infiniteammo", d);
  expect(state.infiniteAmmo).toBe(true);
  // (the weather's is the command that changes it now, as it was)
  expect(runCommand("/weather snow", d)).toEqual(["! No weather here."]);
});

test("everything that's so many times the usual goes from 0 to 20", () => {
  for (const k of ["timeScale", "walkPace", "flySpeed", "carPower", "traffic"] as const) expect(LIMITS[k]).toEqual([0, 20]);
});

test("the free camera and the debug box: a switch each", () => {
  const { d } = deps();
  let flying = false, box = true;
  d.fly = { on: () => flying, set: (on) => (flying = on) };
  d.info = { on: () => box, set: (on) => (box = on) };
  runCommand("/fly", d);
  expect(flying).toBe(true);
  runCommand("/fly on", d);
  expect(flying).toBe(true);
  expect(runCommand("/fly", d)).toEqual(["Walking again."]);
  expect(flying).toBe(false);
  expect(runCommand("/debuginfo", d)).toEqual(["Debug info off."]);
  runCommand("/debuginfo on", d);
  expect(box).toBe(true);
});

test("/back goes to where you were before the last /tp, and back again", () => {
  const { d, at } = deps();
  d.back = { here: () => ({ ...at }) };
  expect(runCommand("/back", d)[0]).toMatch(/^!/);
  Object.assign(at, { x: 3, z: 4 });
  runCommand("/tp barmouth", d);
  expect(at).toEqual({ x: 10, z: 20 });
  expect(runCommand("/back", d)).toEqual(["Back where you were."]);
  expect(at).toEqual({ x: 3, z: 4 });
  runCommand("/back", d);
  expect(at).toEqual({ x: 10, z: 20 });
  runCommand("/tp 1 1", d);
  runCommand("/tp nowhere at all", d);
  runCommand("/back", d);
  expect(at).toEqual({ x: 10, z: 20 });
});

test("/msg says it to one of them, whose name may be two words", () => {
  const { d } = deps(), said: string[][] = [];
  expect(runCommand("/msg gwen hello", d)[0]).toMatch(/^!/);
  d.players = { call: () => true, who: () => "", names: () => ["Gwen", "Gwen 2", "Dai"], tell: (to, text) => void said.push([to, text]) };
  expect(runCommand("/msg gwen hello there", d)).toEqual(["To Gwen: hello there"]);
  runCommand("/msg gwen 2 you too", d);
  expect(said).toEqual([["Gwen", "hello there"], ["Gwen 2", "you too"]]);
  expect(runCommand("/msg bryn hi", d)).toEqual(["! Nobody called that is here. Type /who."]);
  expect(runCommand("/msg dai", d)[0]).toBe("! /msg <player> <what to say>");
});
