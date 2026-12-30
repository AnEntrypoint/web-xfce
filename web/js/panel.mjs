import { el } from "./dom.mjs";
import { plugins, valueOf, bool } from "./settings.mjs";
import { HOME } from "./vfs.mjs";
import { launcherEntries } from "./launchers.mjs";
import { currentSandbox, openPicker } from "./sandbox.mjs";

const ICON_GLYPH = {
  "org.xfce.terminalemulator": "⌨",
  "org.xfce.filemanager": "\u{1F5C0}",
  "org.xfce.webbrowser": "\u{1F310}",
  "org.xfce.appfinder": "\u{1F50D}",
};

const TRAY_GLYPH = { blueman: "B", "nm-applet": "\u25C9" };

const pad = (value) => String(value).padStart(2, "0");

export class Panels {
  constructor({ top, dock, settings, manager, shell, craft = null, freefall = null }) {
    this.craft = craft;
    this.freefall = freefall;
    this.top = top;
    this.dock = dock;
    this.settings = settings;
    this.manager = manager;
    this.shell = shell;
    this.hoverBound = false;
    this.rebuild();
    manager.addEventListener("change", () => this.refresh());
    settings.onChange(() => this.rebuild());
    setInterval(() => this.tick(), 1000);
    this.tick();
  }

  value(path, fallback) {
    return valueOf(this.settings, "xfce4-panel", path, fallback);
  }

  rebuild() {
    const ids = String(this.value("panels", "1, 2")).split(",").map((id) => id.trim());
    this.topPlugins = plugins(this.settings, "panel-1");
    this.dockPlugins = plugins(this.settings, "panel-2");
    this.autohide = Number(this.value("panels/panel-2/autohide-behavior", 0)) === 1;
    this.dockSize = Number(this.value("panels/panel-2/size", 48));
    this.topSize = Number(this.value("panels/panel-1/size", 26));
    for (const [node, id] of [[this.top, 1], [this.dock, 2]]) {
      const length = Number(this.value("panels/panel-" + id + "/length", 100));
      const adjust = bool(this.value("panels/panel-" + id + "/length-adjust", id === 2 ? "true" : "false"));
      node.style.width = adjust ? "" : Math.max(48, Math.round(window.innerWidth * length / 100)) + "px";
      node.style.minWidth = adjust ? Math.round(window.innerWidth * length / 100) + "px" : "";
      node.dataset.length = String(length);
      node.dataset.lengthAdjust = String(adjust);
    }
    this.top.hidden = !ids.includes("1");
    this.dock.hidden = !ids.includes("2");
    this.top.dataset.locked = String(bool(this.value("panels/panel-1/position-locked", "false")));
    this.dock.dataset.locked = String(bool(this.value("panels/panel-2/position-locked", "false")));
    this.renderTop();
    this.renderDock();
  }

  separator(plugin) {
    const style = String(this.value("plugins/plugin-" + plugin.id + "/style", "1"));
    const node = el("span", { class: "separator" + (style === "0" ? " separator-space" : "") });
    if (bool(this.value("plugins/plugin-" + plugin.id + "/expand", "false"))) node.style.flex = "1";
    return node;
  }

  renderTop() {
    this.top.style.height = this.topSize + "px";
    const nodes = this.topPlugins.map((plugin) => {
      const node = this.topNode(plugin);
      if (node) node.dataset.plugin = plugin.name;
      return node;
    });
    const shown = nodes.filter(Boolean);
    const menuAt = shown.findIndex((node) => node.dataset.plugin === "applicationsmenu");
    shown.splice(menuAt + 1, 0, this.sandboxNode());
    const clockAt = shown.findIndex((node) => node.dataset.plugin === "clock");
    shown.splice(clockAt < 0 ? shown.length : clockAt, 0, this.screenshotNode());
    this.top.replaceChildren(...shown, ...(this.freefall ? [this.freefallNode()] : []), this.craftNode());
    this.refresh();
  }

  sandboxNode() {
    const entry = currentSandbox();
    const button = el("button", { class: "panel-sandbox", title: "Sandbox " + entry.name + ". Switch sandbox…", "aria-label": "Sandbox " + entry.name + ", switch sandbox", text: entry.icon + " " + entry.name });
    button.dataset.sandbox = entry.id;
    button.addEventListener("click", () => openPicker());
    return button;
  }

