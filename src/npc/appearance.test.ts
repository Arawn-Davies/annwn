import { expect, test } from "vitest";
import { appearanceFrom, defaults } from "./appearance";

test("a face's sliders are kept in a save, held to their ends, and a save from before them has none set", () => {
  const { noseWidth, age, features, ...old } = { ...defaults, skin: "Fair" as const };
  expect(appearanceFrom(old)).toEqual({ ...defaults, skin: "Fair" });
  const kept = appearanceFrom(JSON.parse(JSON.stringify({ ...defaults, features: "Face 3", noseWidth: 0.4, jaw: -3, age: -0.5, chin: "big", lips: null })));
  expect(kept).toMatchObject({ features: "Face 3", noseWidth: 0.4, jaw: -1, age: 0, chin: 0, lips: 0 });
});
