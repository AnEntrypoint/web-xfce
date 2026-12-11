import { WindowManager } from "./wm.mjs";
import { Panel } from "./panel.mjs";
import { Desktop } from "./desktop.mjs";
import { Launcher } from "./launcher.mjs";
import { loadConfig } from "./api.mjs";

const { apps, live } = await loadConfig();
const manager = new WindowManager(document.getElementById("surface"));
const launcher = new Launcher({ manager, apps, live });
new Panel({ element: document.getElementById("panel"), manager, launcher });
new Desktop({
  root: document.getElementById("desktop"),
  iconsElement: document.getElementById("icons"),
  launcher,
  apps,
});
if (apps[0]) launcher.open(apps[0].id);
