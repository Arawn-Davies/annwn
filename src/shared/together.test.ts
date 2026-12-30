import * as THREE from "three";
import { expect, test } from "vitest";
import { together } from "../../server/together";
import { defaultLook } from "../npc/appearance";
import { type Weather, newWeather, stepClock, stepWeather } from "../world/sky";
import { type Deed, deedsFrom } from "../combat/deeds";
import { type Seen, between, createTogether, footOf, placeOnMap, rideOf, seenFrom } from "./together";

const on = (x: number, more: Partial<Seen> = {}): Seen => ({ map: "a", how: "walk", at: [x, 0, 0], yaw: 0, pitch: 0, ...more });
const wearing = defaultLook("Female");

/** Two games and their server, a tenth of a second there and back. */
function two(placeOf: (map: string) => { x: number; z: number } | undefined = () => ({ x: 0, z: 0 })) {
  let time = 0;
  const server = together(() => time * 1000);
  const game = (name: string) => {
    const world = new THREE.Group(), clock = { day: 100, minutes: name === "Dai" ? 540 : 1200 }, weather: Weather = { ...newWeather(), kind: name === "Dai" ? "fog" : "clear", next: name === "Dai" ? "fog" : "clear" }, done: { deed: Deed; by: string; at: number }[] = [];
    const them = createTogether({ sky: () => ({ clock, weather, fast: false }), deed: (deed, by) => void done.push({ deed, by, at: time }), add: (o) => world.add(o), remove: (o) => world.remove(o), placeOf, floor: () => 0.1, lift: () => 0.05 });
    return { name, world, clock, weather, done, them, said: [] as string[], coming: [] as { at: number; status: number; text: string }[], down: false };
  };
  const a = game("Dai"), b = game("Gwen");
  const run = (seconds: number, where: (g: typeof a, t: number) => Seen | undefined) => {
    for (const end = time + seconds; time < end; time += 1 / 60)
      for (const g of [a, b]) {
        stepClock(g.clock, 1 / 60);
        stepWeather(g.weather, 1 / 60, () => 0, 100);
        const text = g.them.next(1 / 60, where(g, time), wearing);
        if (text) {
          const answer = g.down ? undefined : server.hear(g.name, text);
          g.coming.push({ at: time + 0.05, status: answer ? 200 : 0, text: answer ?? "" });
        }
        while (g.coming[0]?.at <= time) g.said.push(...g.them.heard(g.coming[0].status, g.coming.shift()!.text).map(([l]) => l));
        g.said.push(...g.them.step(1 / 60, 0, 0).map(([l]) => l));
        g.them.work(() => false);
      }
  };
  return { a, b, run };
}

test("each sees the other where they are, a moment behind and without a jump", () => {
  const { a, b, run } = two();
  const at = (g: typeof a, t: number) => on(g === a ? t * 2 : 50);
  run(4, at);
  const seen: number[] = [];
  for (let k = 0; k < 60; k++) run(1 / 60, at), seen.push(b.them.names()[0].x);
  expect(b.them.names()[0].name).toBe("Dai");
  expect(seen[59]).toBeGreaterThan(10 - 1.2);
  expect(seen[59]).toBeLessThan(10);
  const steps = seen.slice(1).map((x, i) => x - seen[i]);
  expect(Math.max(...steps)).toBeLessThan(2 / 60 * 1.6);
  expect(Math.min(...steps)).toBeGreaterThan(2 / 60 * 0.4);
  // drawn there, dressed, with their feet on top of what this game draws there, and their shade under them
  expect(b.them.groups()).toHaveLength(1);
  expect(b.them.groups()[0].position.y).toBeCloseTo(0.15, 6);
  expect(b.world.children.filter((o) => o.visible && o.name === "footContact")).toHaveLength(1);
  expect(b.them.groups()[0].userData.bodyKey).toContain("Female");
});

