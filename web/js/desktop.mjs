import { el } from "./dom.mjs";
import { openPopup } from "./popup.mjs";

const WALLPAPERS = ["wallpaper-xfce", "wallpaper-dusk", "wallpaper-slate"];

export class Desktop {
  constructor({ root, iconsElement, launcher, apps }) {
    this.root = root;
    this.iconsElement = iconsElement;
    this.launcher = launcher;
    this.apps = apps;
    this.wallpaper = Math.max(0, WALLPAPERS.indexOf(localStorage.getItem("wallpaper")));
    this.applyWallpaper();
    this.renderIcons();
    root.addEventListener("contextmenu", (event) => this.onContextMenu(event));
    root.addEventListener("pointerdown", (event) => {
      if (event.target === root || event.target === iconsElement) this.select(null);
    });
  }

  renderIcons() {
    this.iconsElement.replaceChildren(
      ...this.apps.map((app) =>
        el(
          "button",
          {
            class: "desk-icon",
            title: app.name,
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
        ),
      ),
    );
  }

  select(id) {
    this.iconsElement.querySelectorAll(".desk-icon").forEach((icon, index) => {
      icon.classList.toggle("selected", this.apps[index]?.id === id);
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
        ...this.apps.map((app) => ({ label: `${app.icon}  ${app.name}`, action: () => this.launcher.open(app.id) })),
        { separator: true },
        { label: "Next wallpaper", action: () => this.nextWallpaper() },
        { label: "Tidy icons", action: () => this.renderIcons() },
      ],
    });
  }
}
