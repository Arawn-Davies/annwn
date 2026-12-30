import { expect, test } from "vitest";
import { type Actor, alarm, damage, laidToRest, newPlayer, spawnPolice, stepBehaviour } from "./behaviour";
import { clearDevastation, devastate, healDevastation, stepDevastation } from "../world/devastation";
import { buildWalkGraph, pedestrianPose, stepPedestrians } from "./pedestrians";

const road = (id: string, kind: string, points: number[], width = 4) => ({ id, kind, width, points });
const g = buildWalkGraph([
  road("1:0", "footway", [0, 0, 0, -100], 1),
  road("2:0", "footway", [0, -100, 100, -100], 1),
]);
const open = (x: number, z: number) => ({ x, z });
const person = (over: Partial<Actor> = {}): Actor => ({
  from: g.find(0, 0)!,
  to: g.find(0, -100)!,
  t: 0.2,
  speed: 1.2,
  seed: 3,
  health: 100,
  ...over,
});
const run = (actors: Actor[], player: ReturnType<typeof newPlayer>, seconds: number, now = 0) => {
  const events: string[] = [];
  for (let k = 0; k < seconds * 20; k++) {
    stepBehaviour(actors, g, player, 0.05, now + k * 0.05, open, () => true, (e) => events.push(e.kind));
    stepPedestrians(actors, g, 0.05);
  }
  return events;
};

test("damage takes health and knocks someone out at none", () => {
  const p = person();
  expect(damage(p, 30, { x: 0, z: 0 }, g)).toBe(false);
  expect(p.health).toBe(70);
  expect(damage(p, 80, { x: 0, z: 0 }, g)).toBe(true);
  expect(p.health).toBe(0);
  expect(p.down).toBeDefined();
});

test("frightened people run away from you", () => {
  const p = person();
  const player = newPlayer(0, -15);
  alarm([p], g, 0, -15, 30, () => 0.99); // not the fighting sort
  expect(p.mood).toBe("flee");
  const before = pedestrianPose(p, g);
  run([p], player, 3);
  const after = pedestrianPose(p, g);
  expect(Math.hypot(after.x, after.z + 15)).toBeGreaterThan(Math.hypot(before.x, before.z + 15) + 8);
});

test("some people fight back: they come at you and hit you", () => {
  const p = person();
  const player = newPlayer(0, -30);
  alarm([p], g, 0, -30, 30, () => 0.01); // the fighting sort
  expect(p.mood).toBe("fight");
  const events = run([p], player, 10);
  expect(player.health).toBeLessThan(100);
  expect(events).toContain("punch");
});

test("once you're wanted only the police fight you: anyone coming at you runs instead", () => {
  const p = person();
  const player = newPlayer(0, -30);
  alarm([p], g, 0, -30, 30, () => 0.01); // the fighting sort
  player.wantedLevel = 1;
  const events = run([p], player, 10);
  expect(p.mood).not.toBe("fight");
  expect(player.health).toBe(100);
  expect(events).toEqual([]);
});

test("soldiers on guard stand their watch and leave you to the police, till you're wanted enough for the army", () => {
  const player = newPlayer(0, -30);
  player.wantedLevel = 4;
  const guard: Actor = { ...person(), police: true, service: "army", post: { x: 0, z: -25 }, free: { x: 0, z: -25, heading: 0 } };
  expect(run([guard], player, 20)).toEqual([]);
  expect(player.health).toBe(100);
  expect(Math.hypot(guard.free!.x, guard.free!.z + 25)).toBeLessThan(6);
  player.wantedLevel = 5;
  expect(run([guard], player, 20)).toContain("shot");
});

test("people out of earshot are not alarmed", () => {
  const p = person();
  alarm([p], g, 500, 500, 30, () => 0.01);
  expect(p.mood).toBeUndefined();
});

test("frightened people calm down after a while and go back to walking", () => {
  const p = person();
  const player = newPlayer(0, -15);
  alarm([p], g, 0, -15, 30, () => 0.99);
  run([p], player, 40);
  expect(p.mood).toBeUndefined();
  expect(p.free).toBeUndefined();
});

test("police come for you and, from three stars, shoot", () => {
  const player = newPlayer(0, -50);
  player.wantedLevel = 3;
  const police = spawnPolice(g, 0, -50, 2, 5);
  expect(police).toHaveLength(2);
  for (const c of police) {
    const at = pedestrianPose(c, g);
    expect(Math.hypot(at.x, at.z + 50)).toBeGreaterThan(40);
    expect(c.police).toBe(true);
  }
  const events = run(police, player, 20);
  expect(events).toContain("shot");
  expect(player.health).toBeLessThan(100);
});

test("police at one star do not shoot, they come and grab you", () => {
  const player = newPlayer(0, -50);
  player.wantedLevel = 1;
  const police = spawnPolice(g, 0, -50, 1, 5);
  const events = run(police, player, 20);
  expect(events).not.toContain("shot");
});

