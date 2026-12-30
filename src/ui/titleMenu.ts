import { t } from "./lang";
import type { MenuModel } from "./menuModel";

/**
 * The title page the game starts on: Continue, New Game, Load Game, Options, Video Settings, Controls, who's on
 * the server (shared/together.ts), About and Exit. The host holds the game and shows the scenery behind while `model.atTitle()`.
 */
export const GAME_NAME = "Annwn";
const STRAIGHT_IN = "ardudwy-straight-in";
type Disk = { getItem(key: string): string | null; setItem(key: string, value: string): void };

/** Starting a game, or going to another region, starts the host again: that next start goes straight in. */
export function goStraightIn(disk: Disk) {
  try { disk.setItem(STRAIGHT_IN, "1"); } catch { /* no storage: the title shows, and Continue is on it */ }
}
/** Whether this start is one of those (asked once: the start after shows the title). */
export function takeStraightIn(disk: Disk): boolean {
  try {
    if (disk.getItem(STRAIGHT_IN) !== "1") return false;
    disk.setItem(STRAIGHT_IN, "");
    return true;
  } catch { return false; }
}

export function titleMenu(model: MenuModel, o: {
  /** Whether there's a game to go on with. */
  saved: () => boolean;
  load: () => void;
  /** Said under the buttons (a game that couldn't be loaded). */
  status: () => string;
  save: () => boolean;
  /** Playing with others: how that stands, in a line. */
  others: () => string;
  /** Leave the game altogether (none on the web). */
  exit?: () => void;
}) {
  const page = model.makePage("title", GAME_NAME, { done: false });
  page.logo = true;
  const ui = model.uiFor(page);
  page.onShow = () => {
    page.items = [];
    if (o.saved()) ui.action("Continue", () => model.enter());
    ui.action("New Game…", () => model.show("new"));
    if (o.saved()) ui.action("Load Game…", o.load);
    ui.action("Options…", () => model.show("options"));
    ui.action("Video Settings…", () => model.show("page:Video Settings"));
    ui.action("Controls…", () => model.show("controls"));
    ui.action("Multiplayer", () => {});
    Object.assign(page.items[page.items.length - 1], { disabled: true, text: () => t(o.others()) });
    ui.action("About & Credits…", () => model.show("about"));
    if (o.exit) ui.action("Exit", o.exit);
    if (o.status()) ui.note(o.status);
  };
  model.linkAction("Quit to Title", () => {
    if (o.save()) model.openTitle(); // (not saved: you stay in the game, with nothing lost)
  });
}
