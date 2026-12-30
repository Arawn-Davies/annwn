import * as THREE from "three";
import { expect, test, vi } from "vitest";
import { clearOfBodies } from "../air/contact";
import type { Actor } from "../npc/behaviour";
import { buildWalkGraph } from "../npc/pedestrians";
import { buildDriveGraph } from "../npc/traffic";
import { type ObstacleIndex, buildObstacleIndex } from "../world/obstacles";
import { BURNS } from "./ablaze";
import { createCombat } from "./session";
import { CRIME } from "./wanted";

const graph = buildWalkGraph([{ id: "1:0", kind: "footway", width: 1, points: [0, 0, 0, -100] }]);

/** A session with you at the origin, looking straight up, and one bystander 10 m off. */
const setup = (mode: "walk" | "drive" = "walk", solids?: ObstacleIndex, muzzle?: () => THREE.Vector3 | undefined) => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 1.6, 0);
  camera.lookAt(0, 100, -0.001);
  camera.updateMatrixWorld();
  const bystander: Actor = { from: graph.find(0, 0)!, to: graph.find(0, -100)!, t: 0.1, speed: 0, seed: 3, health: 100 };
  const messages: string[] = [];
  const sounds: string[] = [];
  const launched: string[] = [];
  const actors = [bystander], wrecks: { x: number; y: number; z: number }[] = [];
  let wasted: (() => void) | undefined;
  const combat = createCombat({
    shotDown: (at) => wrecks.push({ ...at }),
    launch: (kind) => launched.push(kind),
    scene,
    muzzle,
    camera,
    actors,
    graph,
    crowd: { capacity: 20, dress() {} },
    groundHeight: () => 0,
    obstacles: () => solids,
    controls: { mode: () => mode, player: () => ({ x: 0, y: 0, z: 0 }), heading: () => 0, car: () => undefined, respawn() {} },
    respawnAt: () => ({ x: 0, z: 0, name: "Harlech" }),
    message: (t) => messages.push(t),
    sound: (name) => sounds.push(name),
    wasted: (_cause, comeRound) => (wasted = comeRound),
  });
  return { combat, scene, camera, actors, wrecks, messages, sounds, launched, comeRound: () => wasted?.() };
};

test("one shotgun blast is one crime, not one a pellet", () => {
  const { combat } = setup();
  combat.give("shotgun");
  combat.equip("shotgun");
  combat.attack(10);
  expect(combat.view().wanted).toBe(1); // shooting, heard: one star, however many pellets
});

test("a reload runs on the clock it's given", () => {
  const { combat, messages } = setup();
  combat.give("pistol");
  combat.equip("pistol");
  combat.attack(1); // one round gone: something to reload
  combat.reload(2);
  expect(messages).toContain("Reloading");
  combat.update(0.1, 2 + 1.5); // the pistol's 1.4 s, on that clock
  messages.length = 0;
  combat.attack(4);
  expect(messages).not.toContain("Reloading");
});

test("on the Wasted screen you can't fight on, and a save then restores you well and not wanted", () => {
  const { combat } = setup();
  combat.give("pistol");
  combat.equip("pistol");
  combat.setWanted(3);
  combat.hurt(1000, 1, "Shot");
  combat.update(0.1, 1.1); // down: the screen's up
  const before = combat.view().wanted;
  combat.attack(2);
  expect(combat.snapshot().ammo.pistol.mag).toBe(12); // nothing fired
  expect(combat.snapshot().health).toBe(100);
  expect(combat.snapshot().wanted).toBe(0);
  expect(before).toBeGreaterThan(0);
});

test("God Mode's infinite health: a fall that would kill you, and a train, don't", () => {
  const { combat } = setup();
  combat.setInvincible(true);
  combat.hurt(1000, 1, "Fell");
  combat.update(0.1, 1.1);
  expect(combat.view().health).toBe(100);
  combat.setInvincible(false);
  combat.hurt(1000, 2, "Fell");
  expect(combat.view().health).toBe(0);
});

test("down on the Wasted screen, the session says so (a save then comes back at a health centre)", () => {
  const { combat } = setup();
  expect(combat.isDown()).toBe(false);
  combat.hurt(1000, 1, "Shot");
  combat.update(0.1, 1.1);
  expect(combat.isDown()).toBe(true);
});

test("smashing into other people's cars brings the police, their drivers ringing them wherever it is", () => {
  const { combat, messages } = setup("drive");
  combat.smash(30, 5000, 5000, true);
  expect(combat.view().wanted).toBe(0);
  combat.smash(30, 5000, 5000, true);
  expect(combat.view().wanted).toBe(1);
  expect(messages).toContain("Police called");
});

test("smashing up property is a crime where it's heard, and hitting nothing of anyone's isn't", () => {
  const wall = (x: number) => [x - 5, 2, x + 5, 2, x + 5, 3, x - 5, 3];
  const { combat } = setup("drive", buildObstacleIndex([wall(0), wall(5000)], 32));
  combat.smash(200, 0, 40, false); // (no wall there: the water's edge, say)
  expect(combat.view().wanted).toBe(0);
  combat.smash(200, 5000, 0.5, false); // (nobody for miles)
  expect(combat.view().wanted).toBe(0);
  combat.smash(200, 0, 0.5, false); // (the bystander hears it)
  expect(combat.view().wanted).toBe(1);
});

