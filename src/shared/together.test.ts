import * as THREE from "three";
import { expect, test } from "vitest";
import { together } from "../../server/together";
import { defaultLook } from "../npc/appearance";
import { type Seen, between, createTogether, footOf, placeOnMap, rideOf, seenFrom } from "./together";

const on = (x: number, more: Partial<Seen> = {}): Seen => ({ map: "a", how: "walk", at: [x, 0, 0], yaw: 0, pitch: 0, ...more });
const wearing = defaultLook("Female");

/** Two games and their server, a tenth of a second there and back. */
function two(placeOf: (map: string) => { x: number; z: number } | undefined = () => ({ x: 0, z: 0 })) {
  let time = 0;
  const server = together(() => time * 1000);
  const game = (name: string) => {
    const world = new THREE.Group();
    const them = createTogether({ add: (o) => world.add(o), remove: (o) => world.remove(o), placeOf, floor: () => 0.1, lift: () => 0.05 });
    return { name, world, them, said: [] as string[], coming: [] as { at: number; status: number; text: string }[], down: false };
  };
  const a = game("Dai"), b = game("Gwen");
  const run = (seconds: number, where: (g: typeof a, t: number) => Seen | undefined) => {
    for (const end = time + seconds; time < end; time += 1 / 60)
      for (const g of [a, b]) {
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

test("they're told who's there, what's said and who's gone", () => {
  const { a, b, run } = two();
  run(3, (g) => (g === a ? on(0) : undefined));
  expect(a.said).toEqual(["You're Dai. Nobody else is here yet"]);
  expect([a.them.about(), b.them.about()]).toEqual(["Multiplayer: nobody else is on", "Multiplayer: go into a game to join"]);
  a.them.say("before anyone's here");
  run(3, () => on(0));
  expect(a.said).toContain("Gwen's here");
  expect(b.said).toEqual(["You're Gwen. Also here: Dai"]);
  a.them.say("shwmae");
  run(1, () => on(0));
  expect(b.said).toEqual(["You're Gwen. Also here: Dai", "Dai: shwmae"]);
  expect(a.said).not.toContain("Dai: shwmae");
  run(30, (g) => (g === a ? undefined : on(0)));
  expect(b.said[b.said.length - 1]).toBe("Dai's gone");
  expect(b.world.children).toHaveLength(0);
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

test("someone on another map is put where it's joined on, or not at all", () => {
  const { a, b, run } = two((map) => (map === "a" ? { x: 1000, z: -500 } : undefined));
  run(3, (g) => on(5, g === a ? {} : { map: "b" }));
  expect(b.them.names()[0]).toMatchObject({ x: 1005, z: -500 });
  expect(a.them.names()).toEqual([]);
  expect(a.said).toEqual(["You're Dai. Nobody else is here yet", "Gwen's here"]);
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
