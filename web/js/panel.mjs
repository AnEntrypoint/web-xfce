import { el } from "./dom.mjs";
import { plugins, valueOf } from "./settings.mjs";

const ICON_GLYPH = {
  "org.xfce.terminalemulator": "⌨",
  "org.xfce.filemanager": "\u{1F5C0}",
  "org.xfce.webbrowser": "\u{1F310}",
  "org.xfce.appfinder": "\u{1F50D}",
};

const TRAY_GLYPH = { blueman: "B", "nm-applet": "\u25C9" };

const pad = (value) => String(value).padStart(2, "0");

export class Panels {
  constructor({ top, dock, settings, manager, shell, craft = null }) {
    this.craft = craft;
    this.top = top;
    this.dock = dock;
    this.settings = settings;
    this.manager = manager;
    this.shell = shell;
    this.launchers = new Map((settings.launchers ?? []).map((entry) => [entry.id, entry]));
    this.topPlugins = plugins(settings, "panel-1");
    this.dockPlugins = plugins(settings, "panel-2");
    this.autohide = Number(valueOf(settings, "xfce4-panel", "panels/panel-2/autohide-behavior", 0)) === 1;
    this.dockSize = Number(valueOf(settings, "xfce4-panel", "panels/panel-2/size", 48));
    this.topSize = Number(valueOf(settings, "xfce4-panel", "panels/panel-1/size", 26));
    this.renderTop();
    this.renderDock();
    manager.addEventListener("change", () => this.refresh());
    setInterval(() => this.tick(), 1000);
    this.tick();
  }

  renderTop() {
    this.top.style.height = this.topSize + "px";
    const nodes = this.topPlugins.map((plugin) => {
      const node = this.topNode(plugin);
      if (node) node.dataset.plugin = plugin.name;
      return node;
    });
    this.top.replaceChildren(...nodes.filter(Boolean), this.craftNode());
    this.refresh();
  }

  craftNode() {
    this.craftButton = el("button", { class: "craft-indicator", hidden: "" });
    this.craftButton.addEventListener("click", () => {
      const ready = this.craft?.all().find((status) => status.updateReady);
      if (ready) this.craft.switch(ready.id).catch((error) => this.shell.notify(error.message));
    });
    this.craft?.addEventListener("change", () => this.paintCraft());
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

  topNode(plugin) {
    if (plugin.name === "applicationsmenu") {
      const button = el("button", { class: "app-menu-button", text: "Applications", title: "Applications" });
      button.addEventListener("click", () => this.shell.openApplicationsMenu(button));
      this.shell.applicationsButton = button;
      return button;
    }
    if (plugin.name === "tasklist") { this.taskList = el("div", { class: "tasks" }); return this.taskList; }
    if (plugin.name === "pager") { this.pager = el("div", { class: "pager" }); return this.pager; }
    if (plugin.name === "systray") {
      const known = String(valueOf(this.settings, "xfce4-panel", "plugins/plugin-" + plugin.id + "/known-items", "")).split(",").map((item) => item.trim()).filter(Boolean);
      return el("div", { class: "systray" }, ...known.map((name) => el("span", { class: "tray-item", title: name, text: TRAY_GLYPH[name] ?? "□" })));
    }
    if (plugin.name === "clock") { this.clock = el("time", { class: "clock" }); return this.clock; }
    if (plugin.name === "actions") {
      const button = el("button", { class: "actions-button", title: "Session", text: "⏻" });
      button.addEventListener("click", () => this.shell.notify("Session actions arrive in stage 2"));
      return button;
    }
    if (plugin.name === "separator") return el("span", { class: "separator" });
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
    if (this.autohide) {
      window.addEventListener("pointermove", (event) => {
        const near = window.innerHeight - event.clientY < 6;
        this.dock.classList.toggle("shown", near);
      });
      this.dock.addEventListener("pointerenter", () => this.dock.classList.add("shown"));
      this.dock.addEventListener("pointerleave", () => this.dock.classList.remove("shown"));
    }
  }

  dockNode(plugin) {
    if (plugin.name === "showdesktop") {
      const button = el("button", { class: "dock-button", title: "Show desktop", text: "▭" });
      button.addEventListener("click", () => this.manager.showDesktop());
      return button;
    }
    if (plugin.name === "separator") return el("span", { class: "separator" });
    if (plugin.name === "directorymenu") {
      const button = el("button", { class: "dock-button", title: "Home", text: "\u{1F5C0}" });
      button.addEventListener("click", () => this.shell.runExec("exo-open --launch FileManager"));
      return button;
    }
    if (plugin.name === "launcher") {
      const entry = [...this.launchers.values()].find((candidate) => plugin.items.some((file) => candidate.file.endsWith("/" + file)));
      if (!entry) return null;
      const button = el("button", { class: "dock-button", title: entry.Name, text: ICON_GLYPH[entry.Icon] ?? "□" });
      button.addEventListener("click", () => this.shell.runExec(entry.Exec));
      return button;
    }
    return null;
  }

  refresh() {
    if (this.taskList) {
      this.taskList.replaceChildren(...this.manager.windows.filter((win) => win.workspace === this.manager.currentWorkspace).map((win) => {
        const classes = ["task"];
        if (win === this.manager.active && !win.minimized) classes.push("task-active");
        if (win.minimized) classes.push("task-minimized");
        const button = el("button", { class: classes.join(" "), title: win.title, text: (win.icon ? win.icon + " " : "") + win.title });
        button.addEventListener("click", () => this.toggle(win));
        return button;
      }));
    }
    if (this.pager) {
      this.pager.replaceChildren(...this.manager.workspaceNames.map((name, index) => {
        const button = el("button", { class: "pager-cell" + (index === this.manager.currentWorkspace ? " pager-active" : ""), title: name, text: String(index + 1) });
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

  toggle(win) {
    if (win.minimized || this.manager.active !== win) win.restore();
    else win.minimize();
  }
}
