import { createCompleter, usageOf } from "../game/commands";

/** Seconds a line stays on the screen after the chat's closed, and how many of them show. */
const STAYS = 10;
const RECENT = 12;

/**
 * The chat and its commands: T (or `) opens it, / opens it with a command begun. Everything said is there to scroll
 * back through, and for a while after it's closed the last of it stays on the screen. Enter says it (or runs it, with a
 * slash in front) and closes; Up and Down go back through what you've typed; Tab finishes a word, and pressed again goes
 * on to the next that fits (Shift+Tab back); Escape closes. The simulation continues behind it, and nothing you type
 * reaches it. `places`: the names /tp knows; `said`: told
 * what's said, for whoever's playing with you.
 */
export function createConsole(run: (line: string) => string[], places: () => readonly string[] = () => [], players: () => readonly string[] = () => [], said: (line: string) => void = () => {}) {
  const root = document.createElement("div");
  root.style.cssText =
    "position:fixed;left:10px;bottom:10px;width:min(62vw,860px);display:flex;flex-direction:column;z-index:39;pointer-events:none;" +
    "font:14px/1.45 ui-monospace,Menlo,Consolas,monospace;color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.8);";
  const log = document.createElement("div");
  // (a long line goes on to the next: at its spaces, or in the middle of a word too long for the width)
  log.style.cssText = "padding:4px 10px;white-space:pre-wrap;overflow-wrap:anywhere;overflow-x:hidden;border-radius:4px;";
  const offers = document.createElement("div");
  offers.style.cssText = "display:none;margin:4px 0 0 18px;align-self:flex-start;max-width:100%;padding:4px 0;background:rgba(0,0,0,.85);border-radius:4px;overflow-wrap:anywhere;";
  const row = document.createElement("div");
  row.style.cssText = "display:none;align-items:center;gap:8px;margin-top:4px;padding:7px 10px;background:rgba(0,0,0,.65);border-radius:4px;";
  const input = document.createElement("input");
  input.type = "text";
  input.spellcheck = false;
  input.autocomplete = "off";
  input.maxLength = 256;
  input.placeholder = "Say something, or / for a command (Tab finishes it)";
  input.style.cssText = "flex:1;min-width:0;background:transparent;border:none;outline:none;color:#fff;font:inherit;";
  row.append(input);
  root.append(log, offers, row);
  document.body.appendChild(root);

  const history: string[] = [];
  const completer = createCompleter(places, players);
  let back = 0; // how far back through the history Up has gone
  let unsent = "";
  let open = false;
  /** What of it shows: all, open; closed, the last few lines, till they've been there a while. */
  const show = () => {
    const now = performance.now(), lines = [...log.children] as HTMLElement[];
    let any = false;
    lines.forEach((l, i) => {
      const seen = open || (i >= lines.length - RECENT && now - Number(l.dataset.at) < STAYS * 1000);
      l.style.display = seen ? "" : "none";
      any ||= seen;
    });
    log.style.background = any ? `rgba(0,0,0,${open ? 0.62 : 0.42})` : "none";
    log.style.maxHeight = open ? "50vh" : "";
    root.style.width = open ? "min(62vw,860px)" : "min(36vw,620px)"; // (shut, clear of the instruments)
    log.style.overflowY = open ? "auto" : "hidden";
  };
  const print = (text: string, colour = "#ffffff") => {
    const line = document.createElement("div");
    line.textContent = text;
    line.style.color = colour;
    line.dataset.at = String(performance.now());
    log.appendChild(line);
    while (log.children.length > 500) log.firstChild?.remove();
    show();
    log.scrollTop = log.scrollHeight;
    setTimeout(show, STAYS * 1000 + 50);
  };

  /** What fits the word being typed, over the line: the one Tab put in lit. */
  const suggest = () => {
    const { all, at } = completer.offers(input.value);
    const usage = usageOf(input.value);
    const lines: HTMLElement[] = [];
    const first = Math.max(0, Math.min(at - 4, all.length - 10));
    all.slice(first, first + 10).forEach((c, i) => {
      const l = document.createElement("div");
      l.textContent = c.word;
      l.style.cssText = `padding:0 10px;cursor:pointer;pointer-events:auto;color:${first + i === at ? "#ffe25c" : "#c9d3da"}`;
      l.addEventListener("mousedown", (e) => {
        e.preventDefault(); // (the line keeps the keyboard)
        input.value = c.line;
        completer.typing();
        suggest();
      });
      lines.push(l);
    });
    if (all.length > 10 || usage) {
      const l = document.createElement("div");
      l.textContent = [all.length > 10 ? `${all.length - 10} more` : "", usage].filter(Boolean).join(" · ");
      l.style.cssText = "padding:0 10px;color:#8b979f";
      lines.push(l);
    }
    offers.replaceChildren(...lines);
    offers.style.display = open && lines.length ? "block" : "none";
  };

  const api = {
    isOpen: () => open,
    open(prefix = "") {
      open = true;
      root.style.pointerEvents = "auto";
      row.style.display = "flex";
      if (document.pointerLockElement) document.exitPointerLock();
      input.value = prefix;
      back = 0;
      completer.typing();
      show();
      suggest();
      log.scrollTop = log.scrollHeight;
      input.focus();
    },
    close() {
      open = false;
      root.style.pointerEvents = "none";
      row.style.display = "none";
      offers.style.display = "none";
      show();
      input.blur();
    },
    clear() {
      log.replaceChildren();
      show();
    },
    /** A line put in the chat, as if said. */
    print,
  };

  input.addEventListener("input", () => {
    completer.typing();
    suggest();
  });
  input.addEventListener("keydown", (e) => {
    e.stopPropagation(); // typing is for the chat, not the game
    if (e.code === "Escape" || (e.code === "Backquote" && !input.value)) {
      e.preventDefault();
      api.close();
    } else if (e.code === "Enter" || e.code === "NumpadEnter") {
      const line = input.value.trim();
      input.value = "";
      if (line) {
        if (history[history.length - 1] !== line) history.push(line);
        if (history.length > 100) history.shift();
        if (!line.startsWith("/")) print(`You: ${line}`), said(line);
        else {
          print(line, "#7fd4ff");
          for (const out of run(line)) print(out, out.startsWith("!") ? "#ff8a7a" : "#ffffff");
        }
      }
      api.close();
    } else if (e.code === "ArrowUp" || e.code === "ArrowDown") {
      e.preventDefault();
      if (!back) unsent = input.value;
      back = Math.max(0, Math.min(history.length, back + (e.code === "ArrowUp" ? 1 : -1)));
      input.value = back ? history[history.length - back] : unsent;
      completer.typing();
      suggest();
    } else if (e.code === "PageUp" || e.code === "PageDown") {
      e.preventDefault();
      log.scrollTop += (e.code === "PageUp" ? -0.8 : 0.8) * log.clientHeight;
    } else if (e.code === "Tab") {
      e.preventDefault();
      input.value = completer.tab(input.value, e.shiftKey);
      suggest();
    }
  });
  // (letting go of a key isn't stopped: a key held as the chat opened must still let go in the game, or
  // you'd walk on when it closes)
  // clicked away (back into the game): the chat closes, rather than staying open with your keys
  // going to the game
  input.addEventListener("blur", () => {
    if (open) api.close();
  });
  return api;
}