test("the damage is forgotten once you've been down, and with time", () => {
  const { combat, comeRound } = setup("drive");
  combat.smash(45, 0, 0, true);
  combat.update(60, 60);
  combat.smash(30, 0, 0, true);
  expect(combat.view().wanted).toBe(0);
  combat.hurt(1000, 61, "A car crash");
  combat.update(0.1, 61.1);
  comeRound();
  combat.smash(30, 0, 0, true);
  expect(combat.view().wanted).toBe(0);
});

test("each weapon has its sound: a blast is one bang, not eight; an empty gun clicks; a reload's heard", () => {
  const { combat, sounds } = setup();
  const heard = (id: string, at: number) => {
    combat.give(id);
    combat.equip(id);
    sounds.length = 0;
    combat.attack(at);
    return [...sounds];
  };
  expect(heard("shotgun", 10)).toEqual(["shotgun"]);
  expect(heard("sawn_off", 20)).toEqual(["shotgun"]);
  expect(heard("pistol", 30)).toEqual(["pistol"]);
  expect(heard("revolver", 40)).toEqual(["pistol"]);
  expect(heard("rifle", 50)).toEqual(["rifle"]);
  expect(heard("air_rifle", 60)).toEqual(["airgun"]);
  expect(heard("smg", 70)).toEqual(["smg"]);
  sounds.length = 0;
  combat.reload(71);
  expect(sounds).toEqual(["reload"]);
  // every round gone
  combat.setInvincible(true); // Keep the shooter alive through the response while exhausting the magazine.
  combat.give("flare_gun");
  combat.equip("flare_gun");
  for (let t = 100; t < 400; t += 5) (combat.update(0.1, t), combat.attack(t));
  expect(sounds.at(-1)).toBe("click");
});

test("a swing is heard whether or not it lands, and a blow when it does", () => {
  const { combat, sounds } = setup();
  combat.attack(10);
  expect(sounds).toEqual(["swing"]);
});

test("RAF bases have mixed patrols; on alert it's police who turn out, in uniform, and there's a search radius",()=>{
  const actors:Actor[]=[];
  const base = {x:0,z:0,kind:"aerodrome",name:"RAF Test"};
  const me = {x:0,y:0,z:0};
  const worn: (string | undefined)[] = [];
  const combat=createCombat({
    scene:new THREE.Scene(),camera:new THREE.PerspectiveCamera(),actors,graph,
    crowd:{capacity:14,dress(i,police,_dealer,_seed,_hairy,service){ worn[i]=police ? service ?? "police" : undefined; }},groundHeight:()=>0,obstacles:()=>undefined,
    controls:{mode:()=>"walk",player:()=>me,heading:()=>0,car:()=>undefined,respawn(){}},
    bases:()=>[base],respawnAt:()=>({...me,name:"Town"}),message(){}
  });
  combat.update(.01,0);
  expect(actors.filter(a=>a.service==="raf")).toHaveLength(2);
  expect(actors.filter(a=>a.service==="army")).toHaveLength(2);
  expect(combat.radar()).toHaveLength(0);
  combat.setWanted(3);
  combat.update(.01,1);
  expect(actors.filter(a=>a.service==="army")).toHaveLength(2);
  const out=actors.flatMap((a,i)=>a.police && !a.post ? [worn[i]] : []);
  expect(out.length).toBe(4);
  expect(new Set(out)).toEqual(new Set(["police"]));
  expect(combat.radar().some(m=>m.shape==="search")).toBe(true);
  combat.setWanted(0);
  me.x=1000;
  combat.update(.01,2);
  expect(actors).toHaveLength(0);
  expect(combat.radar()).toHaveLength(0);
});

/** Looking level along the street at the bystander, 10 m off, at the wheel. */
const atTheWheel = (mode: "walk" | "drive" = "drive") => {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 2.5, 8); // (the chase camera, behind the car)
  camera.lookAt(0, 1, -10);
  camera.updateMatrixWorld();
  const victim: Actor = { from: graph.find(0, 0)!, to: graph.find(0, -100)!, t: 0.1, speed: 0, seed: 3, health: 100 };
  const behind: Actor = { from: graph.find(0, 0)!, to: graph.find(0, -100)!, t: 0, speed: 0, seed: 4, health: 100 };
  const messages: string[] = [], sounds: string[] = [];
  const combat = createCombat({
    scene: new THREE.Scene(), camera, actors: [victim], graph, crowd: { capacity: 20, dress() {} }, groundHeight: () => 0, obstacles: () => undefined,
    controls: { mode: () => mode, player: () => ({ x: 0, y: 0, z: 0 }), heading: () => 0, car: () => undefined, respawn() {} },
    respawnAt: () => ({ x: 0, z: 0, name: "Harlech" }), message: (t) => messages.push(t), sound: (name) => sounds.push(name),
  });
  return { combat, victim, behind, messages, sounds };
};