test("till their own body's ready there's their name and nobody under it, not somebody else's body", () => {
  const { a, b, run } = two(), wide = globalThis as { tailored?: unknown };
  let made = false;
  wide.tailored = () => (made ? false : null); // (still being made, on the other thread)
  try {
    run(3, (g) => on(g === a ? 5 : 50));
    expect(b.them.names().map((n) => n.name)).toEqual(["Dai"]);
    const body = b.them.groups()[0];
    expect(body.visible).toBe(false);
    expect(b.world.children.filter((o) => o.visible)).toEqual([]);
    made = true;
    run(2, (g) => on(g === a ? 5 : 50));
    expect(body.visible).toBe(true);
    expect(body.userData.bodyKey).toContain("Female");
  } finally {
    delete wide.tailored;
  }
});

test("they're told who's there, what's said and who's gone", () => {
  const { a, b, run } = two();
  run(3, (g) => (g === a ? on(0) : undefined));
  expect(a.said).toEqual(["You're Dai. Nobody else is here yet"]);
  expect([a.them.about(), b.them.about()]).toEqual(["Multiplayer: nobody else is on", "Multiplayer: go into a game to join"]);
  a.them.say("before anyone's here");
  run(3, () => on(0));
  expect(a.said).toContain("Gwen joined");
  expect(b.said).toEqual(["You're Gwen. Also here: Dai"]);
  a.them.say("shwmae");
  run(1, () => on(0));
  expect(b.said).toEqual(["You're Gwen. Also here: Dai", "Dai: shwmae"]);
  expect(a.said).not.toContain("Dai: shwmae");
  // (to the title: gone at once. Its server not answering, or the game shut: when it's been quiet a while)
  run(0.5, (g) => (g === a ? undefined : on(0)));
  expect(b.said[b.said.length - 1]).toBe("Dai left");
  expect(b.world.children).toHaveLength(0);
  run(3, () => on(0));
  expect(b.said[b.said.length - 1]).toBe("Dai joined");
  a.down = true;
  run(5, () => on(0));
  expect(b.said[b.said.length - 1]).toBe("Dai joined");
  run(5, () => on(0));
  expect(b.said[b.said.length - 1]).toBe("Dai left");
});

test("on a server the world goes on whatever you're doing; at the title, or with the server gone, it's only yours", () => {
  const { a, run } = two();
  expect(a.them.live()).toBe(false);
  run(1, () => on(0));
  expect(a.them.live()).toBe(true);
  run(0.5, (g) => (g === a ? undefined : on(0)));
  expect(a.them.live()).toBe(false);
  run(3, () => on(0));
  expect(a.them.live()).toBe(true);
  a.down = true;
  run(3, () => on(0));
  expect(a.them.live()).toBe(false);
});

test("what's said to one of them comes marked as that", () => {
  const { a, b, run } = two();
  run(3, () => on(0));
  a.them.tell("Gwen", "psst");
  a.them.tell("Nobody", "hello?");
  run(1, () => on(0));
  expect(b.said[b.said.length - 1]).toBe("Dai (only to you): psst");
  expect(a.said.join()).not.toContain("psst");
});

test("what's said while the server's away is said when it's back", () => {
  const { a, b, run } = two();
  run(3, () => on(0));
  a.down = true;
  a.them.say("are you there?");
  run(5, () => on(0));
  a.down = false;
  run(5, () => on(0));
  expect(b.said.filter((l) => l.includes("are you there"))).toEqual(["Dai: are you there?"]);
});

test("in a car they're in it, and out of it they're out of it", () => {
  const { a, b, run } = two();
  const car = new THREE.Object3D();
  car.position.set(5, 1, 7);
  car.rotation.y = 1;
  run(3, (g) => (g === a ? on(5, { how: "in", ride: rideOf("car", "hatchback", car, { paint: 0x2244aa }) }) : on(0)));
  const [figure] = b.them.groups(), there = () => b.world.children.filter((o) => !o.name.endsWith("Contact"));
  expect(figure.parent!.position.toArray()).toEqual([5, 1, 7]);
  expect(figure.visible).toBe(true);
  expect(there()).toHaveLength(1);
  run(2, (g) => on(g === a ? 6 : 0));
  expect(figure.parent).toBe(b.world);
  expect(there()).toEqual([figure]);
  // (a bus, a plane: they're not seen in it)
  run(2, (g) => (g === a ? on(5, { how: "in", ride: rideOf("plane", "jumpjet", car, { power: 1 }) }) : on(0)));
  expect(figure.visible).toBe(false);
  for (const kind of ["bike", "bmx", "motorbike"]) {
    run(2, (g) => (g === a ? on(5, { how: "in", ride: rideOf("bike", kind, car, { paint: 0x2a6fb0 }) }) : on(0)));
    expect(figure.visible).toBe(true);
    expect(figure.parent!.position.x).toBe(5);
  }
  run(2, (g) => (g === a ? on(5, { how: "in", ride: rideOf("plane", "helibike", car) }) : on(0)));
  expect(figure.visible).toBe(true);
  run(2, (g) => (g === a ? on(5, { how: "seat", ride: rideOf("boat", "rowing", car) }) : on(0)));
  expect(figure.parent).toBe(b.world);
  expect(there()).toHaveLength(2);
});

