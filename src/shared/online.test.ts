import * as THREE from "three";
import { expect, test } from "vitest";
import { together } from "../../server/together";
import { createMounted } from "../combat/mounted";
import { createCombat } from "../combat/session";
import { defaultLook } from "../npc/appearance";
import type { Actor } from "../npc/behaviour";
import { buildWalkGraph } from "../npc/pedestrians";
import type { Vehicle } from "../npc/traffic";
import { newCar } from "../player/car";
import { buildCarMesh, setCarKind } from "../player/carMesh";
import { type CarKind, fitCar } from "../player/carKinds";
import { createRoadDamage } from "../player/roadDamage";
import { createOnline, nameKept } from "./online";
import { carsFrom } from "./sharedCars";
import { createTogether, footOf, rideOf } from "./together";

const graph = buildWalkGraph([{ id: "1:0", kind: "footway", width: 1, points: [0, 0, 0, -100] }]);
const street = { kind: "hatchback", colour: 0x336699, from: 0, to: 1, along: 0, speed: 0 } as unknown as Vehicle;

/** Two whole games and their server: Dai, 10 m south of Gwen and looking at her. */
function two(kinds: { dai?: CarKind; gwen?: CarKind } = {}) {
  let time = 0;
  const server = together(() => time * 1000);
  const game = (name: string, x: number, z: number, kind: CarKind) => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), carMesh = buildCarMesh(), said: string[] = [], told: string[] = [], heard: string[] = [], marks: string[] = [], bangs: number[] = [];
    camera.rotation.order = "YXZ";
    setCarKind(carMesh, kind);
    const me = { x, y: 0, z, mode: "walk" as "walk" | "drive", kind, car: newCar(200 + x, z, 0), down: "" };
    fitCar(me.car, kind);
    const vehicles: Vehicle[] = [], poses: { x: number; z: number; heading: number }[] = [], actors: Actor[] = [];
    const kept = nameKept(() => undefined);
    const them = createTogether({ add: (o) => scene.add(o), remove: (o) => scene.remove(o), placeOf: () => ({ x: 0, z: 0 }), floor: () => 0, deed: (d, by) => online.deed(d, by), called: () => kept.get() });
    const online: ReturnType<typeof createOnline> = createOnline({
      others: them, landed: (how) => void marks.push(how), sound: (n) => void heard.push(n), tell: (l) => void told.push(l), blaze: (_at, left) => ((g.fires = left), { x: 0, y: 0, z: 0, until: left }),
      game: () => ({
        wrecks, combat, mounted, now: time, you: { x: me.x, y: 0, z: me.z, open: me.mode === "walk" && !me.down },
        car: { car: me.car, kind: me.kind, paint: 0xb4202a, driven: me.mode === "drive" },
        carTaken: (by) => {
          Object.assign(me, { mode: "walk", kind: "hatchback", car: newCar(5000, 0, 0), x: me.car.x - 2, z: me.car.z });
          said.push(`${by} took it`);
        },
      }),
    });
    const inHand = () => combat.current().name;
    const combat = createCombat({
      scene, camera, actors, graph, crowd: { capacity: 20, dress() {} }, groundHeight: () => 0, obstacles: () => undefined,
      controls: { mode: () => me.mode, player: () => me, heading: () => 0, car: () => (me.mode === "drive" ? me.car : undefined), respawn() {} },
      respawnAt: () => ({ x, z, name: "Harlech" }), message: (t) => void said.push(t), did: online.did, water: () => (g.wet ? 1 : undefined), rivals: online.rivals, vehicles: () => [...wrecks.boxes([], []), ...online.boxes(inHand)],
      wasted: (cause) => ((me.down = cause), online.died(cause)),
    });
    const wrecks = createRoadDamage({
      add: (o) => scene.add(o), remove: (o) => scene.remove(o), ground: () => 0, clear: (px, pz) => ({ x: px, z: pz }), sound: (n) => void heard.push(n), shards: () => {}, explode: () => void bangs.push(time), burn: (at) => ({ ...at }), letOut: () => {}, carMesh, rand: () => 0.4,
      traffic: () => ({ vehicles, poses: () => poses, remove: (i) => (vehicles.splice(i, 1), void poses.splice(i, 1)), meshes: [] }),
      units: () => undefined, shotTheirs: online.shotTheirs(inHand), tookTheirs: online.tookTheirs,
    });
    const mounted = createMounted({ add: (o) => scene.add(o), ground: () => 0, solids: () => undefined, cars: () => [], wreckCar: () => {}, parked: () => [...wrecks.targets(), ...online.targets()], combat, explode: () => void bangs.push(time), sound: () => {}, did: them.did });
    const g = { wet: false, fires: 0, unhurt: false };
    return { name, g, me, scene, camera, them, online, combat, wrecks, mounted, vehicles, poses, said, told, heard, marks, bangs, call: kept.set, coming: [] as { at: number; text: string }[], on: true };
  };
  const dai = game("Dai", 0, 0, kinds.dai ?? "hatchback"), gwen = game("Gwen", 0, -10, kinds.gwen ?? "suv"), both = [dai, gwen];
  const run = (seconds: number, each: (t: number) => void = () => {}) => {
    for (const end = time + seconds; time < end; time += 1 / 60) {
      each(time);
      for (const g of both) {
        const { me, wrecks } = g, driving = me.mode === "drive";
        if (driving) (me.car.x -= (Math.sin(me.car.heading) * me.car.speed) / 60), (me.car.z -= (Math.cos(me.car.heading) * me.car.speed) / 60);
        const yours = { car: me.car, kind: me.kind, driven: driving, unbreakable: false };
        wrecks.collide(yours);
        wrecks.look(yours);
        wrecks.step(1 / 60, me);
        g.mounted.step(1 / 60, time, undefined);
        g.combat.update(1 / 60, time);
        const mesh = new THREE.Object3D();
        mesh.position.set(me.car.x, 0, me.car.z);
        mesh.rotation.y = me.car.heading;
        const seen = { map: "a", ...(driving ? { how: "in" as const, ...footOf(me.car, 0, 0), ride: rideOf("car", me.kind, mesh, { paint: 0xb4202a }) } : { how: "walk" as const, ...footOf({ x: me.x, y: 0, z: me.z }, 0, 0) }), cars: g.online.cars(), score: g.online.score(), unhurt: g.g.unhurt || undefined, dead: !!me.down || undefined };
        const text = g.them.next(1 / 60, g.on ? { ...seen, alight: g.combat.alight() || undefined } : undefined, defaultLook("Female"));
        if (text) g.coming.push({ at: time + 0.05, text: server.hear(g.name, text) ?? "" });
        while (g.coming[0]?.at <= time) g.told.push(...g.them.heard(200, g.coming.shift()!.text).map(([l]) => l));
        g.told.push(...g.them.step(1 / 60, 0, 0).map(([l]) => l));
        g.online.step(1 / 60);
      }
    }
  };
  const aim = (g: typeof dai, x: number, y: number, z: number) => {
    g.camera.position.set(g.me.x, 1.6, g.me.z);
    g.camera.lookAt(x, y, z);
    g.camera.updateMatrixWorld();
  };
  return { dai, gwen, run, aim, now: () => time };
}

