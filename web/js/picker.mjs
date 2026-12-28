import { el } from "./dom.mjs";
import * as sandbox from "./sandbox.mjs";

const pad = (value) => String(value).padStart(2, "0");
const stamp = (time, empty) => {
  if (!time) return empty;
  const date = new Date(time);
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) + " " + pad(date.getHours()) + ":" + pad(date.getMinutes());
};

const modal = (build) =>
  new Promise((resolve) => {
    const returnTo = document.activeElement;
    const backdrop = el("div", { class: "sb-backdrop" });
    const close = (value) => {
      backdrop.remove();
      returnTo?.focus?.();
      resolve(value);
    };
    const { dialog, initial, submit } = build(close);
    backdrop.append(dialog);
    backdrop.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close(null);
      } else if (event.key === "Tab") {
        const stops = [...dialog.querySelectorAll("input, button")].filter((node) => !node.disabled);
        const first = stops[0];
        const last = stops[stops.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    });
    dialog.addEventListener("submit", (event) => {
      event.preventDefault();
      submit();
    });
    backdrop.addEventListener("pointerdown", (event) => { if (event.target === backdrop) close(null); });
    document.body.append(backdrop);
    initial.focus();
    initial.select?.();
  });

const askName = ({ title, value, confirmLabel, exceptId = null }) =>
  modal((close) => {
    const input = el("input", { class: "sb-input", type: "text", id: "sb-name", value, maxlength: String(sandbox.NAME_LIMIT), autocomplete: "off", spellcheck: "false", "aria-describedby": "sb-name-error" });
    input.value = value;
    const error = el("p", { class: "sb-error", id: "sb-name-error", role: "alert" });
    const dialog = el("form", { class: "sb-dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": "sb-dialog-title" },
      el("h2", { id: "sb-dialog-title", class: "sb-dialog-title", text: title }),
      el("label", { class: "sb-label", for: "sb-name", text: "Name" }),
      input,
      error,
      el("div", { class: "sb-dialog-actions" },
        el("button", { type: "button", class: "sb-button", text: "Cancel", on: { click: () => close(null) } }),
        el("button", { type: "submit", class: "sb-button sb-primary", text: confirmLabel })));
    input.addEventListener("input", () => { error.textContent = ""; });
    const submit = () => {
      const problem = sandbox.nameError(input.value, exceptId);
      if (problem) {
        error.textContent = problem;
        input.setAttribute("aria-invalid", "true");
        input.focus();
        return;
      }
      close(input.value);
    };
    return { dialog, initial: input, submit };
  });

const confirmDialog = ({ title, message, confirmLabel }) =>
  modal((close) => {
    const cancel = el("button", { type: "button", class: "sb-button", text: "Cancel", on: { click: () => close(false) } });
    const dialog = el("form", { class: "sb-dialog", role: "alertdialog", "aria-modal": "true", "aria-labelledby": "sb-dialog-title", "aria-describedby": "sb-dialog-message" },
      el("h2", { id: "sb-dialog-title", class: "sb-dialog-title", text: title }),
      el("p", { id: "sb-dialog-message", class: "sb-message", text: message }),
      el("div", { class: "sb-dialog-actions" }, cancel, el("button", { type: "submit", class: "sb-button sb-danger", text: confirmLabel })));
    return { dialog, initial: cancel, submit: () => close(true) };
  }).then((answer) => answer === true);

