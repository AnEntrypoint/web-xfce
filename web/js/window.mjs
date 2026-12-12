import { el, clamp } from "./dom.mjs";
import { openPopup } from "./popup.mjs";

const HEAD_HEIGHT = 30;
const MIN_WIDTH = 260;
const MIN_HEIGHT = 160;

const BUTTONS = {
  O: { title: "Window menu", text: "≡", side: "left" },
  S: { title: "Shade", text: "▴", action: "shade" },
  H: { title: "Minimize", text: "–", action: "minimize" },
  M: { title: "Maximize", text: "□", action: "toggleMaximize" },
  C: { title: "Close", text: "×", action: "close", className: "window-close" },
};

export const parseLayout = (layout) => {
  const [left = "", right = ""] = String(layout).split("|");
  return { left: [...left], right: [...right] };
};

export class AppWindow {
  constructor(manager, options) {
    this.manager = manager;
    this.title = options.title;
    this.icon = options.icon ?? "";
    this.onClose = options.onClose;
    this.workspace = options.workspace ?? manager.currentWorkspace;
    this.minimized = false;
    this.maximized = false;
    this.shaded = false;
    this.restoreRect = null;
    this.rect = { x: options.x, y: options.y, width: options.width, height: options.height };
    this.titleNode = el("span", { class: "window-title", text: this.title });
    this.body = el("div", { class: "window-body" });
    this.leftButtons = el("div", { class: "window-buttons window-buttons-left" });
    this.rightButtons = el("div", { class: "window-buttons window-buttons-right" });
    this.iconNode = el("span", { class: "window-icon", text: this.icon });
    this.iconNode.hidden = !manager.showAppIcon;
    this.titleNode.style.textAlign = manager.titleAlignment ?? "left";
    this.head = el("header", { class: "window-head" }, this.leftButtons, this.iconNode, this.titleNode, this.rightButtons);
    this.grip = el("div", { class: "window-grip" });
    this.el = el("section", { class: "window" }, this.head, this.body, this.grip);
    this.buildButtons(manager.layout);
    this.el.addEventListener("pointerdown", () => this.focus(), true);
    this.el.addEventListener("pointerdown", (event) => {
      if (manager.easyClick && event.altKey && event.button === 0) this.startDrag(event, this.el);
    });
    this.head.addEventListener("pointerdown", (event) => this.startDrag(event));
    this.head.addEventListener("dblclick", (event) => {
      if (!event.target.closest(".window-buttons")) this.toggleMaximize();
    });
    this.grip.addEventListener("pointerdown", (event) => this.startResize(event));
    this.applyRect();
    options.render?.(this.body, this);
  }

