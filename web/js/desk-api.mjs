import * as sandbox from "./sandbox.mjs";

let frameCounter = 0;

const ROLE_BY_TAG = { button: "button", textarea: "textbox", select: "combobox", a: "link", img: "image", iframe: "frame", h1: "heading", h2: "heading", h3: "heading", h4: "heading", h5: "heading", h6: "heading" };

const roleOf = (node) => {
  if (node.tagName === "INPUT") return node.type === "checkbox" ? "checkbox" : node.type === "button" ? "button" : "textbox";
  return ROLE_BY_TAG[node.tagName.toLowerCase()] ?? (node.children.length ? "group" : "text");
};

const uiNodes = (node) => {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent.trim();
    return text ? [{ role: "text", name: text }] : [];
  }
  if (node.nodeType !== Node.ELEMENT_NODE || node.hidden || node.tagName === "SCRIPT" || node.tagName === "STYLE") return [];
  const role = roleOf(node);
  const entry = { role };
  if (["textbox", "button", "checkbox", "link", "combobox"].includes(role)) {
    const box = node.getBoundingClientRect();
    entry.bounds = { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) };
  }
  const name = node.getAttribute("aria-label") ?? node.getAttribute("title") ?? "";
  if (name) entry.name = name;
  if (node.tagName === "TEXTAREA" || node.tagName === "INPUT") entry.value = node.value;
  if (node.tagName === "IFRAME") {
    entry.src = node.getAttribute("src") ?? "";
    node.dataset.frameId ||= "f" + ++frameCounter;
    entry.frameId = node.dataset.frameId;
  }
  if (node.tagName === "IMG") entry.name = node.getAttribute("alt") ?? "";
  const children = [...node.childNodes].flatMap((child) => uiNodes(child));
  if (children.length && role !== "textbox") entry.children = children;
  if (!children.length && role === "text" && !entry.name) return [];
  if (role === "button" || role === "link" || role === "heading") entry.name = entry.name || node.textContent.trim().slice(0, 120);
  if (role === "text") entry.name = node.textContent.trim().slice(0, 240);
  return [entry];
};

