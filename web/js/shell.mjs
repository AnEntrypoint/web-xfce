import { el } from "./dom.mjs";
import { bool } from "./settings.mjs";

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
    this.log.push({ text, app, action: action?.label ?? null, at: new Date().toISOString() });
    const capped = this.settings ? bool(this.settings.get("xfce4-notifyd", "log-max-size-enabled") ?? "true") : true;
    while (capped && this.log.length > 50) this.log.shift();
    const note = el("div", { class: "toast", text });
    if (action) {
      note.append(
        el("button", {
          class: "toast-action",
          text: action.label,
          on: {
            click: () => {
              action.run();
              note.remove();
            },
          },
        }),
      );
    }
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
    const dialog = el("div", { id: "logout-dialog", class: "logout-dialog" },
      el("h3", { text: "Log Out" }),
      el("p", { text: "Are you sure you want to log out? Open windows are closed and the desktop restarts." }),
      el("button", { class: "logout-confirm", text: "Log Out", on: { click: () => { this.manager.windows.slice().forEach((win) => win.close()); dialog.remove(); this.notify("Logged out"); } } }),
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

  openApplicationsMenu(anchor) {
    this.launcher.showMenu(anchor ?? this.applicationsButton);
    return true;
  }
}
