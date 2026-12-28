import { expect, test } from "vitest";
import { t, useLang } from "../ui/lang";
import { createMenuModel } from "../ui/menuModel";
import { appearanceFrom, characterMenu, defaults, noSliders, sliderKeys, sliders } from "./appearance";

test("a face's sliders are kept in a save, held to their ends, and a save from before them has none set", () => {
  const { noseWidth, age, features, ...old } = { ...defaults, skin: "Fair" as const };
  expect(appearanceFrom(old)).toEqual({ ...defaults, skin: "Fair" });
  const kept = appearanceFrom(JSON.parse(JSON.stringify({ ...defaults, features: "Face 3", noseWidth: 0.4, jaw: -3, age: -0.5, chin: "big", lips: null })));
  expect(kept).toMatchObject({ features: "Face 3", noseWidth: 0.4, jaw: -1, age: 0, chin: 0, lips: 0 });
});

function faceMenu() {
  const menu = createMenuModel(), it = { a: { ...defaults }, dressed: 0, now: 0, menu };
  const preview = characterMenu(menu, () => it.a, (next) => { it.a = next; it.dressed++; }, () => it.now);
  menu.open();
  menu.show("character");
  menu.press(menu.current()!.items.find((i) => i.text() === "Face…")!);
  const slider = (name: string) => menu.current()!.items.find((i) => i.text().startsWith(name + ":"))!;
  return { ...it, it, preview, slider };
}

test("the Face page: a ready-made face, and a slider for each thing, seen close to", () => {
  const { it, menu, preview, slider } = faceMenu();
  expect(menu.current()!.id).toBe("face");
  expect(menu.current()!.items.filter((i) => i.slider)).toHaveLength(sliderKeys.length);
  expect(preview()).toMatchObject({ view: 1, zoom: 2 });
  expect(preview(0.1)!.angle).not.toBe(0); // (turned as on the Character page)
  menu.setSlider(slider("Jaw"), 0.4);
  expect(slider("Jaw").text()).toBe("Jaw: +40%");
  menu.focusAt(0);
  menu.adjust(1); // the next face, as it is
  expect(it.a).toEqual({ ...defaults, features: "Face 1" });
  expect(slider("Jaw").text()).toBe("Jaw: 0%");
});

test("a slider dragged dresses the figure once it stands still, not at each step", () => {
  const { it, menu, preview, slider } = faceMenu();
  for (let k = 1; k <= 20; k++) {
    it.now += 30;
    menu.setSlider(slider("Nose width"), k / 40);
    preview();
  }
  expect(it.dressed).toBe(0);
  it.now += 300;
  preview();
  preview();
  expect(it.dressed).toBe(1);
  expect(it.a.noseWidth).toBe(0.5);
  // left before it settles: kept all the same
  menu.setSlider(slider("Age"), 1);
  menu.back();
  expect(it.a).toMatchObject({ noseWidth: 0.5, age: 1 });
  menu.show("face");
  menu.setSlider(slider("Chin"), -1);
  menu.close();
  preview();
  expect(it.a.chin).toBe(-1);
});

test("Undo on the Character page takes back the face's changes too, and Reset sliders only theirs", () => {
  const { it, menu, preview, slider } = faceMenu();
  const press = (text: string) => menu.press(menu.current()!.items.find((i) => i.text() === text)!);
  menu.focusAt(0);
  menu.adjust(1);
  menu.setSlider(slider("Lips"), 0.6);
  press("Reset sliders");
  expect(it.a).toEqual({ ...defaults, ...noSliders, features: "Face 1" });
  menu.setSlider(slider("Lips"), 0.6);
  menu.back();
  expect(it.a.lips).toBe(0.6);
  press("Undo changes");
  expect(it.a).toEqual(defaults);
  // another visit is undone to where that one began
  press("Face…");
  menu.setSlider(slider("Ears out"), 1);
  menu.close();
  expect(preview()).toBeUndefined();
  menu.open();
  menu.show("character");
  press("Undo changes");
  expect(it.a.earsOut).toBe(1);
});

test("everything on the Face page has its Welsh", () => {
  useLang("cy");
  try {
    for (const s of ["Face", "Face…", "Ready-made face", "Reset sliders", "Original", "Face 7", ...Object.values(sliders)]) expect(t(s), s).not.toBe(s);
  } finally {
    useLang("en");
  }
});