test("police cannot shoot through walls", () => {
  const player = newPlayer(0, -50);
  player.wantedLevel = 3;
  const police = spawnPolice(g, 0, -50, 2, 5);
  const events: string[] = [];
  for (let k = 0; k < 400; k++) {
    stepBehaviour(police, g, player, 0.05, k * 0.05, open, () => false, (e) => events.push(e.kind));
    stepPedestrians(police, g, 0.05);
  }
  expect(events).not.toContain("shot");
});

test("someone knocked out stays down, then is back on their feet somewhere else, well again", () => {
  const p = person();
  damage(p, 200, { x: 0, z: 0 }, g);
  const player = newPlayer(0, -20);
  run([p], player, 20);
  expect(p.down).toBeDefined();
  run([p], player, 30, 20);
  expect(p.down).toBeUndefined();
  expect(p.health).toBe(100);
});

test("the dead where a bomb's been are laid to rest, for nobody to go over again, till the place is put back", () => {
  clearDevastation();
  const p = person();
  damage(p, 200, { x: 0, z: 0 }, g);
  run([p], newPlayer(500, 0), 10);
  devastate(p.down!.x, p.down!.z, 1000, 1000);
  expect(laidToRest(p)).toBe(false); // (still falling, for all anyone knows)
  run([p], newPlayer(500, 0), 20);
  expect(p.down).toBeDefined();
  expect(laidToRest(p)).toBe(true);
  expect(laidToRest(p)).toBe(true);
  expect(laidToRest(person())).toBe(false);
  // another going off somewhere else, and its front going out, leaves them as they are
  devastate(90000, 0, 500, 0);
  stepDevastation(0.1);
  expect(laidToRest(p)).toBe(true);
  // put back: they're somebody to see to again, and get up elsewhere
  healDevastation();
  for (let k = 0; k < 100; k++) stepDevastation(0.1);
  expect(laidToRest(p)).toBe(false);
  run([p], newPlayer(500, 0), 1);
  expect(p.down).toBeUndefined();
  expect(p.health).toBe(100);
  clearDevastation();
});

test("somebody only knocked out where a bomb's been isn't laid to rest", () => {
  clearDevastation();
  const p = person({ health: 20 });
  p.down = { x: 0, z: 0, heading: 0, elapsed: 60, lasts: 90 };
  devastate(0, 0, 1000, 1000);
  expect(laidToRest(p)).toBe(false);
  clearDevastation();
});

test("with no path 45-120 m away, police turn out from the nearest paths, never the far end of the map", () => {
  const g = buildWalkGraph([
    { id: "near", kind: "footway", width: 2, points: [10, 0, 20, 0] },
    { id: "far", kind: "footway", width: 2, points: [12000, 0, 12010, 0] },
  ]);
  const cops = spawnPolice(g, 0, 0, 3, 5);
  for (const c of cops) expect(Math.hypot(g.x(c.from), g.z(c.from))).toBeLessThan(100);
});

test("a knocked-out officer gets up with a place to stand (and his steps carry on, not throw)", () => {
  const player = newPlayer(0, -50);
  player.wantedLevel = 2;
  const [cop] = spawnPolice(g, 0, -50, 1, 5);
  damage(cop, 1000, { x: 0, z: -50 }, g);
  expect(cop.down).toBeDefined();
  expect(() => run([cop], player, 60)).not.toThrow();
  expect(cop.down).toBeUndefined();
  expect(cop.free).toBeDefined();
});

test("police still spawn near the closest connected paths after ejecting far offshore", () => {
  const graph = {
    ...g, count: 200_000, x: (n: number) => n * 10, z: () => 0,
    neighbours: (n: number) => n === 0 ? [] : [n === 1 ? 2 : n - 1],
  };
  const officers = spawnPolice(graph, -1000, 0, 6, 5);
  expect(officers).toHaveLength(6);
  for (const officer of officers) {
    expect(officer.from).toBeGreaterThanOrEqual(1);
    expect(officer.from).toBeLessThanOrEqual(21);
  }
});

test("who's armed, and when it's raised: police draw at three stars, armed police and soldiers have theirs always", () => {
  const at = (police: Partial<Actor>, wantedLevel: number, canSee = true) => {
    const p: Actor = { ...person(), police: true, free: { x: 0, z: -40, heading: 0 }, ...police }, player = newPlayer(0, -20);
    player.wantedLevel = wantedLevel;
    stepBehaviour([p], g, player, 0.05, 1, (x, z) => ({ x, z }), () => canSee, () => {});
    return [p.gun, !!p.aims];
  };
  expect(at({}, 1)).toEqual([undefined, false]);
  expect(at({}, 2)).toEqual([undefined, false]);
  expect(at({}, 3)).toEqual(["pistol", true]);
  expect(at({}, 3, false)).toEqual(["pistol", false]);
  expect(at({ service: "swat" }, 2)).toEqual(["carbine", false]);
  expect(at({ service: "swat" }, 4)).toEqual(["carbine", true]);
  expect(at({ service: "army", post: { x: 0, z: -40 } }, 0)).toEqual(["assault_rifle", false]);
  expect(at({ service: "army" }, 5)).toEqual(["assault_rifle", true]);
});
