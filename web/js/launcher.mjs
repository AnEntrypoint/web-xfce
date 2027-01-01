import { counted, el } from "./dom.mjs";
import { engineFrame, seatOf } from "./engine-frame.mjs";
import { seatEngineFrame } from "./engine-seat.mjs";
import { seatFrame } from "./freefall/seats.mjs";
import { openPopup } from "./popup.mjs";
import { craftStatusText, progressOf, progressText } from "./craft-loader.mjs";
import { appForFile } from "./associations.mjs";
import { HOME, TRASH, joinPath, parentOf, baseName } from "./vfs.mjs";
import { openSettingsManager } from "./settings-app.mjs";
import { attachCraftFiles, installFileDrag } from "./craft-files.mjs";
import { WORKSPACE } from "./workspace-fs.mjs";
import { ICON_GLYPH, launcherEntries, showsInXfce } from "./launchers.mjs";
import { KEYS, storage as sandboxStorage, openPicker } from "./sandbox.mjs";

const commandUrl = (page, command) => {
  const url = new URL(page, window.location.href);
  url.searchParams.set("run", command);
  return url.href;
};

export class Launcher {
  constructor({ manager, apps, backend, freddie, craft = null }) {
    this.manager = manager;
    this.apps = apps;
    this.backend = backend;
    this.freddie = freddie;
    this.craft = craft;
  }

  openFile(name, content = "", path = null) {
    const app = appForFile(name, this.apps);
    if (!app) return null;
    if (app.kind === "craft") this.open(app.id, { path: path ?? WORKSPACE + "/" + name, bytes: path ? null : new TextEncoder().encode(content) });
    else this.open(app.id, { file: name, content, path });
    return app;
  }

