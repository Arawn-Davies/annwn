import { lang } from "./lang";
import type { MenuModel } from "./menuModel";

/**
 * The controls, a page for each thing you can be doing, the same table for the web game and the native
 * ones (docs/controls.md says it all at more length). Each line: what it does, in English and in Welsh,
 * its keys, and its button on a controller (Xbox names; the Switch's are told on the first page), and
 * the native ports' button where theirs differs from the web's.
 */
export type Control = [en: string, cy: string, keys: string, pad: string, nativePad?: string];
export type ControlsPage = { id: string; en: string; cy: string; rows: Control[] };

export const CONTROLS: ControlsPage[] = [
  { id: "walk", en: "On foot", cy: "Ar droed", rows: [
    ["Move", "Symud", "W A S D", "left stick"],
    ["Look", "Edrych", "mouse or arrows", "right stick"],
    ["Run", "Rhedeg", "hold Shift", "L3"],
    ["Jump", "Neidio", "Space", "A"],
    ["Use: a door, a vehicle, a train", "Defnyddio: drws, cerbyd, trên", "E", "Y"],
    ["Talk, or order at the bar", "Siarad, neu archebu wrth y bar", "C", "B"],
    ["Pick a reply", "Dewis ateb", "1 to 4", "D-pad, then A"],
    ["Choose something to take", "Dewis rhywbeth i'w gymryd", "U", "RB"],
    ["Take it", "Ei gymryd", "G", "X"],
    ["Bring your car to you", "Dod â'ch car atoch", "V", "R3"],
    ["Station or bus stop timetable", "Amserlen yr orsaf neu'r arhosfan", "J", "", "D-pad down"],
    ["On a train or bus: skip a stop (£100)", "Ar drên neu fws: neidio arhosfan (£100)", "G", "X"],
  ] },
  { id: "weapons", en: "Weapons", cy: "Arfau", rows: [
    ["Punch or shoot", "Dyrnu neu saethu", "click", "RT"],
    ["Aim down the sights", "Anelu", "hold right click", "hold LT"],
    ["Weapon wheel", "Olwyn arfau", "hold Q", "hold LB"],
    ["Change the weapon in a slot", "Newid yr arf mewn slot", "scroll on the wheel", "D-pad on the wheel"],
    ["Weapon slot", "Slot arf", "1 to 6", "D-pad left / right"],
    ["Reload", "Ail-lwytho", "R", "X, with a gun out"],
    ["Shoot from a vehicle", "Saethu o gerbyd", "click", "B"],
  ] },
  { id: "drive", en: "Driving and cycling", cy: "Gyrru a beicio", rows: [
    ["Accelerate", "Cyflymu", "W", "RT"],
    ["Brake, then reverse", "Brecio, yna bacio", "S", "LT"],
    ["Steer", "Llywio", "A / D", "left stick"],
    ["Handbrake", "Brêc llaw", "Space", "A"],
    ["Horn", "Corn", "H", ""],
    ["Nitrous", "Nitraidd", "hold Shift", "hold L3"],
    ["Look round", "Edrych o gwmpas", "mouse or arrows", "right stick"],
    ["Get in, or out at any speed", "Mynd i mewn, neu allan ar unrhyw gyflymder", "E", "Y"],
  ] },
  { id: "bmx", en: "BMX stunts", cy: "Campau BMX", rows: [
    ["Bunny hop: longer is higher", "Naid: hirach yw uwch", "hold Space, let go", "hold A, let go"],
    ["Quick hop", "Naid fach", "tap Space", "RB"],
    ["Spin, in the air", "Troelli yn yr awyr", "A / D", "left stick"],
    ["Back flip / front flip", "Fflip yn ôl / ymlaen", "S / W", "left stick, or LT / RT"],
    ["Brake", "Brecio", "S", "LT"],
  ] },
  { id: "tank", en: "In a tank", cy: "Mewn tanc", rows: [
    ["Drive to where the turret points", "Gyrru i gyfeiriad y tyred", "W", "RT"],
    ["Turn the hull", "Troi'r corff", "A / D", "left stick"],
    ["Swing the turret", "Troi'r tyred", "Q / E or mouse", "right stick"],
    ["Raise or lower the gun", "Codi neu ostwng y gwn", "mouse or arrows", "right stick"],
    ["Fire", "Tanio", "click", "B"],
    ["Get out", "Mynd allan", "X", "Y"],
  ] },
  { id: "boat", en: "Boats", cy: "Cychod", rows: [
    ["Ahead / astern", "Ymlaen / yn ôl", "W / S", "RT / LT"],
    ["Steer", "Llywio", "A / D", "left stick"],
    ["The yacht's sail up or down", "Hwyl y cwch i fyny neu i lawr", "Space", "A"],
    ["Get in or out", "Mynd i mewn neu allan", "E", "Y"],
  ] },
  { id: "fly", en: "Flying aircraft", cy: "Hedfan awyrennau", rows: [
    ["Throttle up / down", "Sbardun i fyny / i lawr", "W / S", "RT / LT"],
    ["Nose up / down", "Trwyn i fyny / i lawr", "↓ / ↑", "left stick"],
    ["Turn", "Troi", "← / →", "left stick"],
    ["Roll, and steer on the ground", "Rholio, a llywio ar y ddaear", "A / D", "left stick"],
    ["Rudder", "Llyw", "Z / X", ""],
    ["Look round", "Edrych o gwmpas", "mouse", "right stick"],
    ["Landing gear", "Olwynion glanio", "G", "X"],
    ["Brakes, on the ground", "Breciau, ar y ddaear", "hold S", "hold LT"],
    ["Call the tug, at the airfield", "Galw'r tynnwr, yn y maes awyr", "V", "R3"],
    ["Fire rockets", "Tanio rocedi", "click", "B"],
    ["Jump jet: hover or jet mode", "Jet naid: hofran neu jet", "U", "RB"],
    ["Climb out, or bail out", "Dringo allan, neu neidio allan", "E", "Y"],
    ["Open the parachute", "Agor y parasiwt", "Space", "A"],
    ["Cut the parachute away", "Torri'r parasiwt yn rhydd", "E", "Y"],
  ] },
  { id: "helibike", en: "The helibike", cy: "Yr hofrenfeic", rows: [
    ["Forward / back", "Ymlaen / yn ôl", "W / S", "RT / LT"],
    ["Turn", "Troi", "A / D", "left stick"],
    ["Up / down", "I fyny / i lawr", "Space / C", "A, or left stick"],
    ["Minigun", "Gwn mawr", "click", "B"],
    ["Rockets", "Rocedi", "right click", "RB"],
  ] },
  { id: "jetpack", en: "The jetpack", cy: "Y pecyn jet", rows: [
    ["Put on or take off", "Gwisgo neu dynnu", "B", ""],
    ["Rise", "Codi", "hold Space", "hold A"],
    ["Come down", "Dod i lawr", "let go of Space", "let go of A"],
    ["Move", "Symud", "W A S D", "left stick"],
    ["Faster", "Cyflymach", "hold Shift", "L3"],
  ] },
  { id: "free", en: "Free camera", cy: "Camera rhydd", rows: [
    ["On, or back on foot from there", "Ymlaen, neu'n ôl ar droed o'r fan honno", "F", "View"],
    ["Move", "Symud", "W A S D", "left stick"],
    ["Look", "Edrych", "mouse or arrows", "right stick"],
    ["Up", "I fyny", "Space", "A"],
    ["Down", "I lawr", "Shift", "B"],
    ["Fast", "Cyflym", "hold C", "L3"],
  ] },
  { id: "map", en: "Maps", cy: "Mapiau", rows: [
    ["Large map", "Map mawr", "M", "D-pad up"],
    ["Corner map on or off", "Map y gornel ymlaen neu i ffwrdd", "N", "D-pad down", ""],
    ["Map key: find one kind of thing", "Allwedd y map: canfod un math o beth", "K", "D-pad down on the map"],
    ["Only that kind", "Y math hwnnw'n unig", "Space or Enter", "A"],
    ["Next or last one of it", "Yr un nesaf neu flaenorol", "→ / ←", "D-pad right / left"],
    ["Zoom", "Chwyddo", "scroll or + / -", "D-pad left / right"],
    ["Go there", "Mynd yno", "double click", "X"],
    ["Set a waypoint", "Gosod cyfeirbwynt", "right click", "Y"],
    ["Back to you", "Yn ôl atoch chi", "Space", "A"],
    ["Search for a place or street", "Chwilio am le neu stryd", "/", ""],
  ] },
  { id: "menus", en: "Menus and chat", cy: "Dewislenni a sgwrs", rows: [
    ["This menu, or back", "Y ddewislen hon, neu'n ôl", "Esc", "Menu, or B for back"],
    ["Open the chat", "Agor y sgwrs", "T", "hold LB, then D-pad up"],
    ["Type a command", "Teipio gorchymyn", "/", ""],
    ["Finish a word in the chat", "Gorffen gair yn y sgwrs", "Tab", ""],
    ["Scroll back through the chat", "Sgrolio'n ôl drwy'r sgwrs", "Page Up / Page Down", ""],
    ["Who's on the server (hold)", "Pwy sydd ar y gweinydd (dal)", "Tab", "hold LB and D-pad down"],
    ["Debug info on or off", "Gwybodaeth ddadfygio ymlaen neu i ffwrdd", "F3", ""],
    ["Fullscreen (desktop game)", "Sgrin lawn (gêm bwrdd gwaith)", "F11", ""],
    ["Save a picture", "Cadw llun", "F10", ""],
  ] },
  { id: "cheats", en: "Cheats and commands", cy: "Twyllo a gorchmynion", rows: [
    ["List every command", "Rhestru pob gorchymyn", "/help", ""],
    ["God Mode", "Modd Duw", "/god on or off", ""],
    ["Go to a place", "Mynd i le", "/tp and its name", ""],
    ["Any vehicle", "Unrhyw gerbyd", "/spawn tank", ""],
    ["Any weapon, or all", "Unrhyw arf, neu bob un", "/give all", ""],
    ["Full ammunition", "Bwledi llawn", "/give ammo", ""],
    ["Money in your pocket", "Arian yn eich poced", "/money 5000", ""],
    ["Full health", "Iechyd llawn", "/heal", ""],
    ["Wanted level, 0 to 5", "Lefel yr heddlu, 0 i 5", "/wanted 0", ""],
    ["Time of day", "Amser o'r dydd", "/time 21:30", ""],
    ["Weather", "Tywydd", "/weather rain", ""],
    ["A disaster", "Trychineb", "/disaster gale", ""],
    ["An earthquake, 1 to 10", "Daeargryn, 1 i 10", "/earthquake 7", ""],
    ["Undo a nuclear bomb", "Dadwneud bom niwclear", "/rebuild", ""],
    ["Fill the tank", "Llenwi'r tanc", "/refuel", ""],
    ["Free camera", "Camera rhydd", "/fly", ""],
  ] },
];

