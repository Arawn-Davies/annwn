import { PLANE_SPAWNS } from "../air/airport";
import type { BoatKind } from "../boats/boat";
import type { CarKind } from "../player/carKinds";

/** What /spawn calls each road vehicle, and each boat (the aircraft: air/airport.ts PLANE_SPAWNS). */
export const CAR_SPAWNS: Record<string, CarKind> = {
  hatchback: "hatchback", suv: "suv", touring: "touring", gt: "gt", police: "police", ambulance: "ambulance", fireengine: "fireengine",
  bus: "bus", coach: "coach", tug: "tug", tank: "tank", swat: "swat", jeep: "jeep", apc: "apc",
};
export const BOAT_SPAWNS: Record<string, BoatKind> = { rowing: "rowing", dinghy: "dinghy", motorboat: "motor", yacht: "yacht", jetski: "jetski" };

/** Everything /spawn makes: "car" is the one in your garage. */
export const SPAWNS: readonly string[] = ["car", ...Object.keys(CAR_SPAWNS), "bike", "bmx", "motorbike", ...Object.keys(PLANE_SPAWNS), "jetpack", ...Object.keys(BOAT_SPAWNS)];

/** Other names for them (their spaces left out). */
const ALSO: Record<string, string> = {
  policecar: "police", swatvan: "swat", bearcat: "swat", armyjeep: "jeep", personnelcarrier: "apc", carrier: "apc", armouredcar: "apc", fire: "fireengine", firetruck: "fireengine", bicycle: "bike", "4x4": "suv", speedboat: "motorboat", boat: "motorboat",
  rowingboat: "rowing", airliner: "jet", airplane: "plane", aeroplane: "plane", fighterjet: "fighter", heli: "helicopter", chopper: "helicopter", hatch: "hatchback", car4x4: "suv",
};

/** The vehicle named by what was typed after /spawn ("tank", "police car", "jet ski"), or undefined. */
export function spawnNamed(args: string[]): string | undefined {
  for (const typed of [args.join(""), args[0] ?? ""]) {
    const name = typed.toLowerCase().replace(/[-_]/g, "");
    if (SPAWNS.includes(name)) return name;
    if (Object.hasOwn(ALSO, name)) return ALSO[name];
  }
  return undefined;
}
