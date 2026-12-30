import { el } from "../dom.mjs";
import { deepActive } from "./screen.mjs";

const SVG = "http://www.w3.org/2000/svg";
const INK_MS = 6000;
const CURSOR_MS = 2500;
export const MODES = [
  ["dry-run", "Dry run", "Plans only. Nothing is clicked or typed."],
  ["background", "Act", "Does what is asked, and asks you before sends, deletes and payments."],
  ["drive", "Drive", "Works through a whole task on its own."],
];

const shape = (tag, attributes) => {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
};

export const createOverlay = () => {
  const layer = shape("svg", { class: "freefall-ink", "data-freefall-ui": "", "aria-hidden": "true" });
  const cursor = shape("circle", { class: "freefall-cursor", r: 9, cx: -40, cy: -40 });
  layer.append(cursor);
  let hide = null;

  const mount = () => {
    if (!layer.isConnected) document.body.append(layer);
  };

  const add = (nodes, life) => {
    mount();
    layer.append(...nodes);
    setTimeout(() => nodes.forEach((node) => node.remove()), life);
  };

  const label = (x, y, text) => {
    if (!text) return [];
    const node = shape("text", { x, y, class: "freefall-ink-label" });
    node.textContent = text;
    return [node];
  };

  return {
    cursor({ x, y }) {
      mount();
      cursor.setAttribute("cx", x);
      cursor.setAttribute("cy", y);
      cursor.classList.add("shown");
      clearTimeout(hide);
      hide = setTimeout(() => cursor.classList.remove("shown"), CURSOR_MS);
    },
    click({ x, y }) {
      add([shape("circle", { class: "freefall-click", cx: x, cy: y, r: 14 })], 500);
    },
    draw(kind, { x, y, x1, y1, x2, y2, w, h, r, label: text, text: words }, life = INK_MS) {
      if (kind === "clear") {
        for (const node of [...layer.children]) if (node !== cursor) node.remove();
        return;
      }
      const stroke = { class: "freefall-shape" };
      if (kind === "point_at") add([shape("circle", { ...stroke, cx: x, cy: y, r: 16 }), ...label(x + 20, y, text)], life);
      else if (kind === "circle") add([shape("circle", { ...stroke, cx: x, cy: y, r }), ...label(x + r + 4, y, text)], life);
      else if (kind === "highlight" || kind === "rect") add([shape("rect", { ...stroke, x, y, width: w, height: h, rx: 4 }), ...label(x, y - 6, text)], life);
      else if (kind === "arrow" || kind === "line") {
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const head = [angle + 2.6, angle - 2.6].map((turn) => shape("line", { ...stroke, x1: x2, y1: y2, x2: x2 + 14 * Math.cos(turn), y2: y2 + 14 * Math.sin(turn) }));
        add([shape("line", { ...stroke, x1, y1, x2, y2 }), ...(kind === "arrow" ? head : [])], life);
      } else if (kind === "text") add(label(x, y, words ?? text), life);
    },
  };
};

