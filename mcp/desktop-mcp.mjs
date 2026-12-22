import readline from "node:readline";
import { createRequire } from "node:module";
import { OPS, toolsOf, known } from "../web/js/ops.mjs";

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
  const launchArgs = { executablePath: CHROME, headless: process.env.DESKTOP_HEADED !== "1", args: ["--no-sandbox", "--enable-unsafe-webgpu", "--auto-accept-this-tab-capture", ...gpuArgs] };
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

const textContent = (value) => ({ content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] });
const failureContent = (message) => ({ content: [{ type: "text", text: message }], isError: true });

const TOOLS = toolsOf();
const BY_NAME = new Map(TOOLS.map((tool) => [tool.name, tool]));
const RESOURCES = OPS.filter((op) => op.res).map((op) => ({ uri: "desktop://" + op.res[0], name: op.res[0], description: op.res[1], mimeType: "application/json" }));
const readResource = async (uri) => {
  const op = OPS.find((candidate) => candidate.res && "desktop://" + candidate.res[0] === uri);
  if (!op) throw new Error("unknown resource " + uri);
  return api(op.name);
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


const image = async (shot) => ({ content: [{ type: "image", data: (await shot).toString("base64"), mimeType: "image/png" }] });
const typing = (method, field, reply) => async (args) => {
  const { page } = await ensureSession();
  if (args.window !== undefined) await api("focus", args.window);
  await page.keyboard[method](args[field]);
  return textContent(reply(args));
};

const HOOKS = {
  desktop_open: async () => (await ensureSession(), textContent("desktop open at " + DESKTOP_URL)),
  desktop_screenshot: async () => image((await ensureSession()).page.screenshot({ type: "png" })),
  desktop_window_screenshot: async ({ id }) => {
    const { page } = await ensureSession();
    return image(page.screenshot({ type: "png", clip: known(await api("box", id), { id }) }));
  },
  desktop_click: async (args) => {
    const { page } = await ensureSession();
    const origin = args.window === undefined ? { x: 0, y: 0 } : known(await api(args.inFrame ? "frameBox" : "box", args.window), { id: args.window });
    await page.mouse.click(origin.x + args.x, origin.y + args.y, { clickCount: args.count ?? 1 });
    return textContent({ ok: true, at: [origin.x + args.x, origin.y + args.y] });
  },
  desktop_type: typing("type", "text", ({ text }) => ({ ok: true, typed: text.length })),
  desktop_key: typing("press", "key", () => ({ ok: true })),
  desktop_launch: async (args, run) => {
    const before = new Set((await api("windows")).map((w) => w.id));
    const launched = await run();
    const { page } = await ensureSession();
    await page.waitForTimeout(400);
    return textContent({ ...launched, windows: (await api("windows")).filter((w) => !before.has(w.id)) });
  },
  desktop_read_window: async (args, run) => {
    const tree = await run();
    const framed = findFrame(tree);
    return textContent(framed ? { ...tree, frameText: await frameText(framed) } : tree);
  },
  desktop_sandbox_switch: async (args, run) => {
    const { page } = await ensureSession();
    await run();
    await page.waitForFunction((id) => window.webxfce?.sandbox?.current().id === id, args.id, { timeout: 60000 });
    return textContent(await api("sandbox.current"));
  },
};

const callTool = async (name, args) => {
  const tool = BY_NAME.get(name);
  if (!tool) return failureContent("unknown tool " + name);
  const run = async () => {
    const [fn, ...values] = tool.op.call?.(args, tool.app) ?? [tool.op.name, ...tool.args.map((arg) => args[arg.name] ?? arg.schema.default)];
    while (values.length && values.at(-1) === undefined) values.pop();
    const value = await api(fn, ...values);
    return tool.op.out ? tool.op.out(value, args) : value;
  };
  return HOOKS[name] ? HOOKS[name](args, run) : textContent(await run());
};

const handle = async (message) => {
  const { id, method, params } = message;
  if (method === "initialize") return result(id, { protocolVersion: PROTOCOL, capabilities: { tools: {}, resources: { subscribe: true, listChanged: false } }, serverInfo: { name: "web-xfce-desktop", version: "0.1.0" } });
  if (method === "notifications/initialized") return;
  if (method === "ping") return result(id, {});
  if (method === "tools/list") return result(id, { tools: TOOLS.map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations })) });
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
