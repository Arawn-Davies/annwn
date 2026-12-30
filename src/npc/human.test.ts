import * as THREE from "three";
import { expect, test, vi } from "vitest";
import { SEATED_DROP, buildHumanFigure, createCrowd, pedestrianLook } from "./human";
import { bodyPoints, most } from "./testPoints";
import { type Pedestrian, buildWalkGraph } from "./pedestrians";
import { newRagdoll, stepRagdoll } from "./ragdoll";
import { dressFigures } from "./avatar";
import type { Grip } from "./hands";
import { buildWeaponMesh } from "../combat/weaponMesh";
import { type Appearance, defaultLook, defaults } from "./appearance";

const size = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());
const box = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);

test("a figure is life-size, about 1.77 m tall, and standing on the ground", () => {
  // (drawn at 0.6 they were 1.06 m: a child beside the cars and the life-size buildings)
  const { group } = buildHumanFigure(0);
  group.updateMatrixWorld(true);
  const b = box(group);
  expect(b.min.y).toBeCloseTo(0, 1);
  expect(b.max.y).toBeGreaterThan(1.7);
  expect(b.max.y).toBeLessThan(1.85);
  const s = size(group);
  expect(s.x).toBeGreaterThan(0.45);
  expect(s.x).toBeLessThan(0.7);
});

test("swimming, a figure lies with its head out of the water and its legs under it", async () => {
  const { SWIM_LIFT } = await import("./human");
  const { SWIM_SINK } = await import("../player/walker");
  const { group, swim } = buildHumanFigure(0);
  swim(0);
  group.position.y = -SWIM_SINK + SWIM_LIFT; // (the surface at 0: the walker's feet SWIM_SINK under it, the figure lifted)
  group.updateMatrixWorld(true);
  expect(box(group.getObjectByName("head")!).max.y).toBeGreaterThan(0.05);
  expect(box(group).min.y).toBeLessThan(-0.1);
});

test("a figure can sit, knees forward, at the wheel", () => {
  const { group, sit } = buildHumanFigure(0);
  sit();
  group.updateMatrixWorld(true);
  const legs = box(group.getObjectByName("leftLeg")!.parent!); // (the whole leg: thigh and shin)
  expect(legs.min.y).toBeGreaterThan(0.4); // the feet are off the ground, level with the hips
  expect(legs.min.z).toBeLessThan(-0.3); // legs out in front
});

test("seated: thighs forward, knees bent 90°, feet down, hands on the lap; walking again stands it up", () => {
  const f = buildHumanFigure(7);
  f.seat();
  const leg = f.group.getObjectByName("leftLeg")!.parent!;
  expect(leg.rotation.x).toBeCloseTo(Math.PI / 2, 1); // thigh forward
  expect(f.group.getObjectByName("leftShin")!.parent!.rotation.x).toBeCloseTo(-Math.PI / 2, 1); // shin hangs down
  const arm = f.group.getObjectByName("rightArm")!.parent!;
  expect(arm.rotation.x).toBeGreaterThan(0.3); // forearms toward the lap, not out to a wheel
  expect(arm.rotation.x).toBeLessThan(0.9);
  f.group.updateMatrixWorld(true);
  // the hips SEATED_DROP over the figure's origin (on the cushion), the feet half a leg under them
  const legs = box(f.group.getObjectByName("leftLeg")!.parent!);
  expect(legs.max.y).toBeCloseTo(SEATED_DROP + 0.05, 1);
  expect(legs.min.y).toBeGreaterThan(SEATED_DROP * 0.4);
  expect(legs.min.y).toBeLessThan(SEATED_DROP * 0.6);
  f.animate(0);
  expect(leg.rotation.x).toBeCloseTo(0, 1);
});

test("it has a head, a body, two arms and two legs", () => {
  const { group } = buildHumanFigure(0);
  const names = new Set<string>();
  group.traverse((o) => names.add(o.name));
  for (const part of ["head", "torso", "leftArm", "rightArm", "leftLeg", "rightLeg"]) expect(names).toContain(part);
});

