import { AppWindow } from "./window.mjs";

export class WindowManager extends EventTarget {
  constructor(surface) {
    super();
    this.surface = surface;
    this.windows = [];
    this.active = null;
    this.topZ = 10;
    this.cascade = 0;
    this.nextId = 0;
    window.addEventListener("resize", () => this.windows.forEach((win) => win.keepVisible()));
  }

  area() {
    return { width: this.surface.clientWidth, height: this.surface.clientHeight };
  }

  open(options) {
    const area = this.area();
    const offset = (this.cascade++ % 8) * 28;
    const win = new AppWindow(this, {
      ...options,
      width: Math.min(options.width ?? 800, area.width - 40),
      height: Math.min(options.height ?? 560, area.height - 40),
      x: 130 + offset,
      y: 30 + offset,
    });
    win.id = ++this.nextId;
    this.windows.push(win);
    this.surface.append(win.el);
    win.focus();
    return win;
  }

  focus(win) {
    if (win.minimized) {
      win.minimized = false;
      win.el.hidden = false;
    }
    this.windows.forEach((other) => other.el.classList.toggle("active", other === win));
    win.el.style.zIndex = String(++this.topZ);
    this.active = win;
    this.changed();
  }

  remove(win) {
    this.windows = this.windows.filter((other) => other !== win);
    if (this.active === win) this.active = null;
    this.changed();
  }

  changed() {
    this.dispatchEvent(new Event("change"));
  }
}
