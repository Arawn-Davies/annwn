import { REGION_API, type Region } from "../../src/region/api";

/** Ynys Afallon: a made-up island with a bit of everything, small enough to come with the game (region.toml says how it's
 * made). No survey and no map's data in it: x is metres east of its middle, z metres south. */
export const ynysAfallon: Region = {
  api: REGION_API,
  id: "ynys-afallon",
  teleportNames: ["Ynys Afallon", "Afallon Island", "Afallon"],
  names: { en: "Afallon Island", cy: "Ynys Afallon" },
  languages: ["en", "cy"],
  worldPath: "regions/ynys-afallon/",
  seaLevel: 0,
  bridgeDatum: 0,
  start: { x: 230, z: 1950, y: 150, yaw: 0, pitch: -0.12 }, // (off the south beach: the town, and Carn Gwyn behind it)
  walkStart: { x: 155, z: 1174 }, // (the High Street)
  about: "Afallon Island: a small made-up island of mountain, farmland, beaches and one town.",
  spots: [
    { name: "Afallon Airfield", x: -1240, z: 470 },
    { name: "Llyn y Pair", x: 250, z: -330 },
    { name: "Caer Siddi", x: 1435, z: 510 },
    { name: "Porth Sands", x: 200, z: 1560 },
  ],
};