test("walking swings each leg forward in turn, with the opposite arm", () => {
  const { group, animate } = buildHumanFigure(0);
  const footZ = (name: string) => box(group.getObjectByName(name)!.parent!).min.z; // (the whole leg: thigh and shin)
  animate(Math.PI / 2); // left leg forward
  group.updateMatrixWorld(true);
  expect(footZ("leftLeg")).toBeLessThan(footZ("rightLeg") - 0.15); // forward is -z
  expect(box(group.getObjectByName("rightArm")!).min.z).toBeLessThan(box(group.getObjectByName("leftArm")!).min.z);
  animate(-Math.PI / 2);
  group.updateMatrixWorld(true);
  expect(footZ("rightLeg")).toBeLessThan(footZ("leftLeg") - 0.15);
});

test("people look different from one another", () => {
  const colourOf = (seed: number) => {
    const out: string[] = [];
    buildHumanFigure(seed).group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m?.color) out.push(m.color.getHexString());
    });
    return out.join();
  };
  const looks = new Set([0, 1, 2, 3, 4, 5, 6, 7].map(colourOf));
  expect(looks.size).toBeGreaterThan(5);
});

const g = buildWalkGraph([{ id: "1:0", kind: "footway", width: 1, points: [0, 0, 0, -100] }]);
const walker = (t: number) => ({ from: g.find(0, 0)!, to: g.find(0, -100)!, t, speed: 1.2, seed: 1 });

test("the crowd draws one figure per person near the viewer and none for those far away", () => {
  const crowd = createCrowd(5);
  const people = [walker(0.1), walker(0.2), walker(0.9)];
  const drawn = crowd.update(people, g, () => 0, 0, -10, 50, 1 / 60);
  expect(drawn).toBe(2); // the third is 80 m off
  const head = crowd.group.getObjectByName("crowd:head") as THREE.InstancedMesh;
  // only those drawn go to the graphics card: the rest aren't drawn shrunk to nothing (the web game's
  // 1,400 people were 650,000 triangles a pass, for the 80 or so near you)
  expect(head.count).toBe(2);
  const m = new THREE.Matrix4();
  head.getMatrixAt(1, m);
  expect(new THREE.Vector3().setFromMatrixScale(m).x).toBeGreaterThan(0);
});

test("everyone keeps their own clothes whichever of the drawn places they're in", () => {
  const crowd = createCrowd(3);
  crowd.dress(2, true); // the third in uniform
  const people = [walker(0.9), walker(0.1), walker(0.2)]; // the first 80 m off
  expect(crowd.update(people, g, () => 0, 0, -10, 50, 1 / 60)).toBe(2);
  const torso = crowd.group.getObjectByName("crowd:torso") as THREE.InstancedMesh;
  const c = new THREE.Color();
  torso.getColorAt(1, c); // the second drawn is the third person
  expect(c.getHexString()).toBe(new THREE.Color(0xc9de1e).getHexString());
  torso.getColorAt(0, c);
  expect(c.getHexString()).not.toBe(new THREE.Color(0xc9de1e).getHexString());
});

test("someone knocked down is drawn lying on the ground", () => {
  const crowd = createCrowd(1);
  const p = { ...walker(0.1), down: { x: 0, z: -10, heading: 0, elapsed: 5 } };
  crowd.update([p], g, () => 0, 0, 0, 50, 1 / 60);
  const head = crowd.group.getObjectByName("crowd:head") as THREE.InstancedMesh;
  const m = new THREE.Matrix4();
  head.getMatrixAt(0, m);
  const at = new THREE.Vector3().setFromMatrixPosition(m);
  expect(at.y).toBeLessThan(0.5); // the head's pivot is down at the ground
});

test("people can be dressed as police", () => {
  const crowd = createCrowd(2);
  crowd.dress(1, true);
  crowd.update([walker(0.1), walker(0.1)], g, () => 0, 0, -10, 50, 1 / 60);
  const torso = crowd.group.getObjectByName("crowd:torso") as THREE.InstancedMesh;
  const c = new THREE.Color();
  torso.getColorAt(1, c);
  expect(c.getHexString()).toBe(new THREE.Color(0xc9de1e).getHexString());
});

test("dealers can be told apart by their dark clothes", () => {
  const crowd = createCrowd(3);
  crowd.dress(2, false, true);
  crowd.update([walker(0.1), walker(0.1), walker(0.1)], g, () => 0, 0, -10, 50, 1 / 60);
  const torso = crowd.group.getObjectByName("crowd:torso") as THREE.InstancedMesh;
  const c = new THREE.Color();
  torso.getColorAt(2, c);
  expect(c.getHexString()).toBe(new THREE.Color(0x101010).getHexString());
});

