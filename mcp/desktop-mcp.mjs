import readline from "node:readline";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const DESKTOP_URL = process.env.DESKTOP_URL ?? "https://anentrypoint.github.io/web-xfce/";
const sandboxUrl = () => {
  const url = new URL(DESKTOP_URL);
  if (!url.searchParams.has("sandbox")) url.searchParams.set("sandbox", process.env.DESKTOP_SANDBOX ?? "default");
  return url.href;
};
const CHROME = process.env.CHROME_BIN ?? "/data/cache/bin/chromium";
const PROTOCOL = "2024-11-05";

const send = (message) => process.stdout.write(JSON.stringify(message) + "\n");
const result = (id, value) => send({ jsonrpc: "2.0", id, result: value });
const failure = (id, code, message) => send({ jsonrpc: "2.0", id, error: { code, message } });
const log = (text) => process.stderr.write("[desktop-mcp] " + text + "\n");

let session = null;
const ensureSession = async () => {
  if (session) return session;
  const { chromium } = require("playwright-core");
  const gpuArgs = process.env.DESKTOP_GPU === "0" ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : ["--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=vulkan", "--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan"];
  const launchArgs = { executablePath: CHROME, headless: process.env.DESKTOP_HEADED !== "1", args: ["--no-sandbox", "--enable-unsafe-webgpu", ...gpuArgs] };
  const profile = process.env.DESKTOP_PROFILE;
  const context = profile ? await chromium.launchPersistentContext(profile, { ...launchArgs, viewport: { width: 1366, height: 800 } }) : await (await chromium.launch(launchArgs)).newContext({ viewport: { width: 1366, height: 800 } });
  const browser = profile ? context : context.browser();
  const page = profile ? context.pages()[0] ?? (await context.newPage()) : await context.newPage();
  if (profile) await (await context.newCDPSession(page)).send("Network.clearBrowserCache");
  await page.goto(sandboxUrl(), { waitUntil: "load" });
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
  session = { browser, page };
  return session;
};
const api = async (name, ...args) => {
  const { page } = await ensureSession();
  return page.evaluate(([fn, values]) => {
    const parts = fn.split(".");
    let target = window.webxfce;
    for (const part of parts.slice(0, -1)) target = target[part];
    return target[parts.at(-1)](...values);
  }, [name, args]);
};

const page_ = async (what) => {
  const { page } = await ensureSession();
  return page.evaluate((name) => (name === "interfaces" ? window.webxfce.thebird.interfaces() : window.webxfce.settings.overridden()), what);
};

const textContent = (value) => ({ content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] });
const failureContent = (message) => ({ content: [{ type: "text", text: message }], isError: true });

