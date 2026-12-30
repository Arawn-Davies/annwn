import { DIAL_LABEL, DIAL_RADIUS, DIAL_STROKE, MPH_WORD, REVERSE_WORD, type Dial } from "./speedo";

/** The speedometer (speedo.ts) in the web game: bottom right, while you drive. */
export function createSpeedoCanvas(): { show(dial: Dial | undefined): void } {
  const size = DIAL_RADIUS * 2, canvas = document.createElement("canvas");
  canvas.style.cssText = `position:fixed;right:16px;bottom:16px;width:${size}px;height:${size}px;display:none;pointer-events:none;z-index:5`;
  document.body.append(canvas);
  const g = canvas.getContext("2d")!;
  const css = (c: number) => "#" + Math.round(c).toString(16).padStart(6, "0");
  return {
    show(dial) {
      canvas.style.display = dial ? "block" : "none";
      if (!dial) return;
      const px = Math.min(2, devicePixelRatio || 1), wide = Math.round(size * px);
      if (canvas.width !== wide) canvas.width = canvas.height = wide;
      g.setTransform(px, 0, 0, px, wide / 2, wide / 2);
      g.clearRect(-size, -size, size * 2, size * 2);
      g.fillStyle = "rgba(8,11,14,.62)";
      g.beginPath();
      g.arc(0, 0, DIAL_RADIUS, 0, Math.PI * 2);
      g.fill();
      const { strokes: s, labels: l } = dial;
      for (let i = 0; i < s.length; i += DIAL_STROKE) {
        g.strokeStyle = css(s[i + 5]);
        g.globalAlpha = s[i + 6];
        g.lineWidth = s[i + 4];
        g.beginPath();
        g.moveTo(s[i], s[i + 1]);
        g.lineTo(s[i + 2], s[i + 3]);
        g.stroke();
      }
      g.globalAlpha = 1;
      g.textAlign = "center";
      g.textBaseline = "middle";
      for (let i = 0; i < l.length; i += DIAL_LABEL) {
        g.font = `bold ${l[i + 3]}px system-ui`;
        g.fillStyle = css(l[i + 4]);
        g.fillText(l[i] === MPH_WORD ? "mph" : l[i] === REVERSE_WORD ? "R" : String(l[i]), l[i + 1], l[i + 2]);
      }
    },
  };
}