test("a drive-by: from the wheel you shoot who you're looking at, with the gun in your hand", () => {
  const { combat, victim, sounds } = atTheWheel();
  combat.equip("pistol");
  combat.attack(1);
  expect(sounds).toContain("pistol");
  expect(victim.health).toBeLessThan(100);
  expect(combat.view().wanted).toBeGreaterThan(0);
});

test("a drive-by with no gun in your hand: you draw one, not swing a cricket bat out of the window", () => {
  const { combat, sounds } = atTheWheel();
  combat.attack(1);
  expect(combat.current().slot).toBe("pistol");
  expect(sounds).not.toContain("swing");
});

test("with a gun mounted (a tank's, an aircraft's rockets) that's what you have, and your own stays put", () => {
  const { combat, victim, sounds } = atTheWheel();
  combat.equip("pistol");
  combat.setMount("120 mm gun");
  expect(combat.view().weapon).toBe("120 mm gun");
  combat.attack(1);
  expect([sounds.length, victim.health]).toEqual([0, 100]);
  combat.setMount(undefined);
  expect(combat.view().weapon).toContain("Pistol");
});

test("a blast hurts those near it, the nearer the worse, and it's a crime", () => {
  const { combat, victim } = atTheWheel();
  combat.blast({ x: 0, y: 0, z: -40 }, 9, 200, 1);
  expect(victim.health).toBe(100);
  combat.blast({ x: 1, y: 0, z: -11 }, 9, 200, 1);
  expect(victim.health).toBe(0);
  expect(combat.view().wanted).toBe(2);
});

test("what an earthquake blows up is nobody's crime: people go down, and nobody stops to fight", () => {
  const { combat, victim } = atTheWheel();
  expect(combat.blast({ x: 1, y: 0, z: -11 }, 9, 200, 1, "Blown up in the earthquake")).toBe(1);
  expect(victim.health).toBe(0);
  expect(combat.view().wanted).toBe(0);
});

test("the aircraft sent after you can be shot down; another comes, but not at once", () => {
  const { combat, messages } = atTheWheel();
  let t = 0;
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * 30; i++) {
      combat.setWanted(3);
      combat.update(1 / 30, (t += 1 / 30));
    }
  };
  run(2);
  const [unit] = combat.hostiles();
  expect(unit).toBeDefined();
  combat.blast(unit, 7, 200, t);
  expect(messages.some((m) => /shot down/.test(m))).toBe(true);
  run(5);
  expect(combat.hostiles()).toEqual([]);
  run(40);
  expect(combat.hostiles().length).toBe(1);
});

/** Wanted at `stars` for a while, then looking straight at the first aircraft out after you, `id` in your hand. */
const underFire = (stars: number, id: string) => {
  const game = setup(), { combat, camera } = game;
  combat.setInvincible(true);
  combat.setInfiniteAmmo(true);
  let t = 0;
  const step = () => {
    combat.setWanted(stars);
    combat.update(1 / 30, (t += 1 / 30));
  };
  for (let i = 0; i < 300; i++) step();
  combat.give(id);
  combat.equip(id);
  const shoot = (at = t) => {
    const [unit] = combat.hostiles();
    if (!unit) return false;
    camera.lookAt(unit.x, unit.y + 1, unit.z);
    camera.updateMatrixWorld();
    combat.attack(at);
    return true;
  };
  return { ...game, step, shoot };
};

test("a helicopter can be shot down with bullets: a burst or two from a rifle, a few from a sniper's, and it's a police officer killed", () => {
  const down = (id: string) => {
    const { step, shoot, messages, wrecks } = underFire(3, id);
    let shots = 0;
    for (; !messages.some((m) => /shot down/.test(m)) && shots < 2000; shots++) shoot(), step();
    expect(wrecks.length, id).toBe(1);
    expect(wrecks[0].y, "up where it was").toBeGreaterThan(20);
    return shots;
  };
  const rifle = down("assault_rifle"), sniper = down("sniper");
  expect(rifle).toBeLessThan(400);
  expect(sniper).toBeLessThan(400);
  const { combat, shoot, messages } = underFire(3, "sniper");
  combat.setWanted(0);
  for (let i = 1; i < 10 && !messages.some((m) => /shot down/.test(m)); i++) shoot(i * 100);
  expect(combat.view().wanted).toBe(3);
});

test("a grenade that hurts nobody and shots in the air: one red star, and it stays one", () => {
  const { combat } = setup();
  combat.equip("pistol");
  combat.setInfiniteAmmo(true);
  for (let i = 1; i < 30; i++) combat.attack(i * 2), combat.blast({ x: 40, y: 0, z: 40 }, 11, 340, i * 2 + 1);
  expect(combat.view()).toMatchObject({ wanted: 1, violent: true });
});

test("killing: a passer-by two stars, an officer three, five of them four, one of the armed police or the army five", () => {
  const killed = (n: number, a: Partial<Actor>) => {
    const { combat, actors } = setup();
    for (let i = 0; i < n; i++) actors.push({ from: graph.find(0, 0)!, to: graph.find(0, -100)!, t: 0.6, speed: 0, seed: i, health: 100, ...a });
    combat.blast({ x: 0, y: 0, z: -60 }, 9, 5000, 1);
    return combat.view().wanted;
  };
  expect(killed(1, {})).toBe(2);
  expect(killed(6, {})).toBe(2);
  expect(killed(1, { police: true })).toBe(3);
  expect(killed(4, { police: true })).toBe(3);
  expect(killed(5, { police: true })).toBe(4);
  for (const service of ["swat", "army", "raf"] as const) expect(killed(1, { police: true, service })).toBe(5);
});

