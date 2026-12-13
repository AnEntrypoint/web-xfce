import { AppWindow } from "./window.mjs";

export class WindowManager extends EventTarget {
  constructor(surface, options = {}) {
    super();
    this.surface = surface;
    this.windows = [];
    this.active = null;
    this.topZ = 10;
    this.nextId = 0;
    this.layout = options.layout ?? "O|SHMC";
    this.workspaceNames = options.workspaceNames ?? ["Workspace 1", "Workspace 2", "Workspace 3", "Workspace 4"];
    this.currentWorkspace = 0;
    this.previousWorkspace = 0;
    this.lastInput = 0;
    for (const type of ["pointerdown", "keydown", "wheel"]) window.addEventListener(type, () => { this.lastInput = Date.now(); }, true);
    this.configure(options);
    window.addEventListener("resize", () => this.windows.forEach((win) => win.keepVisible()));
  }

  configure(options) {
    const pick = (key, fallback) => (options[key] !== undefined ? options[key] : this[key] ?? fallback);
    this.snapWidth = pick("snapWidth", 10);
    this.focusNew = pick("focusNew", true);
    this.centerPlacement = pick("centerPlacement", true);
    this.easyClick = pick("easyClick", false);
    this.showAppIcon = pick("showAppIcon", true);
    this.titleAlignment = pick("titleAlignment", "left");
    this.wrapCycle = pick("wrapCycle", true);
    this.doubleClickTime = pick("doubleClickTime", 250);
    this.doubleClickDistance = pick("doubleClickDistance", 5);
    this.doubleClickAction = pick("doubleClickAction", "maximize");
    this.mousewheelRollup = pick("mousewheelRollup", true);
    this.scrollWorkspaces = pick("scrollWorkspaces", true);
    this.toggleWorkspaces = pick("toggleWorkspaces", false);
    this.wrapWorkspaces = pick("wrapWorkspaces", false);
    this.snapToWindows = pick("snapToWindows", false);
    this.tileOnMove = pick("tileOnMove", true);
    this.clickToFocus = pick("clickToFocus", true);
    this.focusDelay = pick("focusDelay", 250);
    this.raiseDelay = pick("raiseDelay", 250);
    this.raiseOnFocus = pick("raiseOnFocus", false);
    this.raiseWithAnyButton = pick("raiseWithAnyButton", true);
    this.cycleMinimized = pick("cycleMinimized", false);
    this.cycleWorkspaces = pick("cycleWorkspaces", false);
    this.maximizedOffset = pick("maximizedOffset", 0);
    this.boxMove = pick("boxMove", false);
    this.boxResize = pick("boxResize", false);
    this.cycleRaise = pick("cycleRaise", false);
    this.cycleAppsOnly = pick("cycleAppsOnly", false);
    this.cycleDrawFrame = pick("cycleDrawFrame", true);
    this.cyclePreview = pick("cyclePreview", true);
    this.cycleTabwinMode = pick("cycleTabwinMode", 0);
    this.preventFocusStealing = pick("preventFocusStealing", false);
    this.focusHint = pick("focusHint", true);
    this.urgentBlink = pick("urgentBlink", false);
    this.repeatUrgentBlink = pick("repeatUrgentBlink", false);
    this.activateAction = pick("activateAction", "bring");
    this.snapResist = pick("snapResist", false);
    this.cycleHidden = pick("cycleHidden", false);
    this.cycleMinimum = pick("cycleMinimum", true);
    this.horizScrollOpacity = pick("horizScrollOpacity", false);
    this.placementRatio = pick("placementRatio", 20);
    this.unredirectOverlays = pick("unredirectOverlays", true);
    this.vblankMode = pick("vblankMode", "auto");
    this.wrapLayout = pick("wrapLayout", true);
    this.workspaceRows = pick("workspaceRows", 1);
    this.wrapResistance = pick("wrapResistance", 10);
    this.wrapWindows = pick("wrapWindows", true);
    this.zoomPointer = pick("zoomPointer", true);
    for (const win of this.windows ?? []) {
      win.iconNode.hidden = !this.showAppIcon;
      win.titleNode.style.textAlign = this.titleAlignment;
    }
  }

  get workspaceCount() {
    return this.workspaceNames.length;
  }

  area() {
    return { width: this.surface.clientWidth, height: this.surface.clientHeight };
  }

  open(options) {
    const area = this.area();
    const width = Math.min(options.width ?? 800, area.width - 40);
    const height = Math.min(options.height ?? 560, area.height - 40);
    const offset = (this.windows.filter((w) => w.workspace === this.currentWorkspace).length % 8) * 24;
    const large = width * height * 100 >= area.width * area.height * this.placementRatio;
    const centered = this.centerPlacement || large;
    const x = centered ? Math.max(0, Math.round((area.width - width) / 2)) + offset : 40 + offset;
    const y = centered ? Math.max(0, Math.round((area.height - height) / 2)) + offset : 30 + offset;
    const win = new AppWindow(this, { ...options, width, height, x, y, workspace: this.currentWorkspace });
    win.id = ++this.nextId;
    win.el.dataset.id = String(win.id);
    win.session = this.nextSession ?? options.session ?? null;
    this.nextSession = null;
    this.windows.push(win);
    this.surface.append(win.el);
    const mayFocus = !this.preventFocusStealing || Date.now() - this.lastInput < 500;
    if (this.focusNew && mayFocus) win.focus();
    else {
      if (this.focusNew && this.focusHint) {
        win.urgent = true;
        win.el.classList.add("urgent");
      }
      this.changed();
    }
    return win;
  }

