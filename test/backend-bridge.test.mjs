import { spawn } from "node:child_process";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const port = Number(process.env.PORT ?? 8868);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const server = spawn(process.execPath, [path.join(root, "server", "main.mjs")], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: "ignore" });
const results = {};
let browser;
try {
  for (let i = 0; i < 50; i++) { if (await fetch("http://127.0.0.1:" + port + "/api/config").then((r) => r.ok, () => false)) break; await sleep(200); }
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
  await page.route("**/*", (route) => (route.request().url().startsWith("http://127.0.0.1:" + port) ? route.continue() : route.abort()));
  await page.goto("http://127.0.0.1:" + port + "/?sandbox=default", { waitUntil: "load" });
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 15000 });
  await sleep(300);

  const config = await page.evaluate(async () => (await fetch("api/config")).json());
  results.backendFromConfig = config.backend?.kind === "thebird-almostnode" && typeof config.backend.url === "string";

  const exchange = (message) => page.evaluate((msg) => new Promise((resolve) => {
    const onReply = (event) => {
      if (event.data?.ns === "webxfce" && event.data.id === msg.id && "ok" in event.data) {
        window.removeEventListener("message", onReply);
        resolve(event.data);
      }
    };
    window.addEventListener("message", onReply);
    window.postMessage(msg, location.origin);
    setTimeout(() => resolve({ timeout: true }), 3000);
  }), message);

  const before = await page.evaluate(() => window.webxfce.windows().length);
  const opened = await exchange({ ns: "webxfce", v: 1, id: "open-1", op: "window.open", args: { title: "Registered panel", url: "about:blank" } });
  results.windowOpenedByBackend = opened.ok === true && (await page.evaluate(() => window.webxfce.windows().length)) === before + 1;
  const panelId = opened.result?.id;

  const focused = await exchange({ ns: "webxfce", v: 1, id: "focus-1", op: "window.focus", args: { id: panelId } });
  results.windowFocusedByBackend = focused.ok === true && focused.result?.ok === true;

  const notified = await exchange({ ns: "webxfce", v: 1, id: "notify-1", op: "notify", args: { text: "backend says hello" } });
  results.notificationFromBackend = notified.ok === true && (await page.evaluate(() => window.webxfce.notifications().some((note) => note.text === "backend says hello")));

  const listed = await exchange({ ns: "webxfce", v: 1, id: "list-1", op: "window.list", args: {} });
  results.windowListReplies = Array.isArray(listed.result) && listed.result.some((win) => win.id === panelId);

  const closed = await exchange({ ns: "webxfce", v: 1, id: "close-1", op: "window.close", args: { id: panelId } });
  results.windowClosedByBackend = closed.ok === true && closed.result?.ok === true && (await page.evaluate(() => window.webxfce.windows().length)) === before;

  const unknown = await exchange({ ns: "webxfce", v: 1, id: "bad-1", op: "window.explode", args: {} });
  results.unknownOpRefused = unknown.ok === false;

  await page.evaluate(() => {
    window.postMessage({ ns: "webxfce", v: 1, id: "foreign-1", op: "notify", args: { text: "from elsewhere" } }, "https://example.invalid");
  });
  await sleep(200);
  results.foreignOriginIgnored = !(await page.evaluate(() => window.webxfce.notifications().some((note) => note.text === "from elsewhere")));
} catch (error) {
  results.error = String(error.message ?? error).slice(0, 300);
} finally {
  await browser?.close();
  server.kill("SIGTERM");
}
console.log(JSON.stringify(results, null, 1));
const bad = Object.entries(results).filter(([key, value]) => key !== "error" && value !== true).map(([key]) => key);
process.exit(results.error || bad.length ? 1 : 0);
