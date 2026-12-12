export const installDeskApi = ({ manager, launcher, apps, shell, craft = null }) => {
  const find = (id) => manager.windows.find((win) => win.id === id);
  const describe = (win) => ({
    id: win.id,
    title: win.title,
    icon: win.icon,
    workspace: win.workspace,
    x: win.rect.x,
    y: win.rect.y,
    width: win.rect.width,
    height: win.rect.height,
    minimized: win.minimized,
    maximized: win.maximized,
    shaded: win.shaded,
    focused: manager.active === win,
  });
  window.webxfce = {
    windows: () => manager.windows.map(describe),
    apps: () => apps.map((app) => ({ id: app.id, name: app.name, kind: app.kind ?? "web", icon: app.icon })),
    workspaces: () => ({ current: manager.currentWorkspace, names: [...manager.workspaceNames] }),
    switchWorkspace: (index) => manager.switchWorkspace(index),
    focus: (id) => {
      const win = find(id);
      if (!win) return false;
      manager.focus(win);
      return true;
    },
    close: (id) => {
      const win = find(id);
      if (!win) return false;
      win.close();
      return true;
    },
    minimize: (id) => {
      const win = find(id);
      if (!win) return false;
      win.minimize();
      return true;
    },
    maximize: (id) => {
      const win = find(id);
      if (!win) return false;
      if (!win.maximized) win.toggleMaximize();
      return true;
    },
    restore: (id) => {
      const win = find(id);
      if (!win) return false;
      if (win.maximized) win.toggleMaximize();
      manager.focus(win);
      return true;
    },
    shade: (id) => {
      const win = find(id);
      if (!win) return false;
      win.shade();
      return true;
    },
    move: (id, x, y) => {
      const win = find(id);
      if (!win || win.maximized) return false;
      win.moveTo(x, y);
      return true;
    },
    resize: (id, width, height) => {
      const win = find(id);
      if (!win || win.maximized) return false;
      win.rect.width = Math.max(260, width);
      win.rect.height = Math.max(160, height);
      win.applyRect();
      return true;
    },
    launch: (appId) => {
      if (!apps.some((app) => app.id === appId)) return false;
      launcher.open(appId);
      return true;
    },
    openFile: (name) => {
      const app = launcher.openFile(name);
      return app ? app.id : null;
    },
    craft: () => (craft ? craft.all() : []),
    notifications: () => (shell ? shell.log.slice() : []),
    craftSwitch: (id) => (craft ? craft.switch(id).then(() => true) : Promise.resolve(false)),
    runExec: (exec) => (shell ? shell.runExec(exec) : null),
    notify: (text) => {
      if (!shell) return false;
      shell.notify(text);
      return true;
    },
    read: (id) => {
      const win = find(id);
      if (!win) return null;
      const frame = win.body.querySelector("iframe");
      if (frame) return { kind: "frame", src: frame.getAttribute("src") ?? "", text: null };
      return { kind: "dom", src: null, text: win.body.innerText };
    },
  };
  return window.webxfce;
};