test("a shot that hits another player hurts them, and it's said who killed who", () => {
  const { dai, gwen, run, aim, now } = two();
  run(5);
  dai.combat.give("pistol");
  dai.combat.equip("pistol");
  aim(dai, 0, 1.2, -10);
  dai.combat.attack(now());
  run(0.8);
  const hurt = 100 - gwen.combat.view().health;
  expect(hurt).toBeGreaterThan(5);
  expect(dai.combat.view().health).toBe(100);
  for (let k = 0; k < 8 && !gwen.me.down; k++) dai.combat.attack(now()), run(0.8);
  expect(gwen.me.down).toBe("Killed by Dai");
  run(1);
  expect(gwen.told).toContain("Dai killed you · Pistol");
  expect(dai.told).toContain("You killed Gwen · Pistol");
  // (down: there's nobody to hit)
  expect(dai.online.rivals()).toEqual([]);
});

test("another player's flamethrower sets you alight: seen burning, out in the water, and killed only if it's kept on you", () => {
  const { dai, gwen, run, now } = two();
  gwen.me.z = -7;
  run(5);
  let due = 0;
  const flame = (t: number) => {
    if (t < due) return;
    due = t + 0.07;
    dai.mounted.send("flame", { x: 0, y: 1.4, z: 0 }, new THREE.Vector3(0, 1.4, 0), new THREE.Vector3(0, 0, -1), now());
  };
  run(0.3, flame);
  run(1.5);
  expect(gwen.combat.alight()).toBe(true);
  expect(gwen.combat.view().health).toBeGreaterThan(75);
  expect(dai.g.fires).toBeGreaterThan(0); // (seen on her)
  gwen.g.wet = true;
  run(1.5);
  expect(gwen.combat.alight()).toBe(false);
  expect(dai.g.fires).toBe(0);
  run(0.5, flame);
  run(0.5);
  expect(gwen.combat.alight()).toBe(false);
  expect(gwen.me.down).toBe("");
  gwen.g.wet = false;
  run(2, flame);
  expect(gwen.me.down).toBe("");
  run(5, flame);
  expect(gwen.me.down).toBe("Killed by Dai");
  run(1);
  expect(dai.told).toContain("You killed Gwen · Flamethrower");
});