const windowProp = { id: { type: "integer" } };
const TOOLS = [
  { name: "desktop_open", description: "Open the desktop in a browser session (done automatically by other tools).", inputSchema: { type: "object", properties: {} } },
  { name: "desktop_screenshot", description: "Screenshot of the whole desktop as PNG.", inputSchema: { type: "object", properties: {} } },
  { name: "desktop_list_windows", description: "List open desktop windows with id, title, position, size and state.", inputSchema: { type: "object", properties: {} } },
  { name: "desktop_list_apps", description: "List the applications from the desktop's launcher registry.", inputSchema: { type: "object", properties: {} } },
  { name: "desktop_launch", description: "Launch an application from the registry by id and return its window.", inputSchema: { type: "object", properties: { app: { type: "string" } }, required: ["app"] } },
  { name: "desktop_focus", description: "Focus a window.", inputSchema: { type: "object", properties: windowProp, required: ["id"] } },
  { name: "desktop_close", description: "Close a window.", inputSchema: { type: "object", properties: windowProp, required: ["id"] } },
  { name: "desktop_minimize", description: "Minimize a window.", inputSchema: { type: "object", properties: windowProp, required: ["id"] } },
  { name: "desktop_maximize", description: "Maximize a window.", inputSchema: { type: "object", properties: windowProp, required: ["id"] } },
  { name: "desktop_restore", description: "Restore a maximized window and focus it.", inputSchema: { type: "object", properties: windowProp, required: ["id"] } },
  { name: "desktop_move", description: "Move a window to x, y (desktop coordinates).", inputSchema: { type: "object", properties: { ...windowProp, x: { type: "integer" }, y: { type: "integer" } }, required: ["id", "x", "y"] } },
  { name: "desktop_resize", description: "Resize a window.", inputSchema: { type: "object", properties: { ...windowProp, width: { type: "integer" }, height: { type: "integer" } }, required: ["id", "width", "height"] } },
  { name: "desktop_read_window", description: "A window's UI tree: roles, names, text, text field values and frame sources.", inputSchema: { type: "object", properties: windowProp, required: ["id"] } },
  { name: "desktop_click", description: "Click at desktop coordinates, or at coordinates inside a window when window is given; count 2 double-clicks.", inputSchema: { type: "object", properties: { x: { type: "integer" }, y: { type: "integer" }, window: { type: "integer" }, count: { type: "integer" }, inFrame: { type: "boolean", description: "x, y are inside the window's app frame rather than the whole window" } }, required: ["x", "y"] } },
  { name: "desktop_window_screenshot", description: "Screenshot of one window as PNG.", inputSchema: { type: "object", properties: windowProp, required: ["id"] } },
  { name: "desktop_events_catalog", description: "The desktop event sources an agent can subscribe to, with each source's value and an example trigger ({ type, match }).", inputSchema: { type: "object", properties: {} } },
  { name: "desktop_events_recent", description: "The most recent desktop events ({ seq, type, value, at }), newest last.", inputSchema: { type: "object", properties: { limit: { type: "integer" } } } },
  { name: "desktop_events_when", description: "When a desktop event arrives ({ type, match }: match is a substring of the event value), run an action: { do: \"open\" } opens the event value as a path in its app, { do: \"notify\", text } shows a notification (\"{value}\" in text is replaced by the event value). Returns the rule id.", inputSchema: { type: "object", properties: { trigger: { type: "object", properties: { type: { type: "string" }, match: { type: "string" } }, required: ["type"] }, action: { type: "object", properties: { do: { type: "string", enum: ["open", "notify"] }, text: { type: "string" } }, required: ["do"] } }, required: ["trigger", "action"] } },
  { name: "desktop_events_rules", description: "The active event rules ({ id, trigger, action }).", inputSchema: { type: "object", properties: {} } },
  { name: "desktop_events_off", description: "Remove an event rule by id.", inputSchema: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] } },
  { name: "desktop_list_icons", description: "Desktop icons with the app each launches and its centre in desktop coordinates (double-click to launch).", inputSchema: { type: "object", properties: {} } },
  { name: "desktop_type", description: "Type text into the focused element, or into a window when window is given (the window is focused first).", inputSchema: { type: "object", properties: { text: { type: "string" }, window: { type: "integer" } }, required: ["text"] } },
  { name: "desktop_key", description: "Press a key or chord, e.g. Enter, Control+Alt+t; sent to a window when window is given.", inputSchema: { type: "object", properties: { key: { type: "string" }, window: { type: "integer" } }, required: ["key"] } },
  { name: "desktop_open_file", description: "Open a file in the desktop app for its type: craft apps for their document types, the text editor for source and text files. A path that exists in the desktop file system (including /workspace, the thebird backend's files) is opened from there; content, when given, is used instead as the file's text.", inputSchema: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path"] } },
];

