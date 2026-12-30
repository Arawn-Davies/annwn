import { describe, expect, it } from "vitest";
import { peopleAtOnce, CONSOLE_VIDEO, DEFAULT_NATIVE_VIDEO, FAR_REACH, grassAmount, hostVideo, nativeVideoFailed, parseNativeVideo, resolutionTarget } from "./nativeVideo";

describe("the native ports' renderer settings", () => {
  it("start on ERYRI, the scans at full size", () => {
    expect(DEFAULT_NATIVE_VIDEO).toEqual({ engine: "eryri", textures: 1 });
    expect(parseNativeVideo('{"engine":"classic"}').engine).toBe("classic");
    expect(parseNativeVideo(null)).toEqual(DEFAULT_NATIVE_VIDEO);
  });

  it("start on Classic on a console, as the web game does, with ERYRI's scans small if it's chosen", () => {
    expect(CONSOLE_VIDEO.engine).toBe("classic");
    expect(parseNativeVideo(null, CONSOLE_VIDEO)).toEqual(CONSOLE_VIDEO);
    expect(parseNativeVideo('{"engine":"eryri"}', CONSOLE_VIDEO)).toEqual({ ...CONSOLE_VIDEO, engine: "eryri" });
    expect(parseNativeVideo('{"engine":"eryri","textures":1}', CONSOLE_VIDEO).textures).toBe(1);
    // (drawn less far, for its graphics card and memory, until you say)
    expect(CONSOLE_VIDEO.distance).toBeLessThan(1);
    expect(parseNativeVideo('{"distance":1}', CONSOLE_VIDEO).distance).toBe(1);
    expect(parseNativeVideo("{}").distance).toBeUndefined();
    // (and half as many people walked and posed, the most of what the town costs its processor)
    const said = globalThis as { onConsole?: boolean };
    const usual = peopleAtOnce();
    said.onConsole = true;
    expect(peopleAtOnce()).toBe(usual / 2);
    delete said.onConsole;
  });

  it("keep what was chosen", () => {
    expect(parseNativeVideo(JSON.stringify({ engine: "eryri", textures: 4 }))).toEqual({ engine: "eryri", textures: 4 });
    expect(parseNativeVideo(JSON.stringify({ engine: "eryri", textures: 2 }))).toEqual({ engine: "eryri", textures: 2 });
  });

  it("take anything else as the default, a field at a time", () => {
    expect(parseNativeVideo("not json")).toEqual(DEFAULT_NATIVE_VIDEO);
    expect(parseNativeVideo(JSON.stringify({ engine: "vulkan", textures: 3 }))).toEqual(DEFAULT_NATIVE_VIDEO);
    expect(parseNativeVideo(JSON.stringify({ engine: "eryri" }))).toEqual({ engine: "eryri", textures: 1 });
    expect(parseNativeVideo("[]")).toEqual(DEFAULT_NATIVE_VIDEO);
  });

  it("go back to Classic when ERYRI can't start, keeping the texture quality, with the reason to tell", () => {
    const v = { engine: "eryri" as const, textures: 2 as const };
    const back = nativeVideoFailed(v, "a shader didn't compile");
    expect(back.video).toEqual({ engine: "classic", textures: 2 });
    expect(back.note).toBe("a shader didn't compile");
  });
});

it("keeps either adaptive target and rejects other values", () => {
  for (const target of [30, 60]) expect(parseNativeVideo(JSON.stringify({ target })).target).toBe(target);
  expect(parseNativeVideo('{"target":120}')).toEqual(DEFAULT_NATIVE_VIDEO);
});

it("persists the render distance within the web slider range across renderer changes", () => {
  for (const distance of [0.5, 0.75, 1, 1.25, 1.5]) {
    const video = parseNativeVideo(JSON.stringify({ distance }));
    expect(video.distance).toBe(distance);
    expect(nativeVideoFailed(video, "fallback").video.distance).toBe(distance);
  }
  expect(parseNativeVideo('{"distance":0}').distance).toBe(0.5);
  expect(parseNativeVideo('{"distance":100}').distance).toBe(1.5);
  expect(parseNativeVideo('{"distance":"bad"}')).toEqual(DEFAULT_NATIVE_VIDEO);
});

