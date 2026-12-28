import { expect, test } from "vitest";
import { buildRoadIndex } from "./roadIndex";
import { createWhereabouts, roadAt, roadTitle } from "./whereabouts";

const road = (points: number[], o: { name?: string; nameCy?: string; ref?: string; kind?: string } = {}) => ({ id: "1:0", kind: "residential", width: 6, points, ...o });
const index = buildRoadIndex([
  road([0, 0, 200, 0], { name: "High Street", nameCy: "Stryd Fawr", ref: "A496" }),
  road([100, -100, 100, 100], { name: "Mill Lane" }),
  road([0, 8, 200, 8], {}), // (a service road along it, with no name)
  road([0, 90, 90, 90], { ref: "A1;A2" }),
  road([0, -60, 90, -60], { name: "Castle Walk", kind: "footway" }),
], 256);

test("a road by its name and number, in the chosen language", () => {
  expect(roadTitle({ name: "High Street", nameCy: "Stryd Fawr", ref: "A496" }, "en")).toBe("High Street · A496");
  expect(roadTitle({ name: "High Street", nameCy: "Stryd Fawr", ref: "A496" }, "cy")).toBe("Stryd Fawr · A496");
  expect(roadTitle({ ref: "A1;A2" }, "en")).toBe("A1 / A2");
  expect(roadTitle({}, "en")).toBeUndefined();
});

test("on it or beside it you're on that road, an unnamed one along it notwithstanding; away from any, none", () => {
  expect(roadAt(index, 40, 0, "en")).toBe("High Street · A496");
  expect(roadAt(index, 40, 9, "en")).toBe("High Street · A496");
  expect(roadAt(index, 40, -58, "en")).toBe("Castle Walk");
  expect(roadAt(index, 40, 45, "en")).toBeUndefined();
});

test("crossing another road doesn't change it; turning off along it does", () => {
  const main = "High Street · A496";
  for (let x = 80; x <= 120; x += 2) expect(roadAt(index, x, 1, "en", main), String(x)).toBe(main);
  expect(roadAt(index, 100, 20, "en", main)).toBe("Mill Lane");
});

test("the place where there's no road, or you're flying; looked for a few times a second, not every frame", () => {
  const w = createWhereabouts();
  let asked = 0;
  const place = () => (asked++, "Harlech");
  expect(w.at(40, 45, 0, index, "en", place)).toBe("Harlech");
  for (let t = 0; t < 0.24; t += 0.016) w.at(40, 45, t, index, "en", place);
  expect(asked).toBe(1);
  expect(w.at(40, 0, 0.3, index, "en", place)).toBe("High Street · A496");
  expect(w.at(40, 0, 0.31, index, "cy", place)).toBe("Stryd Fawr · A496");
  expect(w.at(40, 0, 0.6, undefined, "en", place)).toBe("Harlech");
});