const sandboxId = { id: { type: "string" } };
TOOLS.push(
  { name: "desktop_sandbox_current", description: "The sandbox this desktop session runs in: id, name, created, lastOpened. A sandbox is a named, independent desktop with its own windows, settings, files, bookmarks, wallpaper and thebird workspace folder.", inputSchema: { type: "object", properties: {} } },
  { name: "desktop_sandbox_list", description: "Every sandbox in this browser profile (the default one first).", inputSchema: { type: "object", properties: {} } },
  { name: "desktop_sandbox_create", description: "Create a sandbox with a unique name. It is not opened; use desktop_sandbox_switch.", inputSchema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } },
  { name: "desktop_sandbox_rename", description: "Rename a sandbox (names are unique, case-insensitive).", inputSchema: { type: "object", properties: { ...sandboxId, name: { type: "string" } }, required: ["id", "name"] } },
  { name: "desktop_sandbox_delete", description: "Delete a sandbox, its stored data and its workspace folder. The default sandbox and the open one are refused.", inputSchema: { type: "object", properties: sandboxId, required: ["id"] } },
  { name: "desktop_sandbox_reset", description: "Erase a sandbox's stored data and workspace folder but keep it listed. The open sandbox is refused.", inputSchema: { type: "object", properties: sandboxId, required: ["id"] } },
  { name: "desktop_sandbox_switch", description: "Reload the desktop into another sandbox and return it once it is up. Open windows of the current sandbox are saved by its session and restored when it is opened again.", inputSchema: { type: "object", properties: sandboxId, required: ["id"] } },
);
const CRAFT_APPS = ["cadcraft", "deckcraft", "designcraft", "effectcraft", "figcraft", "filmcraft", "gridcraft", "lightcraft", "pdfcraft", "photocraft", "soundcraft", "vectorcraft", "wordcraft"];
TOOLS.push({ name: "thebird_craft", description: "The thebird-almostnode agent tool thebird_craft: action list, status, load, open, switch or native-tools for a craft app.", inputSchema: { type: "object", properties: { action: { type: "string", enum: ["list", "status", "load", "open", "switch", "native-tools"] }, app: { type: "string" } }, required: ["action"] } });
for (const app of CRAFT_APPS) {
  TOOLS.push({ name: app + "_commands", description: "List the commands of " + app + " (opens its desktop window and loads the app when needed).", inputSchema: { type: "object", properties: {} } });
  TOOLS.push({ name: app + "_execute", description: "Run a " + app + " command by id with params; ids come from " + app + "_commands.", inputSchema: { type: "object", properties: { id: { type: "string" }, params: { type: "object" } }, required: ["id"] } });
  TOOLS.push({ name: app + "_inspect", description: "Inspect the open " + app + " document, or its user interface when ui is true.", inputSchema: { type: "object", properties: { ui: { type: "boolean" } } } });
}

const RESOURCES = [
  { uri: "desktop://windows", name: "windows", description: "Open windows", mimeType: "application/json" },
  { uri: "desktop://apps", name: "apps", description: "Launcher registry", mimeType: "application/json" },
  { uri: "desktop://notifications", name: "notifications", description: "Notifications shown on the desktop, including craft loader events", mimeType: "application/json" },
  { uri: "desktop://craft", name: "craft", description: "Artcraft apps: version in use, version offered, download state", mimeType: "application/json" },
  { uri: "desktop://interfaces", name: "interfaces", description: "Interfaces thebird-almostnode has registered (panels, webservers, terminals) and whether each has a desktop window", mimeType: "application/json" },
  { uri: "desktop://settings", name: "settings", description: "Settings changed from the sampled desktop values, by channel", mimeType: "application/json" },
];

const readResource = async (uri) => {
  if (uri === "desktop://windows") return api("windows");
  if (uri === "desktop://apps") return api("apps");
  if (uri === "desktop://notifications") return api("notifications");
  if (uri === "desktop://craft") return api("craft");
  if (uri === "desktop://interfaces") return page_("interfaces");
  if (uri === "desktop://settings") return page_("overridden");
  throw new Error("unknown resource " + uri);
};

const subscriptions = new Map();
const watch = (uri) => {
  if (subscriptions.has(uri)) return;
  let last = null;
  const timer = setInterval(async () => {
    try {
      const now = JSON.stringify(await readResource(uri));
      if (now !== last) {
        if (last !== null) send({ jsonrpc: "2.0", method: "notifications/resources/updated", params: { uri } });
        last = now;
      }
    } catch (error) {
      log("watch " + uri + ": " + error.message);
    }
  }, 500);
  subscriptions.set(uri, timer);
};

const findFrame = (node) => {
  if (!node || typeof node !== "object") return null;
  if (node.role === "frame" && node.src) return node;
  for (const child of node.children ?? []) {
    const hit = findFrame(child);
    if (hit) return hit;
  }
  return null;
};

