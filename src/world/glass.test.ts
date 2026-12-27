import { expect, test } from "vitest";
import { GLASS_GLSL } from "./glass";

test("a broken window still has the room behind it: nothing of it is left undrawn, to look through the house", () => {
  expect(GLASS_GLSL).not.toContain("discard");
  expect(GLASS_GLSL).toContain("paneGone = true");
});
