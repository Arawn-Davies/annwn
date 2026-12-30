import { expect, test } from "vitest";
import { playerList } from "./playerList";

test("everyone on the server, whoever's killed most first, you marked, and how far off the rest are", () => {
  const l = playerList([
    { name: "Dai", you: true, kills: 1, deaths: 2 },
    { name: "Gwen", kills: 3, deaths: 0, metres: 1234, dead: true },
    { name: "Bryn", kills: 1, deaths: 0, metres: 40, unhurt: true },
  ]);
  expect(l.title).toBe("3 players");
  expect(l.head).toEqual(["Player", "Distance", "Kills", "Deaths"]);
  expect(l.rows.map((r) => r.cells)).toEqual([["Gwen", "1.2 km", "3", "0"], ["Bryn", "40 m", "1", "0"], ["Dai", "you", "1", "2"]]);
  expect(l.rows.map((r) => r.note)).toEqual(["dead", "God Mode", ""]);
  expect(l.rows.map((r) => r.you)).toEqual([false, false, true]);
});

test("someone whose place isn't known has no distance, and with no server it says so", () => {
  expect(playerList([{ name: "Dai", you: true, kills: 0, deaths: 0 }, { name: "Gwen", kills: 0, deaths: 0 }]).rows[1].cells[1]).toBe("");
  expect(playerList([])).toEqual({ title: "Multiplayer (no server)", head: [], rows: [] });
});
