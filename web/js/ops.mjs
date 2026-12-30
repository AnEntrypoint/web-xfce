export const CRAFT_APPS = ["cadcraft", "deckcraft", "designcraft", "effectcraft", "figcraft", "filmcraft", "gridcraft", "lightcraft", "pdfcraft", "photocraft", "soundcraft", "vectorcraft", "wordcraft"];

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
  if (["textbox", "button", "checkbox", "link", "combobox"].includes(role)) entry.bounds = rounded(node.getBoundingClientRect());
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

const rounded = ({ x, y, width, height }) => ({ x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) });
const centre = (rect) => ({ x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) });
const need = (condition, message) => {
  if (!condition) throw new Error(message);
};
const onWin = (miss, fn) => (c, id, ...rest) => {
  const win = c.find(id);
  return win ? fn(c, win, ...rest) : miss;
};
const via = (get, method) => (c, ...values) => get(c)?.[method](...values);
const sb = (c) => c.sandbox;
const vfs = (c) => c.launcher.vfs;
const st = (c) => c.settings;
const tb = (c) => c.thebird;
const frameOf = (w) => w.engineView?.frame ?? w.body.querySelector("iframe");
const go = (url, result) => {
  setTimeout(() => location.assign(url), 0);
  return result;
};
const ok = (value) => ({ ok: value });
export const known = (value, { id }) => (need(value != null, "no window " + id), value);

const ID = { "id!": "integer" };
const PATH = { "path!": "string" };
const RO = { ro: true };
const W = (tool, more) => ({ tool, out: ok, ...more });
const perApp = (verb, desc, args, more) => ["craft:" + verb, desc, args, null, { api: false, each: CRAFT_APPS, tool: "{app}_" + verb, ...more }];

const eventAction = (c, action) => (typeof action === "function" ? action : { open: () => (event) => c.launcher.openPath(event.value), notify: ({ text }) => (event) => c.shell.notify(String(text).replaceAll("{value}", event.value)) }[action?.do]?.(action));

const craftCall = async (c, id, method, ...args) => {
  const { manager, launcher, craft } = c;
  const allowed = ["commands", "execute", "docInspect", "uiInspect", "screenshot", "request"];
  if (!allowed.includes(method)) throw new Error("unknown craft method " + method);
  const READS = new Set(["commands", "docInspect", "uiInspect", "screenshot"]);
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
    const channel = CHANNEL[method];
    const requested = channel && typeof candidate.request === "function" ? (...values) => candidate.request(channel[0], channel[1] ? channel[1](...values) : values[0] ?? {}) : null;
    const direct = [method, ...(ALIAS[method] ?? [])].find((name) => typeof candidate[name] === "function");
    if (!direct) return requested;
    const call = (...values) => candidate[direct](...values);
    if (!requested || !READS.has(method)) return call;
    return async (...values) => {
      try {
        return await call(...values);
      } catch (error) {
        return requested(...values).catch(() => Promise.reject(error));
      }
    };
  };
  const published = () => views().some((view) => typeof view?.[id]?.command === "function" || typeof view?.[id]?.request === "function");
  const views = () => manager.windows.filter((w) => w.appId === id).map((w) => w.body.querySelector("iframe.craft-frame")?.contentWindow);
  const appApi = () => views().map((view) => callable(view?.[id])).find(Boolean);
  const wake = () => {
    for (const view of views()) {
      const canvas = view?.document?.querySelector("canvas");
      if (!canvas) continue;
      const rect = canvas.getBoundingClientRect();
      const at = { clientX: rect.left + rect.width / 2 + Math.random() * 4, clientY: rect.top + rect.height / 2 + Math.random() * 4, bubbles: true, pointerType: "mouse" };
      canvas.dispatchEvent(new view.PointerEvent("pointermove", at));
      canvas.dispatchEvent(new view.MouseEvent("mousemove", at));
    }
  };
  const waking = setInterval(wake, 150);
  try {
    let canvasSince = null;
    let frameWaitSince = null;
    const noApi = () => {
      const view = views().find(Boolean);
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
    if (!appApi() && !manager.windows.some((w) => w.appId === id)) launcher.open(id);
    const deadline = Date.now() + 240000;
    const wait = (ms) => new Promise((done) => setTimeout(done, ms));
    let failure = null;
    while (Date.now() < deadline) {
      const target = appApi();
      if (target) {
        try {
          const limit = new Promise((_, reject) => setTimeout(() => reject(new Error(id + " " + method + " did not answer within 30 s")), 30000));
          return JSON.parse(JSON.stringify((await Promise.race([target(...args), limit])) ?? null));
        } catch (error) {
          failure = error;
          const frameless = /draw a frame/i.test(String(error.message ?? error));
          if (frameless) frameWaitSince ??= Date.now();
          if ((frameless && Date.now() - frameWaitSince > 20000) || !/wbindgen|undefined|not ready|memory access|initiali|draw a frame|not running yet/i.test(String(error.message ?? error))) throw error;
        }
      }
      if (!target && published()) throw new Error(id + " has no " + method + " in this build; use desktop_screenshot to see its window");
      if (noApi()) throw new Error(id + " is running but this build publishes no control API (no window." + id + ".request); drive its window with desktop_click, desktop_type, desktop_key and desktop_screenshot");
      await wait(1000);
    }
    const status = craft?.status(id);
    throw new Error(id + " did not come up" + (failure ? ": " + failure.message : "") + (status ? " (loader: " + status.state + (status.error ? ", " + status.error : "") + ")" : ""));
  } finally {
    clearInterval(waking);
  }
};

