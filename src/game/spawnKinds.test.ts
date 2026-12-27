import { expect, test } from "vitest";
import { CAR_KINDS } from "../player/carKinds";
import { BOATS } from "../boats/boat";
import { AIRCRAFT } from "../air/types";
import { PLANE_SPAWNS } from "../air/airport";
import { BOAT_SPAWNS, CAR_SPAWNS, SPAWNS, spawnNamed } from "./spawnKinds";
import { runCommand } from "./runCommand";
import { COMMANDS, completions } from "./commands";

test("every vehicle in the game has a name to spawn it by", () => {
  expect(new Set(Object.values(CAR_SPAWNS))).toEqual(new Set(Object.keys(CAR_KINDS)));
  expect(new Set(Object.values(BOAT_SPAWNS))).toEqual(new Set(Object.keys(BOATS)));
  expect(new Set(Object.values(PLANE_SPAWNS))).toEqual(new Set(Object.keys(AIRCRAFT)));
  for (const s of ["car", "bike", "motorbike", "jetpack", "tank", "police", ...Object.keys(CAR_SPAWNS), ...Object.keys(BOAT_SPAWNS), ...Object.keys(PLANE_SPAWNS)]) expect(SPAWNS).toContain(s);
});

test("names are taken as people type them", () => {
  for (const [typed, is] of [["tank", "tank"], ["police car", "police"], ["PoliceCar", "police"], ["fire engine", "fireengine"], ["jet ski", "jetski"], ["jet", "jet"], ["jump jet", "jumpjet"],
    ["bicycle", "bike"], ["motor boat", "motorboat"], ["rowing boat", "rowing"], ["4x4", "suv"], ["airliner", "jet"]] as const)
    expect(spawnNamed(typed.split(" ")), typed).toBe(is);
  expect(spawnNamed(["hovercraft"])).toBeUndefined();
  expect(spawnNamed([])).toBeUndefined();
});

test("/spawn makes each of them, and lists them all when it doesn't know one", () => {
  const asked: string[] = [];
  const run = (line: string) => runCommand(line, { spawn: (k: string) => (asked.push(k), k) } as never);
  for (const s of SPAWNS) run(`/spawn ${s}`);
  expect(asked).toEqual([...SPAWNS]);
  const said = run("/spawn hovercraft").join(" ");
  for (const s of SPAWNS) expect(said).toContain(s);
  expect(COMMANDS.find((c) => c.name === "spawn")!.usage).toContain("tank");
  expect(completions("/spawn ta")[0].line).toBe("/spawn tank ");
  expect(completions("/spawn j").length).toBeGreaterThan(1);
});
