import gardens from "./gardens.json";
import infill from "./west-knighton.json";
import railLines from "./lines.json";
import type { RailLines } from "../../src/world/railLines";
import { REGION_API, type Region } from "../../src/region/api";
import { busEncounters, dialogue } from "./content/talk";

/** Leicestershire: made by the starter kit, from national data alone (no content of its own yet). */
export const leicestershire: Region = {
  api: REGION_API,
  railLines: railLines as RailLines,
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
    { model: "clockTower", x: -1234, z: 5373, replaces: [233818601], baked: true },
    {
      model: "cathedral", x: -1503.36, z: 5548.22, heading: 0.44676, replaces: [176058029],
      site: [[-1500.56, 5530.16, -1493.97, 5526.94, -1491.73, 5531.6, -1483.57, 5527.58, -1479.89, 5534.95, -1480.85, 5535.42, -1478.29, 5540.86, -1479.3, 5541.35, -1473.65, 5552.96, -1477.67, 5554.91, -1478.57, 5553.06, -1489.19, 5558.15, -1490.71, 5555.02, -1507.2, 5563.06, -1505.32, 5567.03, -1507.52, 5568.07, -1509.73, 5569.11, -1511.62, 5565.15, -1520.79, 5569.5, -1523.99, 5562.86, -1526.37, 5557.94, -1526.68, 5557.28, -1529.95, 5550.52, -1533.06, 5544.07, -1519.29, 5537.47, -1510.32, 5533.18, -1504.4, 5530.34, -1505.25, 5528.67, -1502.13, 5527.04]],
    },
    // the football ground on Filbert Way and the rugby ground on Welford Road, each in place of its four mapped stands
    {
      model: "bowl", x: -1831.7, z: 7144.5, heading: -0.456, replaces: [219468064, 219468065, 219468066, 219468067],
      site: [
        [-1767.5, 7108.1, -1767.4, 7109, -1767.6, 7110.1, -1818.9, 7214.8, -1819.3, 7215.5, -1820, 7216, -1820.9, 7216.5, -1810.9, 7245.2, -1803.6, 7241.4, -1797, 7235.5, -1792.2, 7228.4, -1787.5, 7219, -1764.8, 7172.8, -1739.7, 7122.3, -1737.4, 7115.8, -1737.2, 7106.8, -1738.8, 7098.7],
        [-1844, 7070.2, -1856.5, 7033.2, -1846.2, 7031.2, -1835.2, 7031.8, -1820, 7037.1, -1824, 7045.5, -1756.7, 7079.2, -1749.2, 7083.8, -1742.7, 7090.6, -1738.8, 7098.7, -1767.5, 7108.1, -1767.7, 7107, -1768.4, 7106, -1769.4, 7105.4, -1841.4, 7070.2, -1842.5, 7069.7],
        [-1934.7, 7192.4, -1897, 7178.9, -1896.6, 7179.7, -1896, 7180.4, -1895.6, 7180.9, -1824.2, 7215.9, -1822.8, 7216.5, -1821.7, 7216.6, -1820.9, 7216.5, -1810.9, 7245.2, -1820, 7247.1, -1828.8, 7246.5, -1837, 7244.2, -1904.8, 7210.7, -1910.1, 7221.2, -1915.8, 7218.5, -1914.2, 7215.9, -1921.8, 7210.8, -1929, 7203.1],
        [-1844, 7070.2, -1844.7, 7070.7, -1845.2, 7071.1, -1846.1, 7072.7, -1896.8, 7176.6, -1897.1, 7177.2, -1897.2, 7178, -1897, 7178.9, -1934.7, 7192.4, -1936.7, 7181.1, -1936, 7169.3, -1932.6, 7159.3, -1938.8, 7157.1, -1924.9, 7129.9, -1930.3, 7127.4, -1927.7, 7122.9, -1924.8, 7125, -1908.2, 7090, -1906, 7091.1, -1886.7, 7051.4, -1880.9, 7054.8, -1875.6, 7046, -1867, 7038, -1856.5, 7033.2],
      ],
    },
    {
      model: "fourStands", x: -1213.7, z: 6720.7, heading: 1.4925, replaces: [90122509, 90122511, 90122519, 90122549],
      site: [
        [-1266.7, 6751.2, -1269.2, 6779, -1158, 6786.3, -1157.8, 6783.9, -1155.6, 6759.8],
        [-1142.3, 6769.7, -1141.5, 6760, -1155.6, 6759.8, -1150.2, 6691.2, -1136.4, 6692.8, -1137.5, 6707.5, -1131.6, 6708, -1132.8, 6723.7, -1126.3, 6724.2, -1128.6, 6754.4, -1125.7, 6754.6, -1126.5, 6765, -1126.9, 6770.9],
        [-1260.6, 6675.3, -1261.3, 6682.6, -1266.7, 6751.2, -1283, 6759.4, -1293.1, 6758.7, -1296.5, 6777.3, -1311.5, 6776.9, -1272.6, 6669.9, -1259.5, 6659.8],
        [-1257.2, 6627, -1259.5, 6659.8, -1260.6, 6675.3, -1153.4, 6682.9, -1151.7, 6658.7, -1150, 6635.1, -1150, 6634.5, -1213, 6630.1],
      ],
    },
    // the market, on its place between the streets
    { model: "market", x: -1232, z: 5532, heading: 0.52 },
  ],
  neighbours: [{ region: "gogledd-cymru", leave: { edge: "west", at: -31000 }, arrive: { out: 6000, height: 450 }, scene: { en: "Flying west, to Harlech", cy: "Hedfan i'r gorllewin, i Harlech" } }],
};
