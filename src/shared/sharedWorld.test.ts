import * as THREE from "three";
import { beforeEach, expect, test, vi } from "vitest";
import { together } from "../../server/together";
import type { Aircraft } from "../air/flight";
import type { Building } from "../world/buildings";
import { buildObstacleIndex } from "../world/obstacles";
import { postSolid } from "../world/solids";
import type { Fire } from "../world/explosions";
import type { Road } from "../world/roads";
import { defaultLook } from "../npc/appearance";
import type { Bike } from "./leftAbout";

const house = (id: number, x: number, z: number): Building => ({ id, base: 0, top: 8, points: [x, z, x + 10, z, x + 10, z + 7, x, z + 7] }) as Building;
const roads: Road[] = Array.from({ length: 60 }, (_, i) => ({ id: `r${i}`, kind: "footway", width: 1, points: Array.from({ length: 121 }, (_, k) => [k * 10 - 600, i * 20 - 600]).flat() })) as Road[];
const airfield = { runways: [], taxiways: [], aprons: [], parking: [] };

let time = 0, seed = 3;
const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
beforeEach(() => void ((time = 0), (seed = 3)));

/** A whole world to break and to take things from. (Each game its own copy of the code: some of it keeps one lot of ruins
 * and of waste for the game it's in.) */
async function game(name: string, x = 0, z = 0, map = "a") {
  vi.resetModules();
  const [{ createTogether, footOf }, { createSharedWorld }, { lastingDamage }, { leftAbout }] = await Promise.all([import("./together"), import("./sharedWorld"), import("./lastingDamage"), import("./leftAbout")]);
  const [{ streetDamage }, { windowDamage }, upheavals, { createNuke }, waste, { createDisasterRun }, { isRuined }] = await Promise.all([
    import("../world/breakables"), import("../world/impacts"), import("../world/upheaval"), import("../combat/nuke"), import("../world/devastation"), import("../world/disasters"), import("../world/ruins")]);
  const [{ createBoats }, { createAirport }, { createLoot }, { createParked }, { createLoose }, { createRobberies }] = await Promise.all([
    import("../boats/boatSystem"), import("../air/airport"), import("../game/loot"), import("../player/parkedForces"), import("../player/loose"), import("../game/robbery")]);
  const me = { x, y: 0, z }, said: string[] = [], scene = new THREE.Scene(), fires: Fire[] = [], offences: number[] = [], shaken = { most: 0, quakes: 0, theirs: 0 };
  const buildings = Array.from({ length: 40 }, (_, i) => house(i + 1, (i % 8) * 22 - 80, Math.floor(i / 8) * 22 - 50));
  const loaded = { buildings };
  const street = streetDamage((o) => scene.add(o), () => 0, false, () => {});
  const windowsAre = new Float32Array(128), windows = windowDamage(windowsAre, () => {});
  const nuke = createNuke({ add: (o) => scene.add(o), remove: (o) => scene.remove(o), ground: () => 0, miles: () => 25, you: () => me, raze: () => ({ people: 0, vehicles: 0 }), caught: () => void said.push("caught"), healed: () => void said.push("healed"),
    after: () => void offences.push(time), sound: () => {}, say: (t) => void said.push(t) });
  const upheaval = upheavals.createUpheaval({ add: (o) => scene.add(o), remove: (o) => scene.remove(o), ground: () => 0, wet: () => false, buildings: () => loaded.buildings, player: () => me, spare: () => false, explode: () => {},
    burn: (at, seconds, size) => void fires.push({ ...at, until: time + seconds, size }), fires: () => fires, scorch: () => {}, harm: () => 0, people: () => [], panic: () => {}, cars: () => [], wreckCar: () => {}, lower: () => {}, trees: () => {}, dust: () => {}, sound: () => {}, say: () => {}, rand: random });
  const disasters = createDisasterRun({ say: (t) => void said.push(t), quakeStarts: (m, s, { theirs }) => (theirs ? void shaken.theirs++ : (shaken.quakes++, upheaval.start(m, s))) });
  const bikes: Bike[] = [{ x: 10, z: 10, heading: 1, mesh: { visible: true, userData: { colour: 0xe07a10 } }, key: "r0#1", home: { x: 10, z: 10 } }];
  const boats = createBoats((o) => scene.add(o)), airport = createAirport(airfield as never, () => 0, (o) => scene.add(o), (o) => scene.remove(o), 0);
  const loot = createLoot(() => 0);
  loot.hold(roads, [], () => 0);
  const loose = createLoose({ add: (o: THREE.Object3D) => scene.add(o), remove: (o: THREE.Object3D) => scene.remove(o), ground: () => 0, clear: (px: number, pz: number) => ({ x: px, z: pz }) } as never), forces = createParked(loose, () => true);
  forces.set([{ kind: "police", colour: 0, x: 20, z: 0, heading: 0, key: "police:1" } as never]);
  const robberies = createRobberies({ pay: () => {}, say: () => {}, alarm: () => {} });
  const on = { boat: -1, plane: undefined as Aircraft | undefined, here: true, reach: true };
  const left = leftAbout({ bikes: () => bikes, bikeColour: (b) => b.mesh.userData.colour as number, dropBike: (b) => void bikes.splice(bikes.indexOf(b), 1),
    putBike: (kind, bx, bz, heading, colour) => (bikes.push({ x: bx, z: bz, heading, mesh: { visible: true, userData: { colour } }, motor: kind === "motorbike" || undefined }), bikes[bikes.length - 1]),
    boats: () => boats, boating: () => on.boat, airport: () => airport, flying: () => on.plane, forces: () => forces, loot: () => loot, robberies, others: () => them.anyone() });
  const kinds = { ...lastingDamage({ street, windows: () => windows, upheaval, nuke, disasters, buildings: () => loaded.buildings, fires: () => fires, now: () => time, minutes: () => 600 + time, you: () => me }), ...left.kinds };
  const placeOf = (m: string) => (m === map ? { x: 0, z: 0 } : m === "a" ? { x: -1000, z: 0 } : { x: 1000, z: 0 });
  const world = createSharedWorld({ game: () => (on.here ? { map, you: me, kinds } : undefined), placeOf });
  const them = createTogether({ add: () => {}, remove: () => {}, placeOf, floor: () => 0, world });
  return { name, me, map, said, scene, fires, offences, shaken, buildings, loaded, street, windows, windowsAre, nuke, upheaval, disasters, bikes, boats, airport, loot, loose, forces, robberies, left, world, them, on, waste, isRuined, footOf };
}
type Game = Awaited<ReturnType<typeof game>>;