test("swimming: the figure lies forward in the water, its arms in a crawl (one over as the other pulls), legs kicking", () => {
  const f = buildHumanFigure(7);
  const joint = (name: string) => f.group.getObjectByName(name)!.parent!;
  f.swim(0);
  expect(f.group.rotation.x, "lying forward, face down").toBeLessThan(-1);
  const a0 = [joint("leftArm").rotation.x, joint("rightArm").rotation.x];
  f.swim(Math.PI / 2);
  const a1 = [joint("leftArm").rotation.x, joint("rightArm").rotation.x];
  expect(Math.abs(a1[0] - a0[0]), "the arms go round").toBeGreaterThan(1);
  expect(Math.abs(Math.cos(a1[0]) + Math.cos(a1[1])), "a half turn apart").toBeLessThan(1e-6);
  expect(f.group.position.y, "(lifted in the water: a swimmer's head and back at the surface)").toBe(0);
  f.animate(0);
  expect(f.group.rotation.x, "up on its feet again, walking").toBe(0);
});

test("ERYRI's people: shaped limbs, a face and hair, shoes and hands, still life-size and on the ground", () => {
  const plain = buildHumanFigure(0);
  const { group } = buildHumanFigure(0, true);
  group.updateMatrixWorld(true);
  const b = box(group);
  expect(b.min.y).toBeGreaterThan(-0.05);
  expect(b.max.y).toBeGreaterThan(1.7);
  expect(b.max.y).toBeLessThan(1.85);
  const triangles = (o: THREE.Object3D) => {
    let n = 0;
    o.traverse((m) => { const g = (m as THREE.Mesh).geometry; if (g) n += (g.index?.count ?? g.getAttribute("position").count) / 3; });
    return n;
  };
  expect(triangles(group)).toBeGreaterThan(triangles(plain.group) * 3); // (no longer boxes)
  for (const part of ["head", "hair", "torso", "leftArm", "leftLeg"]) expect(group.getObjectByName(part), part).toBeTruthy();
  expect(group.getObjectByName("leftShoe")).toBeTruthy();
  expect(group.getObjectByName("rightHand")).toBeTruthy();
});

test("ERYRI's crowd: features and clothes' details only on those near (within 42 m), coloured to each", () => {
  const crowd = createCrowd(5, true);
  const people = [walker(0.1), walker(0.2), walker(0.9)];
  crowd.update(people, g, () => 0, 0, -10, 200, 1 / 60);
  const features = crowd.group.getObjectByName("crowd:features") as THREE.InstancedMesh;
  const hands = crowd.group.getObjectByName("crowd:leftHand") as THREE.InstancedMesh;
  expect(features.count).toBe(2); // (the third is 80 m off: drawn, but plain)
  expect(hands.count).toBe(2);
  expect(createCrowd(5).group.getObjectByName("crowd:features"), "none on Classic").toBeUndefined();
});

test("close-up features follow the player's joints within a bounded mesh budget", () => {
  const { group, sit } = buildHumanFigure(4242, true, true);
  sit();
  expect(group.getObjectByName("facialFeatures")!.parent).toBe(group.getObjectByName("head")!.parent);
  expect(group.getObjectByName("jacketTrim")!.parent).toBe(group.getObjectByName("torso")!.parent);
  let triangles = 0;
  group.traverse((node) => {
    if (node instanceof THREE.Mesh) triangles += (node.geometry.index?.count ?? node.geometry.attributes.position.count) / 3;
  });
  expect(triangles).toBeLessThan(6000);
});

test("under canopy both hands stay on the risers while the legs swing", () => {
  const player = buildHumanFigure(4242,true,true);
  dressFigures(defaults, player.group);
  const point = (name:string) => player.group.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());
  player.glide(0);
  const foot = point("leftShin");
  player.group.updateMatrixWorld(true);
  for (const side of ["left","right"]) {
    const arm = bodyPoints(player.group).filter(p => new RegExp(`^${side}(Hand|Thumb|Index|Middle|Ring|Little)`).test(p.bone));
    const palm = new THREE.Box3().setFromPoints(arm.map(p => new THREE.Vector3(p.x,p.y,p.z).applyMatrix4(player.group.matrixWorld)));
    // (closed on its riser, below where the lines spread from it: air/airport.ts buildCanopy)
    const riser = new THREE.Line3(new THREE.Vector3(side === "left" ? -0.18 : 0.18, 1.33, 0.05), new THREE.Vector3(side === "left" ? -0.33 : 0.33, 2.07, 0));
    const hand = palm.getCenter(new THREE.Vector3()), on = riser.closestPointToPoint(hand, true, new THREE.Vector3());
    expect(on.distanceTo(hand)).toBeLessThan(0.045);
    expect(on.y).toBeGreaterThan(1.8);
  }
  player.glide(1);
  expect(point("leftShin").distanceTo(foot)).toBeGreaterThan(0.01);
  player.animate(0);
  player.group.updateMatrixWorld(true);
  expect(-most(bodyPoints(player.group).filter(p => p.bone === "leftHand"), p => -p.y)).toBeLessThan(1);
});

