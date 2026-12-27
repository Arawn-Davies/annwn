import { expect, test } from "vitest";
import { withAirfields } from "./airfieldTop";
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
