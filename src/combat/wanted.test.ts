import { expect, test } from "vitest";
import { CRIME, clearWanted, crime, newHavoc, newWanted, stepHavoc, stepWanted, worse, wreak } from "./wanted";

test("you start with no one looking for you", () => expect(newWanted().level).toBe(0));

test("a crime nobody sees changes nothing", () => {
  const w = newWanted();
  crime(w, CRIME.shooting, false);
  expect(w.level).toBe(0);
});

test("a witnessed crime raises the level to its seriousness", () => {
  const w = newWanted();
  crime(w, CRIME.assault, true); // (a passer-by punched)
  expect(w.level).toBe(1);
  crime(w, CRIME.killing, true);
  expect(w.level).toBe(2);
  crime(w, CRIME.policeKilling, true);
  expect(w.level).toBe(3);
  crime(w, CRIME.military, true);
  expect(w.level).toBe(5);
});

test("however many people you hurt or kill, it's two stars at most till you kill a police officer", () => {
  const w = newWanted();
  for (const c of [CRIME.assault, CRIME.shooting, CRIME.killing, CRIME.policeAssault]) for (let i = 0; i < 20; i++) crime(w, c, true);
  expect(w.level).toBe(2);
});

test("four stars once you've killed five police, and not before; the count's forgotten once you're no longer wanted", () => {
  const w = newWanted();
  for (let i = 0; i < 4; i++) crime(w, CRIME.policeKilling, true);
  expect(w.level).toBe(3);
  crime(w, CRIME.policeKilling, true);
  expect(w.level).toBe(4);
  for (let i = 0; i < 20; i++) crime(w, CRIME.policeKilling, true);
  expect(w.level).toBe(4);
  clearWanted(w);
  crime(w, CRIME.policeKilling, true);
  expect(w.level).toBe(3);
  // (several at a blow: each counted)
  const blown = newWanted();
  crime(blown, [1, 2, 3, 4].reduce((c) => worse(c, CRIME.policeKilling), CRIME.policeKilling), true);
  expect(blown.level).toBe(4);
});

test("an officer or a soldier killed is missed, witnesses or none; one only hurt isn't", () => {
  for (const [c, stars] of [[CRIME.policeKilling, 3], [CRIME.military, 5], [CRIME.policeAssault, 0], [CRIME.killing, 0]] as const) {
    const w = newWanted();
    crime(w, c, false);
    expect(w.level).toBe(stars);
  }
});

test("staying out of sight of the police long enough lowers the level one step at a time", () => {
  const w = newWanted();
  crime(w, CRIME.policeKilling, true);
  stepWanted(w, 10, true);
  expect(w.level).toBe(3); // still seen
  stepWanted(w, 19, false);
  expect(w.level).toBe(3);
  stepWanted(w, 2, false);
  expect(w.level).toBe(2);
  stepWanted(w, 21, false);
  expect(w.level).toBe(1);
  stepWanted(w, 15, true); // seen again: the clock starts over
  stepWanted(w, 15, false);
  expect(w.level).toBe(1);
});

test("crimes with no violence in them show blue, and never have more than two stars' worth of police after you", () => {
  const w = newWanted();
  for (const c of [CRIME.possession, CRIME.damage, CRIME.abuse]) crime(w, c, true);
  expect([w.level, w.violent]).toEqual([1, false]);
  for (let i = 0; i < 40; i++) crime(w, CRIME.carTheft, true);
  expect([w.level, w.violent]).toEqual([2, false]);
});

test("violence turns them red, until you're no longer wanted; and the worse it is, the more of them", () => {
  const w = newWanted();
  crime(w, CRIME.carTheft, true);
  crime(w, CRIME.assault, true);
  expect([w.level, w.violent]).toEqual([1, true]);
  const worst = [CRIME.assault, CRIME.shooting, CRIME.killing, CRIME.policeKilling, CRIME.military].map((c) => c.stars);
  expect(worst).toEqual([1, 1, 2, 3, 5]);
  crime(w, CRIME.carTheft, true); // (theft after it doesn't make it any less)
  expect(w.violent).toBe(true);
  stepWanted(w, 1000, false);
  expect([w.level, w.violent]).toEqual([0, false]);
});

test("in plain sight but peaceful, they stop shooting in time, and still mean to arrest you", () => {
  const w = newWanted();
  for (let i = 0; i < 5; i++) crime(w, CRIME.policeKilling, true);
  const after = (s: number) => {
    for (let i = 0; i < s; i++) stepWanted(w, 1, true);
    return w.level;
  };
  expect(after(20)).toBe(4);
  crime(w, CRIME.shooting, true); // (violent again: from the start)
  expect(after(20)).toBe(4);
  expect(after(15)).toBe(3);
  expect(after(300)).toBe(2);
});

test("clearing the level resets everything", () => {
  const w = newWanted();
  crime(w, CRIME.killing, true);
  w.level = 0;
  stepWanted(w, 100, false);
  expect(w.level).toBe(0);
});

test("shots and grenades that hurt nobody: one red star, however many", () => {
  const w = newWanted();
  for (let i = 0; i < 50; i++) crime(w, CRIME.shooting, true);
  expect([w.level, w.violent]).toEqual([1, true]);
  crime(w, worse(CRIME.shooting, CRIME.assault), true); // (someone hit counts towards the next)
  expect(w.level).toBe(1);
  for (let i = 0; i < 2; i++) crime(w, worse(CRIME.shooting, CRIME.assault), true);
  expect(w.level).toBe(2);
});

test("one more crime at your level does not raise it; it takes a few", () => {
  const w = newWanted();
  crime(w, CRIME.assault, true);
  crime(w, CRIME.assault, true);
  crime(w, CRIME.assault, true);
  expect(w.level).toBe(1);
  crime(w, CRIME.assault, true);
  expect(w.level).toBe(2);
});

test("stealing a car in front of someone earns a wanted level; unseen, it doesn't", () => {
  const seen = newWanted();
  crime(seen, CRIME.carTheft, true);
  expect(seen.level).toBe(1);
  const unseen = newWanted();
  crime(unseen, CRIME.carTheft, false);
  expect(unseen.level).toBe(0);
});

test("a knock or two is let go; a lot of damage in a short while has the police called, once", () => {
  const h = newHavoc();
  expect(wreak(h, 20, true)).toBe(false); // (into something at about 22 mph)
  expect(wreak(h, 20, true)).toBe(false);
  expect(wreak(h, 20, true)).toBe(true);
  expect(wreak(h, 20, true)).toBe(false); // (it starts again from nothing)
});

test("damage is forgotten with time", () => {
  const h = newHavoc();
  wreak(h, 45, true);
  stepHavoc(h, 60);
  expect(wreak(h, 30, true)).toBe(false);
  stepHavoc(h, 1000);
  expect(h.done).toBe(0);
});

test("damage nobody knows of isn't reported, until someone sees you at it", () => {
  const h = newHavoc();
  for (let i = 0; i < 10; i++) expect(wreak(h, 50, false)).toBe(false);
  expect(wreak(h, 0, true)).toBe(false); // (no more than a bump)
  expect(wreak(h, 10, true)).toBe(true);
});
