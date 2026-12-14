import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const port = Number(process.env.PORT ?? 8842);
const base = process.env.BASE_URL ?? "http://127.0.0.1:" + port + "/";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const inventory = JSON.parse(fs.readFileSync(path.join(root, "docs", "parity-inventory.json"), "utf8")).rows;
const settings = JSON.parse(fs.readFileSync(path.join(root, "web", "config", "xfconf.json"), "utf8"));
const panelValue = (path) => settings.channels["xfce4-panel"][path];
const K = "xfconf/xfce4-keyboard-shortcuts:";
const P = "xfconf/xfce4-panel:";
const W = "xfconf/xfwm4:";

const server = process.env.BASE_URL ? { kill() {} } : spawn(process.execPath, [path.join(root, "server", "main.mjs")], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: "ignore" });
const checks = {};
const results = {};
const check = (rowIds, name, passed) => {
  results[name] = Boolean(passed);
  for (const id of rowIds) (checks[id] ??= []).push(Boolean(passed));
};

let browser;
try {
  for (let i = 0; i < 50; i++) { if (await fetch(base + "api/config").then((r) => r.ok, () => false)) break; await sleep(200); }
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.goto(base + "?sandbox=default", { waitUntil: "load" });
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 15000 });
  await sleep(400);

  const topOrder = await page.evaluate(() => [...document.querySelectorAll("#panel-top > [data-plugin]")].map((n) => n.dataset.plugin));
  const expectedTop = ["applicationsmenu", "tasklist", "separator", "pager", "separator", "systray", "separator", "clock", "separator", "actions"];
  check([P + "panels/panel-1/plugin-ids", ...[1,2,3,4,5,6,7,8,9,10].map((n) => P + "plugins/plugin-" + n)], "top panel plugin order", JSON.stringify(topOrder) === JSON.stringify(expectedTop));
  check([P + "plugins/plugin-6/known-items"], "tray known items", await page.evaluate(() => document.querySelectorAll(".tray-item").length) === 2);
  const topBox = await page.locator("#panel-top").boundingBox();
  check([P + "panels/panel-1/size", P + "panels/panel-1/position", P + "panels/panel-1/length"], "top panel 26px, top edge, full width", topBox && Math.round(topBox.height) === 26 && Math.round(topBox.y) === 0 && Math.round(topBox.width) === 1366);
  const dockOrder = await page.evaluate(() => [...document.querySelectorAll("#panel-dock > *")].map((n) => n.dataset.plugin));
  check([P + "panels/panel-2/plugin-ids", P + "plugins/plugin-11", P + "plugins/plugin-13/items", P + "plugins/plugin-18"], "dock plugin order", JSON.stringify(dockOrder) === JSON.stringify(["showdesktop", "separator", "launcher", "launcher", "launcher", "launcher", "separator", "directorymenu"]));
  check([P + "panels/panel-2/autohide-behavior"], "dock autohide", await page.evaluate(() => document.querySelector("#panel-dock").classList.contains("autohide")) && (await page.locator("#panel-dock").boundingBox()).y >= 800 - 2);
  await page.mouse.move(600, 797);
  await sleep(400);
  const dockBox = await page.locator("#panel-dock").boundingBox();
  check([P + "panels/panel-2/size", P + "panels/panel-2/position"], "dock 48px at bottom, shows on hover", Math.round(dockBox.height) === 48 && Math.round(dockBox.y + dockBox.height) === 800 && dockBox.y < 800);
  const darkBg = await page.evaluate(() => getComputedStyle(document.querySelector("#panel-top")).backgroundColor);
  check([P + "panels/dark-mode"], "dark panel", /rgba?\((\d+),\s*(\d+),\s*(\d+)/.test(darkBg) && Number(darkBg.match(/\d+/)[0]) < 80);

  const pagerNames = await page.evaluate(() => [...document.querySelectorAll(".pager-cell")].map((n) => n.title));
  check([P + "plugins/plugin-4", W + "general/workspace_count", W + "general/workspace_names"], "pager with 4 named workspaces", JSON.stringify(pagerNames) === JSON.stringify(settings.channels.xfwm4["general/workspace_names"].split(", ")));
  const clockText = await page.evaluate(() => document.querySelector(".clock")?.textContent ?? "");
  check([P + "plugins/plugin-8"], "clock", /\d{4}-\d{2}-\d{2}\d{2}:\d{2}/.test(clockText));
  check([P + "plugins/plugin-10"], "session actions button", await page.evaluate(() => Boolean(document.querySelector(".actions-button"))));

  await page.evaluate(() => window.webxfce.launch("editor"));
  await page.evaluate(() => window.webxfce.launch("wordcraft"));
  await sleep(300);
  const wins = await page.evaluate(() => window.webxfce.windows());
  check([W + "general/focus_new"], "new window focused", wins.at(-1)?.focused === true);
  check([W + "general/placement_mode"], "new window centered", wins.at(-1) && Math.abs(wins.at(-1).x + wins.at(-1).width / 2 - 683) < 40);
  const head = await page.locator(".window").first().locator(".window-head");
  const buttonTitles = await page.evaluate(() => {
    const win = document.querySelector(".window");
    return { left: [...win.querySelectorAll(".window-buttons-left button")].map((b) => b.title), right: [...win.querySelectorAll(".window-buttons-right button")].map((b) => b.title) };
  });
  check([W + "general/button_layout"], "button layout O|SHMC", JSON.stringify(buttonTitles) === JSON.stringify({ left: ["Window menu"], right: ["Shade", "Minimize", "Maximize", "Close"] }));
  const titleStyle = await page.evaluate(() => { const s = getComputedStyle(document.querySelector(".window-head")); return { size: s.fontSize, weight: s.fontWeight }; });
  check([W + "general/title_font"], "title font Sans Bold 9", titleStyle.size === "12px" && Number(titleStyle.weight) >= 700);

  const firstId = wins[0].id;
  await page.evaluate((id) => window.webxfce.focus(id), firstId);
  const z0 = await page.evaluate((id) => Number(window.webxfce.windows().find((w) => w.id === id) ? document.querySelectorAll(".window")[0].style.zIndex : 0), firstId);
  await page.locator(".window").nth(1).locator(".window-head .window-title").click();
  await sleep(150);
  const focusedAfter = await page.evaluate(() => window.webxfce.windows().filter((w) => w.focused).map((w) => w.id));
  check([W + "general/click_to_focus"], "click to focus", focusedAfter.length === 1 && focusedAfter[0] === wins[1].id);
  check([W + "general/raise_on_click"], "raise on click", await page.evaluate(() => Number(document.querySelectorAll(".window")[1].style.zIndex) > Number(document.querySelectorAll(".window")[0].style.zIndex)));

  const dbl = await page.locator(".window").nth(1).locator(".window-title");
  await dbl.dblclick();
  await sleep(200);
  check([W + "general/double_click_action"], "double click title maximizes", await page.evaluate(() => window.webxfce.windows()[1].maximized === true));
  await page.evaluate(() => window.webxfce.restore(window.webxfce.windows()[1].id));
  const mid = await page.evaluate(() => window.webxfce.windows()[0]);
  await page.evaluate((id) => window.webxfce.focus(id), mid.id);
  await sleep(100);
  const dragIndex = (await page.evaluate(() => window.webxfce.windows())).findIndex((w) => w.id === mid.id);
  const dragBox = await page.locator(".window").nth(dragIndex).locator(".window-head").boundingBox();
  const startX = dragBox.x + 80;
  const startY = dragBox.y + 10;
  const deltaX = 3 - mid.x;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + deltaX / 2, startY + 2, { steps: 4 });
  await page.mouse.move(startX + deltaX, startY + 2, { steps: 4 });
  await page.mouse.up();
  await sleep(120);
  const snapped = await page.evaluate((id) => window.webxfce.windows().find((w) => w.id === id).x, mid.id);
  results.snapDebug = { before: mid.x, deltaX, afterX: snapped, maximized: mid.maximized, dragFrom: [startX, startY] };
  check([W + "general/snap_to_border", W + "general/snap_width"], "snap to border", snapped === 0);

  const shade = await page.evaluate(() => { const b = document.querySelector(".window .window-buttons-right button"); b.click(); return document.querySelector(".window").classList.contains("shaded"); });
  check([], "shade button (no row)", shade);

  await page.evaluate(() => { document.activeElement?.blur?.(); window.webxfce.switchWorkspace(0); });
  await page.keyboard.press("Control+F2");
  await sleep(100);
  const wsAfter = await page.evaluate(() => window.webxfce.workspaces().current);
  check([K + "xfwm4/custom/<Primary>F2"], "ctrl+F2 switches to workspace 2", wsAfter === 1);
  await page.keyboard.press("Control+F1");
  await sleep(100);
  check([K + "xfwm4/custom/<Primary>F1"], "ctrl+F1 switches to workspace 1", await page.evaluate(() => window.webxfce.workspaces().current) === 0);
  await page.keyboard.press("Control+Alt+ArrowRight");
  await sleep(100);
  check([K + "xfwm4/custom/<Primary><Alt>Right"], "ctrl+alt+right next workspace", await page.evaluate(() => window.webxfce.workspaces().current) === 1);
  await page.keyboard.press("Control+Alt+ArrowLeft");
  await sleep(100);
  check([K + "xfwm4/custom/<Primary><Alt>Left"], "ctrl+alt+left previous workspace", await page.evaluate(() => window.webxfce.workspaces().current) === 0);

  const before = (await page.evaluate(() => window.webxfce.windows())).length;
  await page.keyboard.press("Alt+F4");
  await sleep(150);
  check([K + "xfwm4/custom/<Alt>F4"], "alt+F4 closes the focused window", (await page.evaluate(() => window.webxfce.windows())).length === before - 1);
  await page.keyboard.press("Alt+F10");
  await sleep(100);
  check([K + "xfwm4/custom/<Alt>F10"], "alt+F10 maximizes the focused window", await page.evaluate(() => window.webxfce.windows().some((w) => w.maximized)));
  await page.keyboard.press("Alt+F10");
  await sleep(100);
  await page.keyboard.press("Alt+F9");
  await sleep(100);
  check([K + "xfwm4/custom/<Alt>F9"], "alt+F9 minimizes the focused window", await page.evaluate(() => window.webxfce.windows().some((w) => w.minimized)));
  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.restore(w.id)));
  await page.evaluate(() => window.webxfce.launch("wordcraft"));
  await sleep(200);
  const beforeCycle = await page.evaluate(() => window.webxfce.windows().find((w) => w.focused)?.id ?? null);
  await page.keyboard.press("Alt+Tab");
  await sleep(100);
  const afterCycle = await page.evaluate(() => window.webxfce.windows().find((w) => w.focused)?.id ?? null);
  check([K + "xfwm4/custom/<Alt>Tab"], "alt+tab cycles focus", beforeCycle !== null && afterCycle !== null && afterCycle !== beforeCycle);
  await page.keyboard.press("Control+Alt+d");
  await sleep(100);
  check([K + "xfwm4/custom/<Primary><Alt>d"], "ctrl+alt+d shows the desktop", await page.evaluate(() => window.webxfce.windows().filter((w) => w.workspace === 0).every((w) => w.minimized)));
  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.restore(w.id)));
  await page.keyboard.press("Alt+Space");
  await sleep(100);
  check([K + "xfwm4/custom/<Alt>space"], "alt+space opens the window menu", await page.evaluate(() => document.querySelectorAll(".popup").length > 0));
  await page.evaluate(() => { document.querySelectorAll(".popup").forEach((p) => p.remove()); });
  await page.keyboard.press("Alt+F1");
  await sleep(120);
  check([K + "commands/custom/<Alt>F1"], "alt+F1 opens the applications menu", await page.evaluate(() => document.querySelectorAll(".popup").length > 0));
  await page.evaluate(() => { document.querySelectorAll(".popup").forEach((p) => p.remove()); });
  const winsBeforeTerm = (await page.evaluate(() => window.webxfce.windows())).length;
  await page.keyboard.press("Control+Alt+t");
  await sleep(300);
  check([K + "commands/custom/<Primary><Alt>t"], "ctrl+alt+t opens the Thebird terminal window", (await page.evaluate(() => window.webxfce.windows())).length === winsBeforeTerm + 1);
  check([], "no page errors", pageErrors.length === 0);
  await page.screenshot({ path: path.join(root, ".runtime", "web-desktop-parity.png") });
} catch (error) {
  results.error = String(error.message ?? error).slice(0, 300);
} finally {
  await browser?.close();
  server.kill("SIGTERM");
}

const passed = Object.entries(checks).filter(([, list]) => list.length && list.every(Boolean)).map(([id]) => id).sort();
const failedRows = Object.entries(checks).filter(([, list]) => list.some((v) => !v)).map(([id]) => id).sort();
const invIds = new Set(inventory.map((row) => row.id));
const unknown = passed.filter((id) => !invIds.has(id));
fs.writeFileSync(path.join(root, "web", "parity", "shell-parity.json"), JSON.stringify(passed, null, 2) + "\n");
fs.writeFileSync(path.join(root, "docs", "shell-parity-witness.json"), JSON.stringify({ checks: results, rowsPassing: passed, rowsFailing: failedRows, unknownRows: unknown }, null, 2) + "\n");
console.log(JSON.stringify({ checks: results, rowsPassing: passed.length, rowsFailing: failedRows, unknown }, null, 1));
process.exit(results.error || failedRows.length || unknown.length ? 1 : 0);