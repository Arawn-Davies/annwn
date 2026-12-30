import * as THREE from "three";
import type { PlayerTable } from "./playerList";

/**
 * Playing with others in the web game (shared/together.ts): the word to and from their server, which is the one the page
 * came from (server/annwn.ts), if it is one; and their names, over their heads.
 */
export function createPost(heard: (status: number, text: string) => void, found: () => void) {
  let on = false;
  // (a friend's link has their key in it: not left in the address, and it's theirs that counts if someone else's link was
  // used here before)
  const key = /^#([\w-]{43})$/.exec(location.hash)?.[1];
  if (key) history.replaceState(null, "", location.pathname + location.search);
  void (key ? fetch("./enter", { method: "POST", headers: { "x-annwn-key": key } }) : Promise.resolve()).then(() => fetch("./together")).then((r) => {
    on = r.ok && !!r.headers.get("content-type")?.includes("json");
    if (on) found();
  }).catch(() => {});
  return {
    on: () => on,
    send(body: string) {
      fetch("./together", { method: "POST", body, headers: { "content-type": "application/json" } })
        .then(async (r) => heard(r.status, await r.text()))
        .catch(() => heard(0, ""));
    },
  };
}

export function createNames() {
  const root = document.createElement("div");
  root.style.cssText = "position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:5;font:600 14px system-ui,sans-serif;color:#ffb3f0;text-shadow:0 0 3px #000,0 1px 2px #000;";
  document.body.appendChild(root);
  const at = new THREE.Vector3();
  return {
    draw(names: { name: string; x: number; y: number; z: number }[], camera: THREE.Camera) {
      while (root.children.length > names.length) root.lastChild!.remove();
      names.forEach(({ name, x, y, z }, i) => {
        const e = (root.children[i] ?? root.appendChild(document.createElement("div"))) as HTMLElement;
        at.set(x, y, z).project(camera);
        if (e.textContent !== name) e.textContent = name;
        e.style.cssText = at.z > 1 ? "display:none" : `position:absolute;white-space:nowrap;transform:translate(-50%,-100%);left:${(at.x * 50 + 50).toFixed(2)}%;top:${(50 - at.y * 50).toFixed(2)}%`;
      });
    },
  };
}

/** Everyone on the server, while the key's held (ui/playerList.ts); undefined: put away. */
export function createPlayerList() {
  const root = document.createElement("div");
  root.id = "players";
  root.style.cssText = "position:fixed;top:84px;left:50%;transform:translateX(-50%);display:none;min-width:460px;padding:14px 18px;border-radius:10px;background:rgba(10,14,18,.8);border:1px solid rgba(255,255,255,.1);" +
    "pointer-events:none;z-index:7;font:500 15px/1.3 system-ui,-apple-system,sans-serif;color:#fff;";
  document.body.appendChild(root);
  let drawn = "";
  return (table: PlayerTable | undefined) => {
    root.style.display = table ? "" : "none";
    const text = JSON.stringify(table ?? "");
    if (!table || text === drawn) return;
    drawn = text;
    const cell = (tag: string, words: string, css: string) => {
      const e = document.createElement(tag);
      e.textContent = words;
      e.style.cssText = css;
      return e;
    };
    const grid = document.createElement("div");
    grid.style.cssText = "display:grid;grid-template-columns:1fr repeat(3,auto);gap:7px 26px;margin-top:10px;";
    const side = (i: number) => (i ? "text-align:right;font-variant-numeric:tabular-nums;" : "");
    table.head.forEach((h, i) => grid.appendChild(cell("div", h, `${side(i)}color:#9fb0bd;font-size:12px;`)));
    for (const r of table.rows)
      r.cells.forEach((c, i) => {
        const e = grid.appendChild(cell("div", c, `${side(i)}${r.you ? "color:#ffe25c;" : i ? "" : "color:#ffb3f0;"}`));
        if (!i && r.note) e.appendChild(cell("span", r.note, "margin-left:9px;padding:1px 7px;border-radius:6px;font-size:11px;color:#fff;background:rgba(200,16,46,.6);"));
      });
    root.replaceChildren(cell("div", table.title, "font-weight:700;font-size:17px;"), ...(table.rows.length ? [grid] : []));
  };
}
