import { el } from "./dom.mjs";
import { bool } from "./settings.mjs";
import { HOME } from "./vfs.mjs";
import { openPopup } from "./popup.mjs";
import { KEYS, storage as sandboxStorage, openPicker } from "./sandbox.mjs";

const STAGE_NAMES = {
  "exo-open --launch FileManager": { stage: 3, name: "File Manager" },
  "exo-open --launch WebBrowser": { stage: 3, name: "Web Browser" },
  "xfce4-appfinder": { stage: 3, name: "Application Finder" },
  "xfce4-appfinder --collapsed": { stage: 3, name: "Application Finder" },
  "xfce4-appfinder -c": { stage: 3, name: "Application Finder" },
  thunar: { stage: 3, name: "File Manager" },
  xflock4: { stage: 2, name: "Lock screen" },
  "xfce4-session-logout": { stage: 2, name: "Log out" },
  "xfce4-taskmanager": { stage: 3, name: "Task Manager" },
  "xfce4-screenshooter": { stage: 2, name: "Screenshot" },
  "xfce4-display-settings": { stage: 3, name: "Display Settings" },
};

const TERMINAL = "exo-open --launch TerminalEmulator";

export class Shell {
  constructor({ manager, launcher, toasts }) {
    this.manager = manager;
    this.launcher = launcher;
    this.toasts = toasts;
    this.applicationsButton = null;
    this.log = [];
  }

  registerApp(app) {
    if (!app || !this.settings) return;
    const known = String(this.settings.get("xfce4-notifyd", "applications/known_applications") ?? "").split(",").map((item) => item.trim()).filter(Boolean);
    if (!known.includes(app)) this.settings.set("xfce4-notifyd", "applications/known_applications", [...known, app].join(", "));
  }

  notify(text, action = null, timeout = 4000, app = null) {
    this.registerApp(app);
    const actions = [action].flat().filter(Boolean);
    this.log.push({ text, app, action: actions.map((item) => item.label).join(", ") || null, at: new Date().toISOString() });
    const capped = this.settings ? bool(this.settings.get("xfce4-notifyd", "log-max-size-enabled") ?? "true") : true;
    while (capped && this.log.length > 50) this.log.shift();
    const note = el("div", { class: "toast", text });
    for (const item of actions) {
      note.append(
        el("button", {
          class: "toast-action",
          text: item.label,
          on: {
            click: () => {
              item.run();
              note.remove();
            },
          },
        }),
      );
    }
    if (!timeout) note.append(el("button", { class: "toast-dismiss", title: "Dismiss", "aria-label": "Dismiss notification", text: "×", on: { click: () => note.remove() } }));
    this.toasts.append(note);
    if (timeout) setTimeout(() => note.remove(), timeout);
    return note;
  }

  startupNotice() {
    document.body.style.cursor = "progress";
    clearTimeout(this.startupTimer);
    this.startupTimer = setTimeout(() => { document.body.style.cursor = ""; }, 1200);
  }

  launchEntry(entry) {
    if (bool(entry.StartupNotify ?? "false")) this.startupNotice();
    if (bool(entry.Terminal ?? "false")) {
      this.launcher.open("thebird", { run: entry.Exec });
      return { ok: true, app: "thebird" };
    }
    return this.runExec(entry.Exec);
  }

  pickRegion() {
    return new Promise((resolve) => {
      const overlay = el("div", { id: "region-picker", class: "region-picker" });
      const box = el("div", { class: "region-box" });
      overlay.append(box);
      let start = null;
      const finish = (value) => {
        overlay.remove();
        window.removeEventListener("keydown", onKey, true);
        resolve(value);
      };
      const onKey = (event) => {
        if (event.key === "Escape") finish(null);
      };
      overlay.addEventListener("pointerdown", (event) => {
        start = { x: event.clientX, y: event.clientY };
        Object.assign(box.style, { left: start.x + "px", top: start.y + "px", width: "0px", height: "0px" });
      });
      overlay.addEventListener("pointermove", (event) => {
        if (!start) return;
        Object.assign(box.style, { left: Math.min(start.x, event.clientX) + "px", top: Math.min(start.y, event.clientY) + "px", width: Math.abs(event.clientX - start.x) + "px", height: Math.abs(event.clientY - start.y) + "px" });
      });
      overlay.addEventListener("pointerup", (event) => {
        if (!start) return;
        const region = { x: Math.min(start.x, event.clientX), y: Math.min(start.y, event.clientY), width: Math.abs(event.clientX - start.x), height: Math.abs(event.clientY - start.y) };
        finish(region.width > 2 && region.height > 2 ? region : null);
      });
      window.addEventListener("keydown", onKey, true);
      document.body.append(overlay);
    });
  }

