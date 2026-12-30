import { REGION_API, type Region } from "../../src/region/api";
import type { RailLines } from "../../src/world/railLines";
import { busEncounters, dialogue } from "./content/talk";
import railLines from "./lines.json";

/** Y Gororau: made by the starter kit, from national data alone; and Shrewsbury's lines run. */
export const yGororau: Region = {
  api: REGION_API,
  id: "y-gororau",
  names: { en: "Y Gororau" },
  languages: ["en"],
  worldPath: "regions/y-gororau/",
  seaLevel: 0,
  bridgeDatum: 0,
  dialogue,
  busEncounters,
  railLines: railLines as RailLines,
  start: { x: 66900, z: 26250, y: 120, yaw: 0, pitch: -0.2 },
};