  freefallNode() {
    if (!this.freefallButton) {
      const button = el("button", { class: "freefall-indicator", "data-freefall-ui": "", hidden: "" });
      button.addEventListener("click", () => {
        if (this.freefall.state().working) this.freefall.stop();
        else this.shell.launcher.open("freefall");
      });
      this.freefall.subscribe((state) => {
        button.hidden = !state.ready && !state.working;
        button.classList.toggle("working", state.working);
        button.textContent = state.working ? "\u25ce Working \u00b7 Stop" : "\u25ce Freefall";
        button.title = state.working ? "Stop what Freefall is doing (or press Esc twice)" : "Open Freefall";
      });
      this.freefallButton = button;
    }
    return this.freefallButton;
  }

  craftNode() {
    this.craftButton = el("button", { class: "craft-indicator", hidden: "" });
    this.craftButton.addEventListener("click", () => {
      const ready = this.craft?.all().find((status) => status.updateReady);
      if (ready) this.craft.switch(ready.id).catch((error) => this.shell.notify(error.message));
    });
    if (!this.craftBound) {
      this.craft?.addEventListener("change", () => this.paintCraft());
      this.craftBound = true;
    }
    this.paintCraft();
    return this.craftButton;
  }

  paintCraft() {
    if (!this.craftButton) return;
    const statuses = this.craft ? this.craft.all() : [];
    const ready = statuses.find((status) => status.updateReady);
    const loading = statuses.find((status) => status.state === "downloading");
    this.craftButton.hidden = !ready && !loading;
    if (ready) this.craftButton.textContent = "⬆ " + ready.id + " " + ready.available + ", switch now";
    else if (loading) this.craftButton.textContent = "⟳ " + loading.id + (loading.total ? " " + Math.floor((100 * loading.received) / loading.total) + "%" : "");
  }

  screenshotNode() {
    const button = el("button", { class: "actions-button screenshot-button", title: "Copy a screenshot to the clipboard", "aria-haspopup": "menu", "aria-expanded": "false", text: "\u2399" });
    button.setAttribute("aria-label", "Copy a screenshot to the clipboard");
    button.dataset.plugin = "screenshot";
    button.addEventListener("click", () => this.shell.screenshotMenu(button));
    return button;
  }

  topNode(plugin) {
    if (plugin.name === "applicationsmenu") {
      const button = el("button", { class: "app-menu-button", text: "Applications", title: "Applications", "aria-haspopup": "menu", "aria-expanded": "false" });
      button.addEventListener("click", () => this.shell.openApplicationsMenu(button));
      this.shell.applicationsButton = button;
      return button;
    }
    if (plugin.name === "tasklist") {
      this.taskList = el("div", { class: "tasks" });
      this.taskGrouping = String(this.value("plugins/plugin-" + plugin.id + "/grouping", "0")) === "1";
      return this.taskList;
    }
    if (plugin.name === "pager") { this.pager = el("div", { class: "pager" }); return this.pager; }
    if (plugin.name === "systray") {
      const known = String(this.value("plugins/plugin-" + plugin.id + "/known-items", "")).split(",").map((item) => item.trim()).filter(Boolean);
      const square = bool(this.value("plugins/plugin-" + plugin.id + "/square-icons", "false"));
      return el("div", { class: "systray" + (square ? " systray-square" : "") }, ...known.map((name) => el("span", { class: "tray-item", title: name, text: TRAY_GLYPH[name] ?? "□" })));
    }
    if (plugin.name === "clock") { this.clock = el("time", { class: "clock" }); return this.clock; }
    if (plugin.name === "actions") {
      const button = el("button", { class: "actions-button", title: "Session", "aria-label": "Session", "aria-haspopup": "menu", "aria-expanded": "false", text: "⏻" });
      button.addEventListener("click", () => this.shell.sessionMenu(button));
      return button;
    }
    if (plugin.name === "separator") return this.separator(plugin);
    return null;
  }