test("the whole map's paths aren't searched for more police every frame, with no room for them or none near enough", () => {
  const searches = (z: number, capacity: number) => {
    const paths = buildWalkGraph([{ id: "1:0", kind: "footway", width: 1, points: [0, z, 0, z - 100] }]);
    let looked = 0;
    const counted = Object.create(paths, { count: { get: () => (looked++, paths.count) } }) as typeof paths;
    const combat = createCombat({
      scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), actors: [], graph: counted, crowd: { capacity, dress() {} },
      groundHeight: () => 0, obstacles: () => undefined,
      controls: { mode: () => "walk", player: () => ({ x: 0, y: 0, z: 0 }), heading: () => 0, car: () => undefined, respawn() {} },
      respawnAt: () => ({ x: 0, z: 0, name: "Harlech" }), message() {},
    });
    combat.setWanted(5);
    combat.update(1 / 60, 0); // (the first lot turn out)
    const once = looked;
    looked = 0;
    for (let k = 1; k <= 120; k++) combat.update(1 / 60, k / 60);
    return looked / once;
  };
  expect(searches(0, 3), "no room").toBe(0);
  expect(searches(-900, 20), "too far off").toBe(1);
});

/** You at (0, 0) standing (or at `v` m/s), with an officer 1 m off, `stars` wanted. */
const nicked = (stars: number, o: { v?: number; stopped?: boolean } = {}) => {
  const officer: Actor = { from: 0, to: 1, t: 0, speed: 1.4, seed: 5, health: 100, police: true, mood: "chase", free: { x: 1, z: 0, heading: 0 } };
  const me = { x: 0, y: 0, z: 0 }, asked: number[] = [], messages: string[] = [];
  let down: { cause: string; comeRound: () => void; busted?: boolean } | undefined, taken = 0, at = "";
  const combat = createCombat({
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), actors: [officer], graph, crowd: { capacity: 1, dress() {} },
    groundHeight: () => 0, obstacles: () => undefined,
    controls: { mode: () => "walk", player: () => me, heading: () => 0, car: () => undefined, respawn: (x, z) => (at = `${x},${z}`) },
    respawnAt: () => ({ x: 9, z: 9, name: "the hospital" }), releasedAt: () => ({ x: 5, z: 5, name: "Harlech" }),
    message: (t) => messages.push(t),
    stopped: o.stopped === false ? undefined : (who) => (asked.push(who), true),
    confiscate: () => taken++,
    wasted: (cause, comeRound, busted) => (down = { cause, comeRound, busted }),
  });
  combat.give("pistol");
  combat.setWanted(stars);
  let t = 0;
  const run = (s: number, v = o.v ?? 0) => {
    for (let i = 0; i < s * 30; i++) {
      me.x += v / 30;
      combat.update(1 / 30, (t += 1 / 30));
    }
  };
  return { combat, officer, me, asked, messages, run, down: () => down, taken: () => taken, at: () => at };
};

test("at one star an officer stops you, and nobody hits you or shoots", () => {
  const g = nicked(1);
  g.run(4);
  expect(g.asked).toEqual([0]); // (asked the once, not every frame)
  expect(g.combat.view().health).toBe(100);
  expect(g.down()).toBeUndefined();
});

test("pay the fine and it's over; make off and they mean to arrest you", () => {
  const paid = nicked(1);
  paid.run(1);
  paid.combat.letOff();
  expect(paid.combat.view()).toMatchObject({ wanted: 0, violent: false });
  const off = nicked(1);
  off.run(1);
  off.run(5, 4);
  expect(off.combat.view().wanted).toBe(2);
});

test("at two stars, stand by an officer and you're arrested: weapons and pickups gone, let out in the nearest town", () => {
  const g = nicked(2);
  g.run(4);
  expect(g.asked).toEqual([]); // (no fine to pay)
  expect(g.down()).toMatchObject({ busted: true });
  expect(g.combat.view().health).toBe(100);
  expect(g.combat.snapshot()).toMatchObject({ wanted: 0, health: 100, owned: ["fists"] }); // (saved now, they're gone already)
  expect(g.taken()).toBe(1);
  g.down()!.comeRound();
  expect(g.at()).toBe("5,5");
  expect(g.combat.view().wanted).toBe(0);
});

test("keep moving and they can't take hold of you; God Mode's infinite health is no help against an arrest", () => {
  const g = nicked(2);
  g.run(6, 5);
  expect(g.down()).toBeUndefined();
  const god = nicked(2);
  god.combat.setInvincible(true);
  expect(god.combat.isArrested()).toBe(false);
  god.run(6);
  expect(god.down()?.busted).toBe(true);
  expect(god.combat.isArrested()).toBe(true);
});

