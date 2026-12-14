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
import { installAppearance, wmOptions } from "./appearance.mjs";
import { installScreensaver } from "./screensaver.mjs";
import { CraftLoader } from "./craft-loader.mjs";
import { createBackend } from "./backend.mjs";
import { createFreddie } from "./freddie.mjs";
import { Vfs } from "./vfs.mjs";
import { WorkspaceFs } from "./workspace-fs.mjs";
import { installBackendBridge } from "./backend-bridge.mjs";
import { installBirdmanRelay } from "./birdman-relay.mjs";
import { installFreddieTunnel } from "./freddie-tunnel.mjs";
import { ThebirdHost } from "./thebird-host.mjs";
import { installSession } from "./session.mjs";
import { runMigrations } from "./migrations.mjs";
import { createAgentEvents, watchFiles, watchWindows } from "./agent-events.mjs";
import { handlerFor } from "./launchers.mjs";
import { chooseSandbox } from "./picker.mjs";
import { currentSandbox } from "./sandbox.mjs";

await chooseSandbox();

const { apps, live, backend: backendConfig, freddie: freddieConfig } = await loadConfig();
const loopback = (hostname) => hostname === "127.0.0.1" || hostname === "localhost";
const override = new URLSearchParams(location.search).get("backend");
const overridden = override && loopback(location.hostname) && loopback(new URL(override).hostname);
const backend = createBackend(overridden ? { ...backendConfig, url: override } : backendConfig, currentSandbox().id);
const freddieOverride = new URLSearchParams(location.search).get("freddie");
const freddieOverridden = freddieOverride && loopback(location.hostname) && loopback(new URL(freddieOverride).hostname);
const freddie = createFreddie(freddieOverridden ? { ...freddieConfig, mode: "server", url: freddieOverride } : freddieConfig);
const settings = await loadSettings();
const layout = valueOf(settings, "xfwm4", "general/button_layout", "O|SHMC");
const workspaceCount = Number(valueOf(settings, "xfwm4", "general/workspace_count", 4));
const workspaceNames = String(valueOf(settings, "xfwm4", "general/workspace_names", "Workspace 1, Workspace 2, Workspace 3, Workspace 4")).split(",").map((name) => name.trim()).slice(0, workspaceCount);
const manager = new WindowManager(document.getElementById("surface"), { ...wmOptions(settings), workspaceNames });
const craft = new CraftLoader({ backend });
const launcher = new Launcher({ manager, apps, live, backend, freddie, craft });
const shell = new Shell({ manager, launcher, toasts: document.getElementById("toasts") });
launcher.notify = (text) => shell.notify(text);
shell.settings = settings;
const migrations = runMigrations(settings);
shell.restoreBrightness();
launcher.vfs = new Vfs();
launcher.settings = settings;
new Panels({ top: document.getElementById("panel-top"), dock: document.getElementById("panel-dock"), settings, manager, shell, craft });
craft.addEventListener("change", (event) => {
  const { type, app, status } = event.detail;
  if (type === "loaded" && status) shell.notify(status.version ? app + " " + status.version + " loaded from " + (status.source ?? "cache") : app + " loaded");
  if (type === "update-ready") shell.notify(app + " " + status.available + " is downloaded and verified", { label: "Switch now", run: () => craft.switch(app).catch((error) => shell.notify(error.message)) }, 0);
  if (type === "progress" && status && status.received === status.total) shell.notify(app + " download complete, verifying");
  if (type === "switched") shell.notify(app + " switched to " + status.version);
  if (type === "error") shell.notify(app + ": " + (event.detail.event.message ?? "load failed"));
  if (type === "unreachable") shell.notify("thebird craft loader unreachable: " + event.detail.message);
});
const thebird = new ThebirdHost({ backend, manager, launcher, shell, craft });
launcher.thebird = thebird;
const workspace = new WorkspaceFs({ thebird });
launcher.vfs.setMount(workspace);
const agentEvents = createAgentEvents();
const desktop = new Desktop({
  root: document.getElementById("desktop"),
  iconsElement: document.getElementById("icons"),
  launcher,
  apps,
  layout: settings.desktopIcons ?? [],
  manager,
  settings,
  events: agentEvents,
});
watchWindows(manager, agentEvents);
watchFiles(launcher.vfs, agentEvents);
{
  const notifyOriginal = shell.notify.bind(shell);
  shell.notify = (text, action = null, timeout = 4000, app = null) => {
    agentEvents.emit("notification", String(text));
    return notifyOriginal(text, action, timeout, app);
  };
  document.addEventListener("copy", () => {
    const text = String(window.getSelection?.() ?? "");
    if (text) agentEvents.emit("clipboard.changed", text);
  });
  document.addEventListener("cut", () => {
    const text = String(window.getSelection?.() ?? "");
    if (text) agentEvents.emit("clipboard.changed", text);
  });
}
launcher.desktopMenu = () => desktop.menuAt(220, 160);
launcher.shell = shell;
installDeskApi({ manager, launcher, apps, shell, craft, settings, thebird, migrations, handlerFor, workspace, events: agentEvents });
installBackendBridge({ backend });
installBirdmanRelay({ backend });
installKeyboard({ settings, manager, shell, events: agentEvents });
installAppearance({ settings, manager });
installScreensaver({ settings, shell });
const session = installSession({ manager, launcher, thebird });
installFreddieTunnel({ backend });
session.restore();
