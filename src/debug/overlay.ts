import { t } from "../ui/lang";
import { type StatusView, createStatus } from "../ui/status";
import { createStatusOverlay } from "../ui/statusOverlay";
const BOX =
  "position:fixed;font:12px/1.4 ui-monospace,Menlo,monospace;color:#fff;" +
  "background:rgba(0,0,0,.55);padding:6px 8px;pointer-events:none;white-space:pre;";

function box(style: string): HTMLDivElement {
  const el = document.createElement("div");
  el.style.cssText = BOX + style;
  document.body.appendChild(el);
  return el;
}

/** Full-page message for failures that stop the game from starting. */
export function showFatal(message: string): void {
  document.getElementById("splash")?.remove(); // the message, not the splash
  const el = box(
    "inset:0;display:flex;align-items:center;justify-content:center;" +
      "font-size:16px;white-space:pre-wrap;text-align:center;background:#1d2a33;",
  );
  el.textContent = message;
}

export function createOverlay(attribution: string[]): {
  setStats(fps: number, ms: number, e: number, n: number, height: number, mode: string, triangles: number, mph: number, people: number, at?: { x: number; y: number; z: number }, gpu?: { calls: number; geometries: number; textures: number; programs: number; photoMB: number }): void;
  showError(message: string): void;
  /** The box of figures shown, or not. */
  showStats(on: boolean): void;
  /** The bar across the top (ui/status.ts), `dt` seconds on. (The crosshair is ui/sightOverlay.ts.) */
  setStatus(view: StatusView, dt: number): void;
  /** A message in the middle of the screen for a few seconds. */
  say(text: string): void;
  /** What you carry and what you are on. */
  setItems(text: string): void;
  /** The conversation in progress, or undefined to hide it. */
  setDialogue(text: string | undefined): void;
  /** Replace the controls shown in the corner (keyboard or controller). */
  setHelp(text: string): void;
} {
  const stats = box("top:8px;left:8px;");
  stats.id = "hud-stats";
  const errors = box("top:8px;right:8px;max-width:50vw;white-space:pre-wrap;color:#ffb4a8;");
  errors.style.display = "none";
  // controls and credits live in the pause menu (Escape), not on screen
  void attribution;

  // (under the bar across the top, where there's no room beside it)
  const narrow = document.createElement("style");
  narrow.textContent = "@media (max-width:1240px) { #hud-stats { top:48px !important; } }";
  document.head.appendChild(narrow);
  const status = createStatus(), drawStatus = createStatusOverlay();
  const notice = box(
    "top:38%;left:50%;transform:translateX(-50%);font-size:18px;padding:10px 16px;display:none;white-space:normal;",
  );
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  const talk = box(
    "bottom:110px;left:50%;transform:translateX(-50%);font-size:15px;padding:12px 16px;max-width:640px;white-space:pre-wrap;",
  );
  talk.style.display = "none";
  const items = box("top:48px;left:50%;transform:translateX(-50%);font-size:13px;text-align:center;");
  items.style.display = "none";

  return {
    showStats: (on) => void (stats.style.display = on ? "" : "none"),
    setStatus: (view, dt) => drawStatus(status.step({ ...view, weapon: t(view.weapon) }, dt)),
    setHelp() {
      // the controls are in the pause menu now
    },
    setDialogue(text) {
      talk.style.display = text ? "block" : "none";
      if (text) talk.textContent = text;
    },
    setItems(text) {
      items.style.display = text ? "block" : "none";
      items.textContent = text;
    },
    say(text) {
      notice.textContent = t(text);
      notice.style.display = "block";
      if (noticeTimer) clearTimeout(noticeTimer);
      noticeTimer = setTimeout(() => (notice.style.display = "none"), 4000);
    },
    setStats(fps, ms, e, n, height, mode, triangles, mph, people, at, gpu) {
      stats.textContent =
        `${fps.toFixed(0)} fps  ${ms.toFixed(1)} ms\n${(triangles / 1e6).toFixed(2)}M triangles` +
        (gpu ? `  ${gpu.calls} draws\n${gpu.programs} shaders  ${gpu.geometries} meshes\n${gpu.textures} textures  photos ~${gpu.photoMB.toFixed(0)} MB\n` : "\n") +
        `E ${e.toFixed(0)}  N ${n.toFixed(0)}\n` +
        (at ? `x ${at.x.toFixed(1)}  y ${at.y.toFixed(1)}  z ${at.z.toFixed(1)}\n` : "") +
        `height ${height.toFixed(0)} m\n` +
        (mode === "drive" ? `driving ${mph.toFixed(0)} mph` : mode === "walk" ? "walking" : "flying") +
        `  ${people} people near`;
    },
    showError(message) {
      errors.style.display = "block";
      errors.textContent += (errors.textContent ? "\n" : "") + message;
    },
  };
}