/** The words in the keys' and buttons' names, in Welsh (longest first; the letters are the same). */
const WORDS: [RegExp, string][] = [
  [/left stick/g, "ffon chwith"], [/right stick/g, "ffon dde"], [/right click/g, "clic de"], [/double click/g, "clic dwbl"],
  [/on the wheel/g, "ar yr olwyn"], [/on the map/g, "ar y map"], [/with a gun out/g, "â gwn allan"], [/for back/g, "am yn ôl"],
  [/let go of/g, "gollwng"], [/let go/g, "gollwng"], [/\bhold\b/g, "dal"], [/\btap\b/g, "taro"], [/\bclick\b/g, "clic"], [/\bscroll\b/g, "sgrolio"],
  [/\bmouse\b/g, "llygoden"], [/\barrows\b/g, "saethau"], [/\bup\b/g, "i fyny"], [/\bdown\b/g, "i lawr"], [/\bleft\b/g, "chwith"], [/\bright\b/g, "de"],
  [/\bthen\b/g, "yna"], [/\bor\b/g, "neu"], [/\bto\b/g, "i"],
];
/** A key's or button's name in the language chosen (a command's typed as it is, in either). */
export const keyName = (name: string, l = lang()) =>
  l === "cy" && !/^\/[a-z]/.test(name) ? WORDS.reduce((s, [en, cy]) => s.replace(en, cy), name) : name;

