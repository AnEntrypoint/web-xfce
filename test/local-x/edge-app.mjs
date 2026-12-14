import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const thebird = process.env.THEBIRD_DIR ?? "/data/workspace/thebird";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "/data/workspace/ccvdemo/node_modules/playwright-core/index.js");
const bounded = (promise, ms, fallback) => Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(fallback), ms))]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

process.env.THEBIRD_WISP_ALLOW_LOCAL_PORTS = process.env.THEBIRD_WISP_ALLOW_LOCAL_PORTS ?? "6100-6199";
const { startRelay } = await import(pathToFileURL(path.join(thebird, "src", "relay.js")).href);
const relay = await startRelay({ port: 0, projectRoot: thebird, log: () => {} });
const port = Number(process.env.PORT ?? 8811);
const desk = "http://127.0.0.1:" + port + "/?sandbox=default";
const server = spawn(process.execPath, [path.join(root, "server", "main.mjs")], {
  cwd: root,
  env: { ...process.env, PORT: String(port), THEBIRD_URL: relay.url.replace(/\/$/, "") },
  stdio: ["ignore", "pipe", "pipe"],
});
server.stderr.on("data", (chunk) => process.stderr.write(chunk));
const checks = { thebird: relay.url };
const pageErrors = [];
let browser;
try {
  for (let i = 0; i < 50; i++) {
    if (await fetch(desk + "api/config").then((r) => r.ok, () => false)) break;
    await sleep(200);
  }
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  const context = await browser.newContext({ viewport: { width: 1366, height: 800 } });
  if (process.env.SHIM_MISSING_MODULE === "1") await context.route(/\/web\/vendor\/fx\/curl-fetch\.js$/, (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: "export default {};" }));
  const page = await context.newPage();
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(desk, { waitUntil: "load" });
  await page.locator(".desk-icon", { hasText: "Edge X demo" }).dblclick();
  await page.waitForFunction(() => document.querySelectorAll(".window").length >= 2, null, { timeout: 15000 });
  checks.windowsAfterOpen = await page.locator(".window").count();
  const startButton = page.locator(".window", { hasText: "Edge X demo process" }).locator("button", { hasText: "Start the process in Thebird" });
  await startButton.waitFor({ timeout: 60000 });
  const popupPromise = context.waitForEvent("page", { timeout: 60000 });
  await startButton.click();
  const tab = await popupPromise;
  checks.tabUrlPrefix = tab.url().startsWith(relay.url) ? "thebird" : tab.url().slice(0, 60);
  const deadline = Date.now() + 1500000;
  let text = "";
  while (Date.now() < deadline && !text.includes('"stage":"drawn"')) {
    text = await tab.evaluate(() => document.body.innerText).catch(() => "");
    if (!text.includes('"stage":"drawn"')) await sleep(3000);
  }
  checks.drawnLine = text.includes('"stage":"drawn"');
  checks.drawnText = (text.match(/\{"stage":"drawn"[^\n]*/) ?? [""])[0].slice(0, 300);
  await sleep(2000);
  checks.viewCanvas = await page.locator(".window canvas").count();
  await page.screenshot({ path: path.join(root, ".runtime", "edge-app.png") });
  await page.locator(".window", { hasText: "Edge X demo display" }).locator(".window-close").click();
  await sleep(2500);
  checks.displaysAfterClose = (await (await fetch(desk + "api/config")).json()).displays.length;
} catch (error) {
  checks.error = String(error.message ?? error).slice(0, 400);
}
checks.pageErrors = pageErrors;
const ok = checks.tabUrlPrefix === "thebird" && checks.drawnLine === true && checks.displaysAfterClose === 0 && pageErrors.length === 0 && !checks.error;
console.log(JSON.stringify({ ...checks, ok }, null, 2));
await bounded(browser?.close() ?? Promise.resolve(), 15000, null);
server.kill("SIGTERM");
await bounded(relay.close(), 15000, null);
process.exit(ok ? 0 : 1);