const mount = (notice, done) => {
  let view = sandbox.readView();
  let focusId = null;
  const status = el("p", { class: "sb-notice", role: "status", "aria-live": "polite", text: notice });
  const items = el("ul", { class: "sb-items", "aria-label": "Sandboxes" });
  const toggles = ["grid", "list"].map((kind) =>
    el("button", { type: "button", class: "sb-toggle", "data-view": kind, "aria-label": kind === "grid" ? "Grid view" : "List view", title: kind === "grid" ? "Grid view" : "List view", text: kind === "grid" ? "▦" : "☰", on: { click: () => setView(kind) } }));
  const newButton = el("button", { type: "button", class: "sb-button sb-primary sb-new", text: "New sandbox", on: { click: () => create() } });
  const screen = el("main", { id: "sandbox-picker", class: "sb-screen", "aria-labelledby": "sb-title" },
    el("section", { class: "sb-window" },
      el("header", { class: "sb-titlebar" }, el("h1", { id: "sb-title", class: "sb-title", text: "Choose a sandbox" })),
      el("div", { class: "sb-toolbar" }, newButton, el("div", { class: "sb-views", role: "group", "aria-label": "View" }, ...toggles)),
      status,
      items,
      el("p", { class: "sb-hint", text: "Arrow keys move, Enter opens, F2 renames, Delete removes, Escape closes a dialog." })));

  const say = (text) => { status.textContent = text; };

  const setView = (kind) => {
    view = kind;
    sandbox.writeView(kind);
    paintView();
  };

  const paintView = () => {
    items.className = "sb-items sb-" + view;
    screen.dataset.view = view;
    for (const toggle of toggles) toggle.setAttribute("aria-pressed", String(toggle.dataset.view === view));
  };

  const opens = () => [...items.querySelectorAll(".sb-open")];

  const columns = () => {
    const buttons = opens();
    if (view === "list" || buttons.length < 2) return 1;
    const top = buttons[0].offsetTop;
    const count = buttons.findIndex((button) => button.offsetTop !== top);
    return count === -1 ? buttons.length : count;
  };

  const rowOf = (entry) => {
    const isDefault = entry.id === sandbox.DEFAULT_ID;
    const label = (verb) => verb + " sandbox " + entry.name;
    const open = el("button", { type: "button", class: "sb-open", "aria-label": label("Open"), on: { click: () => openSandbox(entry.id) } },
      el("span", { class: "sb-icon", "aria-hidden": "true", style: { background: entry.color }, text: entry.icon }),
      el("span", { class: "sb-name", text: entry.name }),
      el("span", { class: "sb-meta sb-created", text: "Created " + stamp(entry.created, "before sandboxes") }),
      el("span", { class: "sb-meta sb-opened", text: "Last opened " + stamp(entry.lastOpened, "never") }));
    const rename = el("button", { type: "button", class: "sb-button sb-rename", "aria-label": label("Rename"), text: "Rename", on: { click: () => renameSandbox(entry.id) } });
    const destroy = el("button", { type: "button", class: "sb-button sb-delete", "aria-label": label(isDefault ? "Reset" : "Delete"), text: isDefault ? "Reset" : "Delete", on: { click: () => destroySandbox(entry.id) } });
    return el("li", { class: "sb-item", "data-id": entry.id }, open, el("div", { class: "sb-actions" }, rename, destroy));
  };

  const render = () => {
    items.replaceChildren(...sandbox.list().map(rowOf));
    paintView();
    const target = items.querySelector('.sb-item[data-id="' + CSS.escape(focusId ?? "") + '"] .sb-open') ?? opens()[0];
    target?.setAttribute("tabindex", "0");
    for (const button of opens()) if (button !== target) button.setAttribute("tabindex", "-1");
    focusId = null;
    sandbox.openElsewhere().then((ids) => {
      for (const id of ids) {
        const button = items.querySelector('.sb-item[data-id="' + CSS.escape(id) + '"] .sb-open');
        button?.setAttribute("aria-label", button.getAttribute("aria-label") + ", open in another tab");
        button?.append(el("span", { class: "sb-meta sb-elsewhere", text: "Open in another tab" }));
      }
    });
  };

  const focusOpen = (id) => {
    const button = items.querySelector('.sb-item[data-id="' + CSS.escape(id) + '"] .sb-open');
    if (!button) return;
    for (const other of opens()) other.setAttribute("tabindex", other === button ? "0" : "-1");
    button.focus();
  };

  const nameOf = (id) => sandbox.get(id)?.name ?? id;

  const attempt = async (work, failure) => {
    try {
      await work();
      return true;
    } catch (error) {
      say(failure + ": " + (error.message ?? error));
      return false;
    }
  };

  async function create() {
    const name = await askName({ title: "New sandbox", value: sandbox.suggestName(), confirmLabel: "Create" });
    if (name === null) return;
    let made = null;
    if (!(await attempt(() => { made = sandbox.create(name); }, "Could not create the sandbox"))) return;
    say("Created sandbox " + made.name + ".");
    focusId = made.id;
    render();
    focusOpen(made.id);
  }

  async function renameSandbox(id) {
    const name = await askName({ title: "Rename sandbox", value: nameOf(id), confirmLabel: "Rename", exceptId: id });
    if (name === null) return;
    if (!(await attempt(() => sandbox.rename(id, name), "Could not rename the sandbox"))) return;
    say("Renamed to " + nameOf(id) + ".");
    focusId = id;
    render();
    focusOpen(id);
  }

  async function destroySandbox(id) {
    const isDefault = id === sandbox.DEFAULT_ID;
    const name = nameOf(id);
    const sure = await confirmDialog(isDefault
      ? { title: "Reset " + name + "?", message: "This erases the windows, settings, files, bookmarks, wallpaper and workspace folder of the " + name + " desktop. The sandbox itself stays.", confirmLabel: "Reset" }
      : { title: "Delete " + name + "?", message: "This erases the windows, settings, files, bookmarks, wallpaper and workspace folder of " + name + " and removes it from the list. It cannot be undone.", confirmLabel: "Delete" });
    if (!sure) return;
    const work = isDefault ? () => sandbox.reset(id) : () => sandbox.remove(id);
    if (!(await attempt(work, isDefault ? "Could not reset the sandbox" : "Could not delete the sandbox"))) return;
    say((isDefault ? "Reset " : "Deleted ") + name + ".");
    const keep = isDefault ? id : null;
    focusId = keep;
    render();
    const next = keep ?? opens()[0]?.closest(".sb-item")?.dataset.id;
    if (next) focusOpen(next);
    else newButton.focus();
  }

  const openSandbox = (id) => {
    try {
      sandbox.activate(id);
    } catch (error) {
      say("Could not open the sandbox: " + error.message);
      render();
      return;
    }
    history.replaceState(history.state, "", sandbox.sandboxUrl(id));
    screen.remove();
    done();
  };

  items.addEventListener("keydown", (event) => {
    const item = event.target.closest?.(".sb-item");
    if (!item || event.altKey || event.ctrlKey || event.metaKey) return;
    const buttons = opens();
    const at = buttons.indexOf(item.querySelector(".sb-open"));
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns(), ArrowUp: -columns() }[event.key];
    if (step !== undefined) {
      event.preventDefault();
      const next = Math.min(buttons.length - 1, Math.max(0, at + step));
      focusOpen(buttons[next].closest(".sb-item").dataset.id);
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      focusOpen(buttons[event.key === "Home" ? 0 : buttons.length - 1].closest(".sb-item").dataset.id);
    } else if (event.key === "F2") {
      event.preventDefault();
      renameSandbox(item.dataset.id);
    } else if (event.key === "Delete") {
      event.preventDefault();
      destroySandbox(item.dataset.id);
    }
  });

  screen.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !document.querySelector(".sb-backdrop")) say("");
  });

  render();
  document.body.append(screen);
  const recent = sandbox.list().filter((entry) => entry.lastOpened).sort((a, b) => b.lastOpened - a.lastOpened)[0];
  focusOpen((recent ?? sandbox.list()[0]).id);
};

export const chooseSandbox = () => {
  const requested = sandbox.requestedId();
  let notice = "";
  if (requested !== null) {
    if (sandbox.isValidId(requested) && sandbox.get(requested)) {
      sandbox.activate(requested);
      return Promise.resolve();
    }
    notice = sandbox.isValidId(requested) ? "No sandbox with id " + requested + " exists in this browser." : "\"" + requested + "\" is not a valid sandbox id.";
  }
  return new Promise((resolve) => mount(notice, resolve));
};
