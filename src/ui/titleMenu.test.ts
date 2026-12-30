import { expect, test } from "vitest";
import { createMenuModel } from "./menuModel";
import { goStraightIn, takeStraightIn, titleMenu } from "./titleMenu";

function made(saved: boolean, exit?: () => void) {
  const m = createMenuModel();
  m.makePage("options", "Options");
  m.addSection("Video Settings", () => {});
  let saves = 0, closed = 0;
  m.onClose(() => closed++);
  titleMenu(m, { saved: () => saved, load: () => {}, status: () => "", save: () => (saves++, true), exit, others: () => "Multiplayer (no server)" });
  return { m, saves: () => saves, closed: () => closed };
}
const names = (m: ReturnType<typeof createMenuModel>) => m.current()!.items.map((i) => i.text());

test("the title: Continue and Load Game only with a game saved, Exit only where there's one", () => {
  const a = made(true, () => {});
  a.m.openTitle();
  expect(names(a.m)).toEqual(["Continue", "New Game…", "Load Game…", "Options…", "Video Settings…", "Controls…", "Multiplayer (no server)", "About & Credits…", "Exit"]);
  const b = made(false);
  b.m.openTitle();
  expect(names(b.m)).toEqual(["New Game…", "Options…", "Video Settings…", "Controls…", "Multiplayer (no server)", "About & Credits…"]);
});

test("Multiplayer is greyed out: passed over, and nothing happens if it's pressed", () => {
  const { m } = made(false);
  m.openTitle();
  const item = m.current()!.items.find((i) => i.disabled)!;
  expect(item.text()).toContain("Multiplayer");
  for (let k = 0; k < 8; k++) {
    m.move(1);
    expect(m.focused()).not.toBe(item);
  }
  m.press(item);
  expect(m.current()?.id).toBe("title");
});

test("nothing but entering a game leaves the title; its pages go back to it", () => {
  const { m, closed } = made(true);
  m.openTitle();
  m.back();
  m.close();
  m.open();
  expect(m.current()?.id).toBe("title");
  m.show("options");
  expect(m.atTitle()).toBe(true);
  m.back();
  expect(m.current()?.id).toBe("title");
  m.choose(); // Continue
  expect([m.atTitle(), m.isOpen(), closed()]).toEqual([false, false, 1]);
  m.open();
  expect(m.current()?.id).toBe("main");
});

test("Quit to Title saves first", () => {
  const { m, saves } = made(true);
  m.open();
  m.press(m.current()!.items.find((i) => i.text() === "Quit to Title")!);
  expect(saves()).toBe(1);
  expect(m.atTitle()).toBe(true);
});

test("a game just started goes straight in, once", () => {
  const kept = new Map<string, string>();
  const disk = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
  expect(takeStraightIn(disk)).toBe(false);
  goStraightIn(disk);
  expect(takeStraightIn(disk)).toBe(true);
  expect(takeStraightIn(disk)).toBe(false);
});
