import { el } from "./dom.mjs";
import { openPopup } from "./popup.mjs";

const WALLPAPERS = ["wallpaper-xfce", "wallpaper-dusk", "wallpaper-slate"];
const COLUMN = 81;
const ROW = 108;
const ORIGIN = { x: 8, y: 0 };

export class Desktop {
  constructor({ root, iconsElement, launcher, apps, layout = [] }) {
    this.root = root;
    this.iconsElement = iconsElement;
    this.launcher = launcher;
    this.apps = apps;
    this.layout = layout;
    this.wallpaper = Math.max(0, WALLPAPERS.indexOf(localStorage.getItem("wallpaper")));
    this.applyWallpaper();
    this.renderIcons();
    root.addEventListener("contextmenu", (event) => this.onContextMenu(event));
    root.addEventListener("pointerdown", (event) => {
      if (event.target === root || event.target === iconsElement) this.select(null);
    });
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
  }

  select(id) {
    this.iconsElement.querySelectorAll(".desk-icon").forEach((icon) => {
      icon.classList.toggle("selected", icon.dataset.app === id);
    });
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

  onContextMenu(event) {
    if (event.target.closest(".window")) return;
    event.preventDefault();
    openPopup({
      x: event.clientX,
      y: event.clientY,
      items: [
        { header: "Open" },
        ...this.apps.map((app) => ({ label: app.icon + "  " + app.name, action: () => this.launcher.open(app.id) })),
        { separator: true },
        { label: "Next wallpaper", action: () => this.nextWallpaper() },
        { label: "Tidy icons", action: () => this.renderIcons() },
      ],
    });
  }
}
