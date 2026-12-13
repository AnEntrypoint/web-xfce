import { el } from "./dom.mjs";
import { openPopup } from "./popup.mjs";
import { craftStatusText, progressOf, progressText } from "./craft-loader.mjs";
import { appForFile } from "./associations.mjs";
import { HOME, TRASH, joinPath, parentOf } from "./vfs.mjs";
import { openSettingsManager } from "./settings-app.mjs";
import { ICON_GLYPH, launcherEntries, showsInXfce } from "./launchers.mjs";

export class Launcher {
  constructor({ manager, apps, live, backend, craft = null }) {
    this.manager = manager;
    this.apps = apps;
    this.live = live;
    this.backend = backend;
    this.craft = craft;
  }

  openFile(name, content = "", path = null) {
    const app = appForFile(name, this.apps);
    if (!app) return null;
    this.open(app.id, { file: name, content, path });
    return app;
  }

  openTerminalWindow(entry) {
    return this.manager.open({ appId: "terminal-window", title: "Terminal", icon: "⌨", width: 720, height: 440, render: (body) => body.append(el("iframe", { class: "web-frame", src: entry.url, title: "Terminal", allow: "clipboard-read; clipboard-write" })) });
  }

  openUrl({ title = "Window", url, width = 800, height = 560, icon = "🪟" }) {
    return this.manager.open({
      title,
      icon,
      width,
      height,
      render: (body) => body.append(el("iframe", { class: "web-frame", src: url, title, allow: "clipboard-read; clipboard-write; fullscreen" })),
    });
  }

