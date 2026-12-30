import { expect, test } from "vitest";
import { COMMANDS, completions, createCompleter, usageOf, parseCommand } from "./commands";

test("a line splits into a command and its arguments, case and spacing aside", () => {
  expect(parseCommand("  SPAWN   car ")).toEqual({ name: "spawn", args: ["car"] });
  expect(parseCommand("tp 120 -340")).toEqual({ name: "tp", args: ["120", "-340"] });
  expect(parseCommand('tp "Penrhyndeudraeth"')).toEqual({ name: "tp", args: ["Penrhyndeudraeth"] });
  expect(parseCommand("tp Porthmadog Harbour")).toEqual({ name: "tp", args: ["Porthmadog", "Harbour"] });
  expect(parseCommand("")).toBeUndefined();
});

test("an unknown command is reported, with a nudge to help", () => {
  expect(parseCommand("frobnicate")).toEqual({ error: 'No such command "frobnicate". Type /help for the list.' });
});

test("every command has a usage line and a description", () => {
  for (const c of COMMANDS) {
    expect(c.usage.startsWith(c.name)).toBe(true);
    expect(c.help.length).toBeGreaterThan(5);
  }
  expect(COMMANDS.map((c) => c.name)).toContain("help");
});

test("a command half typed: what it could be finished as", () => {
  expect(completions("/spa")).toEqual([{ word: "/spawn", line: "/spawn " }]);
  expect(completions("/w").map((c) => c.word)).toEqual(["/wanted", "/weather", "/who", "/wantedlock", "/walkpace"]);
  expect(completions("/spawn ta")[0]).toEqual({ word: "tank", line: "/spawn tank " });
  expect(completions("/give rocket")[0].line).toBe("/give rocket_launcher ");
  expect(completions("/weather ").length).toBe(6);
  expect(completions("/debug weather sn")[0].line).toBe("/debug weather snow ");
  expect(completions("hello there")).toEqual([]);
  expect(completions("/tp 120 -3")).toEqual([]);
});

test("a place's name is finished whole, its spaces and all, wherever in it you start", () => {
  const places = ["Harlech", "Penrhyndeudraeth", "Harlech station", "Leicester station"];
  expect(completions("/tp har", places).map((c) => c.line)).toContain("/tp Harlech station");
  expect(completions("/tp harlech s", places)[0].line).toBe("/tp Harlech station");
  expect(completions("/tp station", places).map((c) => c.word)).toEqual(["Harlech station", "Leicester station"]);
});

test("Tab goes round what fits, and Shift+Tab back, till something's typed", () => {
  const c = createCompleter(() => []);
  expect(c.offers("/w").at).toBe(-1);
  expect(c.tab("/w")).toBe("/wanted ");
  expect(c.offers("/wanted ")).toMatchObject({ at: 0, all: [{ word: "/wanted" }, { word: "/weather" }, { word: "/who" }, { word: "/wantedlock" }, { word: "/walkpace" }] });
  expect(c.tab("/wanted ")).toBe("/weather ");
  expect(c.tab("/weather ", true)).toBe("/wanted ");
  c.typing();
  expect(c.tab("/wanted ")).toBe("/wanted 0 ");
  c.typing();
  // the only one: the next Tab is for the next word
  expect(c.tab("/spa")).toBe("/spawn ");
  expect(c.tab("/spawn ")).toBe("/spawn car ");
  expect(c.tab("hello")).toBe("hello");
});

test("the usage of the command being typed", () => {
  expect(usageOf("/money 5")).toBe("/money <pounds>");
  expect(usageOf("/nope")).toBe("");
  expect(usageOf("hello")).toBe("");
});

test("the debug settings are finished by their own names too, and the players' after /msg", () => {
  expect(completions("/walk")).toEqual([{ word: "/walkpace", line: "/walkpace " }]);
  expect(completions("/rapidfire o").map((c) => c.word)).toEqual(["on", "off"]);
  expect(completions("/walkpace ")).toEqual([]);
  expect(usageOf("/walkpace")).toBe("/walkpace <0-20>");
  expect(usageOf("/rapidfire")).toBe("/rapidfire [on|off]");
  expect(parseCommand("/walkpace 5")).toEqual({ name: "debug", args: ["walkpace", "5"] });
  expect(completions("/msg g", [], ["Gwen", "Dai"])).toEqual([{ word: "Gwen", line: "/msg Gwen " }]);
});
