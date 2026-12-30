/**
 * The bar across the top of the screen, for both games to draw alike: your health and sanity, how what you're driving is
 * holding out, how wanted you are, your money, and what's in your hand.
 */
export type StatusView = {
  health: number;
  sanity: number;
  /** What you're driving: 0 as new to 100 wrecked. */
  vehicle?: number;
  wanted: number;
  maxWanted: number;
  violent: boolean;
  cash: number;
  /** Its name, and its ammunition after it if it has any. */
  weapon: string;
};
export type StatusBar = {
  label: string;
  text: string;
  /** How full it is, and how full it's shown to have just been, 0 to 1. */
  share: number;
  trail: number;
  colour: number;
  /** Little left: it flashes. */
  alarm: boolean;
};
export type Status = { bars: StatusBar[]; wanted: number; most: number; violent: boolean; cash: string; held: string; ammo: string };

const GREEN = 0x4cbf6b, AMBER = 0xe8a33a, RED = 0xe2453c, VIOLET = 0x8a7cf0, STEEL = 0x56a8dc;
const LOW = 0.25;
const HOLDS = 0.35, FALLS = 0.6; // seconds a loss stays as it was, and how much of the bar it runs down a second after

const mix = (a: number, b: number, k: number) =>
  [16, 8, 0].reduce((c, s) => c | (Math.round((a >> s & 255) + ((b >> s & 255) - (a >> s & 255)) * k) << s), 0);
/** Green at the full, amber half way, red at a quarter and under. */
const grade = (share: number, full: number) => (share > 0.5 ? mix(AMBER, full, (share - 0.5) * 2) : mix(RED, AMBER, Math.max(0, (share - LOW) * 4)));

export function createStatus() {
  const trails = new Map<string, { at: number; hold: number }>();
  return {
    step(v: StatusView, dt: number): Status {
      const bar = (label: string, of: number, colour: (share: number) => number): StatusBar => {
        const share = Math.min(1, Math.max(0, of / 100)), was = trails.get(label) ?? { at: share, hold: 0 };
        if (share >= was.at) (was.at = share), (was.hold = HOLDS);
        else if ((was.hold -= dt) <= 0) was.at = Math.max(share, was.at - FALLS * dt);
        trails.set(label, was);
        return { label, text: String(Math.ceil(share * 100 - 1e-6)), share, trail: was.at, colour: colour(share), alarm: share < LOW };
      };
      const bars = [bar("Health", v.health, (s) => grade(s, GREEN)), bar("Sanity", v.sanity, () => VIOLET)];
      if (v.vehicle === undefined) trails.delete("Vehicle");
      else bars.push(bar("Vehicle", 100 - v.vehicle, (s) => grade(s, STEEL)));
      const [, held, ammo] = /^(.*?)(?:\s+(\S+\/\S+))?$/.exec(v.weapon) ?? [, v.weapon, ""];
      const pence = Math.round(v.cash * 100);
      return { bars, wanted: v.wanted, most: v.maxWanted, violent: v.violent, cash: `£${pence % 100 ? (pence / 100).toFixed(2) : pence / 100}`, held: held ?? "", ammo: ammo ?? "" };
    },
  };
}