const looks: [string, Appearance][] = [
  ...(["Regular", "Slim", "Broad", "Full"] as const).map((build): [string, Appearance] => [build, { ...defaults, build }]),
  ["Female", defaultLook("Female")],
];
test.each(looks)("under canopy the raised arms join the body at the shoulders (%s)", (_, look) => {
  const player = buildHumanFigure(4242, true, true);
  dressFigures(look, player.group);
  const hung = player.group.getObjectByName("leftArm")!.parent!.position.clone();
  player.glide(0.5);
  // one surface from the body out along each arm: no edge of it drawn out across the shoulder
  for (const sheet of ["bodySkin", "bodyCloth", "bodyWoven"]) {
    const mesh = player.group.getObjectByName(sheet) as THREE.SkinnedMesh | undefined;
    if (!mesh) continue;
    const p = bodyPoints(player.group, [sheet]), index = mesh.geometry.index!.array;
    for (let i = 0; i < index.length; i += 3) {
      const a = p[index[i]], b = p[index[i + 1]];
      expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(0.06);
    }
  }
  player.animate(0); // and down again, hanging where they did
  expect(player.group.getObjectByName("leftArm")!.parent!.position.distanceTo(hung)).toBeCloseTo(0);
});

test("everybody in the street is drawn as themselves once they've been made, near or far, and as a plain figure till then: never both, nor neither", () => {
  const profiles = Array.from({length:10},(_,i) => pedestrianLook(i));
  expect(new Set(profiles.map(a => a.skin)).size).toBe(9);
  for (const sex of ["Male","Female"]) expect(new Set(profiles.filter(a=>a.sex===sex).map(a=>a.build)).size).toBe(5);
  const crowd = createCrowd(2,true,() => {}), pieces = crowd.throng!.pieces;
  const peds = [walker(0.1),walker(0.15)], step = (z = -10, range = 50) => crowd.update(peds,g,()=>0,0,z,range,1/60);
  const plain = () => (crowd.group.children[0] as THREE.InstancedMesh).count;
  const whole = () => Math.max(0, ...pieces.map((m) => m.count));
  // (each made a little a frame, one after the other)
  expect(step()).toBe(2);
  expect([plain(), whole()]).toEqual([2, 0]);
  let frames = 1;
  for (; frames<20000 && plain(); frames++) expect(step()).toBe(2);
  expect(frames).toBeGreaterThan(10);
  expect(pieces.reduce((n, m) => n + (m.count && m.name.endsWith("skin") ? m.count : 0), 0)).toBe(2);
  // (from a hundred metres, still themselves, with fewer triangles; and further than anyone's drawn, not at all)
  const near = triangles();
  expect(step(100, 200)).toBe(2);
  expect(plain()).toBe(0);
  expect(triangles()).toBeLessThan(near / 20);
  expect(step(100, 50)).toBe(0);
  expect(whole()).toBe(0);
  function triangles() { return pieces.reduce((n, m) => n + m.count * m.geometry.index!.count / 3, 0); }
}, 60_000);

test("someone keeps their own colours whatever they're drawn with, and a dealer's are dark", () => {
  const crowd = createCrowd(2, true, () => {});
  crowd.dress(1, false, true, 1);
  const peds = [walker(0.1), walker(0.15)], c = new THREE.Color(), coat = crowd.group.getObjectByName("crowd:torso") as THREE.InstancedMesh;
  crowd.update(peds, g, () => 0, 0, -10, 50, 1 / 60);
  coat.getColorAt(0, c);
  const top = c.getHex();
  for (let k = 0; k < 20000 && coat.count; k++) crowd.update(peds, g, () => 0, 0, -10, 50, 1 / 60);
  const cloth = crowd.throng!.pieces.filter((m) => m.count && m.name.endsWith("cloth")).map((m) => [...m.userData.cloth.array.slice(0, 4)]);
  expect(cloth.map((l) => l[2])).toContain(top);
  const dark = cloth.find((l) => l[2] !== top)!;
  expect(new THREE.Color(dark[2]).getHSL({ h: 0, s: 0, l: 0 }).l).toBeLessThan(0.05);
}, 60_000);

