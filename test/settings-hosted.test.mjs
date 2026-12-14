import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const base = process.env.BASE_URL ?? "https://anentrypoint.github.io/web-xfce/";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const PANES = ["Appearance", "Desktop", "Display", "File Manager", "Keyboard", "Notifications", "Panel", "Power Manager", "Screensaver", "Settings Manager", "Window Manager"];
const inventory = JSON.parse(fs.readFileSync(path.join(root, "docs", "parity-inventory.json"), "utf8")).rows.filter((row) => row.status !== undefined);
const expected = new Map(inventory.filter((row) => row.category !== "desktop icons" || row.setting === "monitor geometry").map((row) => [row.id, row.value]));

const kindOf = (value) => (value === "true" || value === "false" ? "bool" : /^-?\d+$/.test(value) ? "int" : /^-?\d*\.\d+$/.test(value) ? "number" : "text");
const transform = (value) => {
  const kind = kindOf(value);
  if (kind === "bool") return value === "true" ? "false" : "true";
  if (kind === "int") return String(Number(value) + 1);
  if (kind === "number") return String(Number(value) + 1);
  return value + "~";
};

const results = {};
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const boot = async () => {
    await page.goto(base + "?sandbox=default", { waitUntil: "load", timeout: 60000 });
    await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
    await sleep(400);
  };
  const readAllRows = async () => {
    await page.evaluate(() => { window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)); window.webxfce.launch("settings"); });
    await sleep(300);
    const seen = {};
    for (const pane of PANES) {
      await page.locator(".sm-pane", { hasText: new RegExp("^" + pane + "$") }).click();
      const batch = await page.evaluate(() => [...document.querySelectorAll(".sm-rows input[data-row]")].map((input) => [input.dataset.row, input.dataset.kind === "bool" ? String(input.checked) : input.value]));
      for (const [id, value] of batch) seen[id] = value;
    }
    return seen;
  };

  await page.goto(base + "?sandbox=default", { waitUntil: "load", timeout: 60000 });
  await page.evaluate(() => { localStorage.clear(); });
  await boot();
  const shown = await readAllRows();
  const sizeOpen = await page.evaluate(() => { const w = window.webxfce.windows().find((win) => win.title === "Settings"); return w ? [w.width, w.height] : null; });
  results.settingsSizeFromRows = JSON.stringify(sizeOpen) === JSON.stringify([Number(expected.get("xfconf/xfce4-settings-manager:last/window-width")), Number(expected.get("xfconf/xfce4-settings-manager:last/window-height"))]);

  const missing = [];
  const different = [];
  for (const [id, value] of expected) {
    if (!(id in shown)) missing.push(id);
    else if (shown[id] !== value && !(kindOf(value) === "number" && Number(shown[id]) === Number(value))) different.push(id + ": " + shown[id] + " vs " + value);
  }
  results.everyRowShownInAPane = missing.length === 0;
  results.shownValuesMatchSampledDesktop = different.length === 0;
  if (missing.length) results.missingRows = missing.slice(0, 5);
  if (different.length) results.differentRows = different.slice(0, 5);

  await page.locator(".sm-pane", { hasText: /^Window Manager$/ }).click();
  const uiBool = page.locator('input[data-row="xfconf/xfwm4:general/box_move"]');
  await uiBool.check();
  const uiNumber = page.locator('input[data-row="xfconf/xfwm4:general/snap_width"]');
  await uiNumber.fill("14");
  await uiNumber.dispatchEvent("change");
  const uiText = page.locator('input[data-row="xfconf/xfwm4:general/theme"]');
  await uiText.fill("Default-hdpi");
  await uiText.dispatchEvent("change");
  const viaPane = await page.evaluate(() => [window.webxfce.settings.get("xfwm4", "general/box_move"), window.webxfce.settings.get("xfwm4", "general/snap_width"), window.webxfce.settings.get("xfwm4", "general/theme")]);
  results.paneEditsReachTheModel = JSON.stringify(viaPane) === JSON.stringify(["true", "14", "Default-hdpi"]);
  await page.evaluate(() => window.webxfce.settings.reset());

  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  const changes = {};
  for (const [id, value] of expected) changes[id] = transform(value);
  await page.evaluate((payload) => {
    const toChannel = (id) => {
      if (id.startsWith("desktop/accels.scm:")) return ["accels", id.slice("desktop/accels.scm:".length)];
      if (id.startsWith("panel/")) return ["launcher-fields", id.slice("panel/".length)];
      if (id.startsWith("desktop/icons.screen0.yaml:")) return ["desktop-icons", id.slice("desktop/icons.screen0.yaml:".length)];
      const rest = id.slice("xfconf/".length);
      const at = rest.indexOf(":");
      return [rest.slice(0, at), rest.slice(at + 1)];
    };
    for (const [id, value] of Object.entries(payload)) { const [channel, key] = toChannel(id); window.webxfce.settings.set(channel, key, value); }
  }, changes);

  await boot();
  const afterReload = await readAllRows();
  const notPersisted = Object.entries(changes).filter(([id, value]) => afterReload[id] !== value && !(kindOf(value) === "number" && Number(afterReload[id]) === Number(value))).map(([id]) => id);
  results.editsPersistAcrossReload = notPersisted.length === 0;
  if (notPersisted.length) results.notPersisted = notPersisted.slice(0, 5);
  results.shellSurvivesEveryEdit = errors.length === 0;
  if (errors.length) results.pageErrors = errors.slice(0, 3);

  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  await page.evaluate(() => window.webxfce.settings.reset());
  await boot();
  const afterReset = await readAllRows();
  const notRestored = [...expected].filter(([id, value]) => afterReset[id] !== value && !(kindOf(value) === "number" && Number(afterReset[id]) === Number(value))).map(([id]) => id);
  results.resetRestoresSampledValues = notRestored.length === 0;

  const passing = results.everyRowShownInAPane && results.shownValuesMatchSampledDesktop && results.editsPersistAcrossReload && results.resetRestoresSampledValues && results.paneEditsReachTheModel
    ? [...expected.keys()].filter((id) => !notPersisted.includes(id) && !notRestored.includes(id) && id in shown && !different.some((line) => line.startsWith(id + ":")))
    : [];
  fs.writeFileSync(path.join(root, "web", "parity", "hosted-settings.json"), JSON.stringify(passing.sort(), null, 2) + "\n");
  results.rowsPassing = passing.length;
} catch (error) {
  results.error = String(error.message ?? error).slice(0, 300);
} finally {
  await browser?.close();
}
console.log(JSON.stringify(results, null, 1));
const bad = Object.entries(results).filter(([key, value]) => typeof value === "boolean" && value !== true);
process.exit(results.error || bad.length ? 1 : 0);