test("a tank's turret points where they've turned it, and its gun as high", () => {
  const { a, b, run } = two();
  const tank = new THREE.Group(), turret = new THREE.Group(), gun = new THREE.Group();
  turret.name = "turretMount";
  gun.name = "gunMount";
  tank.add(turret.add(gun));
  // (left over from the last tank, on a car's mesh that's something else now)
  expect(rideOf("car", "hatchback", tank).turret).toBeUndefined();
  const drive = (yaw: number, up: number) => {
    turret.rotation.y = yaw;
    gun.rotation.x = up;
    run(2, (g) => (g === a ? on(5, { how: "in", ride: rideOf("car", "tank", tank) }) : on(0)));
  };
  const theirs = (name: string) => b.world.getObjectByName(name)!.rotation;
  drive(3, 0.2);
  expect(theirs("turretMount").y).toBeCloseTo(3, 2);
  expect(theirs("gunMount").x).toBeCloseTo(0.2, 2);
  // (on past the back, the short way)
  const s = (yaw: number) => ({ ...on(5, { how: "in", ride: { ...rideOf("car", "tank", tank), turret: [yaw, 0] as [number, number] } }) });
  expect(Math.cos(between(s(3.1), s(-3.1), 0.5, 0.1).ride!.turret![0])).toBeLessThan(-0.99);
  // nothing silly
  expect(seenFrom({ ...s(0), ride: { ...s(0).ride, turret: [NaN, 1] } })!.ride!.turret).toBeUndefined();
  expect(seenFrom({ ...s(0), ride: { ...s(0).ride, kind: "hatchback" } })!.ride!.turret).toBeUndefined();
});

test("it's the same time of day for everyone: whoever's there first has it, and whoever changes it changes it for all", () => {
  const { a, b, run } = two();
  const total = (g: typeof a) => g.clock.day * 1440 + g.clock.minutes;
  run(3, (g) => (g === a ? on(0) : undefined));
  expect(total(a)).toBeCloseTo(100 * 1440 + 541.5, 0);
  run(1, () => on(0));
  expect(Math.abs(total(a) - total(b))).toBeLessThan(0.3);
  expect(total(a)).toBeCloseTo(100 * 1440 + 542, 0);
  b.clock.minutes = 1380; // (/time 23)
  run(1, () => on(0));
  expect(total(a)).toBeCloseTo(100 * 1440 + 1380.5, 0);
  expect(Math.abs(total(a) - total(b))).toBeLessThan(0.3);
  // (stood still in a menu, it's caught up after)
  b.clock.minutes -= 0.6;
  run(1, () => on(0));
  expect(total(b)).toBeCloseTo(100 * 1440 + 1381, 0);
});

test("and the same weather, changed by whoever changes it", () => {
  const { a, b, run } = two();
  run(3, (g) => (g === a ? on(0) : undefined));
  run(1, () => on(0));
  expect([a.weather.kind, b.weather.kind]).toEqual(["fog", "fog"]);
  // (the first's changes as weather does, and the other's with it)
  a.weather.left = 0.1;
  run(4, () => on(0));
  expect(a.weather.next).not.toBe("fog");
  expect(b.weather.next).toBe(a.weather.next);
  expect(Math.abs(a.weather.blend - b.weather.blend)).toBeLessThan(0.05);
  Object.assign(b.weather, { kind: "rain", next: "rain", blend: 1 }); // (/weather rain)
  run(1, () => on(0));
  expect([a.weather.kind, b.weather.kind]).toEqual(["rain", "rain"]);
});