test("from three stars they shoot", () => {
  const g = nicked(3);
  g.run(20);
  expect(g.combat.view().health).toBeLessThan(100);
  expect(g.down()?.busted).toBeFalsy();
});

test("the stars are blue for petty crime, and red once there's violence in it", () => {
  const { combat } = setup();
  combat.report(CRIME.carTheft, 0, 0);
  expect(combat.view()).toMatchObject({ wanted: 1, violent: false });
  combat.report(CRIME.assault, 0, 0);
  expect(combat.view()).toMatchObject({ wanted: 1, violent: true });
});

test("the army comes on foot at five stars, armed police at four, only the police before", () => {
  const sorts = (stars: number) => {
    const actors: Actor[] = [];
    const combat = createCombat({
      scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), actors, graph, crowd: { capacity: 20, dress() {} }, groundHeight: () => 0, obstacles: () => undefined,
      controls: { mode: () => "walk", player: () => ({ x: 0, y: 0, z: 0 }), heading: () => 0, car: () => undefined, respawn() {} },
      respawnAt: () => ({ x: 0, z: 0, name: "Harlech" }), message() {},
    });
    combat.setInvincible(true);
    for (let i = 0; i < 40 * 20; i++) {
      combat.setWanted(stars);
      combat.update(1 / 20, i / 20);
    }
    return new Set(actors.map((a) => a.service ?? "police"));
  };
  expect(sorts(3)).toEqual(new Set(["police"]));
  expect(sorts(4)).toEqual(new Set(["police", "swat"]));
  expect(sorts(5)).toEqual(new Set(["police", "swat", "army"]));
});

test("armed police get out of their vans, near you, not out of nowhere; and with no roads for a van they come on foot", () => {
  const points = (at: number) => Array.from({ length: 51 }, (_, k) => [-500 + k * 20, at]).flat();
  const road = buildDriveGraph([{ id: "r", kind: "residential", width: 7, points: points(0) }]);
  // (the same luck every time: now and then the only road's blocked by their own, and they walk)
  let luck = 2 * 7919;
  const dice = vi.spyOn(Math, "random").mockImplementation(() => (luck = (luck * 48271) % 2147483647) / 2147483647);
  const turnOut = (roads: boolean) => {
    const actors: Actor[] = [], when: { t: number; d: number }[] = [];
    const combat = createCombat({
      scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), actors, graph, crowd: { capacity: 20, dress() {} }, groundHeight: () => 0, obstacles: () => undefined,
      controls: { mode: () => "walk", player: () => ({ x: 0, y: 0, z: 0 }), heading: () => 0, car: () => undefined, respawn() {} },
      respawnAt: () => ({ x: 0, z: 0, name: "Harlech" }), message() {},
      roads: () => (roads ? { graph: road, nearest: (x) => road.find(Math.round(x / 20) * 20, 0) } : undefined),
    });
    combat.setInvincible(true);
    for (let i = 0; i < 40 * 20; i++) {
      combat.setWanted(4);
      combat.update(1 / 20, i / 20);
      for (const a of actors.filter((a) => a.service === "swat").slice(when.length)) when.push({ t: i / 20, d: Math.hypot(a.free!.x, a.free!.z) });
    }
    // (and nobody's stood in one)
    for (const { free: at } of actors) if (at) {
      const off = clearOfBodies(at, 0.3, 0, combat.pursuers.solids(at.x, at.z));
      expect(Math.hypot(off.x - at.x, off.z - at.z)).toBeLessThan(0.01);
    }
    return when;
  };
  const byRoad = turnOut(true);
  expect(byRoad.length).toBe(3);
  for (const { t, d } of byRoad) {
    expect(t).toBeGreaterThan(3); // (once a van's got here)
    expect(d).toBeLessThan(90);
  }
  expect(turnOut(false)[0].t).toBeLessThan(1);
  dice.mockRestore();
});

test("a rocket launcher sends a rocket, once a load, and firing it is a crime; a grenade's one only when it goes off", () => {
  const { combat, launched, messages, sounds } = setup();
  combat.give("rocket_launcher");
  combat.equip("rocket_launcher");
  combat.attack(1);
  expect(launched).toEqual(["rocket"]);
  expect(combat.view().wanted).toBeGreaterThan(0);
  combat.attack(5);
  expect(messages).toContain("Reloading");
  expect(launched.length).toBe(1);
  const quiet = setup();
  quiet.combat.give("grenade");
  quiet.combat.equip("grenade");
  sounds.length = 0;
  quiet.combat.attack(1);
  expect(quiet.launched).toEqual(["grenade"]);
  expect(quiet.combat.view().wanted).toBe(0);
  expect(quiet.sounds).toEqual(["swing"]);
});

test("a rifle that isn't a hunting one still sounds like a rifle, and a quiet one like an air rifle", () => {
  for (const [id, sound] of [["assault_rifle", "rifle"], ["sniper", "rifle"], ["police_smg", "smg"], ["heavy_pistol", "pistol"], ["stun_gun", "click"], ["grenade_launcher", "chute"]]) {
    const { combat, sounds } = setup();
    combat.give(id);
    combat.equip(id);
    combat.attack(1);
    expect(sounds, id).toEqual([sound]);
  }
});

