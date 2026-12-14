import { KEYS, storage as sandboxStorage } from "./sandbox.mjs";

const KEY = KEYS.session;

export const installSession = ({ manager, launcher, thebird, storage = sandboxStorage }) => {
  let restoring = false;
  let timer = null;
  const snapshot = () =>
    manager.windows
      .filter((win) => win.session)
      .map((win) => ({ session: win.session, rect: { ...win.rect }, workspace: win.workspace, minimized: win.minimized, maximized: win.maximized, shaded: win.shaded, active: manager.active === win }));
  const save = () => {
    if (restoring || timer) return;
    timer = setTimeout(() => {
      timer = null;
      storage.setItem(KEY, JSON.stringify(snapshot()));
    }, 200);
  };
  manager.addEventListener("change", save);
  let last = "";
  setInterval(() => {
    if (restoring) return;
    const now = JSON.stringify(snapshot());
    if (now !== last) {
      last = now;
      storage.setItem(KEY, now);
    }
  }, 500);
  window.addEventListener("pagehide", () => { if (!restoring) storage.setItem(KEY, JSON.stringify(snapshot())); });

  const place = (win, entry) => {
    win.rect = { ...entry.rect };
    win.workspace = entry.workspace ?? 0;
    win.applyRect();
    if (entry.maximized) win.toggleMaximize();
    if (entry.shaded) win.shade();
    if (entry.minimized) win.minimize();
  };

  const restore = () => {
    let saved = [];
    try {
      saved = JSON.parse(storage.getItem(KEY) ?? "[]");
    } catch {
      saved = [];
    }
    restoring = true;
    let active = null;
    for (const entry of saved) {
      const { appId, options = {} } = entry.session ?? {};
      if (!appId) continue;
      if (appId === "interface") {
        thebird.restoredRects.set(options.id, entry);
        thebird.openInterface(options.id, { raise: false });
        continue;
      }
      const before = manager.windows.length;
      launcher.open(appId, options);
      const win = manager.windows[manager.windows.length - 1];
      if (manager.windows.length === before || !win) continue;
      place(win, entry);
      if (entry.active) active = win;
    }
    if (active && !active.minimized) manager.focus(active);
    restoring = false;
    save();
    return saved.length;
  };
  return { restore, snapshot };
};
