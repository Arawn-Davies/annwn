import { REGION_API, type Region } from "../../src/region/api";

/** Ynys Afallon: a made-up island with a bit of everything, small enough to come with the game (region.toml says how it's
 * made). No survey and no map's data in it: x is metres east of its middle, z metres south. */
export const ynysAfallon: Region = {
  api: REGION_API,
  id: "afallon",
  teleportNames: ["Ynys Afallon", "Afallon Island", "Afallon"],
  names: { en: "Afallon Island", cy: "Ynys Afallon" },
  languages: ["en", "cy"],
  worldPath: "regions/afallon/",
  seaLevel: 0,
  bridgeDatum: 0,
  start: { x: 230, z: 1950, y: 150, yaw: 0, pitch: -0.12 }, // (off the south beach: the town, and Carn Gwyn behind it)
  walkStart: { x: 157, z: 1202.6 }, // (the High Street, its shops across the road)
  look: {
    doors: [0x1f5f8b, 0xb03a2e, 0xe0a526, 0x2f6b4f, 0x6a3d7c, 0xe8e4d8, 0x20364f],
    building: {
      // a painted seaside High Street, no two fronts the same; brick and render behind it; stone and whitewash inland
      mixes: {
        painted: { colourRender: 9, whiteRender: 3, whitewash: 1, victorianCity: 1, gritstone: 1 },
        town: { colourRender: 3, whiteRender: 3, redTerrace: 2, pebbledash: 2, interwar: 2 },
        country: { whitewash: 5, rubble: 3, gritstone: 2, whiteRender: 2, bungalow: 1 },
      },
      areas: [
        { mix: "painted", x: 230, z: 1190, r: 165, alike: 0 },
        { mix: "painted", x0: -90, x1: 560, z0: 1330, z1: 1440, alike: 0 }, // (the Promenade)
        { mix: "town", x: 230, z: 1180, r: 480, alike: 0.5 },
      ],
      base: "country",
      stoneBarns: 0.8,
    },
  },
  about: "Afallon Island: a small made-up island of mountain, farmland, beaches and one town.",
  spots: [
    { name: "Afallon Airfield", x: -1240, z: 470 },
    { name: "Llyn y Pair", x: 250, z: -330 },
    { name: "Caer Siddi", x: 1435, z: 510 },
    { name: "Porth Sands", x: 200, z: 1560 },
  ],
};
