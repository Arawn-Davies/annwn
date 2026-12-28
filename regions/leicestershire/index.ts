import gardens from "./gardens.json";
import infill from "./west-knighton.json";
import { REGION_API, type Region } from "../../src/region/api";
import { busEncounters, dialogue } from "./content/talk";

/** Leicestershire: made by the starter kit, from national data alone (no content of its own yet). */
export const leicestershire: Region = {
  api: REGION_API,
  // (both fitted to the map's own houses by scripts/fit-gardens.mjs)
  infill,
  gardens,
  railProfile: [
    [-811,9450,73.05],[-788.74,9568,73.42],[-780.36,9614,73.56],
    [-764.16,9722,73.92],[-741.96,9869,74.32],[-717.95,10067,74.94],
  ],
  railCuttings: [{x:-760,z:9722,halfWidth:46,halfLength:21,height:73.92}],
  // Southgates Underpass, Vaughan Way under St Nicholas Circle and Peacock Lane (the heights: the survey's, at the foot of each cutting)
  underpasses: [{ from: [-1645.54, 5655.39, 56.7], to: [-1709.29, 5520.6, 58], half: 8.2, headroom: 4.6, divided: true, ways: [
    { id: 24497438, points: [-1704.93, 5519.01, -1641.22, 5654.01], width: 6.5 },
    { id: 24497442, points: [-1649.86, 5656.72, -1713.64, 5522.19], width: 6.5 },
  ] }],
  // the castle's grounds, trees and mound, that the laser scan's tops were taken for walls of
  notStructures: [{ x0: -1833, z0: 5698, x1: -1585, z1: 5922 }],
  id: "leicestershire",
  teleportNames: ["Leicestershire", "Leics"],
  names: { en: "Leicestershire" },
  languages: ["en"],
  worldPath: "regions/leicestershire/",
  seaLevel: 0,
  bridgeDatum: 0,
  dialogue,
  busEncounters,
  start: { x: -1226, z: 5384, y: 80, yaw: 0, pitch: -0.1 }, // (Leicester's Clock Tower, Haymarket)
  // west past the map's edge (E 430000: x -30000), a kilometre on: Gogledd Cymru, on approach to Llanbedr, beside Harlech
  look: {
    // (its terraces and semis are mapped in blocks, yards and extensions and all)
    // (the door right by the party wall: any nearer the middle and there's no room for the front room's wide window)
    terraceHouse: { width: 5.5, depth: [5, 12.5], blocks: true, door: 0.95 },
    // the city's Victorian brick, terraces round it, then the thirties' and post-war estates; brick villages beyond
    building: {
      mixes: {
        centre: { victorianCity: 5, stoneCity: 4, modernCity: 3, concreteCity: 3 },
        terraces: { redTerrace: 6, darkTerrace: 5, interwarBrick: 1, modern: 1 },
        suburbs: { interwar: 5, interwarBrick: 4, council: 4, postwar: 3, redTerrace: 1, buffEstate: 1, modern: 1 },
        knighton: { interwar: 4, interwarBrick: 6, council: 5, postwar: 1 },
        county: { redTerrace: 4, interwarBrick: 3, interwar: 2, postwar: 4, buffEstate: 3, modern: 5, council: 2, whiteRender: 1 },
      },
      areas: [
        { mix: "centre", x: -1226, z: 5384, r: 750 },
        { mix: "terraces", x: -1226, z: 5700, r: 2400 },
        { mix: "knighton", x: -700, z: 9650, r: 900 },
        { mix: "suburbs", x: -1226, z: 5700, r: 8000 },
      ],
      base: "county",
      stoneBarns: 0,
    },
  },
  // the Clock Tower, where Haymarket and the Gates meet: drawn from the engine's model, not the map's block
  // (and the cathedral, St Martin's, its nave along its own axis, in place of the plain block the map has)
  landmarks: [
    { model: "clockTower", x: -1234, z: 5373, replaces: [233818601] },
    {
      model: "cathedral", x: -1503.36, z: 5548.22, heading: 0.44676, replaces: [176058029],
      site: [[-1500.56, 5530.16, -1493.97, 5526.94, -1491.73, 5531.6, -1483.57, 5527.58, -1479.89, 5534.95, -1480.85, 5535.42, -1478.29, 5540.86, -1479.3, 5541.35, -1473.65, 5552.96, -1477.67, 5554.91, -1478.57, 5553.06, -1489.19, 5558.15, -1490.71, 5555.02, -1507.2, 5563.06, -1505.32, 5567.03, -1507.52, 5568.07, -1509.73, 5569.11, -1511.62, 5565.15, -1520.79, 5569.5, -1523.99, 5562.86, -1526.37, 5557.94, -1526.68, 5557.28, -1529.95, 5550.52, -1533.06, 5544.07, -1519.29, 5537.47, -1510.32, 5533.18, -1504.4, 5530.34, -1505.25, 5528.67, -1502.13, 5527.04]],
    },
  ],
  neighbours: [{ region: "gogledd-cymru", leave: { edge: "west", at: -31000 }, arrive: { out: 6000, height: 450 }, scene: { en: "Flying west, to Harlech", cy: "Hedfan i'r gorllewin, i Harlech" } }],
};