const frameText = async (node) => {
  const { page } = await ensureSession();
  const handle = node.frameId ? await page.$('iframe[data-frame-id="' + node.frameId + '"]') : null;
  const frame = (handle && (await handle.contentFrame())) ?? page.frames().find((candidate) => candidate.url() === new URL(node.src, page.url()).href);
  if (!frame) return null;
  return frame.evaluate(() => document.body?.innerText ?? "").catch((error) => "frame unreadable: " + error.message);
};

const windowOrigin = async (id) => {
  const box = await api("box", id);
  return box ? { x: box.x, y: box.y } : null;
};

const callTool = async (name, args) => {
  if (name === "desktop_open") { await ensureSession(); return textContent("desktop open at " + DESKTOP_URL); }
  if (name === "desktop_screenshot") {
    const { page } = await ensureSession();
    const data = (await page.screenshot({ type: "png" })).toString("base64");
    return { content: [{ type: "image", data, mimeType: "image/png" }] };
  }
  if (name === "desktop_list_windows") return textContent(await api("windows"));
  if (name === "desktop_list_apps") return textContent(await api("apps"));
  if (name === "desktop_launch") {
    const before = new Set((await api("windows")).map((w) => w.id));
    if (!(await api("launch", args.app))) return failureContent("no application " + args.app);
    const { page } = await ensureSession();
    await page.waitForTimeout(400);
    const opened = (await api("windows")).filter((w) => !before.has(w.id));
    return textContent({ launched: args.app, windows: opened });
  }
  if (name === "desktop_focus") return textContent({ ok: await api("focus", args.id) });
  if (name === "desktop_close") return textContent({ ok: await api("close", args.id) });
  if (name === "desktop_minimize") return textContent({ ok: await api("minimize", args.id) });
  if (name === "desktop_maximize") return textContent({ ok: await api("maximize", args.id) });
  if (name === "desktop_restore") return textContent({ ok: await api("restore", args.id) });
  if (name === "desktop_move") return textContent({ ok: await api("move", args.id, args.x, args.y) });
  if (name === "desktop_resize") return textContent({ ok: await api("resize", args.id, args.width, args.height) });
  if (name === "desktop_read_window") {
    const tree = await api("tree", args.id);
    if (!tree) return failureContent("no window " + args.id);
    const framed = findFrame(tree);
    if (!framed) return textContent(tree);
    return textContent({ ...tree, frameText: await frameText(framed) });
  }
  if (name === "desktop_click") {
    const { page } = await ensureSession();
    const origin = args.window === undefined ? { x: 0, y: 0 } : args.inFrame ? await api("frameBox", args.window) : await windowOrigin(args.window);
    if (!origin) return failureContent("no window " + args.window);
    await page.mouse.click(origin.x + args.x, origin.y + args.y, { clickCount: args.count ?? 1 });
    return textContent({ ok: true, at: [origin.x + args.x, origin.y + args.y] });
  }
  if (name === "desktop_type") {
    const { page } = await ensureSession();
    if (args.window !== undefined) await api("focus", args.window);
    await page.keyboard.type(args.text);
    return textContent({ ok: true, typed: args.text.length });
  }
  if (name === "desktop_key") {
    const { page } = await ensureSession();
    if (args.window !== undefined) await api("focus", args.window);
    await page.keyboard.press(args.key);
    return textContent({ ok: true });
  }
  if (name === "desktop_open_file") {
    const app = await api("openFile", args.path, args.content ?? "");
    return app ? textContent({ opened: args.path, app }) : failureContent("no desktop application opens " + args.path);
  }
  if (name === "desktop_window_screenshot") {
    const { page } = await ensureSession();
    const box = await api("box", args.id);
    if (!box) return failureContent("no window " + args.id);
    const data = (await page.screenshot({ type: "png", clip: { x: box.x, y: box.y, width: box.width, height: box.height } })).toString("base64");
    return { content: [{ type: "image", data, mimeType: "image/png" }] };
  }
  if (name === "desktop_events_catalog") return textContent(await api("events.catalog"));
  if (name === "desktop_events_recent") return textContent(await api("events.recent", args.limit ?? 50));
  if (name === "desktop_events_when") return textContent(await api("events.when", args.trigger, args.action));
  if (name === "desktop_events_rules") return textContent(await api("events.rules"));
  if (name === "desktop_events_off") return textContent(await api("events.off", args.id));
  if (name === "desktop_sandbox_current") return textContent(await api("sandbox.current"));
  if (name === "desktop_sandbox_list") return textContent(await api("sandbox.list"));
  if (name === "desktop_sandbox_create") return textContent(await api("sandbox.create", args.name));
  if (name === "desktop_sandbox_rename") return textContent(await api("sandbox.rename", args.id, args.name));
  if (name === "desktop_sandbox_delete") { await api("sandbox.remove", args.id); return textContent({ deleted: args.id }); }
  if (name === "desktop_sandbox_reset") { await api("sandbox.reset", args.id); return textContent({ reset: args.id }); }
  if (name === "desktop_sandbox_switch") {
    const { page } = await ensureSession();
    await api("sandbox.switch", args.id);
    await page.waitForFunction((id) => window.webxfce?.sandbox?.current().id === id, args.id, { timeout: 60000 });
    return textContent(await api("sandbox.current"));
  }
  if (name === "desktop_list_icons") return textContent(await api("icons"));
  if (name === "thebird_craft") return textContent(await api("craftTool", args));
  const perApp = name.match(/^([a-z]+)_(commands|execute|inspect)$/);
  if (perApp && CRAFT_APPS.includes(perApp[1])) {
    const [, app, verb] = perApp;
    try {
      if (verb === "commands") return textContent(await api("craftCall", app, "commands"));
      if (verb === "execute") return textContent(await api("craftCall", app, "execute", args.id, args.params ?? {}));
      return textContent(await api("craftCall", app, args.ui ? "uiInspect" : "docInspect"));
    } catch (error) {
      return failureContent(String(error.message ?? error));
    }
  }
  return failureContent("unknown tool " + name);
};

