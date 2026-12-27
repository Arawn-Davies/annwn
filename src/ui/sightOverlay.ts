import * as THREE from "three";
import { SIGHT_COLOURS, STROKE, type Sight, sightStrokes } from "./sights";

/** The web game's crosshairs: the strokes of ui/sights.ts on a canvas over the view (the native games draw the same). */
export function createSightOverlay() {
  const canvas = document.createElement("canvas");
  canvas.id = "sights";
  canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:6;";
  document.body.appendChild(canvas);
  const at = new THREE.Vector3();
  const css = SIGHT_COLOURS.map((c) => `#${c.toString(16).padStart(6, "0")}`);
  let drawn = false;
  return {
    draw(sights: readonly Sight[], camera: THREE.Camera) {
      if (!sights.length && !drawn) return;
      const ratio = window.devicePixelRatio || 1, w = window.innerWidth, h = window.innerHeight;
      if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
        canvas.width = Math.round(w * ratio);
        canvas.height = Math.round(h * ratio);
      }
      const pen = canvas.getContext("2d");
      if (!pen) return;
      pen.setTransform(ratio, 0, 0, ratio, 0, 0);
      pen.clearRect(0, 0, w, h);
      pen.lineCap = "round";
      const s = sightStrokes(sights);
      drawn = s.length > 0;
      for (const edge of [true, false])
        for (let i = 0; i < s.length; i += STROKE) {
          let x = w / 2, y = h / 2;
          if (s[i + 3]) {
            at.set(s[i], s[i + 1], s[i + 2]).project(camera);
            if (at.z > 1) continue; // (behind you)
            x = (at.x * 0.5 + 0.5) * w;
            y = (0.5 - at.y * 0.5) * h;
          }
          pen.strokeStyle = edge ? "rgba(0,0,0,0.55)" : css[s[i + 8]];
          pen.lineWidth = edge ? 4.5 : 2;
          pen.beginPath();
          pen.moveTo(x + s[i + 4], y + s[i + 5]);
          pen.lineTo(x + s[i + 6], y + s[i + 7]);
          pen.stroke();
        }
    },
  };
}