test("fists too, but not through a car, nor from across the road", () => {
  const { dai, gwen, run, aim, now } = two();
  gwen.me.z = -1.5;
  run(5);
  aim(dai, 0, 1.2, -10);
  dai.combat.attack(now());
  run(0.8);
  expect(gwen.combat.view().health).toBeLessThan(100);
  const was = gwen.combat.view().health;
  gwen.me.z = -6;
  run(1.5);
  dai.combat.attack(now());
  run(0.8);
  expect(gwen.combat.view().health).toBeGreaterThanOrEqual(was);
});

test("something going off hurts whoever's by it, in their own game, once", () => {
  const { dai, gwen, run, aim, now } = two();
  gwen.me.z = -40;
  run(5);
  aim(dai, 0, 0.9, -40);
  dai.mounted.send("rocket", { x: 0, y: 1.4, z: 0 }, dai.camera.position, dai.camera.getWorldDirection(new THREE.Vector3()), now());
  run(4);
  expect(dai.bangs).toHaveLength(1);
  expect(gwen.bangs).toHaveLength(1);
  expect(gwen.me.down).toBe("Killed by Dai");
  expect(dai.told).toContain("You killed Gwen · Blown up");
});

test("another's car stands in your world: solid, dented by your shots in both, and yours if you take it", () => {
  const { dai, gwen, run, aim, now } = two();
  Object.assign(gwen.me.car, { x: 0, z: -8 });
  gwen.me.x = 6;
  run(5);
  const list = () => dai.wrecks.loose.list();
  expect(list().map((l) => [l.kind, l.colour, Math.round(l.x), Math.round(l.z), !!l.theirs])).toEqual([["suv", 0xb4202a, 0, -8, true]]);
  expect(dai.wrecks.loose.solids(0, -8)).toHaveLength(1);
  dai.combat.give("pistol");
  dai.combat.equip("pistol");
  aim(dai, 0, 0.7, -8);
  dai.combat.attack(now());
  run(0.8);
  expect(gwen.me.car.damage).toBeGreaterThan(0);
  expect(gwen.wrecks.own.marks()).toHaveLength(1);
  run(5);
  expect(list()[0].look.marks()).toHaveLength(1);
  // taken
  const got = dai.wrecks.loose.beside({ x: 1.4, z: -8 }, 3)!;
  dai.wrecks.take(got.l);
  Object.assign(dai.me, { kind: got.l.kind, car: newCar(0, -8, 0) });
  run(1);
  expect(gwen.said).toEqual(["Dai took it"]);
  expect(list().length).toBe(0);
  expect(gwen.wrecks.loose.list().map((l) => [l.kind, Math.round(l.z)])).toEqual([["suv", -8]]);
  expect(gwen.wrecks.loose.list()[0].look.marks()).toHaveLength(1);
});