  focus(win, { raise = true } = {}) {
    if (!win.sticky && win.workspace !== this.currentWorkspace) {
      if (this.activateAction === "none") return;
      if (this.activateAction === "bring") win.workspace = this.currentWorkspace;
      else this.currentWorkspace = win.workspace;
    }
    win.urgent = false;
    win.el.classList.remove("urgent");
    win.desktopHidden = false;
    if (win.minimized) win.minimized = false;
    this.windows.forEach((other) => other.el.classList.toggle("active", other === win));
    if (raise) win.el.style.zIndex = String(++this.topZ + (win.above ? 1000000 : 0));
    this.active = win;
    this.changed();
  }

  workspaceColumns() {
    return Math.max(1, Math.ceil(this.workspaceCount / Math.max(1, this.workspaceRows)));
  }

  switchRelative(delta) {
    const count = this.workspaceCount;
    const columns = this.workspaceColumns();
    const rowStart = Math.floor(this.currentWorkspace / columns) * columns;
    const rowEnd = Math.min(count, rowStart + columns);
    const target = this.currentWorkspace + delta;
    if (this.workspaceRows > 1 && !this.wrapLayout && (target < rowStart || target >= rowEnd)) {
      return this.wrapWorkspaces ? this.switchWorkspace(delta > 0 ? rowStart : rowEnd - 1) : false;
    }
    if (target < 0 || target >= count) {
      if (!this.wrapWorkspaces) return false;
      return this.switchWorkspace((target + count) % count);
    }
    return this.switchWorkspace(target);
  }

  switchVertical(delta) {
    const count = this.workspaceCount;
    const columns = this.workspaceColumns();
    const target = this.currentWorkspace + delta * columns;
    if (target >= 0 && target < count) return this.switchWorkspace(target);
    if (!this.wrapLayout) return false;
    const rows = Math.ceil(count / columns);
    let wrapped = (delta > 0 ? 0 : rows - 1) * columns + (this.currentWorkspace % columns);
    if (wrapped >= count) wrapped -= columns;
    return this.switchWorkspace(wrapped);
  }

  switchWorkspace(index) {
    if (index < 0 || index >= this.workspaceCount) return false;
    if (index === this.currentWorkspace && this.toggleWorkspaces && this.previousWorkspace !== index) index = this.previousWorkspace;
    this.previousWorkspace = this.currentWorkspace;
    this.currentWorkspace = index;
    const top = this.visibleWindows().sort((a, b) => Number(b.el.style.zIndex) - Number(a.el.style.zIndex))[0] ?? null;
    this.active = top;
    this.changed();
    return true;
  }

  visibleWindows() {
    return this.windows.filter((win) => (win.sticky || win.workspace === this.currentWorkspace) && !win.minimized);
  }

  cycle(reverse = false) {
    const list = this.windows.filter((win) => (win.sticky || this.cycleWorkspaces || win.workspace === this.currentWorkspace) && (this.cycleMinimized || !win.minimized || (this.cycleHidden && win.desktopHidden)) && (this.cycleMinimum || !win.shaded)).sort((a, b) => Number(a.el.style.zIndex) - Number(b.el.style.zIndex));
    if (!list.length) return false;
    const index = list.indexOf(this.active);
    const target = reverse ? index - 1 : index + 1;
    if (!this.wrapCycle && (target < 0 || target >= list.length)) return false;
    const next = list[(target + list.length) % list.length];
    this.focus(next, { raise: this.cycleRaise || !this.cycling });
    this.cycleList = this.cycleAppsOnly ? list.filter((win, position) => win.appId === null || list.findIndex((other) => other.appId === win.appId) === position || win === next) : list;
    this.cycleTarget = next;
    return true;
  }

  beginCycle() {
    this.cycling = true;
  }

  endCycle() {
    if (!this.cycling) return;
    this.cycling = false;
    if (this.cycleTarget && !this.cycleRaise) this.raise(this.cycleTarget);
    this.cycleTarget = null;
  }

  addWorkspace() {
    this.workspaceNames.push("Workspace " + (this.workspaceNames.length + 1));
    this.changed();
    return true;
  }

  removeWorkspace() {
    if (this.workspaceNames.length <= 1) return false;
    const last = this.workspaceNames.length - 1;
    for (const win of this.windows) if (win.workspace === last) win.workspace = last - 1;
    this.workspaceNames.pop();
    if (this.currentWorkspace > last - 1) this.currentWorkspace = last - 1;
    this.changed();
    return true;
  }

  raise(win) {
    win.el.style.zIndex = String(++this.topZ + (win.above ? 1000000 : 0));
    this.changed();
  }

  lower(win) {
    this.bottomZ = (this.bottomZ ?? 9) - 1;
    win.el.style.zIndex = String(this.bottomZ);
    this.changed();
  }

  blur() {
    this.windows.forEach((win) => win.el.classList.remove("active"));
    this.active = null;
    this.dispatchEvent(new Event("change"));
  }

  showDesktop() {
    for (const win of this.visibleWindows()) {
      win.minimize();
      win.desktopHidden = true;
    }
  }

  remove(win) {
    this.windows = this.windows.filter((other) => other !== win);
    if (this.active === win) {
      this.active = null;
      const next = this.visibleWindows().sort((a, b) => Number(a.el.style.zIndex) - Number(b.el.style.zIndex)).at(-1);
      if (next) this.focus(next);
    }
    this.changed();
  }

  renderVisibility() {
    for (const win of this.windows) {
      win.el.hidden = win.minimized || !(win.sticky || win.workspace === this.currentWorkspace);
    }
  }

  changed() {
    this.renderVisibility();
    this.dispatchEvent(new Event("change"));
  }
}
