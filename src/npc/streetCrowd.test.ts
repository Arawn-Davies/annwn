import { expect, test } from "vitest";
import { createWalkNetwork, pedestrianPose } from "./pedestrians";
import { streetCrowd } from "./streetCrowd";

test("a busy street draws distant idle walkers, skips reserved people and respects streaming", () => {
  const network = createWalkNetwork();
  const far = { id: "a", kind: "residential", width: 4, points: [900, 0, 910, 0] };
  const busy = { id: "b", kind: "pedestrian", width: 3, points: Array.from({ length: 16 }, (_, i) => [50 + i * 3, 0]).flat() };
  network.setRoads([far, busy]);
  const g = network.graph;
  const people = Array.from({ length: 10 }, (_, i) => ({
    from: g.find(900, 0)!,
    to: g.find(910, 0)!,
    t: 0,
    seed: i,
    health: 100,
    speed: 1,
  }));
  const step = streetCrowd(network, people, (i) => i === 0);
  step(0, 0, 1);
  expect(pedestrianPose(people[0], g).x).toBeGreaterThan(800);
  expect(people.some((p) => pedestrianPose(p, g).x < 100)).toBe(true);
  network.setRoads([far]);
  expect(network.townNodes(0, 0)).toEqual([]);
});

test("too many about with another player's people too: those of yours far enough off go, one at a time", () => {
  const network = createWalkNetwork();
  network.setRoads([{ id: "b", kind: "pedestrian", width: 3, points: Array.from({ length: 60 }, (_, i) => [i * 3 - 90, 0]).flat() }]);
  const g = network.graph;
  const theirs = Array.from({ length: 40 }, (_, i) => ({ from: 0, to: 1, t: 0, seed: i, health: 100, speed: 1, free: { x: i, z: 5, heading: 0 }, theirs: { by: "Gwen/b" } }));
  const yours = [-80, -85, 10].map((x, i) => ({ from: g.find(x + (x % 3 ? 3 - (((x % 3) + 3) % 3) : 0), 0) ?? 1, to: 2, t: 0, seed: 50 + i, health: 100, speed: 1 }));
  const sent: number[] = [], step = streetCrowd(network, [...theirs, ...yours], () => false, (i) => (sent.push(i), true));
  step(0, 0, 1);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toBeGreaterThanOrEqual(40);
  step(0, 0, 1);
  expect(sent).toHaveLength(2);
  // (none of theirs, and left alone when there are few of them)
  const none: number[] = [];
  streetCrowd(network, [...theirs.slice(0, 3), ...yours], () => false, (i) => (none.push(i), true))(0, 0, 1);
  expect(none).toEqual([]);
});
