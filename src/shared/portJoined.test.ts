import { afterEach, expect, test } from "vitest";
import { encodeSolids } from "../../ports/core/js/solidsFile";
import * as port from "./port";

// (Leicestershire, where it stands on the one map)
const JOINED = JSON.stringify([{ region: "leicestershire", x: 131072, z: 8192 }]);
afterEach(() => void port.setJoins("[]"));

test("what a joined region says of its own map reaches the host, moved to where it stands", () => {
  expect(JSON.parse(port.NOT_STRUCTURES)).toEqual([]);
  port.setJoins(JOINED);
  expect(JSON.parse(port.NOT_STRUCTURES)).toEqual([{ x0: 129239, z0: 13890, x1: 129487, z1: 14114 }]);
  const [under] = JSON.parse(port.UNDERPASSES);
  expect(under.from[0]).toBeCloseTo(129426.46, 1);
  expect(under.from[1]).toBeCloseTo(13847.39, 1);
  const [light] = JSON.parse(port.UNDER_LIGHTS);
  expect(light).toHaveLength(12);
  expect(light.slice(0, 2)).toEqual(under.from.slice(0, 2));
});

test("a joined region's false castle isn't in your way: a square of it's left out of the solids, a house by it kept", () => {
  const cell = [129363, 14002, 129364, 14002, 129364, 14003, 129363, 14003], house = [129300, 14000, 129309.5, 14000, 129309.5, 14008, 129300, 14008];
  expect(port.setSolids(encodeSolids([cell, house], 2, 0, [20, 9], [-Infinity, -Infinity]), 64)).toBe(2);
  port.setJoins(JOINED);
  expect(port.setSolids(encodeSolids([cell, house], 2, 0, [20, 9], [-Infinity, -Infinity]), 64)).toBe(1);
});