/** In a town with a road, at (0, 0), with people about it, near and far. */
const inTown = (stars: number, seconds: number) => {
  const points = Array.from({ length: 51 }, (_, k) => [-500 + k * 20, 0]).flat();
  const road = buildDriveGraph([{ id: "r", kind: "residential", width: 7, points }]);
  const walk = buildWalkGraph([{ id: "w", kind: "footway", width: 1, points: [0, 6, 300, 6] }]);
  const walker = (t: number): Actor => ({ from: walk.find(0, 6)!, to: walk.find(300, 6)!, t, speed: 0, seed: 3, health: 100 });
  const actors = [walker(0.02), walker(0.9)], messages: string[] = [], dressed: { i: number; police: boolean }[] = [], me = { x: 0, y: 0, z: 0 };
  const combat = createCombat({
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), actors, graph: walk, crowd: { capacity: 20, dress: (i, police) => dressed.push({ i, police }) }, groundHeight: () => 0, obstacles: () => undefined,
    controls: { mode: () => "walk", player: () => me, heading: () => 0, car: () => undefined, respawn() {} },
    respawnAt: () => ({ x: 0, z: 0, name: "Harlech" }), message: (t) => messages.push(t),
    roads: () => ({ graph: road, nearest: (x) => road.find(Math.round(x / 20) * 20, 0) }),
  });
  combat.setInvincible(true);
  for (let i = 0; i < seconds * 20; i++) {
    combat.setWanted(stars);
    combat.update(1 / 20, i / 20);
  }
  return { combat, actors, me, dressed, messages };
};

test("a car taken from the traffic had someone driving: they're thrown out beside it, and it's nobody you could see who's gone", () => {
  const { combat, actors, dressed } = inTown(0, 0);
  dressed.length = 0;
  combat.haulDriver({ x: 1.5, z: 0, heading: 0 }, 1.8);
  expect(actors.length).toBe(2);
  expect(actors[0].down).toBeUndefined();
  const out = actors[1].down!;
  expect(Math.hypot(out.x - 1.5, out.z)).toBeLessThan(2);
  expect(actors[1].health).toBe(100); // (shaken, not hurt)
  expect(dressed).toEqual([{ i: 1, police: false }]); // (drawn from now, where they are)
});

test("a police car stopped by you can be taken: those still in it are thrown out, and it's a crime against the police", () => {
  const { combat, actors, me } = inTown(3, 40);
  const u = combat.pursuers.list().find((u) => u.kind === "police")!;
  expect(combat.pursuerBeside()).toBeUndefined();
  Object.assign(me, { x: u.x + Math.cos(u.heading) * 1.9, z: u.z - Math.sin(u.heading) * 1.9 });
  u.crew = 2;
  const before = actors.length;
  combat.setWanted(0);
  expect(combat.pursuerBeside()).toMatchObject({ kind: "police", d: expect.closeTo(1.9, 1) });
  const got = combat.takePursuer()!;
  expect(got).toMatchObject({ kind: "police", x: u.x, z: u.z, heading: u.heading });
  expect(combat.pursuers.list()).not.toContain(u);
  const crew = actors.slice(before);
  expect(crew.length).toBe(2);
  for (const a of crew) {
    expect(a.police).toBe(true);
    expect(Math.hypot(a.down!.x - u.x, a.down!.z - u.z)).toBeLessThan(3);
  }
  expect(Math.hypot(crew[0].down!.x - crew[1].down!.x, crew[0].down!.z - crew[1].down!.z)).toBeGreaterThan(2); // (one a side)
  expect(combat.view().wanted).toBe(2);
});

test("an empty police car is only a car stolen, seen or not", () => {
  const { combat, actors, me } = inTown(3, 40);
  const u = combat.pursuers.list().find((u) => u.kind === "police")!;
  Object.assign(me, { x: u.x, z: u.z + 2.5 });
  u.crew = 0;
  const before = actors.length;
  for (const a of actors) if (a.police) a.down = { x: 0, z: 0, heading: 0, elapsed: 0 };
  combat.setWanted(0);
  expect(combat.takePursuer()?.kind).toBe("police");
  expect(actors.length).toBe(before);
  expect(combat.view().wanted).toBe(1);
});