export const createDialogs = () => {
  let queue = Promise.resolve();
  let dismiss = () => {};

  const show = ({ title, summary, seconds }) => new Promise((resolve) => {
    const held = deepActive();
    const framed = held && held.ownerDocument.defaultView !== window ? held.ownerDocument.defaultView : null;
    const giveBack = () => {
      if (!held?.isConnected) return;
      framed?.focus();
      held.focus({ preventScroll: true });
    };
    const onFramedKey = (event) => {
      if (!event.isTrusted) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (["Enter", " ", "Escape"].includes(event.key)) finish(false);
    };
    let left = Math.max(1, Math.round(seconds || 30));
    const count = el("p", { class: "freefall-count" });
    const paint = () => (count.textContent = "Not allowed by itself in " + left + " s");
    const finish = (approved) => {
      clearInterval(timer);
      window.removeEventListener("keydown", onKey, true);
      framed?.removeEventListener("keydown", onFramedKey, true);
      dialog.remove();
      giveBack();
      dismiss = () => {};
      resolve(approved);
    };
    const button = (text, approved, name) => el("button", { class: name, text, on: { mousedown: (event) => framed && event.preventDefault(), click: (event) => event.isTrusted && finish(approved) } });
    const deny = button("Don’t allow", false, "freefall-deny");
    const dialog = el("div", { class: "logout-dialog freefall-dialog", role: "alertdialog", "aria-label": title, "data-freefall-ui": "" }, el("strong", { text: title }), el("p", { class: "freefall-summary", text: summary }), count, button("Allow", true, "freefall-allow"), deny);
    const onKey = (event) => {
      if (event.key !== "Escape" || !event.isTrusted) return;
      event.stopPropagation();
      finish(false);
    };
    const timer = setInterval(() => {
      left -= 1;
      if (left <= 0) finish(false);
      else paint();
    }, 1000);
    dismiss = () => finish(false);
    paint();
    window.addEventListener("keydown", onKey, true);
    document.body.append(dialog);
    if (framed) framed.addEventListener("keydown", onFramedKey, true);
    else deny.focus();
  });

  return {
    ask(request) {
      const answer = queue.then(() => show(request));
      queue = answer.catch(() => {});
      return answer;
    },
    dismiss: () => dismiss(),
  };
};

export const freefallWindow = (body, host) => {
  const status = el("p", { class: "freefall-status", role: "status" });
  const hint = el("p", { class: "freefall-hint" });
  const problem = el("p", { class: "freefall-problem", role: "alert" });
  const modes = MODES.map(([value, name, about]) => {
    const input = el("input", { type: "radio", name: "freefall-mode", value, on: { change: (event) => event.isTrusted && host.setMode(value) } });
    return el("label", { class: "freefall-mode" }, input, el("span", {}, el("strong", { text: name }), " " + about));
  });
  const task = el("textarea", { class: "freefall-task", rows: "3", placeholder: "Ask Freefall to do something on this desktop", "aria-label": "Task for Freefall" });
  const start = () => {
    const text = task.value.trim();
    if (!text) return;
    host.ask(text);
    task.value = "";
    task.ownerDocument.activeElement?.blur();
  };
  task.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && event.isTrusted) {
      event.preventDefault();
      start();
    }
  });
  const run = el("button", { class: "freefall-run", text: "Start task", on: { click: (event) => event.isTrusted && start() } });
  const stop = el("button", { class: "freefall-stop", text: "Stop", on: { click: () => host.stop() } });
  const pixels = el("button", { class: "freefall-pixels", on: { click: (event) => event.isTrusted && host.toggleScreen() } });
  const tasks = el("ul", { class: "freefall-tasks", "aria-label": "Freefall tasks" });

  const paint = () => {
    const state = host.state();
    status.textContent = state.summary;
    hint.textContent = state.hint;
    problem.textContent = state.problem;
    problem.hidden = !state.problem;
    for (const mode of modes) mode.firstChild.checked = mode.firstChild.value === state.mode;
    run.disabled = !state.ready;
    stop.disabled = !state.working;
    pixels.textContent = state.screen ? "Stop using the real screen" : "Use the real screen (the browser asks)";
    tasks.replaceChildren(...state.tasks.map((entry) => el("li", { "data-state": entry.state }, el("strong", { text: entry.title }), " · " + entry.state)));
  };

  body.append(el("div", { class: "freefall-panel" }, status, hint, problem, el("fieldset", {}, el("legend", { text: "What agents may do" }), ...modes), task, el("div", { class: "freefall-actions" }, run, stop), tasks, pixels, el("p", { class: "freefall-note", text: "Press Esc twice to stop at any time. gm, Freddie and the desktop command in the Terminal use this too." })));
  paint();
  return host.subscribe(paint);
};