const craftWindow = ({ manager, launcher }, id, open) => {
  if (!CRAFT_APPS.includes(id)) return null;
  const find = () => manager.windows.find((win) => win.appId === id && win.craftFiles && win.el.isConnected);
  if (!find() && open) launcher.open(id);
  const win = find();
  if (!win) return null;
  return {
    frame: () => (win.el.isConnected ? win.body.querySelector("iframe.craft-frame") : null),
    focus: () => manager.focus(win),
    capture: (push) => win.craftFiles.capture(push),
    openFile: (path) => win.craftFiles.open(path),
  };
};

/* One row per operation: [name, description, args, run(ctx, ...args), more].
   name: path on window.webxfce (dotted for a namespace). args: { "key!": type | JSON schema }; key order is call order, "!" marks required.
   more: tool (MCP tool name, {app} expands per craft app), ro (read-only), out(value, args) maps the API value to the MCP result,
   call(args, app) overrides how the MCP side calls the API, res [uri name, description] (MCP resource), also (extra API paths),
   api: false (MCP-only operation: run is null, the MCP server implements it over the page). */
const ROWS = [
  ["windows", "List open desktop windows with id, title, position, size and state.", {}, (c) => c.manager.windows.map((w) => ({ id: w.id, appId: w.appId ?? null, title: w.title, icon: w.icon, workspace: w.workspace, x: w.rect.x, y: w.rect.y, width: w.rect.width, height: w.rect.height, minimized: w.minimized, maximized: w.maximized, shaded: w.shaded, focused: c.manager.active === w })), { tool: "desktop_list_windows", ro: true, res: ["windows", "Open windows"] }],
  ["apps", "List the applications from the desktop's launcher registry.", {}, (c) => c.apps.map((app) => ({ id: app.id, name: app.name, kind: app.kind ?? "web", icon: app.icon })), { tool: "desktop_list_apps", ro: true, res: ["apps", "Launcher registry"] }],
  ["notifications", "The notifications shown on the desktop, including craft loader events.", {}, (c) => (c.shell ? c.shell.log.slice() : []), { ro: true, res: ["notifications", "Notifications shown on the desktop, including craft loader events"] }],
  ["craft", "Artcraft apps: version in use, version offered, download state.", {}, (c) => (c.craft ? c.craft.all() : []), { ro: true, res: ["craft", "Artcraft apps: version in use, version offered, download state"] }],
  ["thebird.interfaces", "Interfaces thebird-almostnode has registered (panels, webservers, terminals) and whether each has a desktop window.", {}, (c) => (c.thebird ? c.thebird.summary() : []), { ro: true, res: ["interfaces", "Interfaces thebird-almostnode has registered (panels, webservers, terminals) and whether each has a desktop window"] }],
  ["settings.overridden", "Settings changed from the sampled desktop values, by channel.", {}, (c) => (c.settings ? c.settings.overridden() : {}), { ro: true, res: ["settings", "Settings changed from the sampled desktop values, by channel"] }],
  ["workspaces", "The current workspace index and the workspace names.", {}, (c) => ({ current: c.manager.currentWorkspace, names: [...c.manager.workspaceNames] }), RO],
  ["switchWorkspace", "Switch to a workspace by index.", { "index!": "integer" }, (c, index) => c.manager.switchWorkspace(index)],
  ["launch", "Launch an application from the registry by id and return its window.", { "app!": "string" }, (c, app) => {
    if (!c.apps.some((candidate) => candidate.id === app)) return false;
    c.launcher.open(app);
    return true;
  }, { tool: "desktop_launch", out: (value, { app }) => (need(value, "no application " + app), { launched: app }) }],
  ["focus", "Focus a window.", ID, onWin(false, (c, w) => (c.manager.focus(w), true)), W("desktop_focus")],
  ["close", "Close a window.", ID, onWin(false, (c, w) => (w.close(), true)), W("desktop_close")],
  ["minimize", "Minimize a window.", ID, onWin(false, (c, w) => (w.minimize(), true)), W("desktop_minimize")],
  ["maximize", "Maximize a window.", ID, onWin(false, (c, w) => (w.maximized || w.toggleMaximize(), true)), W("desktop_maximize")],
  ["restore", "Restore a maximized window and focus it.", ID, onWin(false, (c, w) => (w.maximized && w.toggleMaximize(), c.manager.focus(w), true)), W("desktop_restore")],
  ["shade", "Roll a window up to its title bar, or back down.", ID, onWin(false, (c, w) => (w.shade(), true))],
  ["fullscreen", "Toggle a window's fullscreen state.", ID, onWin(false, (c, w) => (w.toggleFullscreen(), true))],
  ["move", "Move a window to x, y (desktop coordinates).", { ...ID, "x!": "integer", "y!": "integer" }, onWin(false, (c, w, x, y) => !w.maximized && (w.moveTo(x, y), true)), W("desktop_move")],
  ["resize", "Resize a window.", { ...ID, "width!": "integer", "height!": "integer" }, onWin(false, (c, w, width, height) => {
    if (w.maximized) return false;
    w.rect.width = Math.max(260, width);
    w.rect.height = Math.max(160, height);
    w.applyRect();
    return true;
  }), W("desktop_resize")],
  ["read", "A window's content: the frame source of a framed app, otherwise its text.", ID, onWin(null, (c, w) => (frameOf(w) ? { kind: "frame", src: frameOf(w).getAttribute("src") ?? "", text: null } : { kind: "dom", src: null, text: w.body.innerText })), RO],
  ["tree", "A window's UI tree: roles, names, text, text field values and frame sources.", ID, onWin(null, (c, w) => ({ id: w.id, title: w.title, role: "window", children: [...w.el.children].flatMap((child) => uiNodes(child)) })), { tool: "desktop_read_window", ro: true, out: known }],
  ["box", "A window's rectangle in desktop coordinates.", ID, onWin(null, (c, w) => (({ x, y, width, height }) => ({ x, y, width, height }))(w.el.getBoundingClientRect())), RO],
  ["frameBox", "The rectangle of a window's app frame in desktop coordinates.", ID, onWin(null, (c, w) => (frameOf(w) ? rounded(frameOf(w).getBoundingClientRect()) : null)), RO],
  ["editorText", "The text of a window's text area.", ID, onWin(null, (c, w) => w.body.querySelector("textarea")?.value ?? null), RO],
  ["craftDocument", "A craft window's document state: path, ready, hostBridge, saves, opened, dirty.", ID, onWin(null, (c, w) => (w.craftFiles ? Object.fromEntries(["path", "ready", "hostBridge", "saves", "opened", "dirty"].map((key) => [key, w.craftFiles.state[key]])) : null)), RO],
  ["icons", "Desktop icons with the app each launches and its centre in desktop coordinates (double-click to launch).", {}, () => [...document.querySelectorAll(".desk-icon[data-app]")].map((node) => ({ app: node.dataset.app, label: node.textContent.trim(), ...centre(node.getBoundingClientRect()) })), { tool: "desktop_list_icons", ro: true }],
  ["openFile", "Open a file in the desktop app for its type: craft apps for their document types, the text editor for source and text files. A path that exists in the desktop file system (including /workspace, the thebird backend's files) is opened from there; content, when given, is used instead as the file's text.", { ...PATH, content: "string" }, (c, path, content = "") => {
    if (!content && String(path).startsWith("/") && vfs(c).exists(path)) {
      const opened = c.launcher.openPath(path);
      return opened ? opened.id ?? "filemanager" : null;
    }
    const app = c.launcher.openFile(path, content);
    return app ? app.id : null;
  }, { tool: "desktop_open_file", out: (value, { path }) => (need(value, "no desktop application opens " + path), { opened: path, app: value }) }],
  ["openUrl", "Open a URL in a browser window and return its window id.", { "spec!": "object" }, (c, spec) => c.launcher.openUrl(spec).id],
  ["openUri", "Open a URI with the handler registered for its scheme; false when none is.", { "uri!": "string" }, (c, uri) => {
    const scheme = /^([a-z]+):/i.exec(uri)?.[1];
    const entry = c.handlerFor(c.settings, scheme ? "x-scheme-handler/" + scheme : "inode/directory");
    if (!entry) return false;
    return Boolean(scheme === "http" || scheme === "https" ? c.launcher.open("browser", { url: uri }) ?? true : c.shell.launchEntry(entry));
  }],
  ["handlerFor", "The name of the desktop entry that handles a MIME type, or null.", { "mime!": "string" }, (c, mime) => c.handlerFor(c.settings, mime)?.Name ?? null, RO],
  ["runExec", "Run a desktop entry's Exec line.", { "exec!": "string" }, (c, exec) => (c.shell ? c.shell.runExec(exec) : null)],
  ["showDesktop", "Minimize every window.", {}, (c) => (c.manager.showDesktop(), true)],
  ["notify", "Show a desktop notification; false when the shell is missing.", { "text!": "string", app: "string" }, (c, text, app = null) => (c.shell ? (c.shell.notify(text, null, 4000, app), true) : false)],
  ["brightness", "The screen brightness in percent, or set it when percent is given.", { percent: "number" }, (c, percent) => (percent === undefined ? c.shell.brightness ?? 100 : c.shell.setBrightness(percent))],
  ["screenReader", "Whether the screen reader element is present.", {}, () => Boolean(document.getElementById("screen-reader")), RO],
  ["mailLaunches", "How many times the mail client was launched.", {}, (c) => c.shell.mailLaunches ?? 0, RO],
  ["migrations", "The storage migrations the desktop applied at boot.", {}, (c) => c.migrations, RO],
  ["sandbox.current", "The sandbox this desktop session runs in: id, name, created, lastOpened. A sandbox is a named, independent desktop with its own windows, settings, files, bookmarks, wallpaper and thebird workspace folder.", {}, (c) => sb(c).currentSandbox(), { tool: "desktop_sandbox_current", ro: true }],
  ["sandbox.list", "Every sandbox in this browser profile (the default one first).", {}, via(sb, "list"), { tool: "desktop_sandbox_list", ro: true }],
  ["sandbox.create", "Create a sandbox with a unique name. It is not opened; use desktop_sandbox_switch.", { "name!": "string" }, via(sb, "create"), { tool: "desktop_sandbox_create" }],
  ["sandbox.rename", "Rename a sandbox (names are unique, case-insensitive).", { "id!": "string", "name!": "string" }, via(sb, "rename"), { tool: "desktop_sandbox_rename" }],
  ["sandbox.remove", "Delete a sandbox, its stored data and its workspace folder. The default sandbox and the open one are refused.", { "id!": "string" }, via(sb, "remove"), { tool: "desktop_sandbox_delete", out: (value, { id }) => ({ deleted: id }) }],
  ["sandbox.reset", "Erase a sandbox's stored data and workspace folder but keep it listed. The open sandbox is refused.", { "id!": "string" }, via(sb, "reset"), { tool: "desktop_sandbox_reset", out: (value, { id }) => ({ reset: id }) }],
  ["sandbox.url", "The URL that opens a sandbox.", { "id!": "string" }, (c, id) => sb(c).sandboxUrl(id), RO],
  ["sandbox.switch", "Reload the desktop into another sandbox and return it once it is up. Open windows of the current sandbox are saved by its session and restored when it is opened again.", { "id!": "string" }, (c, id) => {
    need(sb(c).get(id), "no sandbox " + id);
    const url = sb(c).sandboxUrl(id);
    return go(url, { switching: id, url });
  }, { tool: "desktop_sandbox_switch" }],
  ["sandbox.picker", "Reload the desktop into the sandbox picker.", {}, (c) => {
    const url = sb(c).pickerUrl();
    return go(url, { picker: true, url });
  }],
  ["thebird.list", "The thebird interfaces.", {}, via(tb, "list"), RO],
  ["thebird.open", "Open a thebird interface's desktop window.", { "id!": "string" }, (c, id) => !!c.thebird.openInterface(id)],
  ["thebird.close", "Close a thebird interface's desktop window.", { "id!": "string" }, (c, id) => (c.thebird.windows.get(id)?.close(), true)],
  ["thebird.notifyEcho", "Ask thebird to echo a notification.", { "title!": "string", "body!": "string" }, via(tb, "notifyEcho")],
  ["craftUrls", "The craft build URL per app.", {}, (c) => (c.craft ? Object.fromEntries(c.craft.urls) : {}), RO],
  ["craftSwitch", "Switch the craft apps to a version.", { "id!": "string" }, (c, id) => (c.craft ? c.craft.switch(id).then(() => true) : Promise.resolve(false))],
  ["craftAttach", "Attach a craft loader.", { "loader!": "object" }, (c, loader) => (c.craft?.attach(loader), true)],
  ["craftOpen", "Open a craft app and return its build URL.", { "id!": "string" }, (c, id) => (c.craft ? c.craft.open(id).then((info) => info.url) : Promise.resolve(null))],
  ["craftTool", "The thebird-almostnode agent tool thebird_craft: action list, status, load, open, switch or native-tools for a craft app.", { "action!": { type: "string", enum: ["list", "status", "load", "open", "switch", "native-tools"] }, app: "string" }, async (c, input) => {
    await c.craft.connect();
    return JSON.parse(await c.craft.loader.tool().execute(input));
  }, { tool: "thebird_craft", call: (args) => ["craftTool", args] }],
  ["craftCall", "Call a craft app's control API (commands, execute, docInspect, uiInspect, screenshot, request), opening and waiting for the app when needed.", { "id!": "string", "method!": "string", "...args": "array" }, craftCall],
  ["craftWindow", "A craft app's desktop window for an agent running in this page: its frame, focus, and capture of the files the app saves. Opens the window unless open is false.", { "id!": "string", open: "boolean" }, (c, id, open = true) => craftWindow(c, id, open)],
  perApp("commands", "List the commands of {app} (opens its desktop window and loads the app when needed).", {}, { ro: true, call: (args, app) => ["craftCall", app, "commands"] }),
  perApp("execute", "Run a {app} command by id with params; ids come from {app}_commands.", { "id!": "string", params: "object" }, { call: (args, app) => ["craftCall", app, "execute", args.id, args.params ?? {}] }),
  perApp("inspect", "Inspect the open {app} document, or its user interface when ui is true.", { ui: "boolean" }, { ro: true, call: (args, app) => ["craftCall", app, args.ui ? "uiInspect" : "docInspect"] }),
  ["vfs.list", "List a directory of the desktop file system.", PATH, via(vfs, "list"), { ro: true, also: ["fs.list"] }],
  ["vfs.exists", "Whether a path exists in the desktop file system.", PATH, via(vfs, "exists"), { ro: true, also: ["fs.exists"] }],
  ["vfs.read", "Read a file from the desktop file system.", PATH, via(vfs, "read"), RO],
  ["vfs.write", "Write a file in the desktop file system.", { ...PATH, "content!": "string" }, via(vfs, "write")],
  ["vfs.remove", "Remove a path from the desktop file system.", PATH, via(vfs, "remove")],
  ["fs.scan", "Scan the workspace and list its paths.", {}, async (c) => [...(await c.workspace.scan()).keys()], RO],
  ["fs.size", "The size of a file in the desktop file system.", PATH, via(vfs, "size"), RO],
  ["fs.readText", "Read a file as text.", PATH, via(vfs, "readText"), RO],
  ["fs.writeText", "Write a file from text; resolves true.", { ...PATH, "text!": "string" }, (c, path, text) => vfs(c).write(path, text).then(() => true)],
  ["fs.openPath", "Open a path in the app for its type; true when one opened.", PATH, (c, path) => Boolean(c.launcher.openPath(path))],
  ["settings.get", "A setting's value by channel and path.", { "channel!": "string", "path!": "string" }, via(st, "get"), RO],
  ["settings.set", "Set a setting by channel and path.", { "channel!": "string", "path!": "string", "value!": {} }, via(st, "set")],
  ["settings.reset", "Reset every setting to its sampled value.", {}, via(st, "reset")],
  ["settings.channels", "The settings channel names.", {}, (c) => (c.settings ? Object.keys(c.settings.channels) : []), RO],
  ["settings.rows", "A settings channel's rows.", { "channel!": "string" }, (c, channel) => (c.settings ? { ...c.settings.channels[channel] } : {}), RO],
  ["events.catalog", "The desktop event sources an agent can subscribe to, with each source's value and an example trigger ({ type, match }).", {}, (c) => (c.events ? c.events.catalog() : []), { tool: "desktop_events_catalog", ro: true }],
  ["events.recent", "The most recent desktop events ({ seq, type, value, at }), newest last.", { limit: { type: "integer", default: 50 } }, (c, limit) => (c.events ? c.events.recent(limit) : []), { tool: "desktop_events_recent", ro: true }],
  ["events.when", "When a desktop event arrives ({ type, match }: match is a substring of the event value), run an action: { do: \"open\" } opens the event value as a path in its app, { do: \"notify\", text } shows a notification (\"{value}\" in text is replaced by the event value). Returns the rule id.", {
    "trigger!": { type: "object", properties: { type: { type: "string" }, match: { type: "string" } }, required: ["type"] },
    "action!": { type: "object", properties: { do: { type: "string", enum: ["open", "notify"] }, text: { type: "string" } }, required: ["do"] },
  }, (c, trigger, action) => {
    const run = eventAction(c, action);
    need(run, "unknown event action " + JSON.stringify(action));
    const off = c.events.when(trigger, run);
    const id = ++c.ruleSeq;
    c.rules.set(id, { trigger, action: typeof action === "function" ? "function" : action, off });
    return id;
  }, { tool: "desktop_events_when" }],
  ["events.rules", "The active event rules ({ id, trigger, action }).", {}, (c) => [...c.rules].map(([id, { trigger, action }]) => ({ id, trigger, action })), { tool: "desktop_events_rules", ro: true }],
  ["events.off", "Remove an event rule by id.", ID, (c, id) => (c.rules.get(id)?.off(), c.rules.delete(id)), { tool: "desktop_events_off" }],
  ["eventEmit", "Emit an mcp.call event with a value; any other type is refused.", { "type!": "string", value: "string" }, (c, type, value = "") => type === "mcp.call" && !!c.events && (c.events.emit(type, value), true)],
  ["open", "Open the desktop in a browser session (done automatically by other tools).", {}, null, { tool: "desktop_open", api: false }],
  ["screenshot", "Screenshot of the whole desktop as PNG.", {}, null, { tool: "desktop_screenshot", api: false, ro: true }],
  ["windowScreenshot", "Screenshot of one window as PNG.", ID, null, { tool: "desktop_window_screenshot", api: false, ro: true }],
  ["click", "Click at desktop coordinates, or at coordinates inside a window when window is given; count 2 double-clicks.", { "x!": "integer", "y!": "integer", window: "integer", count: "integer", inFrame: { type: "boolean", description: "x, y are inside the window's app frame rather than the whole window" } }, null, { tool: "desktop_click", api: false }],
  ["type", "Type text into the focused element, or into a window when window is given (the window is focused first).", { "text!": "string", window: "integer" }, null, { tool: "desktop_type", api: false }],
  ["key", "Press a key or chord, e.g. Enter, Control+Alt+t; sent to a window when window is given.", { "key!": "string", window: "integer" }, null, { tool: "desktop_key", api: false }],
];

