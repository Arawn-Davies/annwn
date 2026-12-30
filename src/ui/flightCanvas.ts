import { FLIGHT_BOX, FLIGHT_MARK, type FlightHud, KIND } from "./flightHud";

/** The instruments (flightHud.ts) in the web game: bottom centre, while you fly. */
export function createFlightCanvas(): { show(hud: FlightHud | undefined, scale: number): void } {
  const canvas = document.createElement("canvas"), wide = FLIGHT_BOX.x * 2, high = FLIGHT_BOX.y * 2;
  canvas.style.cssText = "position:fixed;left:50%;bottom:12px;transform:translateX(-50%);display:none;pointer-events:none;z-index:5";
  document.body.append(canvas);
  const g = canvas.getContext("2d")!, css = (c: number) => "#" + Math.round(c).toString(16).padStart(6, "0");
  return {
    show(hud, scale) {
      canvas.style.display = hud ? "block" : "none";
      if (!hud) return;
      // (a point's a seven hundred and twentieth of the window's height, as the native games')
      const k = Math.min((window.innerHeight / 720) * scale, window.innerWidth / (wide + 12)), px = k * Math.min(2, devicePixelRatio || 1), w = Math.round(wide * px), h = Math.round(high * px);
      if (canvas.width !== w || canvas.height !== h) (canvas.width = w), (canvas.height = h);
      canvas.style.width = `${wide * k}px`;
      canvas.style.height = `${high * k}px`;
      g.setTransform(px, 0, 0, px, w / 2, h / 2);
      g.clearRect(-wide, -high, wide * 2, high * 2);
      g.textBaseline = "middle";
      const { marks: m, words } = hud;
      for (let i = 0; i < m.length; i += FLIGHT_MARK) {
        const x = m[i + 1], y = m[i + 2], a = m[i + 3], b = m[i + 4], c = m[i + 5];
        g.fillStyle = g.strokeStyle = css(m[i + 6]);
        g.globalAlpha = m[i + 7];
        if (m[i] === KIND.line) {
          g.lineWidth = c;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(a, b);
          g.stroke();
        } else if (m[i] === KIND.box) g.fillRect(x, y, a, b);
        else if (m[i] === KIND.disc) {
          g.beginPath();
          g.arc(x, y, a, 0, Math.PI * 2);
          g.fill();
        } else {
          g.font = `bold ${a}px system-ui`;
          g.textAlign = c === 0 ? "left" : c === 1 ? "right" : "center";
          g.fillText(words[b], x, y);
        }
      }
      g.globalAlpha = 1;
    },
  };
}
