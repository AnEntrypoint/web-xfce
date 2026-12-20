import { counted, el } from "./dom.mjs";
import { openPopup } from "./popup.mjs";
import { HOME, TRASH, joinPath, baseName } from "./vfs.mjs";
import { parseChord, keyNames, sameMods } from "./keyboard.mjs";
import { KEYS, storage as sandboxStorage } from "./sandbox.mjs";

const WALLPAPERS = ["wallpaper-xfce", "wallpaper-dusk", "wallpaper-slate"];
const COLUMN = 81;
const ROW = 108;
const ORIGIN = { x: 8, y: 0 };

export class Desktop {
  constructor({ root, iconsElement, launcher, apps, layout = [], manager = null, settings = null, events = null }) {
    this.events = events;
    this.root = root;
    this.iconsElement = iconsElement;
    this.launcher = launcher;
    this.apps = apps;
    this.layout = layout;
    this.manager = manager;
    this.settings = settings;
    this.selection = new Set();
    this.vfs = launcher.vfs ?? null;
    this.showHidden = false;
    this.clipboard = null;
    this.wallpaper = Math.max(0, WALLPAPERS.indexOf(sandboxStorage.getItem(KEYS.wallpaper)));
    this.applyWallpaper();
    this.renderIcons();
    this.vfs?.addEventListener("change", () => {
      if (!this.iconsElement.querySelector(".desk-rename")) this.renderIcons();
    });
    root.addEventListener("contextmenu", (event) => this.onContextMenu(event));
    root.addEventListener("pointerdown", (event) => {
      if (event.target === root || event.target === iconsElement) {
        this.select(null);
        this.manager?.blur();
      }
    });
    root.addEventListener("wheel", (event) => {
      if (!this.manager?.scrollWorkspaces || event.target.closest(".window")) return;
      this.manager.switchRelative(event.deltaY > 0 ? 1 : -1);
    });
    if (settings) window.addEventListener("keydown", (event) => this.accelerators(event));
  }

  visible() {
    return this.apps.filter((app) => !app.hidden);
  }

  cells() {
    const placed = new Map();
    for (const entry of this.layout) placed.set(entry.id, { row: entry.row, col: entry.col });
    const taken = new Set([...placed.values()].map((cell) => cell.row + "," + cell.col));
    const rows = Math.max(1, Math.floor(Math.min(this.iconsElement.clientHeight || Infinity, window.innerHeight - 26) / ROW));
    const cols = Math.max(1, Math.floor(((this.iconsElement.clientWidth || window.innerWidth) - ORIGIN.x) / COLUMN));
    this.rowCount = rows;
    const free = () => {
      for (let col = 0; ; col += 1) for (let row = 0; row < rows; row += 1) if (!taken.has(row + "," + col)) return { row, col };
    };
    for (const [id, cell] of placed) {
      if (cell.row < rows && cell.col < cols) continue;
      taken.delete(cell.row + "," + cell.col);
      const moved = free();
      placed.set(id, moved);
      taken.add(moved.row + "," + moved.col);
    }
    let next = 0;
    for (const app of this.visible()) {
      if (app.desktop && placed.has(app.desktop)) continue;
      const across = Math.min(8, cols);
      while (taken.has(Math.floor(next / across) + "," + (next % across))) next += 1;
      placed.set(app.id, { row: Math.floor(next / across), col: next % across });
      taken.add(Math.floor(next / across) + "," + (next % across));
      next += 1;
    }
    return placed;
  }

  renderIcons() {
    const cells = this.cells();
    this.iconsElement.replaceChildren(
      ...this.visible().map((app) => {
        const cell = cells.get(app.desktop ? app.desktop : app.id) ?? cells.get(app.id);
        return el(
          "button",
          {
            class: "desk-icon",
            title: app.name,
            "data-app": app.id,
            style: cell ? { left: ORIGIN.x + cell.col * COLUMN + "px", top: ORIGIN.y + cell.row * ROW + "px" } : undefined,
            on: {
              pointerdown: (event) => {
                event.stopPropagation();
                this.select(app.id);
              },
              dblclick: () => {
                this.events?.emit("icon.launched", app.id);
                this.launcher.open(app.id);
              },
            },
          },
          el("span", { class: "desk-glyph", text: app.icon }),
          el("span", { class: "desk-label", text: app.name }),
        );
      }),
    );
    if (this.vfs) this.renderFiles(cells);
    this.paintSelection();
  }