  buildButtons(layout) {
    const parts = parseLayout(layout);
    const make = (code) => {
      const spec = BUTTONS[code];
      if (!spec) return null;
      const button = el("button", { class: "window-button " + (spec.className ?? ""), title: spec.title, text: spec.text });
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        if (spec.side === "left") return this.openMenu(button);
        this[spec.action]();
      });
      return button;
    };
    for (const code of parts.left) { const node = make(code); if (node) this.leftButtons.append(node); }
    for (const code of parts.right) { const node = make(code); if (node) this.rightButtons.append(node); }
  }

  openMenu(anchor) {
    openPopup({
      anchor,
      items: [
        { label: "Minimize", action: () => this.minimize() },
        { label: this.maximized ? "Restore" : "Maximize", action: () => this.toggleMaximize() },
        { label: this.shaded ? "Unshade" : "Shade", action: () => this.shade() },
        { separator: true },
        ...this.manager.workspaceNames.map((name, index) => ({ label: "Move to " + name, action: () => this.moveToWorkspace(index) })),
        { separator: true },
        { label: "Close", action: () => this.close() },
      ],
    });
  }

  moveToWorkspace(index) {
    if (index < 0 || index >= this.manager.workspaceCount) return false;
    this.workspace = index;
    this.manager.changed();
    return true;
  }

  toggleFullscreen() {
    const area = this.manager.area();
    if (this.fullscreenActive) {
      this.rect = this.beforeFullscreen;
      this.fullscreenActive = false;
      this.el.classList.remove("fullscreen");
    } else {
      this.beforeFullscreen = { ...this.rect };
      this.rect = { x: 0, y: 0, width: area.width, height: area.height };
      this.fullscreenActive = true;
      this.el.classList.add("fullscreen");
    }
    this.applyRect();
    this.manager.changed();
  }

  toggleAbove() {
    this.above = !this.above;
    this.manager.focus(this);
  }

  toggleSticky() {
    this.sticky = !this.sticky;
    this.manager.changed();
  }

  tile(position) {
    const { width, height } = this.manager.area();
    const halfW = width / 2;
    const halfH = height / 2;
    const targets = { left: [0, 0, halfW, height], right: [halfW, 0, halfW, height], up: [0, 0, width, halfH], down: [0, halfH, width, halfH], up_left: [0, 0, halfW, halfH], up_right: [halfW, 0, halfW, halfH], down_left: [0, halfH, halfW, halfH], down_right: [halfW, halfH, halfW, halfH] };
    const target = targets[position];
    if (!target) return false;
    if (this.maximized) this.toggleMaximize();
    this.rect = { x: Math.round(target[0]), y: Math.round(target[1]), width: Math.round(target[2]), height: Math.round(target[3]) };
    this.applyRect();
    this.manager.changed();
    return true;
  }

  applyRect() {
    const { x, y, width, height } = this.rect;
    const shownHeight = this.shaded ? HEAD_HEIGHT : height;
    Object.assign(this.el.style, { left: x + "px", top: y + "px", width: width + "px", height: shownHeight + "px" });
  }

  setTitle(title) {
    this.title = title;
    this.titleNode.textContent = title;
    this.manager.changed();
  }

  focus() {
    this.manager.focus(this);
  }

  restore() {
    this.manager.focus(this);
  }

  minimize() {
    this.minimized = true;
    this.el.classList.remove("active");
    if (this.manager.active === this) this.manager.active = null;
    this.manager.changed();
  }

  shade() {
    this.shaded = !this.shaded;
    this.el.classList.toggle("shaded", this.shaded);
    this.applyRect();
    this.manager.changed();
  }

  toggleMaximize() {
    const area = this.manager.area();
    if (this.maximized) {
      this.rect = this.restoreRect;
      this.maximized = false;
      this.el.classList.remove("maximized");
    } else {
      this.restoreRect = { ...this.rect };
      this.rect = { x: 0, y: 0, width: area.width, height: area.height };
      this.maximized = true;
      this.el.classList.add("maximized");
    }
    this.applyRect();
    this.manager.changed();
  }

  moveTo(x, y) {
    const area = this.manager.area();
    this.rect.x = clamp(x, 80 - this.rect.width, area.width - 80);
    this.rect.y = clamp(y, 0, area.height - HEAD_HEIGHT);
    this.applyRect();
  }

  snapToEdges() {
    const area = this.manager.area();
    const snap = this.manager.snapWidth;
    if (!snap) return;
    if (Math.abs(this.rect.x) < snap) this.rect.x = 0;
    if (Math.abs(this.rect.x + this.rect.width - area.width) < snap) this.rect.x = area.width - this.rect.width;
    if (Math.abs(this.rect.y) < snap) this.rect.y = 0;
    this.applyRect();
  }

  keepVisible() {
    if (this.maximized) {
      const area = this.manager.area();
      this.rect = { x: 0, y: 0, width: area.width, height: area.height };
    }
    this.moveTo(this.rect.x, this.rect.y);
  }

  startDrag(event, surface = this.head) {
    if (event.button !== 0 || this.maximized || event.target.closest(".window-buttons")) return;
    event.preventDefault();
    const offsetX = event.clientX - this.rect.x;
    const offsetY = event.clientY - this.rect.y;
    surface.setPointerCapture(event.pointerId);
    const move = (moveEvent) => this.moveTo(moveEvent.clientX - offsetX, moveEvent.clientY - offsetY);
    const stop = () => {
      this.snapToEdges();
      surface.removeEventListener("pointermove", move);
      surface.removeEventListener("pointerup", stop);
      surface.removeEventListener("pointercancel", stop);
    };
    surface.addEventListener("pointermove", move);
    surface.addEventListener("pointerup", stop);
    surface.addEventListener("pointercancel", stop);
  }

  startResize(event) {
    if (event.button !== 0 || this.maximized || this.shaded) return;
    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const startWidth = this.rect.width;
    const startHeight = this.rect.height;
    this.grip.setPointerCapture(event.pointerId);
    const move = (moveEvent) => {
      this.rect.width = Math.max(MIN_WIDTH, startWidth + moveEvent.clientX - startX);
      this.rect.height = Math.max(MIN_HEIGHT, startHeight + moveEvent.clientY - startY);
      this.applyRect();
    };
    const stop = () => {
      this.grip.removeEventListener("pointermove", move);
      this.grip.removeEventListener("pointerup", stop);
      this.grip.removeEventListener("pointercancel", stop);
    };
    this.grip.addEventListener("pointermove", move);
    this.grip.addEventListener("pointerup", stop);
    this.grip.addEventListener("pointercancel", stop);
  }

  close() {
    this.onClose?.(this);
    this.el.remove();
    this.manager.remove(this);
  }
}
