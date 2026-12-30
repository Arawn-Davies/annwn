import { t } from "./lang";
import type { Status } from "./status";

/** The web game's bar across the top (ui/status.ts says what's on it; the native games draw the same). */
const CSS = `
#hud-combat { position:fixed; top:8px; left:50%; transform:translateX(-50%); display:flex; align-items:center; gap:16px; height:32px; padding:0 14px;
  box-sizing:border-box; border-radius:8px; background:rgba(10,14,18,.66); border:1px solid rgba(255,255,255,.08); pointer-events:none; white-space:nowrap;
  font:600 13px/1 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; color:#fff; }
#hud-combat .bar { display:flex; align-items:center; gap:7px; }
#hud-combat .bar > span { color:#aebac4; font-size:12px; }
#hud-combat .track { position:relative; width:96px; height:15px; border-radius:4px; overflow:hidden; background:rgba(255,255,255,.13); }
#hud-combat .track i { position:absolute; inset:0 auto 0 0; border-radius:4px; }
#hud-combat .track i + i { background-image:linear-gradient(rgba(255,255,255,.28),rgba(255,255,255,0) 55%); }
#hud-combat .track b { position:absolute; inset:0; text-align:center; font:700 11px/15px system-ui,sans-serif; text-shadow:0 1px 2px rgba(0,0,0,.75); }
#hud-combat .alarm .track { animation:hud-alarm .7s ease-in-out infinite; }
@keyframes hud-alarm { 50% { box-shadow:0 0 0 2px rgba(255,90,80,.85); background:rgba(255,70,60,.5); } }
#hud-combat .stars { letter-spacing:2px; font-size:15px; color:rgba(255,255,255,.22); }
#hud-combat .cash { color:#9be2a4; font-variant-numeric:tabular-nums; }
#hud-combat .ammo { color:#aebac4; margin-left:6px; font-variant-numeric:tabular-nums; }`;

export function createStatusOverlay() {
  const style = document.createElement("style"), root = document.createElement("div");
  style.textContent = CSS;
  document.head.appendChild(style);
  root.id = "hud-combat";
  document.body.appendChild(root);
  const make = (tag: string, into: HTMLElement, className = "") => {
    const e = document.createElement(tag);
    e.className = className;
    return into.appendChild(e);
  };
  const bars: { root: HTMLElement; label: HTMLElement; trail: HTMLElement; fill: HTMLElement; text: HTMLElement }[] = [];
  const stars = make("div", root, "stars"), lit = make("span", stars), out = make("span", stars), cash = make("div", root, "cash"), held = make("div", root), name = make("span", held), ammo = make("span", held, "ammo");
  const put = (e: HTMLElement, text: string) => void (e.textContent !== text && (e.textContent = text));
  return (s: Status) => {
    while (bars.length < s.bars.length) {
      const b = make("div", root, "bar"), label = make("span", b), track = make("div", b, "track");
      root.insertBefore(b, stars);
      bars.push({ root: b, label, trail: make("i", track), fill: make("i", track), text: make("b", track) });
    }
    bars.forEach((b, i) => {
      const of = s.bars[i];
      b.root.style.display = of ? "" : "none";
      if (!of) return;
      put(b.label, t(of.label));
      put(b.text, of.text);
      b.root.classList.toggle("alarm", of.alarm);
      b.trail.style.cssText = `width:${(of.trail * 100).toFixed(1)}%;background-color:rgba(255,255,255,.72)`;
      b.fill.style.cssText = `width:${(of.share * 100).toFixed(1)}%;background-color:#${of.colour.toString(16).padStart(6, "0")}`;
    });
    put(lit, "★".repeat(s.wanted));
    put(out, "★".repeat(Math.max(0, s.most - s.wanted)));
    lit.style.color = s.violent ? "#ff5046" : "#5aa2ff";
    put(cash, s.cash);
    put(name, s.held);
    put(ammo, s.ammo);
    ammo.style.display = s.ammo ? "" : "none";
  };
}