  desktopDir() {
    return HOME + "/Desktop";
  }

  fileEntries() {
    return this.vfs.list(this.desktopDir()).filter((entry) => this.showHidden || !entry.name.startsWith("."));
  }

  renderFiles(cells) {
    const taken = new Set([...cells.values()].map((cell) => cell.row + "," + cell.col));
    let next = 0;
    for (const entry of this.fileEntries()) {
      const rowCount = this.rowCount ?? 7;
      while (taken.has((next % rowCount) + "," + (3 + Math.floor(next / rowCount)))) next += 1;
      const row = next % rowCount;
      const col = 3 + Math.floor(next / rowCount);
      taken.add(row + "," + col);
      next += 1;
      this.iconsElement.append(
        el("button", {
          class: "desk-icon desk-file" + (entry.type === "dir" ? " desk-folder" : ""),
          title: entry.name,
          "data-file": entry.path,
          "data-app": entry.path,
          style: { left: ORIGIN.x + col * COLUMN + "px", top: ORIGIN.y + row * ROW + "px" },
          on: {
            pointerdown: (event) => {
              event.stopPropagation();
              this.select(entry.path);
            },
            dblclick: () => this.openFileIcon(entry),
          },
        }, el("span", { class: "desk-glyph", text: entry.type === "dir" ? "📁" : "📄" }), el("span", { class: "desk-label", text: entry.name })),
      );
    }
  }

  openFileIcon(entry) {
    if (entry.type === "dir") return this.launcher.open("filemanager", { path: entry.path });
    const content = this.vfs.read(entry.path) ?? "";
    if (!this.launcher.openFile(entry.name, content, entry.path)) {
      const editor = this.apps.find((candidate) => candidate.kind === "editor");
      if (editor) this.launcher.openEditor(editor, { file: entry.name, content, path: entry.path });
    }
  }

  fileSelection() {
    return [...this.selection].filter((id) => this.vfs?.exists(id));
  }

  createOnDesktop(kind) {
    const name = this.vfs.uniqueName(this.desktopDir(), kind === "dir" ? "New Folder" : "New Document.json");
    const target = joinPath(this.desktopDir(), name);
    if (kind === "dir") this.vfs.mkdir(target);
    else this.vfs.write(target, "");
    this.renderIcons();
    this.selection = new Set([target]);
    this.paintSelection();
    return target;
  }