  async rasterize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const css = [...document.styleSheets].map((sheet) => { try { return [...sheet.cssRules].map((rule) => rule.cssText).join("\n"); } catch { return ""; } }).join("\n");
    const stage = document.createElement("div");
    stage.innerHTML = document.body.innerHTML;
    stage.querySelectorAll("script, #toasts, #region-picker, #backend-frame:not([data-seated])").forEach((node) => node.remove());
    stage.querySelectorAll("iframe").forEach((frame) => {
      const placeholder = document.createElement("div");
      placeholder.className = frame.className;
      placeholder.style.cssText = frame.style.cssText;
      placeholder.style.background = "#ffffff";
      frame.replaceWith(placeholder);
    });
    const liveAreas = [...document.body.querySelectorAll("textarea")];
    stage.querySelectorAll("textarea").forEach((area, index) => { area.textContent = liveAreas[index]?.value ?? ""; });
    stage.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
    stage.style.cssText = "position:relative;overflow:hidden;width:" + width + "px;height:" + height + "px;background:#1c2a3c;font-family:system-ui,sans-serif;font-size:13px";
    const markup = new XMLSerializer().serializeToString(stage);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml"><style>' + css + "</style>" + markup + "</div></foreignObject></svg>";
    const image = new Image();
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d").drawImage(image, 0, 0);
    return canvas;
  }

  async tabCapture() {
    const media = navigator.mediaDevices;
    if (!media?.getDisplayMedia) return null;
    let stream;
    try {
      stream = await media.getDisplayMedia({ video: true, audio: false, preferCurrentTab: true, selfBrowserSurface: "include", surfaceSwitching: "exclude" });
    } catch {
      return null;
    }
    try {
      const video = document.createElement("video");
      video.muted = true;
      video.srcObject = stream;
      await video.play();
      await new Promise((done) => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(done) : setTimeout(done, 200)));
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext("2d").drawImage(video, 0, 0);
      return canvas;
    } finally {
      stream.getTracks().forEach((track) => track.stop());
    }
  }

  async capture(kind) {
    let area = { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };
    if (kind === "window") {
      const active = this.manager.active?.el;
      if (!active) {
        this.notify("Screenshot: no active window");
        return null;
      }
      const rect = active.getBoundingClientRect();
      area = { x: Math.max(0, Math.round(rect.x)), y: Math.max(0, Math.round(rect.y)), width: Math.round(rect.width), height: Math.round(rect.height) };
    } else if (kind === "region") {
      const region = await this.pickRegion();
      if (!region) return null;
      area = { x: Math.round(region.x), y: Math.round(region.y), width: Math.round(region.width), height: Math.round(region.height) };
    }
    this.toasts.style.visibility = "hidden";
    let full;
    try {
      full = (await this.tabCapture()) ?? (await this.rasterize());
    } finally {
      this.toasts.style.visibility = "";
    }
    const scale = full.width / window.innerWidth;
    const crop = document.createElement("canvas");
    crop.width = Math.max(1, Math.round(area.width * scale));
    crop.height = Math.max(1, Math.round(area.height * scale));
    crop.getContext("2d").drawImage(full, area.x * scale, area.y * scale, area.width * scale, area.height * scale, 0, 0, crop.width, crop.height);
    return crop;
  }

  async screenshot(kind = "screen", target = "file") {
    this.notify("Screenshot: capturing");
    try {
      const crop = await this.capture(kind);
      if (!crop) return false;
      if (target === "clipboard") {
        const blob = await new Promise((done, fail) => crop.toBlob((result) => (result ? done(result) : fail(new Error("no image data"))), "image/png"));
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        this.notify("Screenshot copied to the clipboard");
        return true;
      }
      const vfs = this.launcher.vfs;
      const name = vfs.uniqueName(HOME + "/Pictures", "Screenshot.png");
      vfs.write(HOME + "/Pictures/" + name, crop.toDataURL("image/png"));
      this.notify("Screenshot saved to ~/Pictures/" + name);
      return true;
    } catch (error) {
      this.notify("Screenshot failed: " + error.message);
      return false;
    }
  }

  screenshotMenu(anchor) {
    openPopup({
      anchor,
      items: [
        { label: "Copy whole screen", action: () => this.screenshot("screen", "clipboard") },
        { label: "Copy active window", action: () => this.screenshot("window", "clipboard") },
        { label: "Copy region…", action: () => this.screenshot("region", "clipboard") },
      ],
    });
  }

  overlay(id, text, onWake) {
    if (document.getElementById(id)) return false;
    const screen = el("div", { id, class: "lock-screen", text });
    screen.addEventListener("pointerdown", () => { screen.remove(); onWake(); });
    document.body.append(screen);
    return true;
  }

  suspend() {
    return this.overlay("suspended", "Suspended. Click to wake.", () => {
      if (bool(this.settings?.get("xfce4-power-manager", "xfce4-power-manager/lock-screen-suspend-hibernate") ?? "false")) this.lock();
    });
  }

  sleepDisplay() {
    return this.overlay("display-sleep", "", () => {
      if (bool(this.settings?.get("xfce4-power-manager", "xfce4-power-manager/lock-screen-sleep") ?? "false")) this.lock();
    });
  }

  sessionMenu(anchor) {
    openPopup({
      anchor,
      items: [
        { label: "Switch sandbox…", action: () => openPicker() },
        { separator: true },
        { label: "Lock Screen", action: () => this.lock() },
        { label: "Suspend", action: () => this.suspend() },
        { label: "Sleep Display", action: () => this.sleepDisplay() },
        { separator: true },
        { label: "Log Out", action: () => this.logout() },
      ],
    });
  }

  lock() {
    if (document.getElementById("lock-screen")) return false;
    const clock = el("div", { class: "lock-clock" });
    const tick = () => { clock.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); };
    tick();
    const timer = setInterval(tick, 1000);
    const unlock = el("button", { class: "lock-unlock", text: "Unlock", on: { click: () => { clearInterval(timer); screen.remove(); } } });
    const screen = el("div", { id: "lock-screen", class: "lock-screen" }, el("div", { class: "lock-title", text: "Screen locked" }), clock, unlock);
    document.body.append(screen);
    unlock.focus();
    return true;
  }

  logout() {
    if (document.getElementById("logout-dialog")) return false;
    const dialog = el("div", { id: "logout-dialog", class: "logout-dialog", role: "alertdialog", "aria-label": "Log Out" },
      el("h3", { text: "Log Out" }),
      el("p", { text: "Are you sure you want to log out? Open windows are closed and the desktop restarts." }),
      el("button", { class: "logout-confirm", text: "Log Out", on: { click: () => { this.manager.windows.slice().forEach((win) => win.close()); this.exitBrightness(); dialog.remove(); this.notify("Logged out"); } } }),
      el("button", { class: "logout-cancel", text: "Cancel", on: { click: () => dialog.remove() } }),
    );
    document.body.append(dialog);
    return true;
  }

  xkill() {
    this.notify("Click a window to close it, Escape to cancel");
    const finish = () => {
      document.body.style.cursor = "";
      window.removeEventListener("pointerdown", pick, true);
      window.removeEventListener("keydown", cancel, true);
    };
    const pick = (event) => {
      const target = event.target.closest?.(".window");
      finish();
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      const win = this.manager.windows.find((candidate) => candidate.el === target);
      win?.close();
    };
    const cancel = (event) => {
      if (event.key === "Escape") finish();
    };
    document.body.style.cursor = "crosshair";
    window.addEventListener("pointerdown", pick, true);
    window.addEventListener("keydown", cancel, true);
    return true;
  }

  unavailable(name, stage) {
    this.notify(name + " arrives in stage " + stage + " of the complete desktop");
    return { ok: false, stage };
  }

  runExec(exec) {
    const command = String(exec).replace(/\s+%[a-zA-Z]\b/g, "").trim();
    if (command === TERMINAL) {
      this.launcher.open("thebird");
      return { ok: true, app: "thebird" };
    }
    if (command === "xfce4-popup-applicationsmenu") {
      this.openApplicationsMenu(this.applicationsButton);
      return { ok: true, app: "menu" };
    }
    if (command === "xfce4-screenshooter" || command === "xfce4-screenshooter -w" || command === "xfce4-screenshooter -r") {
      this.screenshot(command.endsWith("-w") ? "window" : command.endsWith("-r") ? "region" : "screen");
      return { ok: true, app: "screenshot" };
    }
    if (command === "xflock4") {
      this.lock();
      return { ok: true, app: "lock" };
    }
    if (command === "xfce4-session-logout") {
      this.logout();
      return { ok: true, app: "logout" };
    }
    if (command === "xkill") {
      this.xkill();
      return { ok: true, app: "xkill" };
    }
    if (command === "orca") {
      return { ok: true, app: "orca", enabled: this.toggleScreenReader() };
    }
    if (command === "exo-open --launch MailReader") {
      this.openMail();
      return { ok: true, app: "mail" };
    }
    if (command === "xfdesktop --menu") {
      this.launcher.desktopMenu?.();
      return { ok: true, app: "desktop-menu" };
    }
    if (command.startsWith("exo-open --launch WebBrowser")) {
      this.launcher.open("browser");
      return { ok: true, app: "browser" };
    }
    if (command === "thunar" || command.startsWith("exo-open --launch FileManager")) {
      this.launcher.open("filemanager");
      return { ok: true, app: "filemanager" };
    }
    if (command.startsWith("xfce4-settings-manager") || command.startsWith("xfce4-display-settings")) {
      this.launcher.open("settings", command.startsWith("xfce4-display-settings") ? { pane: "Display" } : {});
      return { ok: true, app: "settings" };
    }
    if (command === "xfce4-taskmanager") {
      this.launcher.open("taskmanager");
      return { ok: true, app: "taskmanager" };
    }
    if (command.startsWith("xfce4-appfinder")) {
      this.launcher.open("appfinder");
      return { ok: true, app: "appfinder" };
    }
    const known = STAGE_NAMES[command] ?? Object.entries(STAGE_NAMES).find(([key]) => command.startsWith(key))?.[1];
    if (known) return this.unavailable(known.name, known.stage);
    return this.unavailable(command, "later");
  }

  toggleScreenReader() {
    const existing = document.getElementById("screen-reader");
    if (existing) {
      this.screenReaderStop?.();
      existing.remove();
      this.screenReaderStop = null;
      return false;
    }
    const region = el("div", { id: "screen-reader", class: "sr-only", role: "status", "aria-live": "polite" });
    document.body.append(region);
    const announce = () => {
      const active = this.manager.active;
      region.textContent = active ? active.title + " window focused" : "Desktop";
    };
    this.manager.addEventListener("change", announce);
    this.screenReaderStop = () => this.manager.removeEventListener("change", announce);
    announce();
    return true;
  }

  openMail(address = "") {
    const link = el("a", { href: "mailto:" + address });
    link.dataset.launched = "mail";
    document.body.append(link);
    link.click();
    link.remove();
    this.mailLaunches = (this.mailLaunches ?? 0) + 1;
    return true;
  }

  brightnessEnabled() {
    return !this.settings || Number(this.settings.get("xfce4-power-manager", "xfce4-power-manager/brightness-switch") ?? 0) === 0;
  }

  applyBrightness(value) {
    this.brightness = value;
    document.getElementById("desktop")?.style.setProperty("filter", value === 100 ? "" : "brightness(" + value / 100 + ")");
  }

  setBrightness(percent) {
    if (!this.brightnessEnabled()) return false;
    const value = Math.min(100, Math.max(10, Math.round(percent)));
    this.applyBrightness(value);
    sandboxStorage.setItem(KEYS.brightness, String(value));
    return true;
  }

  restoreBrightness() {
    return this.setBrightness(Number(sandboxStorage.getItem(KEYS.brightness) ?? 100));
  }

  exitBrightness() {
    if (!bool(this.settings?.get("xfce4-power-manager", "xfce4-power-manager/brightness-switch-restore-on-exit") ?? "false")) return false;
    sandboxStorage.removeItem(KEYS.brightness);
    this.applyBrightness(100);
    return true;
  }

  openApplicationsMenu(anchor) {
    this.launcher.showMenu(anchor ?? this.applicationsButton);
    return true;
  }
}