test("a car they're driving can be shot, run into and, once it's stopped, taken from under them; and it runs you down", () => {
  const { dai, gwen, run, aim, now } = two();
  Object.assign(gwen.me, { mode: "drive" });
  Object.assign(gwen.me.car, { x: 0, z: -60, heading: Math.PI, speed: 0 });
  run(5);
  // (drawn once, with her in it)
  expect(dai.wrecks.loose.list()).toHaveLength(1);
  expect(dai.wrecks.loose.list()[0].theirs?.driven).toBe(true);
  gwen.me.car.speed = 12;
  run(5.2);
  gwen.me.car.speed = 0;
  expect(dai.combat.view().health).toBeLessThan(80);
  dai.me.down = "";
  run(1);
  const l = dai.wrecks.loose.beside({ x: 1.4, z: gwen.me.car.z }, 3)!.l;
  aim(dai, l.x, 0.7, l.z);
  dai.wrecks.take(l);
  run(1);
  expect(gwen.me.mode).toBe("walk");
  expect(gwen.said).toEqual(["Dai took it"]);
  void now;
});

test("a shell on their tank dents it and doesn't end it; on their hatchback, it does", () => {
  for (const [kind, least, most] of [["tank", 3, 60], ["hatchback", 60, 100]] as const) {
    const { dai, gwen, run, aim, now } = two({ gwen: kind });
    Object.assign(gwen.me, { mode: "drive" });
    Object.assign(gwen.me.car, { x: 0, z: -50, heading: 0, speed: 0 });
    run(5);
    aim(dai, 0, 1, -50);
    dai.mounted.send("rocket", { x: 0, y: 1.4, z: 0 }, dai.camera.position, dai.camera.getWorldDirection(new THREE.Vector3()), now());
    run(5);
    expect(gwen.me.car.damage).toBeGreaterThan(least);
    expect(gwen.me.car.damage).toBeLessThanOrEqual(most);
  }
});

test("what's been knocked out of the traffic, and burns, is there for both", () => {
  const { dai, gwen, run } = two();
  dai.vehicles.push({ ...street });
  dai.poses.push({ x: 0, z: -20, heading: 0 });
  run(5);
  const there = () => gwen.wrecks.loose.list().filter((l) => l.x < 100); // (not Dai's own, parked)
  expect(there()).toHaveLength(0);
  dai.wrecks.wreckTraffic(0, { x: 1, z: -18 });
  run(5);
  const [mine] = dai.wrecks.loose.list().filter((l) => !l.theirs), [theirs] = there();
  expect(theirs).toBeDefined();
  expect(theirs.burnt).toBe(true);
  expect(Math.hypot(theirs.x - mine.x, theirs.z - mine.z)).toBeLessThan(0.3);
  // it's still there when they've gone, Gwen's to keep now; the car Dai came in went with them
  dai.on = false;
  run(1);
  expect(gwen.wrecks.loose.list()).toEqual([theirs]);
  expect(theirs.theirs).toBeUndefined();
  expect(theirs.burnt).toBe(true);
  // and it's there for Dai when they come back, once
  dai.wrecks.loose.clear();
  dai.on = true;
  run(8);
  expect(dai.wrecks.loose.list().filter((l) => l.x < 100 && l.burnt)).toHaveLength(1);
});

