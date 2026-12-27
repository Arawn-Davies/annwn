import { afterEach, expect, test } from "vitest";
import { BUTTONS } from "../input/gamepad";
import DOCS from "../../docs/controls.md?raw";
import { CONTROLS, controlsPages, keyName } from "./controlsPages";
import { useLang } from "./lang";
import { createMenuModel } from "./menuModel";

afterEach(() => void useLang("en"));

test("a page for each thing you can be doing, reached from Controls, Done last on each", () => {
  const m = createMenuModel();
  controlsPages(m, true);
  m.open();
  m.show("controls");
  const hub = m.current()!;
  expect(hub.items.filter((i) => i.kind === "button" && !i.done).map((i) => i.text())).toEqual(CONTROLS.map((p) => p.en));
  for (const p of CONTROLS) {
    m.show("controls:" + p.id);
    const page = m.current()!;
    expect(page.items.filter((i) => i.kind === "row").length).toBe(p.rows.length + 1); // (and the columns' names)
    expect(page.items[page.items.length - 1].done).toBe(true);
    expect(m.focused()?.done).toBe(true); // (the rows are only read)
    m.back();
  }
  expect(m.current()?.id).toBe("controls");
});

test("every button on the controller is on a page", () => {
  const pads = CONTROLS.flatMap((p) => p.rows.flatMap((r) => [r[3], r[4] ?? ""])).join(" | ");
  for (const b of Object.values(BUTTONS)) {
    const name = b.label.replace(/D-pad (left|right)/, "D-pad");
    expect(pads, b.label).toContain(name);
  }
});

test("every command named is one the guide lists; every line has its Welsh and fits its column", () => {
  for (const p of CONTROLS)
    for (const [en, cy, keys, pad] of p.rows) {
      if (keys.startsWith("/") && keys.length > 1) expect(DOCS, keys).toContain(keys.split(" ")[0]);
      expect(cy, en).toBeTruthy();
      expect(Math.max(en.length, cy.length), en).toBeLessThan(46);
      expect(Math.max(keys.length, pad.length), en).toBeLessThan(27);
    }
});

test("in Welsh the lines and the keys' names are Welsh, a command stays as it's typed", () => {
  useLang("cy");
  expect(keyName("hold Space, let go")).toBe("dal Space, gollwng");
  expect(keyName("left stick")).toBe("ffon chwith");
  expect(keyName("/god on or off")).toBe("/god on or off");
  const m = createMenuModel();
  controlsPages(m, false);
  m.open();
  m.show("controls:walk");
  expect(m.current()!.items[1].text()).toBe("Symud");
  expect(m.current()!.name?.()).toBe("Ar droed");
});