export const OPS = ROWS.map(([name, desc, args, run, more]) => ({ name, desc, args, run, ...more }));

export const argsOf = (op) => Object.entries(op.args).map(([key, spec]) => ({ name: key.replace("!", ""), required: key.endsWith("!"), schema: typeof spec === "string" ? { type: spec } : spec }));

export const toolsOf = (ops = OPS) => ops.filter((op) => op.tool).flatMap((op) => (op.each ?? [""]).map((app) => {
  const args = argsOf(op);
  const required = args.filter((arg) => arg.required).map((arg) => arg.name);
  return { name: op.tool.replace("{app}", app), description: op.desc.replaceAll("{app}", app), inputSchema: { type: "object", properties: Object.fromEntries(args.map((arg) => [arg.name, arg.schema])), ...(required.length && { required }) }, annotations: { readOnlyHint: Boolean(op.ro) }, op, app, args };
}));

export const buildApi = (c) => {
  const api = {};
  for (const op of OPS) {
    if (op.api === false) continue;
    for (const name of [op.name, ...(op.also ?? [])]) {
      const path = name.split(".");
      const leaf = path.pop();
      path.reduce((holder, key) => (holder[key] ??= {}), api)[leaf] = (...values) => op.run(c, ...values);
    }
  }
  return api;
};
