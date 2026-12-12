import { WindowManager } from "./wm.mjs";
import { Panels } from "./panel.mjs";
import { Desktop } from "./desktop.mjs";
import { Launcher } from "./launcher.mjs";
import { Shell } from "./shell.mjs";
import { el } from "./dom.mjs";
import { loadConfig } from "./api.mjs";
import { loadSettings, valueOf, bool } from "./settings.mjs";
import { installDeskApi } from "./desk-api.mjs";
import { installKeyboard } from "./keyboard.mjs";
import { CraftLoader } from "./craft-loader.mjs";
import { createBackend } from "./backend.mjs";
import { Vfs } from "./vfs.mjs";
import { installBackendBridge } from "./backend-bridge.mjs";

const { apps, live, backend: backendConfig } = await loadConfig();
const backend = createBackend(backendConfig);
const settings = await loadSettings();
const layout = valueOf(settings, "xfwm4", "general/button_layout", "O|SHMC");
const workspaceCount = Number(valueOf(settings, "xfwm4", "general/workspace_count", 4));
const workspaceNames = String(valueOf(settings, "xfwm4", "general/workspace_names", "Workspace 1, Workspace 2, Workspace 3, Workspace 4")).split(",").map((name) => name.trim()).slice(0, workspaceCount);
const manager = new WindowManager(document.getElementById("surface"), {
  layout,
  snapWidth: bool(valueOf(settings, "xfwm4", "general/snap_to_border", "false")) ? Number(valueOf(settings, "xfwm4", "general/snap_width", 10)) : 0,
  workspaceNames,
  focusNew: bool(valueOf(settings, "xfwm4", "general/focus_new", "true")),
  centerPlacement: valueOf(settings, "xfwm4", "general/placement_mode", "center") === "center",
  easyClick: valueOf(settings, "xfwm4", "general/easy_click", "Alt") === "Alt",
  showAppIcon: bool(valueOf(settings, "xfwm4", "general/show_app_icon", "false")),
  titleAlignment: valueOf(settings, "xfwm4", "general/title_alignment", "left"),
  wrapCycle: bool(valueOf(settings, "xfwm4", "general/wrap_cycle", "true")),
});
const craft = new CraftLoader({ backend });
const launcher = new Launcher({ manager, apps, live, backend, craft });
const shell = new Shell({ manager, launcher, toasts: document.getElementById("toasts") });
launcher.notify = (text) => shell.notify(text);
launcher.vfs = new Vfs();
launcher.settings = settings;
new Panels({ top: document.getElementById("panel-top"), dock: document.getElementById("panel-dock"), settings, manager, shell, craft });
craft.addEventListener("change", (event) => {
  const { type, app, status } = event.detail;
  if (type === "loaded" && status) shell.notify(status.version ? app + " " + status.version + " loaded from " + (status.source ?? "cache") : app + " loaded");
  if (type === "update-ready") shell.notify(app + " " + status.available + " is downloaded and verified", { label: "Switch now", run: () => craft.switch(app).catch((error) => shell.notify(error.message)) }, 0);
  if (type === "progress" && status && status.received === status.total) shell.notify(app + " download complete, verifying");
  if (type === "error") shell.notify(app + ": " + (event.detail.event.message ?? "load failed"));
  if (type === "unreachable") shell.notify("thebird craft loader unreachable: " + event.detail.message);
});
craft.refresh().then((ok) => {
  if (ok) craft.connect();
});
new Desktop({
  root: document.getElementById("desktop"),
  iconsElement: document.getElementById("icons"),
  launcher,
  apps,
  layout: settings.desktopIcons ?? [],
});
installDeskApi({ manager, launcher, apps, shell, craft, settings });
installBackendBridge({ backend });
installKeyboard({ settings, manager, shell });