test("what someone fires is seen by the rest once each, when they're seen firing it, and where", () => {
  const { a, b, run } = two((map) => (map === "a" ? { x: 1000, z: 0 } : undefined));
  run(3, () => on(0));
  for (let k = 0; k < 20; k++) {
    a.them.did({ is: "bullet", from: [k, 1.4, 0], to: [k, 1, -50] });
    run(0.05, () => on(0));
  }
  a.them.did({ is: "round", round: "grenade", id: 7, from: [0, 1, 0], way: [0, 0, -1], speed: 17 });
  a.them.did({ is: "burst", round: "grenade", id: 7, at: [0, 0, -20] });
  run(2, () => on(0));
  expect(a.done).toEqual([]);
  expect(b.done.map(({ deed }) => deed.is)).toEqual([...Array(20).fill("bullet"), "round", "burst"]);
  expect(b.done.every(({ by }) => by.startsWith("Dai/"))).toBe(true);
  expect(b.done.slice(0, 20).map(({ deed }) => (deed as Deed & { is: "bullet" }).from[0])).toEqual([...Array(20)].map((_, k) => 1000 + k));
  const gaps = b.done.slice(1, 20).map(({ at }, k) => at - b.done[k].at);
  expect(Math.max(...gaps)).toBeLessThan(0.12);
  // nothing silly
  const bad = [{ is: "bullet", from: [0, 0, 0] }, { is: "round", round: "toString", id: 1, from: [0, 0, 0], way: [0, 0, 1], speed: 5 }, { is: "sound", name: "constructor", at: [0, 0, 0] }, { is: "burst", round: "rocket", at: [1, NaN, 0] }, 5, null];
  expect(deedsFrom(bad.map((d, k) => ({ n: k, t: 1, ...(d as object) })))).toEqual([]);
});

test("someone on another map is put where it's joined on, or not at all", () => {
  const { a, b, run } = two((map) => (map === "a" ? { x: 1000, z: -500 } : undefined));
  run(3, (g) => on(5, g === a ? {} : { map: "b" }));
  expect(b.them.names()[0]).toMatchObject({ x: 1005, z: -500 });
  expect(a.them.names()).toEqual([]);
  expect(a.said).toEqual(["You're Dai. Nobody else is here yet", "Gwen joined"]);
});

test("where another map is on this one, whichever of them is joined on to the other", () => {
  const joins = [{ region: "b", x: 100, z: 5 }], packs = { a: { joins }, b: {}, c: {} };
  expect(placeOnMap("a", "a", joins, packs)).toEqual({ x: 0, z: 0 });
  expect(placeOnMap("b", "a", joins, packs)).toEqual({ x: 100, z: 5 });
  expect(placeOnMap("a", "b", [], packs)).toEqual({ x: -100, z: -5 });
  for (const no of ["c", "toString"]) expect(placeOnMap(no, "a", joins, packs)).toBeUndefined();
});

test("nothing from outside is taken on trust", () => {
  expect(seenFrom(on(1))).toEqual(on(1));
  for (const bad of [null, 5, {}, on(NaN), on(1e9), { ...on(1), how: "constructor" }, { ...on(1), at: [1, 2] }, { ...on(1), yaw: "0" }, on(1, { how: "in" }),
    on(1, { how: "in", ride: { what: "car", kind: "__proto__", at: [0, 0, 0], turn: [0, 0, 0, 1] } }), on(1, { ride: { what: "constructor" as "car", kind: "gt", at: [0, 0, 0], turn: [0, 0, 0, 1] } })])
    expect(seenFrom(bad), JSON.stringify(bad)).toBeUndefined();
  expect(seenFrom({ ...on(1), held: "no such thing", body: [1, 2], jet: 9, more: "x" })).toEqual(on(1, { jet: 0 }));
});

test("round corners the short way, and never across a jump", () => {
  expect(between(on(0, { yaw: 3 }), on(1, { yaw: -3 }), 0.5, 0.1).yaw).toBeCloseTo(Math.PI, 1);
  expect(between(on(0), on(5000), 0.5, 0.1).at[0]).toBe(0);
  expect(footOf({ x: 1.23456, y: 0, z: 0 }, 1, 0).at[0]).toBe(1.23);
});
