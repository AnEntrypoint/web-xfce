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
    this.appId = options.appId ?? null;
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
    this.el.addEventListener("pointerdown", (event) => {
      if (event.button === 0 || manager.raiseWithAnyButton) this.focus();
      else manager.focus(this, { raise: false });
    }, true);
    this.el.addEventListener("pointerenter", () => {
      if (manager.clickToFocus) return;
      clearTimeout(this.hoverTimer);
      this.hoverTimer = setTimeout(() => {
        manager.focus(this, { raise: false });
        if (manager.raiseOnFocus) setTimeout(() => manager.raise(this), manager.raiseDelay);
      }, manager.focusDelay);
    });
    this.el.addEventListener("pointerleave", () => clearTimeout(this.hoverTimer));
    this.el.addEventListener("pointerdown", (event) => {
      if (manager.easyClick && event.altKey && event.button === 0) this.startDrag(event, this.el);
    });
    this.head.addEventListener("pointerdown", (event) => this.startDrag(event));
    this.head.addEventListener("pointerup", (event) => {
      if (event.button !== 0 || event.target.closest(".window-buttons")) return;
      const last = this.lastClick;
      this.lastClick = { time: event.timeStamp, x: event.clientX, y: event.clientY };
      if (last && event.timeStamp - last.time <= manager.doubleClickTime && Math.hypot(event.clientX - last.x, event.clientY - last.y) <= manager.doubleClickDistance) {
        this.lastClick = null;
        this.headDoubleClick();
      }
    });
    this.head.addEventListener("wheel", (event) => {
      if (!manager.mousewheelRollup || event.target.closest(".window-buttons")) return;
      if (event.deltaY < 0 && !this.shaded) this.shade();
      else if (event.deltaY > 0 && this.shaded) this.shade();
    });
    this.head.addEventListener("wheel", (event) => {
      if (!manager.horizScrollOpacity || !event.deltaX) return;
      const next = Math.min(1, Math.max(0.2, (this.opacity ?? 1) + (event.deltaX < 0 ? 0.1 : -0.1)));
      this.opacity = Math.round(next * 10) / 10;
      this.el.style.opacity = String(this.opacity);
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
      const button = el("button", { class: "window-button " + (spec.className ?? ""), title: spec.title, "aria-label": spec.title, text: spec.text, ...(spec.side === "left" && { "aria-haspopup": "menu", "aria-expanded": "false" }) });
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

  tileFromEdge(event) {
    const area = this.manager.surface.getBoundingClientRect();
    if (event.clientY <= area.top + 2) {
      if (!this.maximized) this.toggleMaximize();
      return true;
    }
    if (event.clientX <= 2) return this.tile("left");
    if (event.clientX >= window.innerWidth - 3) return this.tile("right");
    return false;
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
    this.untiledRect ??= { ...this.rect };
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
      const gap = this.manager.maximizedOffset;
      this.rect = { x: gap, y: gap, width: area.width - 2 * gap, height: area.height - 2 * gap };
      this.maximized = true;
      this.el.classList.add("maximized");
    }
    if (this.maximized) this.applyRect();
    else this.keepVisible();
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
    if (this.manager.snapToWindows) {
      for (const other of this.manager.visibleWindows()) {
        if (other === this) continue;
        if (Math.abs(this.rect.x - (other.rect.x + other.rect.width)) < snap) this.rect.x = other.rect.x + other.rect.width;
        else if (Math.abs(this.rect.x + this.rect.width - other.rect.x) < snap) this.rect.x = other.rect.x - this.rect.width;
        if (Math.abs(this.rect.y - (other.rect.y + other.rect.height)) < snap) this.rect.y = other.rect.y + other.rect.height;
        else if (Math.abs(this.rect.y + this.rect.height - other.rect.y) < snap) this.rect.y = other.rect.y - this.rect.height;
      }
    }
    this.applyRect();
  }

  keepVisible() {
    const area = this.manager.area();
    if (this.maximized || this.fullscreenActive) {
      this.rect = { x: 0, y: 0, width: area.width, height: area.height };
    } else if (this.rect.width > area.width || this.rect.height > area.height) {
      const width = Math.min(this.rect.width, area.width);
      const height = Math.min(this.rect.height, area.height);
      this.rect = { x: clamp(this.rect.x, 0, area.width - width), y: clamp(this.rect.y, 0, area.height - height), width, height };
    }
    this.moveTo(this.rect.x, this.rect.y);
  }

  headDoubleClick() {
    const action = this.manager.doubleClickAction;
    if (action === "maximize") this.toggleMaximize();
    else if (action === "shade") this.shade();
    else if (action === "hide") this.minimize();
    else if (action === "fill") this.tile("up");
  }

  startDrag(event, surface = this.head) {
    if (event.button !== 0 || this.maximized || event.target.closest(".window-buttons")) return;
    event.preventDefault();
    let offsetX = event.clientX - this.rect.x;
    const offsetY = event.clientY - this.rect.y;
    surface.setPointerCapture(event.pointerId);
    this.el.classList.add("moving");
    let outline = null;
    if (this.manager.boxMove) {
      outline = el("div", { class: "window-outline" });
      this.manager.surface.append(outline);
      Object.assign(outline.style, { left: this.rect.x + "px", top: this.rect.y + "px", width: this.rect.width + "px", height: this.rect.height + "px" });
    }
    let pending = null;
    let frame = null;
    let pushed = 0;
    let armed = true;
    const place = (x, y) => {
      this.moveTo(x, y);
      if (this.manager.snapResist) this.snapToEdges();
    };
    const flush = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      if (pending) place(...pending);
      pending = null;
    };
    const wrapAtEdge = (moveEvent) => {
      const manager = this.manager;
      const count = manager.workspaceCount;
      const atLeft = moveEvent.clientX <= 1;
      const atRight = moveEvent.clientX >= window.innerWidth - 2;
      if (!manager.wrapWindows || count < 2 || !(atLeft || atRight)) {
        pushed = 0;
        armed = true;
        return;
      }
      if (!armed) return;
      pushed += 1;
      if (pushed < manager.wrapResistance) return;
      pushed = 0;
      armed = false;
      const next = this.workspace + (atLeft ? -1 : 1);
      if ((next < 0 || next >= count) && !manager.wrapLayout) return;
      const target = (next + count) % count;
      this.moveToWorkspace(target);
      manager.switchWorkspace(target);
      manager.focus(this);
    };
    const untile = (moveEvent) => {
      if (!this.untiledRect || Math.hypot(moveEvent.clientX - event.clientX, moveEvent.clientY - event.clientY) < 4) return;
      const { width, height } = this.untiledRect;
      offsetX = Math.round((offsetX * width) / this.rect.width);
      this.untiledRect = null;
      this.rect = { ...this.rect, width, height };
      if (outline) Object.assign(outline.style, { width: width + "px", height: height + "px" });
      else this.applyRect();
    };
    const move = (moveEvent) => {
      untile(moveEvent);
      const x = moveEvent.clientX - offsetX;
      const y = moveEvent.clientY - offsetY;
      wrapAtEdge(moveEvent);
      if (outline) Object.assign(outline.style, { left: x + "px", top: y + "px" });
      else if (this.manager.vblankMode === "off") place(x, y);
      else {
        pending = [x, y];
        frame ??= requestAnimationFrame(() => {
          frame = null;
          flush();
        });
      }
    };
    const stop = (upEvent) => {
      flush();
      this.el.classList.remove("moving");
      if (outline) {
        this.moveTo(parseFloat(outline.style.left), parseFloat(outline.style.top));
        outline.remove();
      }
      if (this.manager.tileOnMove && upEvent?.clientX !== undefined && this.tileFromEdge(upEvent)) {
        surface.removeEventListener("pointermove", move);
        surface.removeEventListener("pointerup", stop);
        surface.removeEventListener("pointercancel", stop);
        return;
      }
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
    let outline = null;
    if (this.manager.boxResize) {
      outline = el("div", { class: "window-outline" });
      this.manager.surface.append(outline);
      Object.assign(outline.style, { left: this.rect.x + "px", top: this.rect.y + "px", width: this.rect.width + "px", height: this.rect.height + "px" });
    }
    const move = (moveEvent) => {
      const width = Math.max(MIN_WIDTH, startWidth + moveEvent.clientX - startX);
      const height = Math.max(MIN_HEIGHT, startHeight + moveEvent.clientY - startY);
      if (outline) Object.assign(outline.style, { width: width + "px", height: height + "px" });
      else {
        this.rect.width = width;
        this.rect.height = height;
        this.applyRect();
      }
    };
    this.el.classList.add("resizing");
    const stop = () => {
      this.untiledRect = null;
      if (outline) {
        this.rect.width = parseFloat(outline.style.width);
        this.rect.height = parseFloat(outline.style.height);
        outline.remove();
        this.applyRect();
      }
      this.el.classList.remove("resizing");
      this.grip.removeEventListener("pointermove", move);
      this.grip.removeEventListener("pointerup", stop);
      this.grip.removeEventListener("pointercancel", stop);
    };
    this.grip.addEventListener("pointermove", move);
    this.grip.addEventListener("pointerup", stop);
    this.grip.addEventListener("pointercancel", stop);
  }

  close(options = {}) {
    this.onClose?.(this, options);
    this.el.remove();
    this.manager.remove(this);
  }
}