/** Those games on one server for so long (which can be started again with `fresh`). */
function serve() {
  let server = together(() => time * 1000);
  return {
    fresh: () => void (server = together(() => time * 1000 + 5)),
    run(seconds: number, ...games: Game[]) {
      for (const end = time + seconds; time < end; time += 1 / 30)
        for (const g of games) {
          g.nuke.step(1 / 30);
          g.upheaval.step(1 / 30);
          g.shaken.most = Math.max(g.shaken.most, g.disasters.step(600 + time, 1 / 30, time, { weather: { kind: "clear", next: "clear", blend: 1, left: 9 }, habit: { sanity: 100 }, rand: () => 0.5, rolls: false, you: g.me }).quake);
          g.forces.step(1 / 30, g.me);
          const text = g.them.next(1 / 30, g.on.here ? { map: g.map, how: "walk", ...g.footOf(g.me, 0, 0) } : undefined, defaultLook("Female"));
          if (text) g.them.heard(g.on.reach ? 200 : 0, g.on.reach ? (server.hear(g.name, text) ?? "") : "");
          g.them.step(1 / 30, 0, 0);
          g.world.step(1 / 30);
        }
    },
  };
}

test("a nuclear bomb lays waste to everyone's world, is nobody's crime but the one's whose it was, and putting it back puts it back for all", async () => {
  const dai = await game("Dai"), gwen = await game("Gwen", 90_000), { run } = serve();
  run(2, dai, gwen);
  dai.nuke.detonate({ x: 20_000, y: 0, z: 0 });
  run(6, dai, gwen);
  const [here] = dai.waste.devastation(), [there] = gwen.waste.devastation();
  expect([there.x, there.z, there.r]).toEqual([here.x, here.z, here.r]);
  expect(Math.abs(there.reach - here.reach)).toBeLessThan(1500); // (the front's as far on)
  run(80, dai, gwen);
  expect(dai.offences).toHaveLength(1);
  expect(gwen.offences).toHaveLength(0);
  // someone who comes later finds it done, and isn't caught in it
  const mair = await game("Mair", 100);
  run(3, dai, gwen, mair);
  expect(mair.waste.devastated(20_100, 0)).toBe(true);
  expect(mair.said).not.toContain("caught");
  gwen.nuke.undo();
  run(20, dai, gwen, mair);
  for (const g of [dai, gwen, mair]) expect(g.waste.devastation(), g.name).toHaveLength(0);
});

