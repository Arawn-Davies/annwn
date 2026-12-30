/**
 * The native ports' renderer (docs/eryri.md): Classic, or ERYRI's scanned surfaces, chosen in the menu's Options and
 * kept as the other settings are. The host reads it (port.ts nativeVideo) and swaps its looks while the game runs:
 * nothing to reload, as the web game must.
 */
export type NativeEngine = "classic" | "eryri";
export type NativeGrass = "off" | "light" | "full";
export type NativeVideo = {
  engine: NativeEngine;
  /** ERYRI's scans loaded at 1/textures their size: full, half or quarter (a quarter or a sixteenth the memory). */
  textures: 1 | 2 | 4;
  distance?: number;
  /** Draw everything in view: see FAR_REACH. */
  everything?: boolean;
  target?: 0 | 30 | 60;
  /** False: ERYRI's sky painted flat, not clouds with depth (ports/core/src/clouds.h). */
  clouds?: boolean;
  /** ERYRI's grass, blade by blade round you: all of it unless it's said, less of it, or none (world/meadow.ts). */
  grass?: NativeGrass;
  /** ERYRI's frames held to so many a second: 30 unless it's said (nought: no limit). Classic's never are. */
  fps?: 0 | 30 | 60;
};

export const DEFAULT_NATIVE_VIDEO: NativeVideo = { engine: "eryri", textures: 1 };
/** A console's (the Switch's), whose processor and memory are a small part of a desktop's: Classic, as the web game
 * starts on, drawn to seven tenths the distance, and ERYRI's scans a quarter the size if it's chosen. */
export const CONSOLE_VIDEO: NativeVideo = { engine: "classic", textures: 4, distance: 0.7 };
/** Whether this build's a console's: the host says, before the rules are read (script.cpp). */
const onConsole = () => !!(globalThis as { onConsole?: boolean }).onConsole;
/** What this build starts on. */
export const startingVideo = (): NativeVideo => (onConsole() ? CONSOLE_VIDEO : DEFAULT_NATIVE_VIDEO);
/** How many people are walked and drawn at once, the nearest to you (the web game draws everyone within range). */
export const peopleAtOnce = () => (onConsole() ? 40 : 80);
export const NATIVE_VIDEO_KEY = "ardudwy-native-video";

/** The settings as kept; anything not understood is the default, a field at a time. */
export function parseNativeVideo(saved: string | null, usual = startingVideo()): NativeVideo {
  let o: unknown;
  try {
    o = saved === null ? undefined : JSON.parse(saved);
  } catch {
    o = undefined;
  }
  const v = o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : {};
  return {
    engine: v.engine === "classic" || v.engine === "eryri" ? v.engine : usual.engine,
    ...(typeof v.distance === "number" && Number.isFinite(v.distance) ? { distance: Math.max(0.5, Math.min(1.5, v.distance)) } : usual.distance !== undefined ? { distance: usual.distance } : {}),
    ...(v.everything === true ? { everything: true } : {}),
    ...(v.clouds === false ? { clouds: false } : {}),
    ...(v.grass === "off" || v.grass === "light" ? { grass: v.grass } : {}),
    ...(v.fps === 0 || v.fps === 30 || v.fps === 60 ? { fps: v.fps } : {}),
    ...(v.target === 30 || v.target === 60 ? { target: v.target } : {}),
    textures: v.textures === 1 || v.textures === 2 || v.textures === 4 ? v.textures : usual.textures,
  };
}

/**
 * "Draw everything in view": how many times as far as usual trees and roads (1.5 and 1.2 km) and the buildings'
 * plain blocks (3.5 km) are drawn, and nothing cut back for the frame rate or in the air. Things close by (kerbs,
 * windows, bushes) stay as "Render distance" has them: too small to see from further off.
 */
export const FAR_REACH = { wide: 2.5, blocks: 4 };
/** How much of the grass there is: Classic has none. */
export const grassAmount = (v: NativeVideo): number => (v.engine === "eryri" ? { off: 0, light: 0.4, full: 1 }[v.grass ?? "full"] : 0);
/** How many frames a second it's held to; nought: none. */
export const frameLimit = (v: NativeVideo): 0 | 30 | 60 => (v.engine === "eryri" ? v.fps ?? 30 : 0);
/** The settings as the host reads them (Script::nativeVideo). */
export const hostVideo = (v: NativeVideo) => ({ ...v, fps: frameLimit(v), clouds: v.clouds !== false, wide: v.everything ? FAR_REACH.wide : 1, blocks: v.everything ? FAR_REACH.blocks : 1 });

/** What adaptive resolution aims for (nought: it's off). No more than the frame limit. */
export const resolutionTarget = (v: NativeVideo): 0 | 30 | 60 => (v.target && frameLimit(v) === 30 ? 30 : v.target ?? 0);

/** ERYRI couldn't start (a scan that won't load, a shader the GL won't compile): back on Classic, and why, to say. */
export function nativeVideoFailed(v: NativeVideo, reason: string): { video: NativeVideo; note: string } {
  return { video: { ...v, engine: "classic" }, note: reason };
}