it("draws everything in view only if asked, kept across renderer changes, and tells the host how far", () => {
  expect(hostVideo(parseNativeVideo(null))).toMatchObject({ wide: 1, blocks: 1 });
  expect(parseNativeVideo('{"everything":"yes"}')).toEqual(DEFAULT_NATIVE_VIDEO);
  const on = parseNativeVideo('{"everything":true}');
  expect(nativeVideoFailed(on, "fallback").video.everything).toBe(true);
  expect(hostVideo(on)).toMatchObject({ everything: true, ...FAR_REACH });
});

it("ERYRI's clouds have depth unless they're turned off, kept across renderer changes, and the host's told", () => {
  expect(hostVideo(parseNativeVideo(null)).clouds).toBe(true);
  expect(parseNativeVideo('{"clouds":"no"}')).toEqual(DEFAULT_NATIVE_VIDEO);
  const off = parseNativeVideo('{"clouds":false}');
  expect(nativeVideoFailed(off, "fallback").video.clouds).toBe(false);
  expect(hostVideo(off).clouds).toBe(false);
});

it("ERYRI is held at 30 frames a second: adaptive resolution never blurs it chasing 60", () => {
  expect(resolutionTarget({ engine: "eryri", textures: 1, target: 60 })).toBe(30);
  expect(resolutionTarget({ engine: "eryri", textures: 1, target: 30 })).toBe(30);
  expect(resolutionTarget({ engine: "classic", textures: 1, target: 60 })).toBe(60);
  expect(resolutionTarget({ engine: "eryri", textures: 1 })).toBe(0);
});

it("ERYRI's frames are held at 30 unless it's told 60 or no limit; Classic's never are", () => {
  expect(hostVideo(parseNativeVideo(null)).fps).toBe(30);
  expect(hostVideo(parseNativeVideo('{"fps":60}')).fps).toBe(60);
  expect(hostVideo(parseNativeVideo('{"fps":0}')).fps).toBe(0);
  expect(hostVideo(parseNativeVideo('{"engine":"classic","fps":60}')).fps).toBe(0);
  expect(parseNativeVideo('{"fps":45}')).toEqual(DEFAULT_NATIVE_VIDEO);
  expect(nativeVideoFailed(parseNativeVideo('{"fps":60}'), "fallback").video.fps).toBe(60);
});

it("adaptive resolution aims no higher than ERYRI's limit", () => {
  expect(resolutionTarget(parseNativeVideo('{"target":60}'))).toBe(30);
  expect(resolutionTarget(parseNativeVideo('{"target":60,"fps":60}'))).toBe(60);
  expect(resolutionTarget(parseNativeVideo('{"target":60,"fps":0}'))).toBe(60);
  expect(resolutionTarget(parseNativeVideo('{"target":30,"fps":60}'))).toBe(30);
  expect(resolutionTarget(parseNativeVideo('{"engine":"classic","target":60}'))).toBe(60);
  expect(resolutionTarget(parseNativeVideo('{"fps":60}'))).toBe(0);
});

it("ERYRI's grass is all there unless it's turned down or off, kept as the rest is, and Classic has none", () => {
  expect(grassAmount(parseNativeVideo(null))).toBe(1);
  const light = parseNativeVideo('{"grass":"light"}');
  expect(grassAmount(light)).toBeGreaterThan(0);
  expect(grassAmount(light)).toBeLessThan(1);
  expect(grassAmount(parseNativeVideo('{"grass":"off"}'))).toBe(0);
  expect(parseNativeVideo('{"grass":7}')).toEqual(DEFAULT_NATIVE_VIDEO);
  expect(grassAmount({ ...parseNativeVideo(null), engine: "classic" })).toBe(0);
});
