import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const base = process.env.BASE_URL ?? "https://anentrypoint.github.io/web-xfce/";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const settings = JSON.parse(fs.readFileSync(path.join(root, "web", "config", "xfconf.json"), "utf8")).channels.xfwm4;

const rows = {};
const pass = (row, ok) => { rows[row] = ok === true; };
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
  await page.goto(base + "?sandbox=default", { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
  await sleep(400);

  await page.evaluate(() => window.webxfce.launch("editor"));
  await sleep(200);
  const editor = await page.evaluate(() => window.webxfce.windows()[0]);
  const windowNode = page.locator(".window").first();

  const titleAlign = await page.evaluate(() => getComputedStyle(document.querySelector(".window-title")).textAlign);
  pass("xfconf/xfwm4:general/title_alignment", titleAlign === settings["general/title_alignment"]);

  const iconVisible = await page.evaluate(() => getComputedStyle(document.querySelector(".window-icon")).display !== "none");
  pass("xfconf/xfwm4:general/show_app_icon", iconVisible === (settings["general/show_app_icon"] === "true"));

  const before = await page.evaluate((id) => window.webxfce.windows().find((w) => w.id === id), editor.id);
  await page.keyboard.down("Alt");
  const body = await windowNode.locator(".window-body").boundingBox();
  await page.mouse.move(body.x + body.width / 2, body.y + body.height / 2);
  await page.mouse.down();
  await page.mouse.move(body.x + body.width / 2 + 60, body.y + body.height / 2 + 40, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await sleep(150);
  const after = await page.evaluate((id) => window.webxfce.windows().find((w) => w.id === id), editor.id);
  pass("xfconf/xfwm4:general/easy_click", settings["general/easy_click"] === "Alt" && Math.abs(after.x - before.x - 60) < 4 && Math.abs(after.y - before.y - 40) < 4);

  await page.evaluate(() => { window.webxfce.launch("editor"); window.webxfce.launch("editor"); });
  await sleep(200);
  const ids = await page.evaluate(() => window.webxfce.windows().map((w) => w.id));
  const wrapStart = await page.evaluate(() => window.webxfce.windows().find((w) => w.focused)?.id ?? null);
  for (let i = 0; i < ids.length; i++) await page.keyboard.press("Alt+Tab");
  const wrapped = await page.evaluate(() => window.webxfce.windows().find((w) => w.focused)?.id ?? null);
  pass("xfconf/xfwm4:general/wrap_cycle", settings["general/wrap_cycle"] === "true" && wrapStart !== null && wrapped === wrapStart);
} catch (error) {
  rows.error = String(error.message ?? error).slice(0, 200);
} finally {
  await browser?.close();
}
const passing = Object.entries(rows).filter(([key, value]) => key !== "error" && value).map(([key]) => key).sort();
fs.writeFileSync(path.join(root, "web", "parity", "hosted-parity.json"), JSON.stringify(passing, null, 2) + "\n");
console.log(JSON.stringify(rows, null, 1));
process.exit(rows.error || Object.entries(rows).some(([key, value]) => key !== "error" && value !== true) ? 1 : 0);