test("a bullet leaves its hole in a building's wall and in the ground, not in a window, a fence or a person", () => {
  const house = [-5, -6, 5, -6, 5, -5, -5, -5], walls = buildObstacleIndex([house], 32);
  const shoot = (down: number, o: { tops?: boolean; pane?: boolean; victim?: boolean } = {}) => {
    const camera = new THREE.PerspectiveCamera(), made: { y: number; z: number; wall: boolean }[] = [];
    camera.position.set(0, 1.6, 0);
    camera.lookAt(0, 1.6 - down, -1);
    camera.updateMatrixWorld();
    const victim: Actor = { from: graph.find(0, 0)!, to: graph.find(0, -100)!, t: 0.03, speed: 0, seed: 3, health: 100 };
    const combat = createCombat({
      scene: new THREE.Scene(), camera, actors: o.victim ? [victim] : [], graph, crowd: { capacity: 20, dress() {} }, groundHeight: () => 0,
      obstacles: () => walls, tops: () => new Map(o.tops === false ? [] : [[house, { bottom: 0, top: 6 }]]), wallImpact: () => !!o.pane,
      hole: (at, facing) => made.push({ y: at.y, z: at.z, wall: !!facing }),
      controls: { mode: () => "walk", player: () => ({ x: 0, y: 0, z: 0 }), heading: () => 0, car: () => undefined, respawn() {} },
      respawnAt: () => ({ x: 0, z: 0, name: "Harlech" }), message() {},
    });
    combat.give("pistol");
    combat.equip("pistol");
    combat.setAiming(true);
    combat.attack(1);
    return made;
  };
  expect(shoot(0)).toEqual([{ y: expect.closeTo(1.6, 0), z: expect.closeTo(-5, 3), wall: true }]);
  expect(shoot(1)).toEqual([{ y: expect.closeTo(0, 1), z: expect.closeTo(-1.6, 0), wall: false }]);
  expect(shoot(0, { pane: true })).toEqual([]);
  expect(shoot(0, { tops: false })).toEqual([]); // (nothing says it's a building: a fence)
  expect(shoot(0, { victim: true })).toEqual([]);
});

test("a bullet in a vehicle marks it, harms it and is heard, and goes no further", () => {
  const camera = new THREE.PerspectiveCamera(), mesh = new THREE.Mesh(), scene = new THREE.Scene().add(mesh), sounds: string[] = [], holes: unknown[] = [], shots: number[] = [];
  camera.position.set(0, 1, 0);
  camera.lookAt(0, 1, -1);
  camera.updateMatrixWorld();
  const victim: Actor = { from: graph.find(0, 0)!, to: graph.find(0, -100)!, t: 0.1, speed: 0, seed: 3, health: 100 };
  const combat = createCombat({
    scene, camera, actors: [victim], graph, crowd: { capacity: 20, dress() {} }, groundHeight: () => 0, obstacles: () => undefined,
    vehicles: () => [{ x: 0, y: 0, z: -5, heading: 0, length: 4, width: 2, height: 1.6, mesh, shot: (at, _dir, harm) => (expect(at.z).toBeCloseTo(-3, 1), void shots.push(harm)) }],
    hole: (_at, facing, _now, scale, vehicle) => holes.push([facing!.z > 0.9, scale, vehicle!.key === mesh]),
    controls: { mode: () => "walk", player: () => ({ x: 0, y: 0, z: 0 }), heading: () => 0, car: () => undefined, respawn() {} },
    respawnAt: () => ({ x: 0, z: 0, name: "Harlech" }), message() {}, sound: (name) => sounds.push(name),
  });
  combat.give("pistol");
  combat.equip("pistol");
  combat.attack(1);
  expect(shots).toEqual([34]);
  expect(holes).toEqual([[true, 1, true]]);
  expect(sounds).toEqual(["pistol", "bump"]);
  expect(victim.health).toBe(100);
});

test("a shot's seen leaving the end of the barrel, not your middle; and with no gun to be seen, from about where it'd be", () => {
  const start = (muzzle?: () => THREE.Vector3 | undefined) => {
    const { combat, scene, camera } = setup("walk", undefined, muzzle);
    camera.lookAt(0, 1.6, -100);
    camera.updateMatrixWorld();
    combat.give("pistol");
    combat.equip("pistol");
    combat.attack(10);
    combat.update(0.001, 10.001);
    const bullets = scene.getObjectByName("bullets") as THREE.InstancedMesh, m = new THREE.Matrix4();
    expect(bullets.count).toBe(1);
    bullets.getMatrixAt(0, m);
    return new THREE.Vector3().setFromMatrixPosition(m);
  };
  const barrel = new THREE.Vector3(0.21, 1.52, -0.83);
  expect(start(() => barrel).distanceTo(barrel)).toBeLessThan(0.4);
  expect(Math.abs(start(() => barrel).y - 1.52)).toBeLessThan(0.03);
  expect(start(() => new THREE.Vector3(50, 0, 0)).length()).toBeLessThan(3); // (a gun left somewhere else isn't yours)
  expect(start().length()).toBeLessThan(3);
});

/** A session where the water's wherever `wet` says (its surface at 0.5), you where `me` is, and every fire there is kept. */
const fireside = (wet: (x: number, z: number) => boolean = () => false, inFire?: (at: { x: number; y: number; z: number }) => boolean, mode = () => "walk" as "walk" | "drive") => {
  const me = { x: 0, y: 0, z: 0 }, messages: string[] = [], causes: string[] = [], shown: { left: number }[] = [];
  const bystander: Actor = { from: graph.find(0, 0)!, to: graph.find(0, -100)!, t: 0.1, speed: 0, seed: 3, health: 100 };
  const combat = createCombat({
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), actors: [bystander], graph, crowd: { capacity: 20, dress() {} }, groundHeight: () => 0, obstacles: () => undefined,
    controls: { mode, player: () => me, heading: () => 0, car: () => undefined, respawn() {} },
    respawnAt: () => ({ x: 0, z: 0, name: "Harlech" }), message: (t) => messages.push(t), wasted: (cause) => causes.push(cause), inFire,
    water: (x, z) => (wet(x, z) ? 0.5 : undefined),
    blaze: (at, left, was) => Object.assign(was ?? (shown.push({ left }), shown.at(-1)!), { ...at, left, until: left }) as never,
  });
  let now = 1;
  const run = (seconds: number, each: () => void = () => {}) => {
    for (let k = 0; k < Math.round(seconds * 30); k++) each(), combat.update(1 / 30, (now += 1 / 30));
  };
  const at = () => bystander.down ?? bystander.free ?? { x: 0, z: -10 };
  /** The flames kept on them, 14 of them a second. */
  let due = 0;
  const flame = () => {
    if (now < due) return;
    due = now + 0.07;
    combat.scorch({ x: at().x, y: 1.1, z: at().z }, now);
  };
  return { combat, me, bystander, messages, causes, shown, run, flame, at };
};

