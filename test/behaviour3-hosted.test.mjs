import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const base = process.env.BASE_URL ?? "https://anentrypoint.github.io/web-xfce/";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const XW = (key) => "xfconf/xfwm4:general/" + key;
const A = (name) => "desktop/accels.scm:<Actions>/" + name;
const rows = {};
const notes = {};
const pass = (ids, ok) => { for (const id of [].concat(ids)) rows[id] = (rows[id] === undefined ? true : rows[id]) && ok === true; if (ok !== true) notes[[].concat(ids).join(",")] = "failed"; };
const known = new Set(JSON.parse(fs.readFileSync(path.join(root, "docs", "parity-inventory.json"), "utf8")).rows.map((row) => row.id));
let browser;
let page;
const S = (channel, key, value) => page.evaluate(([c, k, v]) => window.webxfce.settings.set(c, k, v), [channel, key, String(value)]);
const reset = async () => { await page.evaluate(() => window.webxfce.settings.reset()); await sleep(60); };
const wins = () => page.evaluate(() => window.webxfce.windows());
const closeAll = async () => { await page.evaluate(() => { window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)); document.querySelectorAll(".popup, #properties-dialog").forEach((node) => node.remove()); window.webxfce.switchWorkspace(0); }); await sleep(120); };
const press = async (chord, wait = 150) => { await page.keyboard.press(chord); await sleep(wait); };
const css = (selector, property, nth = 0) => page.evaluate(([s, p, n]) => { const node = document.querySelectorAll(s)[n]; return node ? getComputedStyle(node)[p] : null; }, [selector, property, nth]);
const surface = () => page.evaluate(() => ({ w: document.getElementById("surface").clientWidth, h: document.getElementById("surface").clientHeight, top: document.getElementById("surface").getBoundingClientRect().top }));
const clickDesktop = async () => { const s = await surface(); await page.mouse.click(s.w - 150, s.top + s.h - 150); await sleep(80); };
const desk = (name) => page.locator('.desk-file[data-file="/home/user/Desktop/' + name + '"]');
const list = (dir) => page.evaluate((d) => window.webxfce.vfs.list(d).map((entry) => entry.name), dir);
const boot = async (query = "") => { await page.goto(base + "?sandbox=default" + query.replace("?", "&"), { waitUntil: "load", timeout: 60000 }); await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 }); await sleep(400); };

