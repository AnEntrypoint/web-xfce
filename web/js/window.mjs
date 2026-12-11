import { el, clamp } from "./dom.mjs";

const HEAD_HEIGHT = 30;
const MIN_WIDTH = 260;
const MIN_HEIGHT = 160;

export class AppWindow {
  constructor(manager, options) {
    this.manager = manager;
    this.title = options.title;
    this.icon = options.icon ?? "";
    this.onClose = options.onClose;
    this.minimized = false;
    this.maximized = false;
    this.restoreRect = null;
    this.rect = { x: options.x, y: options.y, width: options.width, height: options.height };
    this.titleNode = el("span", { class: "window-title", text: this.title });
    this.body = el("div", { class: "window-body" });
    this.head = el(
      "header",
      { class: "window-head" },
      el("span", { class: "window-icon", text: this.icon }),
      this.titleNode,
      el(
        "div",
        { class: "window-buttons" },
        el("button", { class: "window-button", title: "Minimize", text: "–", on: { click: () => this.minimize() } }),
        el("button", { class: "window-button", title: "Maximize", text: "□", on: { click: () => this.toggleMaximize() } }),
        el("button", { class: "window-button window-close", title: "Close", text: "×", on: { click: () => this.close() } }),
      ),
    );
    this.grip = el("div", { class: "window-grip" });
    this.el = el("section", { class: "window" }, this.head, this.body, this.grip);
    this.el.addEventListener("pointerdown", () => this.focus(), true);
    this.head.addEventListener("pointerdown", (event) => this.startDrag(event));
    this.head.addEventListener("dblclick", (event) => {
      if (!event.target.closest(".window-buttons")) this.toggleMaximize();
    });
    this.grip.addEventListener("pointerdown", (event) => this.startResize(event));
    this.applyRect();
    options.render?.(this.body, this);
  }

  applyRect() {
    const { x, y, width, height } = this.rect;
    Object.assign(this.el.style, { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` });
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
    this.el.hidden = true;
    this.el.classList.remove("active");
    if (this.manager.active === this) this.manager.active = null;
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

  keepVisible() {
    if (this.maximized) {
      const area = this.manager.area();
      this.rect = { x: 0, y: 0, width: area.width, height: area.height };
    }
    this.moveTo(this.rect.x, this.rect.y);
  }

  startDrag(event) {
    if (event.button !== 0 || this.maximized || event.target.closest(".window-buttons")) return;
    event.preventDefault();
    const offsetX = event.clientX - this.rect.x;
    const offsetY = event.clientY - this.rect.y;
    this.head.setPointerCapture(event.pointerId);
    const move = (moveEvent) => this.moveTo(moveEvent.clientX - offsetX, moveEvent.clientY - offsetY);
    const stop = () => {
      this.head.removeEventListener("pointermove", move);
      this.head.removeEventListener("pointerup", stop);
      this.head.removeEventListener("pointercancel", stop);
    };
    this.head.addEventListener("pointermove", move);
    this.head.addEventListener("pointerup", stop);
    this.head.addEventListener("pointercancel", stop);
  }

  startResize(event) {
    if (event.button !== 0 || this.maximized) return;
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
