import * as THREE from "three";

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