test("coming, going, and being called something else are said in the chat", () => {
  const { dai, gwen, run } = two();
  gwen.on = false;
  run(2);
  gwen.on = true;
  run(2);
  expect(dai.told).toContain("Gwen joined");
  expect(gwen.call("  Mam   Gwen ")).toBe(true);
  expect(gwen.call("  ")).toBe(false);
  run(1);
  expect(dai.told).toContain("Gwen is Mam Gwen now");
  expect(gwen.told).not.toContain("You're Mam Gwen now");
  dai.call("mam gwen");
  run(1);
  expect(dai.told).toContain("You're mam gwen 2 now");
  gwen.on = false;
  run(0.5);
  expect(dai.told.at(-1)).toBe("Mam Gwen left");
  expect(dai.told.filter((l) => l === "Mam Gwen left")).toHaveLength(1);
});

test("nothing another game says of its cars is taken on trust", () => {
  const ok = { id: 1, kind: "hatchback", paint: 5, at: [1, 2, 3], turn: [0, 0, 0], lean: 0, go: [0, 0, 0], damage: 5, marks: 0 };
  expect(carsFrom([ok])).toEqual([ok]);
  for (const bad of [{ kind: "toString" }, { at: [1, 2] }, { at: [1, 2, NaN] }, { go: [1e9, 0, 0] }, { id: -1 }, { id: "x" }, { damage: "9" }]) expect(carsFrom([{ ...ok, ...bad }])).toEqual([]);
  expect(carsFrom([{ ...ok, worn: [{ off: "roof" }, { flat: 1.5 }, { off: "door:left" }, { press: { at: { x: 1, y: 1, z: 1 }, into: { x: 0, y: 0, z: 99 }, depth: 1, reach: 1 } }] }])[0].worn).toEqual([{ off: "door:left" }]);
  expect(carsFrom("x")).toEqual([]);
  expect(carsFrom(Array.from({ length: 99 }, () => ok))).toHaveLength(24);
});

test("whoever shoots sees that it's landed, and that it's killed them; and who's killed whom is counted for everyone", () => {
  const { dai, gwen, run, aim } = two();
  run(1.5);
  aim(dai, 0, 1.2, -10);
  dai.combat.give("rifle");
  dai.combat.equip("rifle");
  expect(dai.marks).toEqual([]);
  let shots = 0;
  run(6, (t) => void (!gwen.me.down && t > shots && ((shots = t + 1), dai.combat.attack(t))));
  expect(gwen.me.down).toBe("Killed by Dai");
  expect(dai.marks[0]).toBe("hit");
  expect(dai.marks.filter((m) => m === "kill")).toHaveLength(1);
  expect(gwen.marks).toEqual([]);
  run(2);
  const row = (g: typeof dai, name: string) => g.online.players().find((p) => p.name === name)!;
  for (const g of [dai, gwen]) {
    expect([row(g, "Dai").kills, row(g, "Dai").deaths]).toEqual([1, 0]);
    expect([row(g, "Gwen").kills, row(g, "Gwen").deaths]).toEqual([0, 1]);
  }
  expect(row(dai, "Dai").you).toBe(true);
  expect(row(dai, "Gwen").metres).toBeCloseTo(10, 0);
});

test("a rocket going off by them is a hit too, and one that can't hurt them is marked as that", () => {
  const { dai, gwen, run } = two();
  run(3);
  dai.online.did({ is: "burst", round: "rocket", at: [0, 0, 30], radius: 8, harm: 100 });
  expect(dai.marks).toEqual([]);
  dai.online.did({ is: "burst", round: "rocket", at: [0, 0, -14], radius: 8, harm: 1 });
  expect(dai.marks).toEqual(["hit"]);
  gwen.g.unhurt = true;
  run(1.5);
  dai.online.did({ is: "burst", round: "rocket", at: [0, 0, -14], radius: 8, harm: 1 });
  expect(dai.marks).toEqual(["hit", "none"]);
  expect(dai.online.players().find((p) => p.name === "Gwen")!.unhurt).toBe(true);
});
