import { isRuined } from "./ruins";
import type * as THREE from "three";
import { PUBS, planVisit } from "../items/pubs";
import type { buildHumanFigure } from "../npc/human";
import { customerLook, staffLook } from "../npc/looks";
import type { RoomPeople, RoomPerson, RoomPlace } from "../npc/roomPeople";
import { type Building, isCanopy } from "./buildings";
import { type Spots, buildInterior } from "./interiors";
import { roomFinish, roomLight } from "./roomLight";
import type { Plan } from "./storeys";
import { calledOf, speakerIn, useOf } from "./usage";

/** Someone inside a building you can talk to. */
export type Occupant = RoomPerson & { speaker: "resident" | "worker" | "regular"; seed: number };
/** A visit to a pub: when its glass gets dropped, the crowd, the bar. */
export type PubVisit = { name: string; dropAt?: number; since: number; dropped: boolean; crowd: ReturnType<typeof buildHumanFigure>[]; bar?: Spots["bar"] };

const GLIMPSE_RANGE = 40; // metres: ready before the glass turns clear (GLASS_OPAQUE), whatever corner of the building is nearest

/** The buildings whose rooms are seen from outside: the `max` nearest `at`, but the one you're in (`inside`) and any
 * canopy (a roof on posts has no walls: its five floors of shelves stood in the open by Leicester's Clock Tower). */
export function glimpsed(buildings: Building[], at: { x: number; z: number }, max: number, inside?: number): Building[] {
  const away = (b: Building) => Math.hypot(b.points[0] - at.x, b.points[1] - at.z);
  return buildings
    .filter((b) => away(b) < GLIMPSE_RANGE && b.id !== inside && !isCanopy(b) && !isRuined(b))
    .sort((a, b) => away(a) - away(b))
    .slice(0, max);
}

/** The pubs' names by building (and those buildings marked as pubs). */
export function pubNamesOf(buildings: Building[]): Map<number, string> {
  const names = new Map<number, string>();
  for (const pub of PUBS) {
    const b = buildings.find((x) => x.id === pub.building);
    if (!b) continue;
    b.kind = "pub";
    b.name = pub.name; // (the game's name for it everywhere: inside, on its sign, on the map)
    names.set(b.id, pub.name);
  }
  return names;
}

/**
 * Inside building `b`: its rooms, and who's there (`folk`): where whoever fitted it out put them
 * (`room.userData.people`, by what they're there for), or else a barman and regulars in a pub, one or two at home
 * (some are empty) and whoever's at work, facing the door as you come in. `now` is in seconds. Shared by the web game and the native ports.
 */
export function furnishRoom(b: Building, ground: (x: number, z: number) => number, pubName: string | undefined, now: number, folk: RoomPeople, random = Math.random) {
  const room: THREE.Object3D = buildInterior(b, ground, { lights: false });
  const plan = room.userData.plan as Plan;
  const light = roomLight(b, room, plan, ground);
  roomFinish(room, light);
  const use = useOf(b), speaker = speakerIn(use), door = b.door;
  const toDoor = (p: { x: number; z: number }) => (door ? Math.atan2(-(door[0] - p.x), -(door[1] - p.z)) : 0);
  let places: RoomPlace[];
  const given = ((room.userData.people as Partial<RoomPlace>[] | undefined) ?? []) as (Partial<RoomPlace> & { x: number; z: number })[];
  const spots = room.userData.spots as Spots;
  if (pubName && !given.some((p) => p.role)) {
    // the barman behind the bar, and the regulars at the tables and the bar
    places = [
      ...(spots.bar ? [{ x: spots.bar.x, z: spots.bar.z, yaw: spots.bar.yaw, role: "bar" as const }] : []),
      ...spots.tables.flatMap((t, i) => [
        { x: t.x + 0.7, z: t.z, yaw: Math.PI / 2, role: "customer" as const },
        ...(i % 2 ? [] : [{ x: t.x - 0.7, z: t.z, yaw: -Math.PI / 2, role: "customer" as const }]),
      ]),
    ];
  } else {
    // at home, or at work: some houses are empty; at work, whoever there's a place for
    const n = pubName || given.some((p) => p.role) ? given.length : speaker === "resident" ? b.id % 3 : speaker ? 3 : 0;
    places = given.slice(0, n).map((p) => ({ x: p.x, z: p.z, yaw: p.yaw ?? toDoor(p), role: p.role ?? "floor", seat: p.seat }));
  }
  // staff in what they wear to work there; anyone else as they'd be in the street, no two the same till there's ten
  let staff = 0, others = 0;
  const people: Occupant[] = places.map((place, i) => {
    const visiting = place.role === "customer" || place.role === "seated", works = !visiting && speaker !== "resident";
    const look = works ? staffLook(use, b.id + staff++) : customerLook((b.id % 10) + 3 * others++);
    const one = folk.person(look, place, plan.floor0);
    room.add(one.figure.group);
    return { ...one, speaker: works ? "worker" : speaker === "resident" ? "resident" : "regular", seed: b.id + i * 13 };
  });
  const pub: PubVisit | undefined = pubName ? { name: pubName, ...planVisit(random), since: now, dropped: false, crowd: people.map((o) => o.figure), bar: spots.bar } : undefined;
  /** What you're told as you go in. */
  const arrival = pubName
    ? `${pubName} · C to order · E to leave`
    : `${calledOf(b)}${plan.storeys > 1 ? ` · ${plan.storeys} floors` : ""} · E to leave`;
  return { room, plan, people, pub, arrival, light };
}

/** Pounds for a round for the whole pub. */
export const ROUND_COST = 12;

/**
 * What a choice does talking to someone indoors: beg, insult them (residents throw you out, a worker
 * presses the alarm: a crime at the door), or get a round in at the pub. `later` runs something after a
 * while (the cheering stops).
 */
export function indoorAct(
  action: string,
  who: Occupant,
  d: {
    wallet: { cash: number };
    say: (text: string) => void;
    report: (x: number, z: number) => void;
    door?: [number, number];
    pub?: PubVisit;
    later: (fn: () => void, ms: number) => void;
  },
): void {
  if (action === "beg") d.say(Math.random() < 0.3 ? ((d.wallet.cash += 2), `"Here's two quid. Don't spend it all at once."`) : `"In my house, asking for money? The cheek."`);
  else if (action === "insult") {
    if (who.speaker === "resident") d.say(`"Right, out. OUT. Before I call the police."`);
    else if (who.speaker === "worker") {
      d.report(d.door?.[0] ?? 0, d.door?.[1] ?? 0);
      d.say(`"I'm pressing the alarm. Get out of my shop."`);
    } else d.say(`"Oi! Outside, you. Now."`);
  } else if (action === "round") {
    if (d.wallet.cash >= ROUND_COST) {
      d.wallet.cash -= ROUND_COST;
      d.pub?.crowd.forEach((f) => f.cheer(true));
      d.later(() => d.pub?.crowd.forEach((f) => f.cheer(false)), 3000);
      d.say(`Round bought · £${ROUND_COST} · "Iechyd da!"`);
    } else d.say(`"That's £${ROUND_COST} for a round, butt. You're short."`);
  }
}
