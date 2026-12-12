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

const { apps, live, thebirdUrl } = await loadConfig();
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
});
const launcher = new Launcher({ manager, apps, live, thebirdUrl });
const shell = new Shell({ manager, launcher, toasts: document.getElementById("toasts") });
new Panels({ top: document.getElementById("panel-top"), dock: document.getElementById("panel-dock"), settings, manager, shell });
new Desktop({
  root: document.getElementById("desktop"),
  iconsElement: document.getElementById("icons"),
  launcher,
  apps,
  layout: settings.desktopIcons ?? [],
});
installDeskApi({ manager, launcher, apps, shell });
installKeyboard({ settings, manager, shell });
if (!live) {
  document.body.append(
    el("div", {
      id: "hosted-note",
      class: "hosted-note",
      text: "Hosted demo: web apps and the Thebird window work here. Native X apps and edge processes need the local desktop server: run \"npm start\" in web-xfce.",
    }),
  );
}