/** The Controls page, a button on it for each page above, and those pages. */
export function controlsPages(model: MenuModel, native: boolean) {
  const cy = () => lang() === "cy";
  const hub = model.makePage("controls", "Controls", { grid: true });
  for (const p of CONTROLS) {
    const page = model.makePage("controls:" + p.id, p.en, { grid: true });
    page.name = () => (cy() ? p.cy : p.en);
    model.addRow(page, () => "", () => (cy() ? "Bysellfwrdd a llygoden" : "Keyboard and mouse"), () => (cy() ? "Rheolydd" : "Controller"));
    for (const [en, welsh, keys, pad, own] of p.rows) {
      const button = native ? (own ?? pad) : pad;
      model.addRow(page, () => (cy() ? welsh : en), () => keyName(keys), () => keyName(button) || "–");
    }
    model.uiFor(hub).action(p.en, () => model.show("controls:" + p.id));
    hub.items[hub.items.length - 2].text = page.name; // (Done is last)
  }
  model.uiFor(hub).note(() => cy()
    ? "Enwau rheolydd Xbox. Ar Switch: ZR a ZL yw RT ac LT, R ac L yw RB ac LB, + yw Menu, − yw View."
    : "Buttons have their Xbox names. On a Switch: ZR and ZL are RT and LT, R and L are RB and LB, + is Menu, − is View.");
  return hub;
}