  openFinder(app) {
    const input = el("input", { class: "finder-search", type: "search", placeholder: "Search applications", "aria-label": "Search applications" });
    const list = el("div", { class: "finder-list" });
    const launchable = () => this.apps.filter((candidate) => candidate.kind !== "finder" && !candidate.hidden);
    const entries = () => (this.settings ? launcherEntries(this.settings).filter(showsInXfce) : []);
    const paint = () => {
      const query = input.value.trim().toLowerCase();
      const matches = launchable().filter((candidate) => query === "" || candidate.name.toLowerCase().includes(query) || (candidate.categories ?? []).some((category) => category.toLowerCase().includes(query)));
      const matchedEntries = entries().filter((entry) => query === "" || [entry.Name, entry.Comment, entry.Categories, entry.Keywords].some((field) => String(field ?? "").toLowerCase().includes(query)));
      list.replaceChildren(
        ...matchedEntries.map((entry) =>
          el("button", {
            class: "finder-item finder-entry",
            "data-entry": entry.id,
            "data-version": entry.Version ?? "",
            "data-source": entry["X-XFCE-Source"] ?? "",
            "data-mime": entry["X-XFCE-MimeType"] ?? "",
            "data-appstream-ignore": String(entry["X-AppStream-Ignore"] ?? "false").toLowerCase(),
            title: [entry.Comment, entry.Version ? "Desktop entry version " + entry.Version : "", entry["X-XFCE-Source"] ? "From " + entry["X-XFCE-Source"] : ""].filter(Boolean).join("\n"),
            on: { click: () => { this.shell?.launchEntry(entry); finder.close(); } },
          }, el("span", { class: "finder-glyph", text: ICON_GLYPH[entry.Icon] ?? "□" }), el("span", { class: "finder-name", text: entry.Name }), el("span", { class: "finder-cats", text: String(entry.Categories ?? "").replace(/;$/, "").split(";").join(", ") })),
        ),
        ...matches.map((candidate) =>
          el("button", {
            class: "finder-item",
            "data-app": candidate.id,
            on: {
              click: () => {
                this.open(candidate.id);
                finder.close();
              },
            },
          }, el("span", { class: "finder-glyph", text: candidate.icon }), el("span", { class: "finder-name", text: candidate.name }), el("span", { class: "finder-cats", text: (candidate.categories ?? []).join(", ") })),
        ),
      );
    };
    input.addEventListener("input", paint);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") list.querySelector(".finder-item")?.click();
    });
    const finder = this.manager.open({
      appId: app.id,
      title: app.name,
      icon: app.icon,
      width: app.width,
      height: app.height,
      render: (body) => body.append(input, list),
    });
    paint();
    input.focus();
  }

  openEditor(app, { file = "", content = "", path = null } = {}) {
    if (!content && path && this.vfs) content = this.vfs.read(path) ?? "";
    this.manager.open({
      appId: app.id,
      title: file || app.name,
      icon: app.icon,
      width: app.width,
      height: app.height,
      render: (body) => {
        const area = el("textarea", { class: "editor", "aria-label": "Editor", spellcheck: "false" });
        area.value = content;
        area.addEventListener("keydown", (event) => {
          if (!(event.ctrlKey && event.key.toLowerCase() === "s")) return;
          event.preventDefault();
          if (path && this.vfs) {
            this.vfs.write(path, area.value);
            this.announce("Saved " + path);
          } else {
            this.announce("This document has no file to save to");
          }
        });
        body.append(area);
        area.focus();
      },
    });
  }

  openBrowser(app, options = {}) {
    let browserWindow = null;
    const address = el("input", { class: "browser-address", type: "text", "aria-label": "Address", placeholder: "Enter a web address" });
    const frame = el("iframe", { class: "web-frame browser-frame", title: "Page", allow: "clipboard-read; clipboard-write; fullscreen" });
    const history = [];
    let index = -1;
    const load = (text, record = true) => {
      const url = /^[a-z]+:\/\//i.test(text) || text.startsWith("about:") ? text : "https://" + text;
      address.value = url;
      frame.src = url;
      if (browserWindow?.session) browserWindow.session.options.url = url;
      if (record) {
        history.splice(index + 1);
        history.push(url);
        index = history.length - 1;
      }
    };
    const toolbar = el("div", { class: "browser-toolbar" },
      el("button", { class: "browser-back", title: "Back", text: "←", on: { click: () => { if (index > 0) { index -= 1; load(history[index], false); } } } }),
      el("button", { class: "browser-forward", title: "Forward", text: "→", on: { click: () => { if (index < history.length - 1) { index += 1; load(history[index], false); } } } }),
      el("button", { class: "browser-reload", title: "Reload", text: "⟳", on: { click: () => { if (frame.src) frame.src = frame.src; } } }),
      address,
      el("button", { class: "browser-go", title: "Go", text: "Go", on: { click: () => address.value.trim() && load(address.value.trim()) } }),
    );
    address.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && address.value.trim()) load(address.value.trim());
    });
    browserWindow = this.manager.open({ appId: app.id, title: options.title ?? app.name, icon: app.icon, width: 900, height: 600, render: (body) => body.append(toolbar, frame) });
    if (options.url) load(options.url);
    else address.focus();
    return browserWindow;
  }

  openPanel(entry) {
    let frame = null;
    const win = this.manager.open({
      appId: "panel",
      title: entry.title ?? entry.id,
      icon: "▣",
      width: 560,
      height: 420,
      render: (body) => {
        frame = el("iframe", { class: "web-frame panel-frame", title: entry.title ?? entry.id, sandbox: "allow-scripts" });
        if (entry.url) {
          frame.removeAttribute("sandbox");
          frame.src = entry.url;
        } else frame.srcdoc = entry.html ?? "";
        body.append(frame);
      },
    });
    win.panelFrame = frame;
    return win;
  }

  openTaskManager(app) {
    const table = el("div", { class: "taskman-list" });
    let shown = "";
    const paint = () => {
      const current = this.manager.windows.filter((candidate) => candidate !== win);
      const signature = JSON.stringify(current.map((candidate) => [candidate.id, candidate.title, candidate.workspace, candidate.minimized]));
      if (signature === shown) return;
      shown = signature;
      table.replaceChildren(
        ...current
          .map((candidate) =>
            el("div", { class: "taskman-row", "data-window": String(candidate.id) },
              el("span", { class: "taskman-title", text: candidate.title }),
              el("span", { class: "taskman-workspace", text: this.manager.workspaceNames[candidate.workspace] ?? "" }),
              el("span", { class: "taskman-state", text: candidate.minimized ? "minimized" : "running" }),
              el("button", { class: "taskman-end", text: "End Task", on: { click: () => candidate.close() } }),
            ),
          ),
      );
    };
    const win = this.manager.open({ appId: app.id, title: app.name, icon: app.icon, width: 560, height: 340, render: (body) => body.append(table) });
    const listener = () => {
      if (!table.isConnected) {
        this.manager.removeEventListener("change", listener);
        return;
      }
      paint();
    };
    this.manager.addEventListener("change", listener);
    paint();
  }

  openFileManager(app, options = {}) {
    const vfs = this.vfs;
    let cwd = options.path ?? app.path ?? HOME;
    let selected = null;
    const pathBar = el("div", { class: "fm-path", "aria-label": "Location" });
    const list = el("div", { class: "fm-list" });
    const sidebar = el("div", { class: "fm-sidebar" });
    const status = el("div", { class: "fm-status" });
    let managerWindow = null;
    const go = (path) => {
      cwd = path;
      if (managerWindow?.session) managerWindow.session.options.path = path;
      selected = null;
      paint();
    };
    const openEntry = (entry) => {
      if (entry.type === "dir") return go(entry.path);
      const content = vfs.read(entry.path) ?? "";
      if (!this.openFile(entry.name, content, entry.path)) {
        const editor = this.apps.find((candidate) => candidate.kind === "editor");
        if (editor) this.openEditor(editor, { file: entry.name, content, path: entry.path });
      }
    };
    const create = (kind) => {
      const input = el("input", { class: "fm-new", type: "text", "aria-label": kind === "dir" ? "New folder name" : "New file name", value: kind === "dir" ? vfs.uniqueName(cwd, "New Folder") : vfs.uniqueName(cwd, "New File.json") });
      const commit = () => {
        const name = input.value.trim();
        if (!name) return paint();
        try {
          if (kind === "dir") vfs.mkdir(joinPath(cwd, name));
          else vfs.write(joinPath(cwd, name), "");
        } catch (error) {
          this.announce(error.message);
        }
        paint();
      };
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") commit();
        if (event.key === "Escape") paint();
      });
      list.prepend(input);
      input.focus();
      input.select();
    };
    const ZOOM = [25, 38, 50, 75, 100, 150, 200, 400];
    const settingsRef = this.settings;
    const zoomOf = () => Number(/(\d+)_PERCENT/.exec(String(settingsRef?.get("thunar", "last-icon-view-zoom-level") ?? ""))?.[1] ?? 100);
    const applyView = () => {
      list.dataset.view = String(settingsRef?.get("thunar", "last-view") ?? "ThunarIconView");
      list.style.setProperty("--fm-zoom", String(zoomOf() / 100));
    };
    const setZoom = (delta) => {
      const index = Math.max(0, Math.min(ZOOM.length - 1, ZOOM.indexOf(zoomOf()) + delta));
      settingsRef?.set("thunar", "last-icon-view-zoom-level", "THUNAR_ZOOM_LEVEL_" + ZOOM[index] + "_PERCENT");
      applyView();
    };
    const setView = (view) => {
      settingsRef?.set("thunar", "last-view", view);
      applyView();
    };
    const toolbar = el("div", { class: "fm-toolbar" },
      el("button", { class: "fm-view-icon", title: "Icon View", text: "▦", on: { click: () => setView("ThunarIconView") } }),
      el("button", { class: "fm-view-list", title: "List View", text: "☰", on: { click: () => setView("ThunarDetailsView") } }),
      el("button", { class: "fm-view-compact", title: "Compact View", text: "▤", on: { click: () => setView("ThunarCompactView") } }),
      el("button", { class: "fm-zoom-out", title: "Zoom Out", text: "−", on: { click: () => setZoom(-1) } }),
      el("button", { class: "fm-zoom-in", title: "Zoom In", text: "+", on: { click: () => setZoom(1) } }),
      el("button", { class: "fm-up", title: "Open Parent", text: "↑", on: { click: () => go(parentOf(cwd)) } }),
      el("button", { class: "fm-home", title: "Home", text: "⌂", on: { click: () => go(HOME) } }),
      el("button", { class: "fm-new-folder", title: "New Folder", text: "New Folder", on: { click: () => create("dir") } }),
      el("button", { class: "fm-new-file", title: "New File", text: "New File", on: { click: () => create("file") } }),
      el("button", { class: "fm-delete", title: "Move to Trash", text: "Move to Trash", on: { click: () => { if (selected && vfs.trash(selected)) { selected = null; paint(); } } } }),
      pathBar,
    );
    const places = [["Home", HOME], ["Documents", HOME + "/Documents"], ["Music", HOME + "/Music"], ["Pictures", HOME + "/Pictures"], ["Videos", HOME + "/Videos"], ["Downloads", HOME + "/Downloads"], ["Trash", TRASH], ["File System", "/"]];
    sidebar.append(...places.map(([label, target]) => el("button", { class: "fm-place", "data-path": target, text: label, on: { click: () => go(target) } })));
    const paint = () => {
      pathBar.textContent = cwd;
      const entries = vfs.list(cwd);
      list.replaceChildren(
        ...entries.map((entry) =>
          el("button", {
            class: "fm-item" + (entry.type === "dir" ? " fm-dir" : "") + (entry.path === selected ? " selected" : ""),
            "data-name": entry.name,
            on: { click: () => { selected = entry.path; list.querySelectorAll(".fm-item").forEach((node) => node.classList.toggle("selected", node.dataset.name === entry.name)); }, dblclick: () => openEntry(entry) },
          }, el("span", { class: "fm-glyph", text: entry.type === "dir" ? "📁" : "📄" }), el("span", { class: "fm-name", text: entry.name })),
        ),
      );
      status.textContent = entries.length + " items";
    };
    managerWindow = this.manager.open({
      appId: app.id,
      title: "File Manager",
      icon: app.icon ?? "📁",
      width: 720,
      height: 460,
      render: (body) => body.append(toolbar, el("div", { class: "fm-main" }, sidebar, list), status),
    });
    applyView();
    paint();
  }

  openCraft(app, { file } = {}) {
    const query = file ? "?file=" + encodeURIComponent(file) : "";
    const stage = el("div", { class: "craft-stage" });
    const footer = el("div", { class: "craft-status" });
    let frame = null;
    const card = (status) => {
      if (status.state === "downloading") {
        const percent = progressOf(status);
        return el("div", { class: "app-unavailable craft-progress" },
          el("h3", { text: "Loading " + app.name }),
          el("div", { class: "craft-bar" }, el("div", { class: "craft-bar-fill", style: { width: (percent ?? 0) + "%" } })),
          el("p", { class: "craft-progress-text", text: progressText(app.name, status) }),
          el("p", { class: "app-unavailable-detail", text: "Each file is verified against its checksum before it is cached; later opens load from the cache." }),
        );
      }
      if (status.state === "error" || this.craft?.reachable === false) {
        return el("div", { class: "app-unavailable craft-failed" },
          el("h3", { text: app.name + " could not be loaded" }),
          el("p", { class: "app-unavailable-detail", text: this.craft?.error ?? status.error ?? "unknown error" }),
          el("p", { text: "The running build, if any, is unchanged." }),
        );
      }
      return el("div", { class: "app-unavailable craft-waiting" },
        el("h3", { text: app.name + " is starting" }),
        el("p", { text: "Asking " + this.backend.kind + " for the latest " + app.name + " build." }),
      );
    };
    const paint = () => {
      const status = this.craft ? this.craft.status(app.id) : { id: app.id, state: "idle" };
      footer.textContent = this.craft ? craftStatusText(app.name, status) : app.name + ": loader not connected";
      const url = this.craft?.urls.get(app.id);
      if (url && !frame) {
        frame = el("iframe", { class: "web-frame craft-frame", src: url + query, title: app.name, allow: "clipboard-read; clipboard-write; fullscreen" });
        stage.replaceChildren(frame);
      } else if (url && frame && frame.dataset.url !== url) {
        frame.src = url + query;
      }
      if (frame) frame.dataset.url = url;
      if (!frame) stage.replaceChildren(card(status));
    };
    this.manager.open({
      appId: app.id,
      title: app.name,
      icon: app.icon,
      width: app.width,
      height: app.height,
      render: (body) => body.append(stage, footer),
    });
    paint();
    if (this.craft) {
      const listener = (event) => {
        if (!footer.isConnected) {
          this.craft.removeEventListener("change", listener);
          return;
        }
        if (event.detail.app === app.id || event.detail.type === "unreachable" || event.detail.type === "refresh") paint();
      };
      this.craft.addEventListener("change", listener);
      this.craft.open(app.id).then(paint, paint);
    }
  }

  announce(text) {
    if (this.notify) {
      this.notify(text);
      return;
    }
    const toasts = document.getElementById("toasts");
    if (!toasts) return;
    const toast = el("div", { class: "toast", text });
    toasts.append(toast);
    setTimeout(() => toast.remove(), 4000);
  }

  find(id) {
    return this.apps.find((app) => app.id === id);
  }

  open(id, options = {}) {
    const app = this.find(id);
    if (!app) return;
    if (id !== "interface") {
      const keep = {};
      for (const key of ["file", "path", "pane", "run", "url"]) if (options[key] !== undefined && options[key] !== null) keep[key] = options[key];
      this.manager.nextSession = { appId: id, options: keep };
    }
    if (app.kind === "craft") this.openCraft(app, options);
    else if (app.kind === "editor") this.openEditor(app, options);
    else if (app.kind === "finder") this.openFinder(app);
    else if (app.kind === "taskmanager") this.openTaskManager(app);
    else if (app.kind === "browser") this.openBrowser(app, options);
    else if (app.kind === "settings") openSettingsManager({ manager: this.manager, settings: this.settings, app, pane: options.pane });
    else if (app.kind === "filemanager") this.openFileManager(app, options);
    else if (app.kind === "unavailable") this.announce(app.name + " is not in the web build yet (stage 3 apps)");
    else this.openWeb(app, options);
    this.manager.nextSession = null;
  }

  openWeb(app, options = {}) {
    this.manager.open({
      appId: app.id,
      title: app.name,
      icon: app.icon,
      width: app.width,
      height: app.height,
      render: (body) =>
        body.append(
          el("iframe", {
            class: "web-frame",
            src: options.run ? this.backend.terminalUrl(options.run) : this.backend.appUrl(app),
            title: app.name,
            allow: "clipboard-read; clipboard-write; fullscreen",
          }),
        ),
    });
  }

  showMenu(anchor) {
    const group = (kind) => this.apps.filter((app) => (app.kind ?? "web") === kind).map((app) => ({ label: app.icon + "  " + app.name, action: () => this.open(app.id) }));
    openPopup({
      anchor,
      items: [
        { header: "Web and Thebird" },
        ...group("web"),
        { separator: true },
        { header: "Artcraft" },
        ...group("craft"),
        { separator: true },
        { header: "System" },
        ...["finder", "filemanager", "taskmanager", "settings", "browser"].flatMap((kind) => group(kind)),
        ...(this.thebird?.interfaces.size ? [{ separator: true }, { header: "Thebird" }, ...this.thebird.menuItems()] : []),
      ],
    });
  }
}