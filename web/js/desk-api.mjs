import * as sandbox from "./sandbox.mjs";
import { buildApi } from "./ops.mjs";

export const installDeskApi = ({ manager, launcher, apps, shell, craft = null, settings = null, thebird = null, migrations = [], handlerFor = () => null, workspace = null, events = null }) => {
  const find = (id) => manager.windows.find((win) => win.id === id);
  window.webxfce = buildApi({ manager, launcher, apps, shell, craft, settings, thebird, migrations, handlerFor, workspace, events, sandbox, find, rules: new Map(), ruleSeq: 0 });
  return window.webxfce;
};