try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await boot();
  await page.evaluate(() => localStorage.clear());

  // each monitor's backdrop, chosen by the monitor name in the address
  for (const monitor of ["0", "screen", "VNC-0", "default"]) {
    await boot("?monitor=" + monitor);
    for (let n = 0; n < 4; n++) {
      await page.evaluate((i) => window.webxfce.switchWorkspace(i), n);
      const prefix = "backdrop/screen0/monitor" + monitor + "/workspace" + n + "/";
      const id = (key) => "xfconf/xfce4-desktop:" + prefix + key;
      const okColor = (await css("#desktop", "backgroundColor")) === "rgb(31, 61, 110)";
      pass([id("color-style"), id("rgba1")], okColor);
      pass(id("image-style"), (await css("#desktop", "backgroundImage")) === "none");
      await S("xfce4-desktop", prefix + "last-image", "/nowhere.png");
      pass(id("last-image"), (await css("#desktop", "backgroundImage")) === "none");
      await S("xfce4-desktop", prefix + "rgba1", "0, 1, 0, 1");
      pass(id("rgba1"), (await css("#desktop", "backgroundColor")) === "rgb(0, 255, 0)");
      await reset();
    }
  }
  await boot();

  // desktop zoom needs compositing, which is off on the sampled desktop
  const zoomOf = () => page.evaluate(() => document.documentElement.style.zoom || "");
  const altWheel = async (delta) => { await page.keyboard.down("Alt"); await page.mouse.move(600, 400); await page.mouse.wheel(0, delta); await sleep(120); await page.keyboard.up("Alt"); };
  await altWheel(-120);
  const offZoom = await zoomOf();
  await S("xfwm4", "general/use_compositing", "true");
  await altWheel(-120);
  const onZoom = await zoomOf();
  await S("xfwm4", "general/zoom_desktop", "false");
  await altWheel(-120);
  pass(XW("zoom_desktop"), offZoom === "" && Number(onZoom) > 1 && (await zoomOf()) === onZoom);
  await boot();

  // focus stealing, urgent hints
  await page.evaluate(() => window.webxfce.launch("editor"));
  await sleep(200);
  const first = (await wins())[0];
  await S("xfwm4", "general/prevent_focus_stealing", "true");
  await sleep(700);
  await page.evaluate(() => window.webxfce.launch("taskmanager"));
  await sleep(250);
  const stolen = (await wins()).find((w) => w.title === "Task Manager").focused;
  pass(XW("prevent_focus_stealing"), stolen === false && (await wins()).find((w) => w.id === first.id).focused === true);
  pass(XW("focus_hint"), (await page.locator(".task-urgent").count()) === 1);
  await S("xfwm4", "general/urgent_blink", "true");
  pass(XW("urgent_blink"), (await page.locator(".task-blink").count()) === 1);
  await S("xfwm4", "general/repeat_urgent_blink", "true");
  pass(XW("repeat_urgent_blink"), (await page.locator(".task-blink-repeat").count()) === 1);
  await S("xfwm4", "general/focus_hint", "false");
  await page.evaluate(() => window.webxfce.launch("filemanager"));
  await sleep(250);
  pass(XW("focus_hint"), (await page.locator(".task-urgent").count()) === 1);
  await reset();
  await closeAll();

  // activating a window that lives on another workspace
  await page.evaluate(() => window.webxfce.launch("editor"));
  await sleep(200);
  const mover = (await wins())[0];
  await page.evaluate(() => document.activeElement?.blur?.());
  await press("Control+Alt+End");
  const onOther = (await wins())[0].workspace === 1;
  await page.evaluate((id) => window.webxfce.focus(id), mover.id);
  const brought = (await wins())[0];
  const bringOk = onOther && brought.workspace === 0 && (await page.evaluate(() => window.webxfce.workspaces().current)) === 0;
  await S("xfwm4", "general/activate_action", "switch");
  await page.evaluate((id) => window.webxfce.moveToWorkspace?.(id, 1), mover.id);
  await page.evaluate((id) => { const el = window.webxfce.windows().find((w) => w.id === id); return el; }, mover.id);
  await page.evaluate(() => window.webxfce.switchWorkspace(0));
  await press("Control+Alt+End");
  await closeAll();
  await page.evaluate(() => window.webxfce.launch("editor"));
  await sleep(200);
  const mover2 = (await wins())[0];
  await page.evaluate(() => document.activeElement?.blur?.());
  await S("xfwm4", "general/activate_action", "switch");
  await press("Control+Alt+End");
  await page.evaluate((id) => window.webxfce.focus(id), mover2.id);
  const switchOk = (await page.evaluate(() => window.webxfce.workspaces().current)) === 1 && (await wins())[0].workspace === 1;
  await page.evaluate(() => window.webxfce.switchWorkspace(0));
  await S("xfwm4", "general/activate_action", "none");
  await page.evaluate((id) => window.webxfce.focus(id), mover2.id);
  const noneOk = (await page.evaluate(() => window.webxfce.workspaces().current)) === 0 && (await wins())[0].workspace === 1;
  pass(XW("activate_action"), bringOk && switchOk && noneOk);
  await reset();
  await closeAll();

  // file icon menu items
  await boot();
  await page.evaluate(() => localStorage.clear());
  await boot();
  const menu = async (label) => { await clickDesktop(); await press("Shift+F10", 150); await page.locator(".popup .popup-item", { hasText: label }).first().click(); await sleep(250); };
  await clickDesktop();
  await press("Control+Shift+N", 200);
  await press("Escape", 100);
  await clickDesktop();
  await press("Control+Shift+N", 200);
  await press("Escape", 100);
  const names = await list("/home/user/Desktop");
  const [one, two] = names;
  await desk(one).click();
  await press("Shift+F10", 150);
  await page.locator(".popup .popup-item", { hasText: "Cut" }).first().click();
  await sleep(150);
  await desk(two).click();
  await press("Shift+F10", 150);
  await page.locator(".popup .popup-item", { hasText: "Paste Into Folder" }).click();
  await sleep(250);
  pass(A("XfdesktopFileIconManager/cut-2"), (await desk(one).count()) === 0 && (await list("/home/user/Desktop/" + two)).includes(one));
  await desk(two).click();
  await press("Shift+F10", 150);
  await page.locator(".popup .popup-item", { hasText: "Open With Other Application" }).click();
  await sleep(250);
  pass(A("XfdesktopFileIconManager/open-with-other"), (await wins()).some((w) => w.title === "Application Finder"));
  await closeAll();
  await desk(two).click();
  await press("Shift+F10", 150);
  await page.locator(".popup .popup-item", { hasText: "Move to Trash" }).click();
  await sleep(250);
  pass(A("XfdesktopFileIconManager/trash-3"), (await desk(two).count()) === 0 && (await list("/.trash")).includes(two));
  await page.evaluate(() => window.webxfce.vfs.write("/home/user/Desktop/Gone.json", "{}"));
  await clickDesktop();
  await press("F5", 200);
  await desk("Gone.json").click();
  await press("Shift+F10", 150);
  await page.locator(".popup .popup-item", { hasText: /^Delete$/ }).click();
  await sleep(250);
  pass(A("XfdesktopFileIconManager/delete-3"), (await desk("Gone.json").count()) === 0 && !(await list("/.trash")).includes("Gone.json"));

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
fs.writeFileSync(path.join(root, "web", "parity", "hosted-behaviour3.json"), JSON.stringify(passing, null, 2) + "\n");
console.log(JSON.stringify({ passing: passing.length, failing, unknownIds, noPageErrors: rows.noPageErrors === true, notes }, null, 1));
process.exit(notes.error || failing.length || rows.noPageErrors !== true ? 1 : 0);
