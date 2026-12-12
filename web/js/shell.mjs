import { el } from "./dom.mjs";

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

  notify(text, action = null, timeout = 4000) {
    this.log.push({ text, action: action?.label ?? null, at: new Date().toISOString() });
    if (this.log.length > 50) this.log.shift();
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
