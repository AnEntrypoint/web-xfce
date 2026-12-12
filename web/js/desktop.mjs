import { el } from "./dom.mjs";
import { openPopup } from "./popup.mjs";
import { HOME } from "./vfs.mjs";
import { parseChord, keyNames, sameMods } from "./keyboard.mjs";

const WALLPAPERS = ["wallpaper-xfce", "wallpaper-dusk", "wallpaper-slate"];
const COLUMN = 81;
const ROW = 108;
const ORIGIN = { x: 8, y: 0 };

export class Desktop {
  constructor({ root, iconsElement, launcher, apps, layout = [], manager = null, settings = null }) {
    this.root = root;
    this.iconsElement = iconsElement;
    this.launcher = launcher;
    this.apps = apps;
    this.layout = layout;
    this.manager = manager;
    this.settings = settings;
    this.selection = new Set();
    this.wallpaper = Math.max(0, WALLPAPERS.indexOf(localStorage.getItem("wallpaper")));
    this.applyWallpaper();
    this.renderIcons();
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
    let next = 0;
    for (const app of this.visible()) {
      if (app.desktop && placed.has(app.desktop)) continue;
      while (taken.has(Math.floor(next / 8) + "," + (next % 8))) next += 1;
      placed.set(app.id, { row: Math.floor(next / 8), col: next % 8 });
      taken.add(Math.floor(next / 8) + "," + (next % 8));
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
              dblclick: () => this.launcher.open(app.id),
            },
          },
          el("span", { class: "desk-glyph", text: app.icon }),
          el("span", { class: "desk-label", text: app.name }),
        );
      }),
    );
    this.paintSelection();
  }

  select(id) {
    this.selection = new Set(id === null ? [] : [id]);
    this.paintSelection();
  }

  selectAll() {
    this.selection = new Set(this.visible().map((app) => app.id));
    this.paintSelection();
  }

  paintSelection() {
    this.iconsElement.querySelectorAll(".desk-icon").forEach((icon) => icon.classList.toggle("selected", this.selection.has(icon.dataset.app)));
  }

  activateSelected() {
    for (const id of [...this.selection]) this.launcher.open(id);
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
      "XfdesktopIconView/activate-3": () => this.activateSelected(),
      "XfdesktopIconView/activate-5": () => this.activateSelected(),
      "XfdesktopFileIconManager/open": () => this.activateSelected(),
      "XfdesktopFileIconManager/open-home": () => this.launcher.open("filemanager", { path: HOME }),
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
    localStorage.setItem("wallpaper", WALLPAPERS[this.wallpaper]);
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