const handle = async (message) => {
  const { id, method, params } = message;
  if (method === "initialize") return result(id, { protocolVersion: PROTOCOL, capabilities: { tools: {}, resources: { subscribe: true, listChanged: false } }, serverInfo: { name: "web-xfce-desktop", version: "0.1.0" } });
  if (method === "notifications/initialized") return;
  if (method === "ping") return result(id, {});
  if (method === "tools/list") return result(id, { tools: TOOLS });
  if (method === "tools/call") {
    try {
      if (params.name !== "desktop_events_recent") await api("eventEmit", "mcp.call", params.name).catch(() => {});
      return result(id, await callTool(params.name, params.arguments ?? {}));
    }
    catch (error) { return result(id, failureContent(String(error.message ?? error))); }
  }
  if (method === "resources/list") return result(id, { resources: RESOURCES });
  if (method === "resources/read") {
    try { return result(id, { contents: [{ uri: params.uri, mimeType: "application/json", text: JSON.stringify(await readResource(params.uri), null, 2) }] }); }
    catch (error) { return failure(id, -32602, error.message); }
  }
  if (method === "resources/subscribe") { watch(params.uri); return result(id, {}); }
  if (method === "resources/unsubscribe") { clearInterval(subscriptions.get(params.uri)); subscriptions.delete(params.uri); return result(id, {}); }
  if (id !== undefined) return failure(id, -32601, "method not found: " + method);
};

readline.createInterface({ input: process.stdin }).on("line", (line) => {
  if (!line.trim()) return;
  let message;
  try { message = JSON.parse(line); } catch { return failure(null, -32700, "parse error"); }
  handle(message).catch((error) => { if (message.id !== undefined) failure(message.id, -32603, String(error.message ?? error)); });
});

process.on("SIGTERM", async () => { for (const timer of subscriptions.values()) clearInterval(timer); await session?.browser.close(); process.exit(0); });
process.stdin.on("end", async () => { for (const timer of subscriptions.values()) clearInterval(timer); await session?.browser.close(); process.exit(0); });
