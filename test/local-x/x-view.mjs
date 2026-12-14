import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "/data/workspace/ccvdemo/node_modules/playwright-core/index.js");
const bounded = (promise, ms, fallback) => Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(fallback), ms))]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const port = Number(process.env.PORT ?? 8816);
const desk = "http://127.0.0.1:" + port + "/?sandbox=default";
const server = spawn(process.execPath, [path.join(root, "server", "main.mjs")], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
server.stderr.on("data", (chunk) => process.stderr.write(chunk));
const checks = {};
const pageErrors = [];
const requests = [];
let browser;
try {
  for (let i = 0; i < 50; i++) {
    if (await fetch(desk + "api/config").then((r) => r.ok, () => false)) break;
    await sleep(200);
  }
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("request", (request) => requests.push(request.url()));
  await page.goto(desk, { waitUntil: "load" });
  await page.locator(".desk-icon", { hasText: "Clock (X)" }).dblclick();
  await page.waitForSelector(".x-canvas", { timeout: 20000 });
  const sample = () => page.evaluate(() => {
    const canvas = document.querySelector(".x-canvas");
    if (!canvas || !canvas.width) return { width: 0, colors: 0, hash: "" };
    const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    const seen = new Set();
    let hash = 0;
    for (let i = 0; i < data.length; i += 4) {
      const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
      if (seen.size < 64) seen.add(key);
      hash = (hash * 31 + key) >>> 0;
    }
    return { width: canvas.width, colors: seen.size, hash: String(hash) };
  });
  let first = { width: 0, colors: 0, hash: "" };
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline && first.colors < 2) {
    await sleep(500);
    first = await sample();
  }
  checks.canvasWidth = first.width;
  checks.distinctColors = first.colors;
  await sleep(2500);
  const framesFirst = Number(await page.evaluate(() => document.querySelector(".x-canvas").dataset.frames));
  await sleep(2000);
  const framesSecond = Number(await page.evaluate(() => document.querySelector(".x-canvas").dataset.frames));
  const second = await sample();
  checks.framesAdvanced = framesSecond > framesFirst;
  checks.framesPerSecond = Math.round((framesSecond - framesFirst) / 2);
  checks.framesDrawn = second.colors >= 2;
  checks.novncRequests = requests.filter((url) => /novnc|rfb\.js|\/x\/\d+$/.test(url) && !url.includes("/x/0")).length;
  checks.vncWebSocket = requests.filter((url) => url.startsWith("ws")).length;
  await page.screenshot({ path: path.join(root, ".runtime", "x-view.png") });
  await page.locator(".window", { hasText: "Clock (X)" }).locator(".window-close").click();
  await sleep(2500);
  checks.displaysAfterClose = (await (await fetch(desk + "api/config")).json()).displays.length;
} catch (error) {
  checks.error = String(error.message ?? error).slice(0, 400);
}
checks.pageErrors = pageErrors;
const ok = checks.distinctColors >= 2 && checks.canvasWidth > 0 && checks.displaysAfterClose === 0 && checks.novncRequests === 0 && pageErrors.length === 0 && !checks.error;
console.log(JSON.stringify({ ...checks, ok }, null, 2));
await bounded(browser?.close() ?? Promise.resolve(), 15000, null);
server.kill("SIGTERM");
process.exit(ok ? 0 : 1);