  openTerminalWindow(entry) {
    return this.manager.open({ appId: "terminal-window", title: "Terminal", icon: "⌨", width: 720, height: 440, render: (body) => body.append(seatFrame(el("iframe", { class: "web-frame", src: this.backend.scope(entry.url), title: "Terminal", allow: "clipboard-read; clipboard-write" }))) });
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
    let editorWindow = null;
    let savedPath = path;
    let savedText = content;
    const name = () => (savedPath ? baseName(savedPath) : file || app.name);
    const area = el("textarea", { class: "editor", "aria-label": "Editor", spellcheck: "false" });
    area.value = content;
    const mark = () => editorWindow?.setTitle(name() + (area.value !== savedText ? " *" : ""));
    const saveTo = async (target) => {
      const text = area.value;
      try {
        await this.vfs.write(target, text);
      } catch (error) {
        this.announce(error.message);
        return false;
      }
      savedPath = target;
      savedText = text;
      if (editorWindow?.session) editorWindow.session.options.path = target;
      this.announce("Saved " + target);
      mark();
      return true;
    };
    const saveBar = el("div", { class: "editor-save-bar", hidden: "" });
    const saveInput = el("input", { class: "editor-save-path", type: "text", "aria-label": "Save as" });
    const closeBar = () => {
      saveBar.hidden = true;
      area.focus();
    };
    const saveAsTyped = async () => {
      const target = saveInput.value.trim();
      if (target && (await saveTo(target))) closeBar();
    };
    saveInput.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeBar();
      if (event.key !== "Enter") return;
      event.preventDefault();
      saveAsTyped();
    });
    saveBar.append(el("span", { text: "Save as " }), saveInput, el("button", { class: "editor-save-confirm", text: "Save", on: { click: () => saveAsTyped() } }));
    const saveAs = () => {
      saveInput.value = savedPath ?? HOME + "/Documents/" + (file || "untitled.txt");
      saveBar.hidden = false;
      saveInput.focus();
      saveInput.select();
    };
    const save = () => (savedPath && this.vfs ? saveTo(savedPath) : saveAs());
    area.addEventListener("input", mark);
    area.addEventListener("keydown", (event) => {
      if (!(event.ctrlKey && event.key.toLowerCase() === "s")) return;
      event.preventDefault();
      if (event.shiftKey) saveAs();
      else save();
    });
    const toolbar = el("div", { class: "editor-toolbar" },
      el("button", { class: "editor-save", text: "Save", on: { click: save } }),
      el("button", { class: "editor-save-as", text: "Save As…", on: { click: saveAs } }),
    );
    editorWindow = this.manager.open({
      appId: app.id,
      title: file || app.name,
      icon: app.icon,
      width: app.width,
      height: app.height,
      render: (body) => {
        body.append(toolbar, saveBar, area);
        area.focus();
      },
    });
    editorWindow.saveEditor = save;
    return editorWindow;
  }

  openBrowser(app, options = {}) {
    const readBookmarks = () => JSON.parse(sandboxStorage.getItem(KEYS.bookmarks) ?? "[]");
    const writeBookmarks = (marks) => sandboxStorage.setItem(KEYS.bookmarks, JSON.stringify(marks));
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
      el("button", { class: "browser-back", title: "Back", "aria-label": "Back", text: "←", on: { click: () => { if (index > 0) { index -= 1; load(history[index], false); } } } }),
      el("button", { class: "browser-forward", title: "Forward", "aria-label": "Forward", text: "→", on: { click: () => { if (index < history.length - 1) { index += 1; load(history[index], false); } } } }),
      el("button", { class: "browser-reload", title: "Reload", "aria-label": "Reload", text: "⟳", on: { click: () => { if (frame.src) frame.src = frame.src; } } }),
      address,
      el("button", { class: "browser-go", title: "Go", text: "Go", on: { click: () => address.value.trim() && load(address.value.trim()) } }),
      el("button", { class: "browser-bookmark", title: "Bookmark this page", "aria-label": "Bookmark this page", text: "★", on: { click: () => { if (address.value) { const marks = readBookmarks(); if (!marks.includes(address.value)) writeBookmarks([...marks, address.value]); this.announce("Bookmarked " + address.value); } } } }),
      el("button", { class: "browser-bookmarks", title: "Bookmarks", "aria-label": "Bookmarks", "aria-haspopup": "menu", "aria-expanded": "false", text: "☰", on: { click: (event) => { const marks = readBookmarks(); openPopup({ anchor: event.currentTarget, items: marks.length ? marks.map((mark) => ({ label: mark, action: () => load(mark) })) : [{ label: "No bookmarks yet", action: () => {} }] }); } } }),
      el("button", { class: "browser-external", title: "Open in a browser tab", "aria-label": "Open in a browser tab", text: "↗", on: { click: () => address.value && window.open(address.value, "_blank", "noopener") } }),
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
          frame.src = this.backend.scope(entry.url);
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
              el("button", { class: "taskman-switch", text: "Switch To", on: { click: () => this.manager.focus(candidate) } }),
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

  openServers(app) {
    const host = this.thebird;
    const list = el("div", { class: "servers-list" });
    const paint = () => {
      const servers = [...host.interfaces.values()].filter((entry) => entry.kind === "webserver");
      list.replaceChildren(...(servers.length
        ? servers.map((entry) =>
            el("div", { class: "servers-row", "data-interface": entry.id },
              el("span", { class: "servers-title", text: entry.title ?? entry.id }),
              el("span", { class: "servers-url", text: entry.url ?? "" }),
              el("button", { class: "servers-open", text: "Open", on: { click: () => host.openInterface(entry.id) } }),
              el("button", { class: "servers-stop", text: "Stop", on: { click: () => host.command(entry.id, "close").catch((error) => this.announce(error.message)) } })))
        : [el("div", { class: "servers-empty", text: "No server is listening. One started in a terminal appears here by itself." })]));
    };
    const live = () => {
      if (!list.isConnected) host.removeEventListener("change", live);
      else paint();
    };
    this.manager.open({ appId: app.id, title: app.name, icon: app.icon, width: app.width, height: app.height, render: (body) => body.append(list) });
    host.addEventListener("change", live);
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
    const main = el("div", { class: "fm-main", tabindex: "0", role: "group", "aria-label": "Files" }, sidebar, list);
    let managerWindow = null;
    let shown = new Map();
    const go = (path) => {
      cwd = path;
      if (managerWindow?.session) managerWindow.session.options.path = path;
      selected = null;
      paint();
    };
    const select = (entry) => {
      selected = entry.path;
      list.querySelectorAll(".fm-item").forEach((node) => node.classList.toggle("selected", node.dataset.path === entry.path));
    };
    const openEntry = (entry) => {
      if (entry.type === "dir") return go(entry.path);
      return this.openPath(entry.path);
    };
    const create = (kind) => {
      const input = el("input", { class: "fm-new", type: "text", "aria-label": kind === "dir" ? "New folder name" : "New file name", value: kind === "dir" ? vfs.uniqueName(cwd, "New Folder") : vfs.uniqueName(cwd, "New File.json") });
      const commit = () => {
        const name = input.value.trim();
        if (!name) return paint();
        try {
          if (kind === "dir") {
            vfs.mkdir(joinPath(cwd, name));
            selected = joinPath(cwd, name);
          }
          else vfs.write(joinPath(cwd, name), "").catch((error) => this.announce(error.message));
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
    const inTrash = () => cwd === TRASH || cwd.startsWith(TRASH + "/");
    const failing = (action) => {
      try {
        return action();
      } catch (error) {
        this.announce(error.message);
        return null;
      }
    };
    const removeSelected = (permanent = false) => {
      if (!selected) return;
      (inTrash() || permanent ? vfs.remove(selected) : vfs.trash(selected)).catch((error) => this.announce(error.message));
      selected = null;
      paint();
    };
    const stash = (cut) => {
      if (!selected) return;
      this.fileClipboard = { path: selected, cut };
      this.announce((cut ? "Cut " : "Copied ") + baseName(selected));
    };
    const paste = () => {
      const board = this.fileClipboard;
      if (!board || !vfs.exists(board.path)) return;
      const target = failing(() => (board.cut ? vfs.move(board.path, cwd) : vfs.copy(board.path, cwd)));
      if (board.cut && target) this.fileClipboard = null;
      selected = target ?? selected;
      paint();
    };
    const restore = () => {
      if (!selected || !inTrash()) return;
      failing(() => vfs.restore(selected));
      selected = null;
      paint();
    };
    const rename = () => {
      const node = selected && [...list.querySelectorAll(".fm-item")].find((item) => item.dataset.name === baseName(selected));
      if (!node) return;
      const name = node.querySelector(".fm-name");
      const input = el("input", { class: "fm-rename-input", type: "text", "aria-label": "New name", value: baseName(selected) });
      const commit = () => {
        const next = input.value.trim();
        if (next && next !== baseName(selected)) selected = failing(() => vfs.rename(selected, next)) ?? selected;
        paint();
      };
      input.addEventListener("keydown", (event) => {
        event.stopPropagation();
        if (event.key === "Enter") commit();
        if (event.key === "Escape") paint();
      });
      input.addEventListener("click", (event) => event.stopPropagation());
      name.replaceWith(input);
      input.focus();
      input.select();
    };
    const ARROWS = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
    const keys = (event) => {
      if (event.target.closest?.("input")) return;
      const key = event.key.toLowerCase();
      const item = event.target.closest?.(".fm-item");
      const items = [...list.querySelectorAll(".fm-item")];
      const at = items.indexOf(item);
      if (event.key === "Enter" && item) openEntry(shown.get(item.dataset.path));
      else if (ARROWS[event.key] && items.length) items[Math.max(0, Math.min(items.length - 1, at < 0 ? 0 : at + ARROWS[event.key]))].focus();
      else if ((event.key === "Home" || event.key === "End") && items.length) items[event.key === "Home" ? 0 : items.length - 1].focus();
      else if (event.key === "F2") rename();
      else if (event.ctrlKey && key === "c") stash(false);
      else if (event.ctrlKey && key === "x") stash(true);
      else if (event.ctrlKey && key === "v") paste();
      else if (event.key === "Delete") removeSelected(event.shiftKey);
      else if (event.key === "Backspace") go(parentOf(cwd));
      else return;
      event.preventDefault();
    };
    const itemMenu = (event, entry) => {
      event.preventDefault();
      event.stopPropagation();
      selected = entry.path;
      paint();
      openPopup({
        x: event.clientX,
        y: event.clientY,
        items: [
          { label: "Open", action: () => openEntry(entry) },
          { label: "Rename", action: () => rename() },
          { label: "Copy", action: () => stash(false) },
          { label: "Cut", action: () => stash(true) },
          { label: "Paste", action: () => paste() },
          { separator: true },
          ...(inTrash() ? [{ label: "Restore", action: () => restore() }, { label: "Delete Permanently", action: () => removeSelected(true) }] : [{ label: "Move to Trash", action: () => removeSelected() }]),
        ],
      });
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
      el("button", { class: "fm-view-icon", title: "Icon View", "aria-label": "Icon View", text: "▦", on: { click: () => setView("ThunarIconView") } }),
      el("button", { class: "fm-view-list", title: "List View", "aria-label": "List View", text: "☰", on: { click: () => setView("ThunarDetailsView") } }),
      el("button", { class: "fm-view-compact", title: "Compact View", "aria-label": "Compact View", text: "▤", on: { click: () => setView("ThunarCompactView") } }),
      el("button", { class: "fm-zoom-out", title: "Zoom Out", "aria-label": "Zoom Out", text: "−", on: { click: () => setZoom(-1) } }),
      el("button", { class: "fm-zoom-in", title: "Zoom In", "aria-label": "Zoom In", text: "+", on: { click: () => setZoom(1) } }),
      el("button", { class: "fm-up", title: "Open Parent", "aria-label": "Open Parent", text: "↑", on: { click: () => go(parentOf(cwd)) } }),
      el("button", { class: "fm-home", title: "Home", "aria-label": "Home", text: "⌂", on: { click: () => go(HOME) } }),
      el("button", { class: "fm-new-folder", title: "New Folder", text: "New Folder", on: { click: () => create("dir") } }),
      el("button", { class: "fm-new-file", title: "New File", text: "New File", on: { click: () => create("file") } }),
      el("button", { class: "fm-delete", title: "Move to Trash", text: "Move to Trash", on: { click: () => removeSelected() } }),
      el("button", { class: "fm-rename", title: "Rename (F2)", text: "Rename", on: { click: () => rename() } }),
      el("button", { class: "fm-copy", title: "Copy (Ctrl+C)", text: "Copy", on: { click: () => stash(false) } }),
      el("button", { class: "fm-cut", title: "Cut (Ctrl+X)", text: "Cut", on: { click: () => stash(true) } }),
      el("button", { class: "fm-paste", title: "Paste (Ctrl+V)", text: "Paste", on: { click: () => paste() } }),
      el("button", { class: "fm-restore", title: "Restore", text: "Restore", on: { click: () => restore() } }),
      el("button", { class: "fm-empty-trash", title: "Empty Trash", text: "Empty Trash", on: { click: () => { vfs.emptyTrash().catch((error) => this.announce(error.message)); go(cwd); } } }),
      pathBar,
    );
    const places = [["Home", HOME], ["Workspace", WORKSPACE], ["Documents", HOME + "/Documents"], ["Music", HOME + "/Music"], ["Pictures", HOME + "/Pictures"], ["Videos", HOME + "/Videos"], ["Downloads", HOME + "/Downloads"], ["Trash", TRASH], ["File System", "/"]];
    sidebar.append(...places.map(([label, target]) => el("button", { class: "fm-place", "data-path": target, text: label, on: { click: () => go(target) } })));
    const paint = () => {
      pathBar.textContent = cwd;
      const entries = vfs.list(cwd);
      const refocus = document.activeElement === main || list.contains(document.activeElement);
      shown = new Map(entries.map((entry) => [entry.path, entry]));
      list.replaceChildren(
        ...entries.map((entry) => {
          const node = el("button", {
            class: "fm-item" + (entry.type === "dir" ? " fm-dir" : "") + (entry.path === selected ? " selected" : ""),
            "data-name": entry.name,
            "data-path": entry.path,
            on: { contextmenu: (event) => itemMenu(event, entry), focus: () => select(entry), click: () => select(entry), dblclick: () => openEntry(entry) },
          }, el("span", { class: "fm-glyph", text: entry.type === "dir" ? (entry.link ? "🔗" : "📁") : "📄" }), el("span", { class: "fm-name", text: entry.name }));
          if (entry.type === "file") installFileDrag(node, entry.path);
          return node;
        }),
      );
      status.textContent = counted(entries.length, "item");
      if (refocus) (list.querySelector(".fm-item.selected") ?? list.querySelector(".fm-item") ?? main).focus();
      toolbar.querySelector(".fm-restore").hidden = !inTrash();
      toolbar.querySelector(".fm-empty-trash").hidden = !inTrash();
      const remove = toolbar.querySelector(".fm-delete");
      remove.textContent = remove.title = inTrash() ? "Delete Permanently" : "Move to Trash";
    };
    managerWindow = this.manager.open({
      appId: app.id,
      title: "File Manager",
      icon: app.icon ?? "📁",
      width: 720,
      height: 460,
      render: (body) => {
        main.addEventListener("keydown", keys);
        body.append(toolbar, main, status);
      },
    });
    applyView();
    paint();
    const live = () => {
      if (!list.isConnected) {
        vfs.removeEventListener("change", live);
        return;
      }
      if (list.querySelector(".fm-rename-input, .fm-new")) return;
      paint();
    };
    vfs.addEventListener("change", live);
  }

  openPath(path) {
    const vfs = this.vfs;
    if (vfs.isDir(path)) return this.open("filemanager", { path });
    const name = baseName(path);
    const app = appForFile(name, this.apps);
    if (app && app.kind !== "editor") {
      this.open(app.id, { path });
      return app;
    }
    const editor = app ?? this.apps.find((candidate) => candidate.kind === "editor");
    if (!editor) return null;
    vfs.readText(path).then((content) => this.openEditor(editor, { file: name, content, path }), (error) => this.announce(error.message));
    return editor;
  }

  openCraft(app, { path = null, bytes = null } = {}) {
    const query = "?control&host=parent";
    let files = null;
    const stage = el("div", { class: "craft-stage" });
    const footer = el("div", { class: "craft-status" });
    let frame = null;
    let checked = false;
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
      const url = checked ? this.craft?.urls.get(app.id) : undefined;
      if (url && !frame) {
        frame = el("iframe", { class: "web-frame craft-frame", src: url + query, title: app.name, allow: "clipboard-read; clipboard-write; fullscreen", "data-craft": app.id });
        stage.replaceChildren(frame);
        files?.adopt(frame);
      } else if (url && frame && frame.dataset.url !== url) {
        frame.src = url + query;
      }
      if (frame && url) frame.dataset.url = url;
      if (!frame) stage.replaceChildren(card(status));
    };
    const craftWindow = this.manager.open({
      appId: app.id,
      title: app.name,
      icon: app.icon,
      width: app.width,
      height: app.height,
      render: (body) => body.append(stage, footer),
    });
    files = attachCraftFiles({
      app,
      win: craftWindow,
      stage,
      vfs: this.vfs,
      notify: (text) => this.announce(text),
      handoff: (name, data) => {
        const other = appForFile(name, this.apps);
        if (other) this.open(other.id, { path: WORKSPACE + "/" + name, bytes: data });
      },
    });
    craftWindow.craftFiles = files;
    const previousClose = craftWindow.onClose;
    craftWindow.onClose = (closing, options) => {
      files.close();
      previousClose?.(closing, options);
    };
    if (path) files.open(path, bytes);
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
      this.craft.open(app.id).then(() => {
        checked = true;
        paint();
      }, paint);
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
    else if (app.kind === "servers") this.openServers(app);
    else if (app.kind === "browser") this.openBrowser(app, options);
    else if (app.kind === "freddie") this.openFreddie(app);
    else if (app.kind === "freefall") this.freefall.open(app);
    else if (app.kind === "settings") openSettingsManager({ manager: this.manager, settings: this.settings, app, pane: options.pane, agentFrame: () => engineFrame(this.backend.rootUrl()) });
    else if (app.kind === "filemanager") this.openFileManager(app, options);
    else if (app.kind === "unavailable") this.announce(app.name + " is not in the web build yet (stage 3 apps)");
    else this.openWeb(app, options);
    this.manager.nextSession = null;
  }

  openFreddie(app) {
    const frame = () => el("iframe", { class: "web-frame", src: this.freddie.appUrl(app), title: app.name, allow: "clipboard-read; clipboard-write; fullscreen" });
    const pageFrame = () => el("iframe", { class: "web-frame", src: this.freddie.uiUrl, title: app.name, "data-freddie-ui": "1", allow: "clipboard-read; clipboard-write; fullscreen" });
    const missing = () =>
      el("div", { class: "app-unavailable freddie-missing" },
        el("h3", { text: "Freddie is not running" }),
        el("p", { class: "app-unavailable-detail", text: "No Freddie host answered at " + this.freddie.url + ". Start one, then reopen this window:" }),
        el("pre", { class: "app-unavailable-detail", text: this.freddie.start }));
    this.manager.open({
      appId: app.id,
      title: app.name,
      icon: app.icon,
      width: app.width,
      height: app.height,
      render: (body) => {
        if (this.freddie.inPage) {
          this.freddieHost?.warm();
          body.append(pageFrame());
        }
        else this.freddie.reachable().then((up) => body.append(up ? frame() : missing()));
      },
    });
  }

  openEngineWindow(app) {
    const frame = engineFrame(this.backend.rootUrl());
    let seat = null;
    let stopAdopting = null;
    const win = this.manager.open({ appId: app.id, title: app.name, icon: app.icon, width: app.width, height: app.height, onClose: () => { stopAdopting?.(); seat?.release(); } });
    seat = seatEngineFrame(frame, win);
    win.engineView = seat;
    stopAdopting = this.thebird?.adopt(frame);
    return win;
  }

  openWeb(app, options = {}) {
    const run = options.run ?? app.run;
    if (!run && this.backend.appUrl(app) === this.backend.rootUrl() && !seatOf(engineFrame(this.backend.rootUrl()))) return this.openEngineWindow(app);
    this.manager.open({
      appId: app.id,
      title: app.name,
      icon: app.icon,
      width: app.width,
      height: app.height,
      render: (body) => {
        const frame = el("iframe", {
          class: "web-frame",
          src: options.run ? this.backend.terminalUrl(options.run) : app.run ? commandUrl(this.backend.appUrl(app), app.run) : this.backend.appUrl(app),
          title: app.name,
          allow: "clipboard-read; clipboard-write; fullscreen",
        });
        const backendPage = run || this.backend.appUrl(app) === this.backend.rootUrl();
        body.append(backendPage ? seatFrame(frame) : frame);
      },
    });
  }

  showMenu(anchor) {
    const group = (kind) => this.apps.filter((app) => (app.kind ?? "web") === kind).map((app) => ({ label: app.icon + "  " + app.name, action: () => this.open(app.id) }));
    openPopup({
      anchor,
      items: [
        { header: "Web and Terminal" },
        ...group("web"),
        ...group("freddie"),
        { separator: true },
        { header: "Artcraft" },
        ...group("craft"),
        { separator: true },
        { header: "System" },
        ...["finder", "filemanager", "editor", "taskmanager", "servers", "settings", "browser"].flatMap((kind) => group(kind)),
        ...(this.thebird?.interfaces.size ? [{ separator: true }, { header: "Terminal" }, ...this.thebird.menuItems()] : []),
        { separator: true },
        { label: "⇄  Switch sandbox…", action: () => openPicker() },
      ],
    });
  }
}
