import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const port = Number(process.env.PORT ?? 8845);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const xf = JSON.parse(fs.readFileSync(path.join(root, "web", "config", "xfconf.json"), "utf8"));
const apps = JSON.parse(fs.readFileSync(path.join(root, "web", "config", "apps.json"), "utf8")).apps;
const COLUMN = 81;
const ROW = 108;
const expected = (xf.desktopIcons ?? []).map((entry) => {
  const app = apps.find((candidate) => candidate.desktop === entry.id);
  return { key: entry.id, app: app?.id ?? null, left: 8 + entry.col * COLUMN, top: entry.row * ROW };
});

const server = spawn(process.execPath, [path.join(root, "server", "main.mjs")], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: "ignore" });
const results = {};
let browser;
try {
  for (let i = 0; i < 50; i++) { if (await fetch("http://127.0.0.1:" + port + "/api/config").then((r) => r.ok, () => false)) break; await sleep(200); }
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  const page = await browser.newPage({ viewport: { width: 1536, height: 799 } });
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("http://127.0.0.1:" + port + "/", { waitUntil: "load" });
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 15000 });
  const placed = await page.evaluate(() => [...document.querySelectorAll(".desk-icon")].map((node) => ({ app: node.dataset.app, left: parseFloat(node.style.left), top: parseFloat(node.style.top) })));
  const verified = [];
  for (const entry of expected) {
    const found = placed.find((icon) => icon.app === entry.app);
    const ok = Boolean(entry.app && found && found.left === entry.left && found.top === entry.top);
    results[entry.key] = ok;
    if (ok) verified.push(entry.key);
  }
  const cells = placed.map((icon) => icon.left + "," + icon.top);
  results.noOverlap = new Set(cells).size === cells.length;
  const launched = await page.evaluate(() => window.webxfce.launch("filmcraft"));
  const shown = await page.evaluate(() => document.querySelectorAll("#toasts .toast").length);
  results.unavailableNotice = launched === true && shown > 0;
  results.noticeText = (await page.evaluate(() => document.querySelector("#toasts .toast")?.textContent ?? "")).includes("stage 3");
  results.pageErrors = pageErrors.length === 0;
  fs.writeFileSync(path.join(root, "web", "parity", "desktop-icons.json"), JSON.stringify(verified.map((key) => "desktop/icons.screen0.yaml:icon " + key), null, 2) + "\n");
} catch (error) {
  results.error = String(error.message ?? error).slice(0, 300);
} finally {
  await browser?.close();
  server.kill("SIGTERM");
}
console.log(JSON.stringify(results, null, 1));
const bad = Object.entries(results).filter(([k, v]) => k !== "error" && v !== true).map(([k]) => k);
process.exit(results.error || bad.length ? 1 : 0);