test("police are plain to see: a bright jacket and black cap at any distance, POLICE on it close to; nobody else has them", () => {
  for (const detailed of [false, true]) {
    const crowd = createCrowd(3, detailed);
    crowd.dress(0, true);
    crowd.dress(1, false, false, 5);
    crowd.dress(2, true, false, 5, false, "army");
    const peds = [0, 1, 2].map((k) => ({ from: 0, to: 1, t: 0, speed: 0, seed: k, free: { x: k * 2, z: 0, heading: 0 } }));
    const graph = buildWalkGraph([{ id: "1:0", kind: "footway", width: 1, points: [0, 0, 0, -100] }]);
    crowd.update(peds, graph, () => 0, 0, 5, 100, 0.016);
    const coat = crowd.group.getObjectByName("crowd:torso") as THREE.InstancedMesh, c = new THREE.Color();
    const bright = [0, 1, 2].map((k) => (coat.getColorAt(k, c), c.getHSL({ h: 0, s: 0, l: 0 }).s > 0.7 && c.g > 0.5));
    expect(bright).toEqual([true, false, false]);
    for (const name of detailed ? ["crowd:policeJacket", "crowd:policeCap"] : []) expect((crowd.group.getObjectByName(name) as THREE.InstancedMesh).count, name).toBe(1);
  }
});

test("whoever's armed has their gun in their hands: its grip in the right, a long one's fore-end in the left, level when it's raised; none once they're down", () => {
  const crowd = createCrowd(6), part = (id: string) => crowd.group.getObjectByName(`crowd:${id}`) as THREE.InstancedMesh;
  const people = [walker(0.1), { ...walker(0.2), gun: "pistol" as const, aims: true }, { ...walker(0.3), gun: "assault_rifle" as const, aims: true }, { ...walker(0.4), gun: "carbine" as const }, { ...walker(0.5), gun: "pistol" as const }];
  const draw = () => crowd.update(people, g, () => 0, 0, -10, 200, 1 / 60);
  draw();
  expect([part("pistol").count, part("carbine").count, part("assault_rifle").count]).toEqual([2, 1, 1]);
  const at = (id: string, k: number, p: THREE.Vector3) => { const m = new THREE.Matrix4(); part(id).getMatrixAt(k, m); return p.applyMatrix4(m); };
  const hand = (arm: string, k: number) => at(arm, k, new THREE.Vector3(0, -0.668, 0));
  for (const [id, nth, k, aims] of [["pistol", 0, 1, true], ["assault_rifle", 0, 2, true], ["carbine", 0, 3, false], ["pistol", 1, 4, false]] as const) {
    const { grip, other } = buildWeaponMesh(id)!.userData as { grip: Grip; other?: Grip }, what = `${id} ${aims ? "aimed" : "carried"}`;
    expect(at(id, nth, new THREE.Vector3(...grip.at)).distanceTo(hand("rightArm", k)), what).toBeLessThan(0.03);
    if (other) expect(at(id, nth, new THREE.Vector3(...other.at)).distanceTo(hand("leftArm", k)), `${what}: fore-end`).toBeLessThan(0.05);
    const way = at(id, nth, new THREE.Vector3(0, 0, -1)).sub(at(id, nth, new THREE.Vector3())).normalize(), up = at(id, nth, new THREE.Vector3(0, 1, 0)).sub(at(id, nth, new THREE.Vector3()));
    expect(up.y, `${what}: right way up`).toBeGreaterThan(0.3);
    if (aims) expect(Math.abs(way.y), what).toBeLessThan(0.05);
    else expect(way.y, what).toBeLessThan(-0.4);
    // (their arms are one piece, so they're drawn a little shorter or longer to meet it: never so much as to show)
    for (const arm of ["rightArm", "leftArm"]) {
      const long = at(arm, k, new THREE.Vector3(0, -1, 0)).distanceTo(at(arm, k, new THREE.Vector3()));
      expect(long, `${what}: ${arm}`).toBeGreaterThan(0.8);
      expect(long, `${what}: ${arm}`).toBeLessThan(1.15);
    }
  }
  // a rifle's butt up at the shoulder, not out in front of the chest
  const { butt } = buildWeaponMesh("assault_rifle")!.userData as { butt: number };
  expect(at("assault_rifle", 0, new THREE.Vector3(0, 0, butt)).distanceTo(at("rightArm", 2, new THREE.Vector3()))).toBeLessThan(0.3);
  (people[1] as Pedestrian).down = { x: 0, z: -20, heading: 0, elapsed: 5 };
  draw();
  expect(part("pistol").count).toBe(1);
});