test("what's broken is broken for both, and for whoever comes when it's long done; what they'd broken in their own isn't", async () => {
  const dai = await game("Dai"), gwen = await game("Gwen", 30), mair = await game("Mair", 5), { run } = serve();
  const all = [dai, gwen, mair], lamp = { id: "lamp", x: 4, z: 4, yaw: 0 }, far = { ...lamp, x: 60 };
  const wood = all.map(() => buildObstacleIndex([postSolid(5, 5, 0.22), postSolid(60, 40, 0.22)], 32));
  const look = () => all.forEach((g, i) => g.street.update(0, 0, 1 / 30, wood[i]));
  for (const g of all) g.street.setLamps([lamp, far] as never);
  look();
  run(4, dai, gwen);
  // (a blast by the lamp, the tree and a house's windows)
  dai.street.blast(3, 0, 3);
  dai.street.trees.quake(wood[0], { x: 5, z: 5 }, 3, 1);
  dai.windows.blast({ x: -75, y: 1, z: -52 }, dai.buildings, () => 0);
  expect(wood[0].felled?.size).toBe(1);
  const panes = (g: Game) => Array.from({ length: 16 }, (_, i) => [...g.windowsAre.slice(i * 8, i * 8 + 8)].map((v) => v.toFixed(2)).join()).filter((p) => !p.startsWith("0.00,0.00,0.00")).sort();
  expect(panes(dai).length).toBeGreaterThan(0);
  run(2, dai, gwen);
  look();
  expect(panes(gwen)).toEqual(panes(dai));
  expect(wood[1].felled?.size).toBe(1);
  expect([lamp, far].map((l) => gwen.street.brokenLamp(l))).toEqual([true, false]);
  mair.nuke.lay(5, 5, 1000); // (their own saved game's)
  run(3, dai, gwen, mair);
  expect(mair.waste.devastation()).toHaveLength(0);
  expect(dai.waste.devastation()).toHaveLength(0);
  look();
  expect(panes(mair)).toEqual(panes(dai));
  expect(wood[2].felled?.size).toBe(1);
  expect([lamp, far].map((l) => mair.street.brokenLamp(l))).toEqual([true, false]);
});

test("an earthquake shakes them all, and brings down and splits the same", async () => {
  const dai = await game("Dai"), gwen = await game("Gwen", 40), { run } = serve();
  run(2, dai, gwen);
  gwen.loaded.buildings = gwen.buildings.slice(0, 30); // (some of the town's not loaded yet)
  dai.disasters.start({ kind: "earthquake", start: 600 + time, length: 0, magnitude: 8.5 });
  run(40, dai, gwen);
  expect([dai.shaken.quakes, dai.shaken.theirs, gwen.shaken.quakes, gwen.shaken.theirs]).toEqual([1, 0, 0, 1]);
  expect(gwen.shaken.most).toBeGreaterThan(0);
  const down = (g: Game) => g.buildings.filter((b) => g.isRuined(b)).map((b) => b.id);
  expect(down(dai).length).toBeGreaterThan(3);
  expect(down(gwen)).toEqual(down(dai).filter((id) => id <= 30));
  expect(gwen.upheaval.cracks()).toBe(dai.upheaval.cracks());
  gwen.loaded.buildings = gwen.buildings;
  run(8, dai, gwen);
  expect(down(gwen)).toEqual(down(dai));
  // the ground's split in the same places
  for (let x = -100; x < 100; x += 2.5) for (let z = -100; z < 100; z += 2.5) expect(gwen.upheaval.split(x, z), `${x},${z}`).toBe(dai.upheaval.split(x, z));
  const mair = await game("Mair", 5);
  run(8, dai, gwen, mair);
  expect(down(mair)).toEqual(down(dai));
  expect(mair.upheaval.cracks()).toBe(dai.upheaval.cracks());
});