test("a flamethrower sets someone alight: a touch of it doesn't kill them, and they burn out", () => {
  const { combat, bystander, run, flame, shown } = fireside();
  flame();
  expect(bystander.health).toBeGreaterThan(95);
  expect(bystander.alight).toBeTruthy();
  expect(bystander.mood).toBe("flee");
  run(2);
  expect(bystander.health).toBeLessThan(90);
  expect(shown.length).toBe(1);
  run(BURNS.lasts);
  expect(bystander.alight).toBeUndefined();
  expect(shown[0].left).toBeLessThanOrEqual(0);
  expect(bystander.down).toBeUndefined();
  expect(bystander.health).toBeGreaterThan(30);
  const left = bystander.health;
  run(2);
  expect(bystander.health).toBe(left);
  expect(combat.view().wanted).toBeGreaterThan(0);
});

test("kept in the flames they die of it, in some seconds and not at once; and that's a killing", () => {
  const { combat, bystander, run, flame } = fireside();
  run(2, flame);
  expect(bystander.down).toBeUndefined();
  run(6, flame);
  expect(bystander.down).toBeTruthy();
  expect(combat.view().wanted).toBeGreaterThanOrEqual(2);
});

test("in the water nobody's alight, and going into it puts them out", () => {
  let flooded = true;
  const { bystander, run, flame } = fireside(() => flooded);
  flame();
  expect(bystander.alight).toBeUndefined();
  flooded = false;
  run(0.2);
  flame();
  run(0.5);
  expect(bystander.alight).toBeTruthy();
  flooded = true;
  run(0.1);
  const left = bystander.health;
  expect(bystander.alight).toBeUndefined();
  run(3);
  expect(bystander.health).toBe(left);
});

test("you burn too: it's said, it kills if you're low, and any water puts you out, but not flying over it", () => {
  const { combat, me, messages, causes, run, shown } = fireside((x) => x > 5);
  combat.light(1, 1, "Killed by Dai");
  expect(combat.alight()).toBe(true);
  expect(messages).toEqual(["You're on fire! Get into water"]);
  run(1);
  expect(combat.view().health).toBeGreaterThan(80);
  expect(combat.view().health).toBeLessThan(95);
  Object.assign(me, { x: 8, y: 6 });
  run(0.2);
  expect(combat.alight()).toBe(true);
  me.y = -0.7;
  run(0.1);
  expect(combat.alight()).toBe(false);
  expect(messages.at(-1)).toBe("The water's put you out");
  expect(shown[0].left).toBeLessThanOrEqual(0);
  const health = combat.view().health;
  combat.light(1, 3, "Killed by Dai"); // (in it: hurt a little, not lit)
  expect(combat.alight()).toBe(false);
  run(1);
  expect(combat.view().health).toBeGreaterThanOrEqual(health - 1);
  Object.assign(me, { x: 0, y: 0 });
  combat.setHealth(20);
  combat.light(1, 4, "Killed by Dai");
  run(4);
  expect(causes).toEqual(["Killed by Dai"]);
  expect(combat.alight()).toBe(false);
});

test("nothing hurts you: no fire takes on you either", () => {
  const { combat } = fireside();
  combat.setInvincible(true);
  combat.light(1, 1, "Killed by Dai");
  expect(combat.alight()).toBe(false);
});

test("walk into any fire and you're alight, till a while after you're out of it; not in a car, nor in the water", () => {
  let mode: "walk" | "drive" = "drive", flooded = false;
  const { combat, me, messages, causes, run } = fireside(() => flooded, (at) => at.x > 5, () => mode);
  Object.assign(me, { x: 8 });
  run(2);
  expect([combat.alight(), combat.view().health]).toEqual([false, 100]);
  mode = "walk";
  flooded = true;
  run(1);
  expect(combat.alight()).toBe(false);
  combat.setHealth(100);
  flooded = false;
  run(1);
  expect(combat.alight()).toBe(true);
  expect(messages.filter((m) => m.startsWith("You're on fire"))).toHaveLength(1);
  me.x = 0;
  run(5);
  expect(combat.alight()).toBe(true);
  run(2);
  expect(combat.alight()).toBe(false);
  expect(causes).toEqual([]);
  me.x = 8;
  run(20);
  expect(causes[0]).toBe("Burned to death");
});
