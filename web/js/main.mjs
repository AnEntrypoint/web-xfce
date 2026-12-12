import { WindowManager } from "./wm.mjs";
import { Panel } from "./panel.mjs";
import { Desktop } from "./desktop.mjs";
import { Launcher } from "./launcher.mjs";
import { el } from "./dom.mjs";
import { loadConfig } from "./api.mjs";
import { installDeskApi } from "./desk-api.mjs";

const { apps, live, thebirdUrl } = await loadConfig();
const manager = new WindowManager(document.getElementById("surface"));
const launcher = new Launcher({ manager, apps, live, thebirdUrl });
new Panel({ element: document.getElementById("panel"), manager, launcher });
new Desktop({
  root: document.getElementById("desktop"),
  iconsElement: document.getElementById("icons"),
  launcher,
  apps,
});
installDeskApi({ manager, launcher, apps });
if (!live) {
  document.body.append(
    el("div", {
      id: "hosted-note",
      class: "hosted-note",
      text: "Hosted demo: web apps and the Thebird window work here. Native X apps and edge processes need the local desktop server: run \"npm start\" in web-xfce.",
    }),
  );
}