test("what's picked up is gone for everyone, and what's dropped is there for whoever gets to it first", async () => {
  const dai = await game("Dai"), gwen = await game("Gwen", 30), { run } = serve();
  run(4, dai, gwen);
  const packet = dai.loot.pickups[0] as { x: number; z: number; key: string; taken: boolean };
  dai.loot.collect(packet.x, packet.z, false, { cash: 0 }, () => true, () => {}, () => {});
  expect(packet.taken).toBe(true);
  expect(gwen.loot.pickups.filter((p) => (p as { key?: string }).key === packet.key && !p.taken)).toHaveLength(1);
  dai.loot.cashDrops.push({ x: 3, z: 3, amount: 25, taken: false });
  run(2, dai, gwen);
  expect(gwen.loot.pickups.filter((p) => (p as { key?: string }).key === packet.key && !p.taken)).toHaveLength(0);
  const [money] = gwen.loot.cashDrops.filter((d) => d.x === 3 && !d.taken);
  expect(money.amount).toBe(25);
  money.taken = true;
  run(2, dai, gwen);
  expect(dai.loot.cashDrops.some((d) => d.x === 3 && !d.taken)).toBe(false);
});

test("a bike ridden off is gone from where it was, and is where it's left; and then it's anyone's", async () => {
  const dai = await game("Dai"), gwen = await game("Gwen", 30), { run } = serve();
  run(4, dai, gwen);
  dai.bikes[0].mesh.visible = false; // (he's on it)
  run(2, dai, gwen);
  expect(gwen.bikes).toHaveLength(0);
  expect(gwen.left.bikeGone("r0#1")).toBe(true);
  Object.assign(dai.bikes[0], { x: 60, z: -20, heading: 2 }).mesh.visible = true;
  run(2, dai, gwen);
  expect(gwen.bikes).toHaveLength(1);
  expect(gwen.bikes[0]).toMatchObject({ x: 60, z: -20, heading: 2, mesh: { userData: { colour: 0xe07a10 } } });
  gwen.bikes[0].mesh.visible = false;
  run(2, dai, gwen);
  expect(dai.bikes).toHaveLength(0);
  // someone who comes later finds it where she left it, and not where it was at first
  Object.assign(gwen.bikes[0], { x: 90, z: 0 }).mesh.visible = true;
  const mair = await game("Mair", 5);
  run(3, dai, gwen, mair);
  for (const g of [dai, gwen, mair]) expect(g.bikes.map((b) => [b.x, b.z]), g.name).toEqual([[90, 0]]);
});

test("boats and the police's parked cars go the same way", async () => {
  const dai = await game("Dai"), gwen = await game("Gwen", 30), { run } = serve();
  run(2, dai, gwen);
  expect(gwen.loose.list().map((l) => l.place)).toEqual(["police:1"]);
  dai.loose.gone(dai.loose.list()[0]);
  dai.forces.taken("police:1");
  const i = 0, was = { ...dai.boats.list[i].boat };
  dai.on.boat = i;
  run(2, dai, gwen);
  expect(gwen.loose.list()).toHaveLength(0);
  expect(gwen.boats.list[i].taken).toBe(true);
  expect(gwen.boats.near(was.x, was.z)).not.toBe(i);
  Object.assign(dai.boats.list[i].boat, { x: 200, z: 100 });
  dai.on.boat = -1;
  run(2, dai, gwen);
  const [left] = gwen.boats.list.filter((b) => !b.taken && b.boat.x === 200);
  expect(left.boat.kind).toBe(was.kind);
  // (still gone however far off she's been, for a while)
  gwen.me.x = 5000;
  run(3, dai, gwen);
  gwen.me.x = 30;
  run(3, dai, gwen);
  expect(gwen.loose.list()).toHaveLength(0);
});

