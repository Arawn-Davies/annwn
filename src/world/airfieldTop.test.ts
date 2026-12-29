import { expect, test } from "vitest";
import { airfieldTarmac, withAirfields } from "./airfieldTop";
import { liftOnto } from "./underfoot";

const field = { runways: [{ points: [0, 0, 0, 1000], width: 30 }], taxiways: [{ points: [0, 500, 200, 500], width: 10 }], aprons: [[200, 400, 300, 400, 300, 600, 200, 600]] };

test("you stand on a runway, a taxiway and an apron, not in them; and on the ground beside them", () => {
  const top = withAirfields(undefined, field, () => 7);
  expect(liftOnto(top, 5, 300, 7)).toBeCloseTo(0.12);
  expect(liftOnto(top, 100, 502, 7)).toBeCloseTo(0.1);
  expect(liftOnto(top, 250, 500, 7)).toBeCloseTo(0.11);
  expect(liftOnto(top, 40, 300, 7)).toBe(0);
  expect(liftOnto(top, 5000, 300, 7)).toBe(0);
});

test("a road over it, higher, is what you're on; and up on a roof there, the apron's nothing to you", () => {
  const top = withAirfields((x) => (x === 250 ? 7.3 : NaN), field, () => 7);
  expect(liftOnto(top, 250, 500, 7)).toBeCloseTo(0.3);
  expect(liftOnto(top, 260, 500, 12)).toBe(0);
});

test("an airfield's tarmac: its runways, taxiways and aprons, right to their edges, and not the grass between", () => {
  const on = airfieldTarmac({ runways: [{ points: [0, 0, 0, -1000], width: 30 }], taxiways: [{ points: [0, -500, 200, -500], width: 10 }], aprons: [[200, -550, 300, -550, 300, -450, 200, -450]] });
  for (const [x, z] of [[0, -10], [14, -900], [-14, -300], [100, -504], [250, -500]]) expect(on(x, z), `${x}, ${z}`).toBeGreaterThan(0);
  for (const [x, z] of [[16, -900], [0, 20], [100, -510], [250, -560], [5000, 5000]]) expect(on(x, z), `${x}, ${z}`).toBe(0);
  expect(airfieldTarmac(undefined)(0, 0)).toBe(0);
});