export const installDeskApi = ({ manager, launcher, apps, shell, craft = null, settings = null, thebird = null, migrations = [], handlerFor = () => null, workspace = null, events = null }) => {
  const find = (id) => manager.windows.find((win) => win.id === id);
  const rules = new Map();
  let ruleSeq = 0;
  const EVENT_ACTIONS = {
    open: () => (event) => launcher.openPath(event.value),
    notify: ({ text }) => (event) => shell.notify(String(text).replaceAll("{value}", event.value)),
  };
  const describe = (win) => ({
    id: win.id,
    appId: win.appId ?? null,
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
    openFile: (name, content = "") => {
      if (!content && String(name).startsWith("/") && launcher.vfs.exists(name)) {
        const opened = launcher.openPath(name);
        return opened ? opened.id ?? "filemanager" : null;
      }
      const app = launcher.openFile(name, content);
      return app ? app.id : null;
    },
    craft: () => (craft ? craft.all() : []),
    sandbox: {
      current: () => sandbox.currentSandbox(),
      list: () => sandbox.list(),
      create: (name) => sandbox.create(name),
      rename: (id, name) => sandbox.rename(id, name),
      remove: (id) => sandbox.remove(id),
      reset: (id) => sandbox.reset(id),
      url: (id) => sandbox.sandboxUrl(id),
      switch: (id) => {
        if (!sandbox.get(id)) throw new Error("no sandbox " + id);
        const url = sandbox.sandboxUrl(id);
        setTimeout(() => location.assign(url), 0);
        return { switching: id, url };
      },
      picker: () => {
        const url = sandbox.pickerUrl();
        setTimeout(() => location.assign(url), 0);
        return { picker: true, url };
      },
    },
    thebird: {
      interfaces: () => (thebird ? thebird.summary() : []),
      list: () => thebird.list(),
      open: (id) => !!thebird.openInterface(id),
      close: (id) => { thebird.windows.get(id)?.close(); return true; },
      notifyEcho: (title, body) => thebird.notifyEcho(title, body),
    },
    craftUrls: () => (craft ? Object.fromEntries(craft.urls) : {}),
    vfs: {
      list: (path) => launcher.vfs.list(path),
      exists: (path) => launcher.vfs.exists(path),
      read: (path) => launcher.vfs.read(path),
      write: (path, content) => launcher.vfs.write(path, content),
      remove: (path) => launcher.vfs.remove(path),
    },
    settings: {
      get: (channel, path) => settings?.get(channel, path),
      set: (channel, path, value) => settings?.set(channel, path, value),
      reset: () => settings?.reset(),
      overridden: () => (settings ? settings.overridden() : {}),
      channels: () => (settings ? Object.keys(settings.channels) : []),
      rows: (channel) => (settings ? { ...settings.channels[channel] } : {}),
    },
    notifications: () => (shell ? shell.log.slice() : []),
    openUrl: (spec) => launcher.openUrl(spec).id,
    craftSwitch: (id) => (craft ? craft.switch(id).then(() => true) : Promise.resolve(false)),
    craftAttach: (loader) => { craft?.attach(loader); return true; },
    showDesktop: () => { manager.showDesktop(); return true; },
    events: {
      catalog: () => (events ? events.catalog() : []),
      recent: (limit) => (events ? events.recent(limit) : []),
      when: (trigger, action) => {
        const run = typeof action === "function" ? action : EVENT_ACTIONS[action?.do]?.(action);
        if (!run) throw new Error("unknown event action " + JSON.stringify(action));
        const off = events.when(trigger, run);
        const id = ++ruleSeq;
        rules.set(id, { trigger, action: typeof action === "function" ? "function" : action, off });
        return id;
      },
      off: (id) => {
        rules.get(id)?.off();
        return rules.delete(id);
      },
      rules: () => [...rules].map(([id, { trigger, action }]) => ({ id, trigger, action })),
    },
    eventEmit: (type, value = "") => {
      if (type !== "mcp.call" || !events) return false;
      events.emit(type, value);
      return true;
    },
    fullscreen: (id) => { const win = manager.windows.find((w) => w.id === id); win?.toggleFullscreen(); return Boolean(win); },
    fs: {
      scan: async () => [...(await workspace.scan()).keys()],
      list: (path) => launcher.vfs.list(path),
      exists: (path) => launcher.vfs.exists(path),
      size: (path) => launcher.vfs.size(path),
      readText: (path) => launcher.vfs.readText(path),
      writeText: (path, text) => launcher.vfs.write(path, text).then(() => true),
      openPath: (path) => Boolean(launcher.openPath(path)),
    },
    craftDocument: (id) => {
      const files = manager.windows.find((win) => win.id === id)?.craftFiles;
      return files ? { path: files.state.path, ready: files.state.ready, hostBridge: files.state.hostBridge, saves: files.state.saves, opened: files.state.opened, dirty: files.state.dirty } : null;
    },
    migrations: () => migrations,
    brightness: (percent) => (percent === undefined ? shell.brightness ?? 100 : shell.setBrightness(percent)),
    screenReader: () => Boolean(document.getElementById("screen-reader")),
    mailLaunches: () => shell.mailLaunches ?? 0,
    handlerFor: (mime) => handlerFor(settings, mime)?.Name ?? null,
    openUri: (uri) => {
      const scheme = /^([a-z]+):/i.exec(uri)?.[1];
      const entry = handlerFor(settings, scheme ? "x-scheme-handler/" + scheme : "inode/directory");
      if (!entry) return false;
      return Boolean(scheme === "http" || scheme === "https" ? launcher.open("browser", { url: uri }) ?? true : shell.launchEntry(entry));
    },
    craftCall: async (id, method, ...args) => {
      const allowed = ["commands", "execute", "docInspect", "uiInspect", "screenshot", "request"];
      if (!allowed.includes(method)) throw new Error("unknown craft method " + method);
      const CHANNEL = { commands: ["ui.commands"], execute: ["ui.command", (command, params = {}) => ({ id: command, params })], docInspect: ["ui.state"], uiInspect: ["ui.inspect"], screenshot: ["ui.screenshot"] };
      const ALIAS = { docInspect: ["inspect"], uiInspect: [] };
      const LIGHTCRAFT_LISTS = ["library.info", "library.folders", "develop.controls", "albums.list", "presets.list", "profiles.list", "history.list", "activity.list", "keyword.list", "models.list", "template.list", "templates.list"];
      const commandOnly = (candidate) => {
        const run = async (command, params = {}) => {
          const text = await candidate.command(command, JSON.stringify(params ?? {}));
          try {
            return JSON.parse(text);
          } catch {
            return text;
          }
        };
        if (method === "execute") return run;
        if (method === "docInspect") return () => run("library.info");
        if (method === "uiInspect") return () => run("develop.controls");
        if (method === "commands") return async () => (await Promise.all(LIGHTCRAFT_LISTS.map((command) => run(command).then(() => command, () => null)))).filter(Boolean).map((command) => ({ id: command, enabled: true, readOnly: true }));
        return null;
      };
      const callable = (candidate) => {
        if (!candidate) return null;
        if (typeof candidate.command === "function" && typeof candidate.request !== "function" && typeof candidate[method] !== "function") return commandOnly(candidate);
        if (typeof candidate[method] === "function") return (...values) => candidate[method](...values);
        for (const name of ALIAS[method] ?? []) if (typeof candidate[name] === "function") return (...values) => candidate[name](...values);
        const channel = CHANNEL[method];
        if (channel && typeof candidate.request === "function") return (...values) => candidate.request(channel[0], channel[1] ? channel[1](...values) : values[0] ?? {});
        return null;
      };
      const appApi = () => manager.windows.filter((win) => win.appId === id).map((win) => callable(win.body.querySelector("iframe.craft-frame")?.contentWindow?.[id])).find(Boolean);
      const wake = () => {
        for (const win of manager.windows.filter((candidate) => candidate.appId === id)) {
          const view = win.body.querySelector("iframe.craft-frame")?.contentWindow;
          const canvas = view?.document?.querySelector("canvas");
          if (!canvas) continue;
          const box = canvas.getBoundingClientRect();
          const at = { clientX: box.left + box.width / 2 + Math.random() * 4, clientY: box.top + box.height / 2 + Math.random() * 4, bubbles: true, pointerType: "mouse" };
          canvas.dispatchEvent(new view.PointerEvent("pointermove", at));
          canvas.dispatchEvent(new view.MouseEvent("mousemove", at));
        }
      };
      const waking = setInterval(wake, 150);
      let canvasSince = null;
      let frameWaitSince = null;
      const noApi = () => {
        const view = manager.windows.filter((win) => win.appId === id).map((win) => win.body.querySelector("iframe.craft-frame")?.contentWindow).find(Boolean);
        let painted = false;
        try {
          painted = Boolean(view?.document?.querySelector("canvas")) && !view[id]?.request && !view[id]?.command && Boolean(view.wasmBindings);
        } catch {
          painted = false;
        }
        if (!painted) {
          canvasSince = null;
          return false;
        }
        canvasSince ??= Date.now();
        return Date.now() - canvasSince > 60000;
      };
      if (!appApi() && !manager.windows.some((win) => win.appId === id)) launcher.open(id);
      const deadline = Date.now() + 240000;
      const wait = (ms) => new Promise((done) => setTimeout(done, ms));
      let failure = null;
      while (Date.now() < deadline) {
        const target = appApi();
        if (target) {
          try {
            const limit = new Promise((_, reject) => setTimeout(() => reject(new Error(id + " " + method + " did not answer within 30 s")), 30000));
            const value = JSON.parse(JSON.stringify((await Promise.race([target(...args), limit])) ?? null));
            clearInterval(waking);
            return value;
          } catch (error) {
            failure = error;
            const frameless = /draw a frame/i.test(String(error.message ?? error));
            if (frameless) frameWaitSince ??= Date.now();
            if ((frameless && Date.now() - frameWaitSince > 20000) || !/wbindgen|undefined|not ready|memory access|initiali|draw a frame|not running yet/i.test(String(error.message ?? error))) {
              clearInterval(waking);
              throw error;
            }
          }
        }
        if (noApi()) {
          clearInterval(waking);
          throw new Error(id + " is running but this build publishes no control API (no window." + id + ".request); drive its window with desktop_click, desktop_type, desktop_key and desktop_screenshot");
        }
        await wait(1000);
      }
      clearInterval(waking);
      const status = craft?.status(id);
      throw new Error(id + " did not come up" + (failure ? ": " + failure.message : "") + (status ? " (loader: " + status.state + (status.error ? ", " + status.error : "") + ")" : ""));
    },
    frameBox: (id) => {
      const frame = manager.windows.find((win) => win.id === id)?.body.querySelector("iframe");
      if (!frame) return null;
      const box = frame.getBoundingClientRect();
      return { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) };
    },
    icons: () => [...document.querySelectorAll(".desk-icon[data-app]")].map((node) => { const box = node.getBoundingClientRect(); return { app: node.dataset.app, label: node.textContent.trim(), x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) }; }),
    craftTool: async (input) => {
      await craft.connect();
      return JSON.parse(await craft.loader.tool().execute(input));
    },
    craftOpen: (id) => (craft ? craft.open(id).then((info) => info.url) : Promise.resolve(null)),
    runExec: (exec) => (shell ? shell.runExec(exec) : null),
    notify: (text, app = null) => {
      if (!shell) return false;
      shell.notify(text, null, 4000, app);
      return true;
    },
    read: (id) => {
      const win = find(id);
      if (!win) return null;
      const frame = win.body.querySelector("iframe");
      if (frame) return { kind: "frame", src: frame.getAttribute("src") ?? "", text: null };
      return { kind: "dom", src: null, text: win.body.innerText };
    },
    tree: (id) => {
      const win = find(id);
      if (!win) return null;
      return { id, title: win.title, role: "window", children: [...win.el.children].flatMap((child) => uiNodes(child)) };
    },
    box: (id) => {
      const win = find(id);
      if (!win) return null;
      const rect = win.el.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    },
    editorText: (id) => {
      const win = find(id);
      const area = win?.body.querySelector("textarea");
      return area ? area.value : null;
    },
  };
  return window.webxfce;
};