test("an aircraft that's left somewhere, taken or wrecked, is the one aircraft for both", async () => {
  const dai = await game("Dai"), gwen = await game("Gwen", 30), { run } = serve(), planes = (g: Game) => g.airport.fleet.filter((f) => f.craft.kind !== "light").map((f) => [f.craft.kind, f.craft.x, f.craft.wrecked]);
  run(4, dai, gwen);
  const plane = dai.airport.left("helicopter", 100, 0, 50, 1);
  dai.on.plane = plane.craft; // (and he's off in it)
  run(2, dai, gwen);
  expect(planes(gwen)).toEqual([]);
  plane.craft.x = 300;
  dai.on.plane = undefined;
  run(2, dai, gwen);
  expect(planes(gwen)).toEqual([["helicopter", 300, false]]);
  // both wreck it at once, as a bomb does
  for (const g of [dai, gwen]) g.airport.fleet.find((f) => f.craft.kind === "helicopter")!.craft.wrecked = true;
  run(3, dai, gwen);
  for (const g of [dai, gwen]) expect(planes(g), g.name).toEqual([["helicopter", 300, true]]);
  // and one that's stood in both is wrecked in both
  for (const g of [dai, gwen]) g.airport.left("fighter", -200, 0, 0, 0).craft.wrecked = true;
  run(3, dai, gwen);
  for (const g of [dai, gwen]) expect(planes(g), g.name).toHaveLength(2);
});

test("what burns, burns for both, and once", async () => {
  const dai = await game("Dai"), gwen = await game("Gwen", 30), { run } = serve();
  run(4, dai, gwen);
  dai.fires.push({ x: 5, y: 0, z: 5, until: time + 60, size: 1.5 });
  run(2, dai, gwen);
  expect(gwen.fires).toHaveLength(1);
  expect(gwen.fires[0]).toMatchObject({ x: 5, z: 5, size: 1.5 });
  expect(Math.abs(gwen.fires[0].until - dai.fires[0].until)).toBeLessThan(2);
  run(5, dai, gwen);
  expect([dai.fires.length, gwen.fires.length]).toEqual([1, 1]);
});

test("a server that's started again is told it all again; and with nobody there for a while, it's as it was", async () => {
  const dai = await game("Dai"), gwen = await game("Gwen", 30), s = serve();
  s.run(4, dai, gwen);
  dai.nuke.detonate({ x: 50_000, y: 0, z: 0 });
  s.run(3, dai, gwen);
  s.fresh();
  s.run(3, dai, gwen);
  const mair = await game("Mair", 5);
  s.run(3, dai, gwen, mair);
  expect(mair.waste.devastation()).toHaveLength(1);
  expect(dai.waste.devastation()).toHaveLength(1);
  // out of touch for a bit: what's happened meanwhile is told of when it's back
  gwen.on.reach = false;
  gwen.fires.push({ x: 6, y: 0, z: 6, until: time + 90 });
  s.run(8, dai, gwen);
  gwen.on.reach = true;
  s.run(6, dai, gwen);
  expect(dai.fires.some((f) => f.x === 6)).toBe(true);
  // everyone goes
  for (const g of [dai, gwen, mair]) g.on.here = false;
  s.run(1, dai, gwen, mair);
  time += 700;
  const nia = await game("Nia", 5);
  s.run(3, nia);
  expect(nia.waste.devastation()).toHaveLength(0);
});

test("on maps joined one to the other, it's in the same place in the world", async () => {
  const dai = await game("Dai"), gwen = await game("Gwen", 1030, 0, "b"), { run } = serve();
  gwen.me.x = -970; // (her map's middle is a kilometre east of his)
  run(2, dai, gwen);
  dai.fires.push({ x: 5, y: 0, z: 5, until: time + 60 });
  Object.assign(dai.bikes[0], { x: 40, z: 7 });
  run(3, dai, gwen);
  expect(gwen.fires.map((f) => f.x)).toEqual([-995]);
  const b = gwen.bikes.find((x) => x.x === -960)!;
  b.mesh.visible = false;
  run(3, dai, gwen);
  expect(dai.bikes).toHaveLength(0);
});

test("nonsense from the server does nothing", async () => {
  const dai = await game("Dai");
  dai.world.step(1);
  dai.world.heard({ id: "x", n: 9, c: [["a|nuke:q", [1, 2]], ["a|nuke:r", "far"], ["a|bike:s", [1, 2, 3, 9, 1]], ["a|crack:t", [0, 0, 0, 1e9, 1, 1]], ["a|toString:x", 1], ["a|fire:u", [1, null, 0, 1, 50]], ["", 1], [5], "a", ["a|plane:v", [1, 1, 0, 0, 77, 0]], ["a|till:w", "x"], ["a|loot:x", { a: 1 }]] });
  for (let k = 0; k < 9; k++) dai.world.step(1);
  expect(dai.waste.devastation()).toHaveLength(0);
  expect(dai.bikes).toHaveLength(1);
  expect(dai.fires).toHaveLength(0);
});