test("somebody's stood on the ground where they are: at every step near you, and within a stride of it far off, asked for less", () => {
  const crowd = createCrowd(1, true, () => {}), slope = (_x: number, z: number) => z * 0.2;
  const ped = { from: 0, to: 1, t: 0, speed: 0, seed: 0, free: { x: 0, z: 0, heading: 0.7 } }, place = new THREE.Matrix4();
  for (let k = 0; k < 20000 && !crowd.throng!.pieces.some((m) => m.count); k++) crowd.update([ped], g, slope, 0, 10, 500, 1 / 60);
  for (const [away, most, looks] of [[10, 1e-4, 60], [200, 0.061, 12]]) {
    let asked = 0;
    for (let k = 0; k < 60; k++) {
      ped.free.z += 0.03;
      crowd.update([ped], g, (x, z) => (asked++, slope(x, z)), 0, ped.free.z + away, 500, 1 / 60);
      crowd.throng!.pieces.find((m) => m.count)!.getMatrixAt(0, place);
      expect(place.elements[14]).toBeCloseTo(ped.free.z, 4);
      expect(Math.abs(place.elements[13] - slope(0, ped.free.z))).toBeLessThan(most);
    }
    expect(asked).toBeLessThanOrEqual(looks);
  }
  // turned the way they face, and the size they are
  const want = new THREE.Matrix4().makeRotationY(0.7), size = Math.hypot(place.elements[0], place.elements[2]);
  for (const k of [0, 2, 8, 10]) expect(place.elements[k] / size).toBeCloseTo(want.elements[k], 5);
  // and the ground changing under somebody stood still is seen before long
  for (let k = 0; k < 31; k++) crowd.update([ped], g, () => 7, 0, ped.free.z + 200, 500, 1 / 60);
  crowd.throng!.pieces.find((m) => m.count)!.getMatrixAt(0, place);
  expect(place.elements[13]).toBeCloseTo(7, 4);
}, 60_000);

test("a body that's come to rest is worked out once, and drawn there from then on", () => {
  const road = buildWalkGraph([{ id: "1:0", kind: "footway", width: 1, points: [0, 0, 0, -100] }]);
  const crowd = createCrowd(4), rag = newRagdoll(3, 0.2, -5, { x: 2, y: 1, z: 0 }, 9);
  for (let k = 0; k < 600 && !rag.settled; k++) stepRagdoll(rag, 0.05, () => 0);
  expect(rag.settled).toBe(true);
  const lying: Pedestrian = { from: 0, to: 1, t: 0, speed: 1, seed: 1, down: { x: rag.x, z: rag.z, heading: 0, elapsed: 40, lasts: Infinity, rag } };
  const parts = () => (crowd.group.children.filter((o) => (o as THREE.InstancedMesh).isInstancedMesh) as THREE.InstancedMesh[]).filter((m) => m.count === 1).map((m) => [...m.instanceMatrix.array.slice(0, 16)]);
  const turned = vi.spyOn(THREE.Matrix4.prototype, "makeRotationX");
  const draw = () => {
    turned.mockClear();
    crowd.update([lying], road, () => 0, 0, 0, 500, 0.05);
    return turned.mock.calls.length;
  };
  expect(draw()).toBeGreaterThan(0);
  const first = parts();
  expect(first.length).toBeGreaterThan(5);
  expect(draw()).toBe(0);
  expect(parts()).toEqual(first);
  // thrown again: worked out again
  Object.assign(rag, { settled: false, x: rag.x + 2 });
  expect(draw()).toBeGreaterThan(0);
  expect(parts()).not.toEqual(first);
  turned.mockRestore();
});
