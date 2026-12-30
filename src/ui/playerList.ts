import { distanceText } from "./waypoint";

/** Everyone on your server, on a held key: who's killed most first. The same table in both games, each drawing it its own way. */
export type Listed = {
  name: string;
  you?: boolean;
  /** How far off, if they're anywhere on your map. */
  metres?: number;
  kills: number;
  deaths: number;
  dead?: boolean;
  /** Nothing hurts them: God Mode. */
  unhurt?: boolean;
};
export type PlayerTable = { title: string; head: string[]; rows: { cells: string[]; note: string; you: boolean }[] };

export function playerList(all: readonly Listed[], t: (text: string) => string = (x) => x): PlayerTable {
  if (!all.length) return { title: t("Multiplayer (no server)"), head: [], rows: [] };
  const rows = [...all].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || a.name.localeCompare(b.name));
  return {
    title: `${all.length} ${t(all.length === 1 ? "player" : "players")}`,
    head: ["Player", "Distance", "Kills", "Deaths"].map(t),
    rows: rows.map((p) => ({
      cells: [p.name, p.you ? t("you") : p.metres === undefined ? "" : distanceText(p.metres), String(p.kills), String(p.deaths)],
      note: p.dead ? t("dead") : p.unhurt ? t("God Mode") : "",
      you: !!p.you,
    })),
  };
}