  renderDock() {
    this.dock.style.height = this.dockSize + "px";
    this.dock.classList.toggle("autohide", this.autohide);
    const nodes = this.dockPlugins.map((plugin) => {
      const node = this.dockNode(plugin);
      if (node) node.dataset.plugin = plugin.name;
      return node;
    });
    this.dock.replaceChildren(...nodes.filter(Boolean));
    if (this.autohide && !this.hoverBound) {
      this.hoverBound = true;
      window.addEventListener("pointermove", (event) => {
        const near = window.innerHeight - event.clientY < 6;
        this.dock.classList.toggle("shown", near);
      });
      this.dock.addEventListener("pointerenter", () => this.dock.classList.add("shown"));
      this.dock.addEventListener("pointerleave", () => this.dock.classList.remove("shown"));
    }
  }

  launcherEntries() {
    return launcherEntries(this.settings);
  }

  dockNode(plugin) {
    if (plugin.name === "showdesktop") {
      const button = el("button", { class: "dock-button", title: "Show desktop", "aria-label": "Show desktop", text: "▭" });
      button.addEventListener("click", () => this.manager.showDesktop());
      return button;
    }
    if (plugin.name === "separator") return this.separator(plugin);
    if (plugin.name === "directorymenu") {
      const base = String(this.value("plugins/plugin-" + plugin.id + "/base-directory", "~"));
      const button = el("button", { class: "dock-button", title: "Home", "aria-label": "Home", text: "\u{1F5C0}" });
      button.addEventListener("click", () => this.shell.launcher.open("filemanager", { path: base === "~" ? HOME : base }));
      return button;
    }
    if (plugin.name === "launcher") {
      const entry = this.launcherEntries().find((candidate) => plugin.items.some((file) => candidate.id.endsWith("/" + file.replace(/\.desktop$/, ""))));
      if (!entry) return null;
      const button = el("button", { class: "dock-button", title: entry.Name, "aria-label": entry.Name, text: ICON_GLYPH[entry.Icon] ?? "□" });
      if (entry.Comment) button.setAttribute("aria-description", entry.Comment);
      button.addEventListener("click", () => this.shell.launchEntry(entry));
      return button;
    }
    return null;
  }

  refresh() {
    if (this.taskList) {
      const here = this.manager.windows.filter((win) => win.workspace === this.manager.currentWorkspace);
      const groups = new Map();
      for (const win of here) {
        const key = this.taskGrouping && win.appId ? "app:" + win.appId : "win:" + win.id;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(win);
      }
      this.taskList.replaceChildren(...[...groups.values()].map((group) => {
        const lead = group.find((win) => win === this.manager.active) ?? group[0];
        const classes = ["task"];
        if (group.includes(this.manager.active) && !lead.minimized) classes.push("task-active");
        if (group.every((win) => win.minimized)) classes.push("task-minimized");
        if (group.some((win) => win.urgent)) {
          classes.push("task-urgent");
          if (this.manager.urgentBlink) classes.push("task-blink");
          if (this.manager.repeatUrgentBlink) classes.push("task-blink-repeat");
        }
        const label = (lead.icon ? lead.icon + " " : "") + lead.title + (group.length > 1 ? " (" + group.length + ")" : "");
        const button = el("button", { class: classes.join(" "), title: lead.title, "aria-pressed": String(classes.includes("task-active")), text: label });
        button.addEventListener("click", () => this.toggle(group));
        return button;
      }));
    }
    if (this.pager) {
      this.pager.replaceChildren(...this.manager.workspaceNames.map((name, index) => {
        const button = el("button", { class: "pager-cell" + (index === this.manager.currentWorkspace ? " pager-active" : ""), title: name, "aria-label": name, "aria-pressed": String(index === this.manager.currentWorkspace), text: String(index + 1) });
        button.addEventListener("click", () => this.manager.switchWorkspace(index));
        return button;
      }));
    }
  }

  tick() {
    if (!this.clock) return;
    const now = new Date();
    this.clock.replaceChildren(
      el("span", { class: "clock-date", text: now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate()) }),
      el("span", { class: "clock-time", text: pad(now.getHours()) + ":" + pad(now.getMinutes()) }),
    );
  }

  toggle(group) {
    const wins = Array.isArray(group) ? group : [group];
    if (wins.length === 1) {
      const win = wins[0];
      if (win.minimized || this.manager.active !== win) win.restore();
      else win.minimize();
      return;
    }
    const index = wins.indexOf(this.manager.active);
    wins[(index + 1) % wins.length].restore();
  }
}
