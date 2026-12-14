import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const base = process.env.BASE_URL ?? "https://anentrypoint.github.io/web-xfce/";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const XK = (key) => "xfconf/xfce4-keyboard-shortcuts:" + key;
const XPM = (key) => "xfconf/xfce4-power-manager:xfce4-power-manager/" + key;
const rows = {};
const notes = {};
const pass = (ids, ok) => { for (const id of [].concat(ids)) rows[id] = (rows[id] === undefined ? true : rows[id]) && ok === true; if (ok !== true) notes[[].concat(ids).join(",")] = "failed"; };
const known = new Set(JSON.parse(fs.readFileSync(path.join(root, "docs", "parity-inventory.json"), "utf8")).rows.map((row) => row.id));
let browser;
let page;
const S = (channel, key, value) => page.evaluate(([c, k, v]) => window.webxfce.settings.set(c, k, v), [channel, key, String(value)]);
const reset = async () => { await page.evaluate(() => window.webxfce.settings.reset()); await sleep(60); };
const closeAll = async () => { await page.evaluate(() => { window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)); document.querySelectorAll(".popup").forEach((node) => node.remove()); }); await sleep(120); };
const pictures = () => page.evaluate(() => window.webxfce.vfs.list("/home/user/Pictures").map((entry) => entry.name));
const imageSize = (name) => page.evaluate(async (file) => {
  const data = window.webxfce.vfs.read("/home/user/Pictures/" + file);
  if (!data || !data.startsWith("data:image/png")) return null;
  const image = new Image();
  image.src = data;
  await image.decode();
  return [image.naturalWidth, image.naturalHeight];
}, name);
const waitNew = async (before) => { for (let i = 0; i < 40; i++) { await sleep(250); const now = await pictures(); const added = now.filter((name) => !before.includes(name)); if (added.length) return added[0]; } return null; };

try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(base + "?sandbox=default", { waitUntil: "load", timeout: 60000 });
  await page.evaluate(() => localStorage.clear());
  await page.goto(base + "?sandbox=default", { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
  await sleep(500);

  let before = await pictures();
  await page.keyboard.press("PrintScreen");
  const screenFile = await waitNew(before);
  const screenSize = screenFile ? await imageSize(screenFile) : null;
  pass(XK("commands/custom/Print"), Boolean(screenSize) && screenSize[0] === 1366 && screenSize[1] === 800);

  await page.evaluate(() => window.webxfce.launch("editor"));
  await sleep(300);
  await page.evaluate(() => document.activeElement?.blur?.());
  const box = await page.locator(".window").first().boundingBox();
  before = await pictures();
  await page.keyboard.press("Alt+PrintScreen");
  const windowFile = await waitNew(before);
  const windowSize = windowFile ? await imageSize(windowFile) : null;
  pass(XK("commands/custom/<Alt>Print"), Boolean(windowSize) && Math.abs(windowSize[0] - box.width) <= 1 && Math.abs(windowSize[1] - box.height) <= 1);
  await closeAll();

  before = await pictures();
  await page.keyboard.press("Shift+PrintScreen");
  await sleep(300);
  await page.mouse.move(300, 300);
  await page.mouse.down();
  await page.mouse.move(500, 420, { steps: 5 });
  await page.mouse.up();
  const regionFile = await waitNew(before);
  const regionSize = regionFile ? await imageSize(regionFile) : null;
  pass(XK("commands/custom/<Shift>Print"), Boolean(regionSize) && regionSize[0] === 200 && regionSize[1] === 120);

  const session = async (label) => { await page.locator(".actions-button").click(); await sleep(150); await page.locator(".popup .popup-item", { hasText: label }).click(); await sleep(200); };
  await session("Suspend");
  const asleep = (await page.locator("#suspended").count()) === 1;
  await page.locator("#suspended").click();
  await sleep(200);
  const noLockByDefault = (await page.locator("#lock-screen").count()) === 0;
  await S("xfce4-power-manager", "xfce4-power-manager/lock-screen-suspend-hibernate", "true");
  await session("Suspend");
  await page.locator("#suspended").click();
  await sleep(200);
  const locked = (await page.locator("#lock-screen").count()) === 1;
  await page.locator(".lock-unlock").click();
  pass(XPM("lock-screen-suspend-hibernate"), asleep && noLockByDefault && locked);
  await reset();
  await session("Sleep Display");
  const dark = (await page.locator("#display-sleep").count()) === 1;
  await page.locator("#display-sleep").click();
  await sleep(200);
  const plainWake = (await page.locator("#lock-screen").count()) === 0;
  await S("xfce4-power-manager", "xfce4-power-manager/lock-screen-sleep", "true");
  await session("Sleep Display");
  await page.locator("#display-sleep").click();
  await sleep(200);
  const lockedAfterSleep = (await page.locator("#lock-screen").count()) === 1;
  await page.locator(".lock-unlock").click();
  pass(XPM("lock-screen-sleep"), dark && plainWake && lockedAfterSleep);
  await reset();
  pass("noPageErrors", errors.length === 0);
  if (errors.length) notes.pageErrors = errors.slice(0, 3);
} catch (error) {
  notes.error = String(error.message ?? error).slice(0, 300);
} finally {
  await browser?.close();
}
const failing = Object.entries(rows).filter(([id, ok]) => !ok && id !== "noPageErrors").map(([id]) => id);
const passing = Object.entries(rows).filter(([id, ok]) => ok && known.has(id)).map(([id]) => id).sort();
const unknownIds = Object.keys(rows).filter((id) => id !== "noPageErrors" && !known.has(id));
fs.writeFileSync(path.join(root, "web", "parity", "hosted-behaviour4.json"), JSON.stringify(passing, null, 2) + "\n");
console.log(JSON.stringify({ passing: passing.length, failing, unknownIds, noPageErrors: rows.noPageErrors === true, notes }, null, 1));
process.exit(notes.error || failing.length || rows.noPageErrors !== true ? 1 : 0);
