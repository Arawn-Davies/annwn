import { expect, test } from "vitest";
import type { Crime } from "../combat/wanted";
import { REFILL, TILLS, type Threat, createRobberies, parseRobbed } from "./robbery";

const staffAt = (x: number, z: number) => {
  const s = { speaker: "worker", hands: false, figure: { group: { position: { x, y: 0, z } }, cheer: (up: boolean) => void (s.hands = up) } };
  return s;
};
function shop(use: "bank" | "offlicence" | "home" = "offlicence") {
  let cash = 0;
  const said: string[] = [], crimes: Crime[] = [], staff = staffAt(0, -4);
  const r = createRobberies({ pay: (n) => (cash += n), say: (s) => said.push(s), alarm: (c) => crimes.push(c), rand: () => 0.5 });
  const place = { id: 7, use, people: [staff], door: [0, 3] as [number, number] };
  const me = { x: 0, y: 0, z: 0, heading: 0 }; // (heading 0 looks to -z: at them)
  let minutes = 1000;
  const run = (seconds: number, threat: Threat, inside = true) => {
    for (let k = 0; k < seconds * 10; k++) r.step(0.1, minutes, inside ? place : undefined, me, threat);
  };
  return { r, me, staff, said, crimes, run, cash: () => cash, later: (m: number) => (minutes += m) };
}

test("a gun on whoever's at the till: hands up, the alarm at once, and all of it handed over in a few seconds", () => {
  const s = shop();
  s.run(0.1, "gun");
  expect(s.staff.hands).toBe(true);
  expect(s.crimes.map((c) => c.stars)).toEqual([1]);
  s.run(1, undefined); // (you needn't keep it on them)
  expect(s.cash()).toBeGreaterThan(0);
  expect(s.cash()).toBeLessThan(180);
  s.run(5, undefined);
  expect(s.cash()).toBe(190);
  expect(s.staff.hands).toBe(false);
  expect(s.said.at(-1)).toBe("Robbed: £190");
  expect(s.crimes).toHaveLength(1);
});
test("a bank pays more, takes longer and is worth two stars; nobody robs a house", () => {
  const b = shop("bank");
  b.run(20, "gun");
  expect(b.cash()).toBe(8000);
  expect(b.crimes.map((c) => c.stars)).toEqual([2]);
  const h = shop("home");
  h.run(20, "gun");
  expect(h.cash() + h.crimes.length).toBe(0);
  expect(TILLS.bank!.takes).toBeGreaterThan(TILLS.offlicence!.takes);
});
test("not by carrying a gun about, nor with it pointed elsewhere, nor from across the shop with a bat", () => {
  const s = shop();
  s.run(2, undefined);
  s.me.heading = Math.PI;
  s.run(2, "gun");
  s.me.heading = 0;
  s.run(2, "hand");
  expect(s.crimes).toHaveLength(0);
  s.me.z = -2.5;
  s.run(6, "hand");
  expect(s.cash()).toBe(190);
});
test("walk out half way and you keep what you have; the till's empty till later, and there's no second alarm", () => {
  const s = shop();
  s.run(2, "gun");
  s.run(0.1, undefined, false);
  const got = s.cash();
  expect(got).toBeGreaterThan(50);
  expect(got).toBeLessThan(150);
  expect(s.said.at(-1)).toBe(`You got away with £${got}`);
  s.run(5, "gun");
  expect(s.cash()).toBe(got);
  expect(s.said.filter((t) => t.includes("nothing left"))).toHaveLength(1);
  expect(s.crimes).toHaveLength(1);
  s.later(REFILL);
  s.run(5, "gun");
  expect(s.cash()).toBe(got + 190);
});
test("a till that's empty is still empty in the saved game, and one that's filled again isn't kept", () => {
  const s = shop();
  s.run(6, "gun");
  const kept = parseRobbed(JSON.parse(JSON.stringify(s.r.snapshot(1200))));
  expect(kept).toEqual({ 7: 1000 });
  const t = shop();
  t.r.restore(kept);
  t.run(6, "gun");
  expect(t.cash()).toBe(0);
  expect(s.r.snapshot(1000 + REFILL)).toBeUndefined();
  expect(parseRobbed({ 7: "x", y: 3 })).toBeUndefined();
  expect(parseRobbed([1])).toBeUndefined();
});
