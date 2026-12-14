import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const base = process.env.BASE_URL ?? "https://anentrypoint.github.io/web-xfce/";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const K = "xfconf/xfce4-keyboard-shortcuts:";
const rows = {};
const row = (id, ok) => { rows[K + id] = ok === true; };
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
  await page.goto(base + "?sandbox=default", { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
  await sleep(500);
  const ws = () => page.evaluate(() => window.webxfce.workspaces().current);
  const wins = () => page.evaluate(() => window.webxfce.windows());
  const titles = async () => (await wins()).map((w) => w.title);
  const press = async (chord, wait = 150) => { await page.keyboard.press(chord); await sleep(wait); };
  const clearWindows = async () => { await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id))); await sleep(150); };
  const openEditors = async (count) => { for (let i = 0; i < count; i++) await page.evaluate(() => window.webxfce.launch("editor")); await sleep(300); await page.evaluate(() => { document.activeElement?.blur?.(); }); };
  const surface = await page.evaluate(() => ({ w: document.getElementById("surface").clientWidth, h: document.getElementById("surface").clientHeight }));

  await page.evaluate(() => window.webxfce.switchWorkspace(0));
  await press("Control+F3");
  const afterF3 = await ws();
  await press("Control+F4");
  const afterF4 = await ws();
  row("xfwm4/custom/<Primary>F3", afterF3 === 2);
  row("xfwm4/custom/<Primary>F4", afterF4 === 3);
  for (let n = 5; n <= 12; n++) {
    await press("Control+F" + n, 80);
    row("xfwm4/custom/<Primary>F" + n, (await ws()) === 3);
  }
  await page.evaluate(() => window.webxfce.switchWorkspace(0));

  const cellsBefore = await page.evaluate(() => document.querySelectorAll(".pager-cell").length);
  await press("Alt+Insert");
  const cellsAfter = await page.evaluate(() => document.querySelectorAll(".pager-cell").length);
  row("xfwm4/custom/<Alt>Insert", cellsAfter === cellsBefore + 1);
  await press("Alt+Delete");
  row("xfwm4/custom/<Alt>Delete", (await page.evaluate(() => document.querySelectorAll(".pager-cell").length)) === cellsBefore);

  await openEditors(1);
  await press("Alt+F11");
  const full = (await wins())[0];
  const isFull = full.x === 0 && full.y === 0 && full.width === surface.w && full.height === surface.h;
  await press("Alt+F11");
  const restored = (await wins())[0];
  row("xfwm4/custom/<Alt>F11", isFull && restored.width < surface.w);

  await clearWindows();
  await openEditors(2);
  const pair = await wins();
  await page.evaluate((id) => window.webxfce.focus(id), pair[0].id);
  await press("Alt+F12");
  await page.evaluate((id) => window.webxfce.focus(id), pair[1].id);
  const z = await page.evaluate(() => [...document.querySelectorAll(".window")].map((node) => Number(node.style.zIndex)));
  row("xfwm4/custom/<Alt>F12", z[0] > z[1]);
  await page.evaluate((id) => window.webxfce.focus(id), pair[0].id);
  await press("Alt+F12");

  await clearWindows();
  await openEditors(1);
  await press("Alt+F6");
  await press("Control+F2");
  const stickyVisible = await page.evaluate(() => !document.querySelector(".window").hidden);
  row("xfwm4/custom/<Alt>F6", stickyVisible && (await ws()) === 1);
  await press("Control+F1");

  await clearWindows();
  await openEditors(3);
  const three = await wins();
  await page.evaluate((id) => window.webxfce.focus(id), three[0].id);
  await press("Shift+Alt+PageUp");
  let zs = await page.evaluate(() => [...document.querySelectorAll(".window")].map((node) => Number(node.style.zIndex)));
  row("xfwm4/custom/<Shift><Alt>Page_Up", zs[0] > zs[1] && zs[0] > zs[2]);
  await press("Shift+Alt+PageDown");
  zs = await page.evaluate(() => [...document.querySelectorAll(".window")].map((node) => Number(node.style.zIndex)));
  row("xfwm4/custom/<Shift><Alt>Page_Down", zs[0] < zs[1] && zs[0] < zs[2]);

  await clearWindows();
  await openEditors(1);
  await press("Control+Alt+End");
  const toNext = (await wins())[0].workspace;
  await page.evaluate(() => window.webxfce.switchWorkspace(1));
  await press("Control+Alt+Home");
  const toPrev = (await wins())[0].workspace;
  row("xfwm4/custom/<Primary><Alt>End", toNext === 1);
  row("xfwm4/custom/<Primary><Alt>Home", toPrev === 0);
  await page.evaluate(() => window.webxfce.switchWorkspace(0));

  for (let n = 1; n <= 9; n++) {
    await clearWindows();
    await openEditors(1);
    await press("Control+Alt+Numpad" + n, 100);
    const landed = (await wins())[0].workspace;
    row("xfwm4/custom/<Primary><Alt>KP_" + n, n <= 4 ? landed === n - 1 : landed === 0);
    await page.evaluate(() => window.webxfce.switchWorkspace(0));
  }

  const tiles = { "KP_Left": ["left", (r, s) => r.x === 0 && r.width === Math.round(s.w / 2) && r.height === s.h], "KP_Right": ["right", (r, s) => r.x === Math.round(s.w / 2) && r.width === Math.round(s.w / 2) && r.height === s.h], "KP_Up": ["up", (r, s) => r.y === 0 && r.width === s.w && r.height === Math.round(s.h / 2)], "KP_Down": ["down", (r, s) => r.y === Math.round(s.h / 2) && r.width === s.w], "KP_Home": ["up_left", (r, s) => r.x === 0 && r.y === 0 && r.width === Math.round(s.w / 2) && r.height === Math.round(s.h / 2)], "KP_Page_Up": ["up_right", (r, s) => r.x === Math.round(s.w / 2) && r.y === 0], "KP_End": ["down_left", (r, s) => r.x === 0 && r.y === Math.round(s.h / 2)], "KP_Next": ["down_right", (r, s) => r.x === Math.round(s.w / 2) && r.y === Math.round(s.h / 2)] };
  const codeOf = { KP_Left: "Numpad4", KP_Right: "Numpad6", KP_Up: "Numpad8", KP_Down: "Numpad2", KP_Home: "Numpad7", KP_Page_Up: "Numpad9", KP_End: "Numpad1", KP_Next: "Numpad3" };
  for (const [name, [, check]] of Object.entries(tiles)) {
    await clearWindows();
    await openEditors(1);
    await press("Meta+" + codeOf[name], 120);
    row("xfwm4/custom/<Super>" + name, check((await wins())[0], surface));
  }

  await clearWindows();
  await openEditors(3);
  const trio = await wins();
  await page.evaluate((id) => window.webxfce.focus(id), trio[2].id);
  await press("Alt+Shift+Tab");
  const reversed = (await wins()).find((w) => w.focused)?.id;
  row("xfwm4/custom/<Alt><Shift>Tab", reversed === trio[1].id);
  await press("Super+Tab".replace("Super", "Meta"));
  const switched = (await wins()).find((w) => w.focused)?.id;
  row("xfwm4/custom/<Super>Tab", switched !== undefined && switched !== reversed);

  const opensFinder = async (chord, rowId) => {
    await clearWindows();
    await press(chord, 300);
    row(rowId, (await titles()).includes("Application Finder"));
  };
  await opensFinder("Alt+F2", "commands/custom/<Alt>F2");
  await opensFinder("Alt+F3", "commands/custom/<Alt>F3");
  await opensFinder("Meta+r", "commands/custom/<Super>r");
  await clearWindows();
  await press("Control+Alt+f", 300);
  row("commands/custom/<Primary><Alt>f", (await titles()).includes("File Manager"));
  await clearWindows();
  await press("Meta+e", 300);
  row("commands/custom/<Super>e", (await titles()).includes("File Manager"));
  await clearWindows();
  await press("Control+Shift+Escape", 300);
  row("commands/custom/<Primary><Shift>Escape", (await titles()).includes("Task Manager"));
} catch (error) {
  rows.error = String(error.message ?? error).slice(0, 300);
} finally {
  await browser?.close();
}
const passing = Object.entries(rows).filter(([key, value]) => key !== "error" && value).map(([key]) => key).sort();
fs.writeFileSync(path.join(root, "web", "parity", "hosted-shortcuts.json"), JSON.stringify(passing, null, 2) + "\n");
console.log(JSON.stringify({ passing: passing.length, failing: Object.entries(rows).filter(([key, value]) => key !== "error" && !value).map(([key]) => key), error: rows.error ?? null }, null, 1));
process.exit(rows.error || Object.entries(rows).some(([key, value]) => key !== "error" && value !== true) ? 1 : 0);
