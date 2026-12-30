import { REGION_API, type Region } from "../../src/region/api";
import { busEncounters, dialogue } from "./content/talk";

/** Avalon Island: a made-up island with a bit of everything, small enough to come with the game (region.toml says how it's
 * made). No survey and no map's data in it: x is metres east of its middle, z metres south. */
export const avalon: Region = {
  api: REGION_API,
  id: "avalon",
  teleportNames: ["Avalon Island", "Avalon"],
  names: { en: "Avalon Island" },
  languages: ["en"],
  worldPath: "regions/avalon/",
  seaLevel: 0,
  bridgeDatum: 0,
  dialogue,
  busEncounters,
  start: { x: 600, z: 4500, y: 190, yaw: 0, pitch: -0.1 }, // (off the south beach: the harbour, the town, and the mountains behind)
  walkStart: { x: 562.4, z: 3409.4 }, // (the High Street, its shops across the road)
  look: {
    doors: [0x1f5f8b, 0xb03a2e, 0xe0a526, 0x2f6b4f, 0x6a3d7c, 0xe8e4d8, 0x20364f],
    building: {
      // a painted seaside High Street, no two fronts the same; brick and render behind it; stone and whitewash inland
      mixes: {
        painted: { colourRender: 9, whiteRender: 3, whitewash: 1, victorianCity: 1, gritstone: 1 },
        town: { colourRender: 3, whiteRender: 3, redTerrace: 2, pebbledash: 2, interwar: 2 },
        market: { gritstone: 4, rubble: 3, whitewash: 2, colourRender: 2, redTerrace: 1 },
        country: { whitewash: 5, rubble: 3, gritstone: 2, whiteRender: 2, bungalow: 1 },
      },
      areas: [
        { mix: "painted", x0: 215, x1: 990, z0: 3335, z1: 3462, alike: 0 }, // (Port Avalon's High Street)
        { mix: "painted", x0: 80, x1: 1160, z0: 3525, z1: 3660, alike: 0 }, // (and its Promenade)
        { mix: "town", x: 600, z: 3370, r: 760, alike: 0.5 },
        { mix: "painted", x: -5700, z: -330, r: 190, alike: 0 },
        { mix: "town", x: -5680, z: -330, r: 480, alike: 0.4 },
        { mix: "market", x: 1560, z: -560, r: 480, alike: 0.3 },
        { mix: "market", x: 4720, z: 930, r: 400, alike: 0.2 },
        { mix: "painted", x: 3300, z: -2830, r: 330, alike: 0 },
      ],
      base: "country",
      stoneBarns: 0.8,
    },
  },
  about: "Avalon Island: a made-up island of mountains, lakes, farmland and beaches, with five towns and ten villages.",
  spots: [
    { name: "Avalon Airfield", x: -3150, z: 2200 },
    { name: "Cauldron Lake", x: 330, z: -20 },
    { name: "Carrow Castle", x: 5385, z: 1320 },
    { name: "Port Sands", x: 1000, z: 3650 },
    { name: "White Cairn", x: -1700, z: -1150 },
    { name: "Avalon Lighthouse", x: 4430, z: -2960 },
  ],
};