  rename() {
    const [path] = this.fileSelection();
    if (!path) return false;
    const label = this.iconsElement.querySelector('.desk-file[data-file="' + CSS.escape(path) + '"] .desk-label');
    if (!label) return false;
    const input = el("input", { class: "desk-rename", type: "text", value: baseName(path), "aria-label": "Rename" });
    input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter") {
        const next = input.value.trim();
        try {
          if (next && next !== baseName(path)) this.vfs.rename(path, next);
        } catch (error) {
          this.launcher.announce?.(error.message);
        }
        this.renderIcons();
      }
      if (event.key === "Escape") this.renderIcons();
    });
    label.replaceWith(input);
    input.focus();
    input.select();
    return true;
  }

  trashSelected(permanent) {
    const paths = this.fileSelection();
    for (const path of paths) (permanent ? this.vfs.remove(path) : this.vfs.trash(path)).catch((error) => this.launcher.announce?.(error.message));
    this.selection = new Set();
    this.renderIcons();
    return paths.length > 0;
  }

  emptyTrash() {
    this.vfs.emptyTrash().catch((error) => this.launcher.announce?.(error.message));
    return true;
  }

  copySelected(cut) {
    const paths = this.fileSelection();
    if (!paths.length) return false;
    this.clipboard = { paths, cut };
    return true;
  }

  paste(into) {
    if (!this.clipboard) return false;
    const dir = into ? this.fileSelection().find((path) => this.vfs.isDir(path)) ?? this.desktopDir() : this.desktopDir();
    for (const path of this.clipboard.paths) {
      if (!this.vfs.exists(path)) continue;
      if (this.clipboard.cut) this.vfs.move(path, dir);
      else this.vfs.copy(path, dir);
    }
    if (this.clipboard.cut) this.clipboard = null;
    this.renderIcons();
    return true;
  }

  properties() {
    const [path] = this.fileSelection();
    if (!path) return false;
    const entry = this.vfs.entries[path];
    const body = entry.type === "file" ? counted((entry.content ?? "").length, "byte") : counted(this.vfs.list(path).length, "item");
    const dialog = el("div", { id: "properties-dialog", class: "logout-dialog", role: "dialog", "aria-label": baseName(path) + " Properties" },
      el("h3", { text: baseName(path) + " Properties" }),
      el("p", { class: "props-type", text: "Type: " + (entry.type === "dir" ? "folder" : "file") }),
      el("p", { class: "props-size", text: "Size: " + body }),
      el("p", { class: "props-path", text: "Location: " + path }),
      el("button", { class: "props-close", text: "Close", on: { click: () => dialog.remove() } }),
    );
    document.body.append(dialog);
    return true;
  }

  toggleCursor() {
    const first = this.visible()[0]?.id;
    const target = [...this.selection][0] ?? first;
    if (!target) return false;
    if (this.selection.has(target) && this.selection.size > 1) this.selection.delete(target);
    else if (this.selection.has(target)) this.selection = new Set();
    else this.selection.add(target);
    this.paintSelection();
    return true;
  }

  select(id) {
    this.selection = new Set(id === null ? [] : [id]);
    this.paintSelection();
  }

  selectAll() {
    this.selection = new Set([...this.visible().map((app) => app.id), ...(this.vfs ? this.fileEntries().map((entry) => entry.path) : [])]);
    this.paintSelection();
  }

  paintSelection() {
    this.iconsElement.querySelectorAll(".desk-icon").forEach((icon) => icon.classList.toggle("selected", this.selection.has(icon.dataset.app)));
  }

  activateSelected() {
    for (const id of [...this.selection]) {
      if (this.vfs?.exists(id)) this.openFileIcon({ path: id, name: baseName(id), type: this.vfs.isDir(id) ? "dir" : "file" });
      else this.launcher.open(id);
    }
  }

  accelerators(event) {
    const target = event.target;
    if (target.closest?.(".window, .popup, input, textarea, select, #logout-dialog, #lock-screen")) return;
    if (this.manager?.active) return;
    const names = keyNames(event).map((name) => name.toLowerCase());
    if (!names.length) return;
    const actions = {
      "XfceDesktop/primary-menu": () => this.menuAt(220, 160),
      "XfceDesktop/primary-menu-2": () => this.menuAt(220, 160),
      "XfceDesktop/secondary-menu": () => this.menuAt(220, 160),
      "XfceDesktop/secondary-menu-2": () => this.menuAt(220, 160),
      "XfceDesktop/reload": () => this.renderIcons(),
      "XfceDesktop/reload-1": () => this.renderIcons(),
      "XfceDesktop/reload-2": () => this.renderIcons(),
      "XfdesktopIconView/select-all": () => this.selectAll(),
      "XfdesktopIconView/unselect-all": () => this.select(null),
      "XfdesktopIconView/activate": () => this.activateSelected(),
      "XfdesktopIconView/activate-2": () => this.activateSelected(),
      "XfdesktopIconView/activate-3": () => this.activateSelected(),
      "XfdesktopIconView/activate-4": () => this.activateSelected(),
      "XfdesktopIconView/activate-5": () => this.activateSelected(),
      "XfdesktopFileIconManager/open": () => this.activateSelected(),
      "XfdesktopFileIconManager/open-home": () => this.launcher.open("filemanager", { path: HOME }),
      "XfdesktopFileIconManager/create-folder": () => this.createOnDesktop("dir"),
      "XfdesktopFileIconManager/create-document": () => this.createOnDesktop("file"),
      "XfdesktopFileIconManager/rename": () => this.rename(),
      "XfdesktopFileIconManager/trash": () => this.trashSelected(false),
      "XfdesktopFileIconManager/trash-2": () => this.trashSelected(false),
      "XfdesktopFileIconManager/trash-3": () => this.trashSelected(false),
      "XfdesktopFileIconManager/delete": () => this.trashSelected(true),
      "XfdesktopFileIconManager/delete-2": () => this.trashSelected(true),
      "XfdesktopFileIconManager/delete-3": () => this.trashSelected(true),
      "XfdesktopFileIconManager/copy": () => this.copySelected(false),
      "XfdesktopFileIconManager/copy-2": () => this.copySelected(false),
      "XfdesktopFileIconManager/cut": () => this.copySelected(true),
      "XfdesktopFileIconManager/cut-2": () => this.copySelected(true),
      "XfdesktopFileIconManager/paste": () => this.paste(false),
      "XfdesktopFileIconManager/paste-2": () => this.paste(false),
      "XfdesktopFileIconManager/paste-into-folder": () => this.paste(true),
      "XfdesktopFileIconManager/properties": () => this.properties(),
      "XfdesktopFileIconManager/properties-2": () => this.properties(),
      "XfdesktopFileIconManager/properties-3": () => this.properties(),
      "XfdesktopFileIconManager/toggle-show-hidden": () => { this.showHidden = !this.showHidden; this.renderIcons(); },
      "XfdesktopFileIconManager/open-trash": () => this.launcher.open("filemanager", { path: TRASH }),
      "XfdesktopFileIconManager/open-filesystem": () => this.launcher.open("filemanager", { path: "/" }),
      "XfdesktopFileIconManager/empty-trash": () => { this.emptyTrash(); this.renderIcons(); },
      "XfdesktopIconView/toggle-cursor": () => this.toggleCursor(),
      "XfdesktopIconView/toggle-cursor-2": () => this.toggleCursor(),
      "XfdesktopIconView/arrange-icons": () => this.renderIcons(),
      "XfceDesktop/next-background": () => this.nextWallpaper(),
    };
    for (const [path, chord] of Object.entries(this.settings.channels.accels ?? {})) {
      const action = actions[path.replace(/^<Actions>\//, "")];
      if (!action || !chord) continue;
      const parsed = parseChord(chord);
      if (!names.includes(parsed.key.toLowerCase()) || !sameMods(parsed, event)) continue;
      event.preventDefault();
      action();
      return;
    }
  }

  applyWallpaper() {
    this.root.classList.remove(...WALLPAPERS);
    this.root.classList.add(WALLPAPERS[this.wallpaper]);
    sandboxStorage.setItem(KEYS.wallpaper, WALLPAPERS[this.wallpaper]);
  }

  nextWallpaper() {
    this.wallpaper = (this.wallpaper + 1) % WALLPAPERS.length;
    this.applyWallpaper();
  }

  menuAt(x, y) {
    openPopup({
      x,
      y,
      items: [
        { header: "Open" },
        ...this.visible().map((app) => ({ label: app.icon + "  " + app.name, action: () => this.launcher.open(app.id) })),
        { separator: true },
        { label: "Create Folder", action: () => this.createOnDesktop("dir") },
        { label: "Create Document", action: () => this.createOnDesktop("file") },
        { label: "Paste Into Folder", action: () => this.paste(true) },
        ...(this.fileSelection().length
          ? [
              { label: "Cut", action: () => this.copySelected(true) },
              { label: "Move to Trash", action: () => this.trashSelected(false) },
              { label: "Delete", action: () => this.trashSelected(true) },
              { label: "Open With Other Application...", action: () => this.launcher.open("appfinder") },
            ]
          : []),
        { label: "Open Trash", action: () => this.launcher.open("filemanager", { path: TRASH }) },
        { label: "Empty Trash", action: () => this.emptyTrash() },
        { label: "Open File System", action: () => this.launcher.open("filemanager", { path: "/" }) },
        { separator: true },
        { label: "Next wallpaper", action: () => this.nextWallpaper() },
        { label: "Tidy icons", action: () => this.renderIcons() },
      ],
    });
  }

  onContextMenu(event) {
    if (event.target.closest(".window")) return;
    event.preventDefault();
    this.menuAt(event.clientX, event.clientY);
  }
}
