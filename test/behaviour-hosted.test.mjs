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
const XP = (key) => "xfconf/xfce4-panel:" + key;
const XK = (key) => "xfconf/xfce4-keyboard-shortcuts:" + key;
const XS = (key) => "xfconf/xfce4-screensaver:" + key;
const rows = {};
const notes = {};
const pass = (ids, ok) => {
  for (const id of [].concat(ids)) rows[id] = (rows[id] === undefined ? true : rows[id]) && ok === true;
  if (ok !== true) notes[[].concat(ids).join(",")] = "failed";
};
const inventory = JSON.parse(fs.readFileSync(path.join(root, "docs", "parity-inventory.json"), "utf8")).rows;
const known = new Set(inventory.map((row) => row.id));

let browser;
let page;
const S = (channel, key, value) => page.evaluate(([c, k, v]) => window.webxfce.settings.set(c, k, v), [channel, key, String(value)]);
const G = (channel, key) => page.evaluate(([c, k]) => window.webxfce.settings.get(c, k), [channel, key]);
const reset = async () => { await page.evaluate(() => window.webxfce.settings.reset()); await sleep(60); };
const closeAll = async () => { await page.evaluate(() => { window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)); document.querySelectorAll(".popup").forEach((node) => node.remove()); window.webxfce.switchWorkspace(0); }); await sleep(120); };
const wins = () => page.evaluate(() => window.webxfce.windows());
const openEditors = async (count) => { for (let i = 0; i < count; i++) await page.evaluate(() => window.webxfce.launch("editor")); await sleep(250); await page.evaluate(() => document.activeElement?.blur?.()); return wins(); };
const css = (selector, property, nth = 0) => page.evaluate(([s, p, n]) => { const node = document.querySelectorAll(s)[n]; return node ? getComputedStyle(node)[p] : null; }, [selector, property, nth]);
const place = (id, x, y, width, height) => page.evaluate(([i, px, py, w, h]) => { window.webxfce.move(i, px, py); if (w) window.webxfce.resize(i, w, h); }, [id, x, y, width ?? 0, height ?? 0]);
const headBox = (nth) => page.locator(".window").nth(nth).locator(".window-title").boundingBox();
const press = async (chord, wait = 150) => { await page.keyboard.press(chord); await sleep(wait); };
const surface = () => page.evaluate(() => ({ w: document.getElementById("surface").clientWidth, h: document.getElementById("surface").clientHeight, top: document.getElementById("surface").getBoundingClientRect().top }));

try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(base, { waitUntil: "load", timeout: 60000 });
  await page.evaluate(() => localStorage.clear());
  await page.goto(base, { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
  await sleep(500);

  // appearance, gated by compositing as on the sampled desktop (use_compositing is false)
  await openEditors(2);
  const baseShadow = await css(".window", "boxShadow");
  const baseInactive = await css(".window:not(.active)", "opacity");
  await S("xfwm4", "general/use_compositing", "true");
  await S("xfwm4", "general/frame_opacity", "80");
  await S("xfwm4", "general/inactive_opacity", "60");
  pass(XW("use_compositing"), baseShadow === "none" && baseInactive === "1" && (await css(".window.active", "boxShadow")) !== "none");
  pass(XW("frame_opacity"), (await css(".window-head", "opacity", 1)) === "0.8");
  pass(XW("inactive_opacity"), (await css(".window:not(.active)", "opacity")) === "0.6");
  await S("xfwm4", "general/popup_opacity", "70");
  await page.click(".app-menu-button");
  await sleep(150);
  pass(XW("popup_opacity"), (await css(".popup", "opacity")) === "0.7");
  await page.evaluate(() => document.querySelectorAll(".popup").forEach((node) => node.remove()));
  await S("xfwm4", "general/show_popup_shadow", "true");
  await page.click(".app-menu-button");
  await sleep(150);
  pass(XW("show_popup_shadow"), (await css(".popup", "boxShadow")) !== "none");
  await page.evaluate(() => document.querySelectorAll(".popup").forEach((node) => node.remove()));
  pass(XW("show_dock_shadow"), (await css("#panel-dock", "boxShadow")) !== "none");
  await S("xfwm4", "general/show_dock_shadow", "false");
  pass(XW("show_dock_shadow"), (await css("#panel-dock", "boxShadow")) === "none");
  await S("xfwm4", "general/move_opacity", "50");
  await S("xfwm4", "general/resize_opacity", "40");
  const activeNth = await page.evaluate(() => [...document.querySelectorAll(".window")].findIndex((node) => node.classList.contains("active")));
  const box = await headBox(activeNth);
  await page.mouse.move(box.x + 20, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + 40, box.y + 20, { steps: 3 });
  pass(XW("move_opacity"), (await css(".window.moving", "opacity")) === "0.5");
  await page.mouse.up();
  const grip = await page.locator(".window").nth(activeNth).locator(".window-grip").boundingBox();
  await page.mouse.move(grip.x + 6, grip.y + 6);
  await page.mouse.down();
  await page.mouse.move(grip.x + 30, grip.y + 30, { steps: 3 });
  pass(XW("resize_opacity"), (await css(".window.resizing", "opacity")) === "0.4");
  await page.mouse.up();
  await S("xfwm4", "general/shadow_opacity", "30");
  pass(XW("shadow_opacity"), (await css(".window.active", "boxShadow")).includes("rgba(0, 0, 0, 0.3)"));
  await S("xfwm4", "general/shadow_delta_x", "4");
  pass(XW("shadow_delta_x"), (await css(".window.active", "boxShadow")).includes("4px 5px"));
  await S("xfwm4", "general/shadow_delta_x", "0");
  pass(XW("shadow_delta_y"), (await css(".window.active", "boxShadow")).includes("0px 5px"));
  await S("xfwm4", "general/shadow_delta_y", "2");
  pass(XW("shadow_delta_y"), (await css(".window.active", "boxShadow")).includes("0px 10px"));
  await S("xfwm4", "general/shadow_delta_y", "-3");
  await S("xfwm4", "general/shadow_delta_width", "6");
  pass(XW("shadow_delta_width"), (await css(".window.active", "boxShadow")).includes("30px"));
  await S("xfwm4", "general/shadow_delta_width", "0");
  await S("xfwm4", "general/shadow_delta_height", "2");
  pass(XW("shadow_delta_height"), (await css(".window.active", "boxShadow")).includes("26px"));
  await S("xfwm4", "general/show_frame_shadow", "false");
  pass(XW("show_frame_shadow"), (await css(".window.active", "boxShadow")) === "none");
  await reset();

  await S("xfwm4", "general/title_shadow_active", "true");
  await S("xfwm4", "general/title_shadow_inactive", "true");
  pass(XW("title_shadow_active"), (await css(".window.active .window-head", "textShadow")) !== "none");
  pass(XW("title_shadow_inactive"), (await css(".window:not(.active) .window-head", "textShadow")) !== "none");
  await S("xfwm4", "general/title_horizontal_offset", "12");
  pass(XW("title_horizontal_offset"), (await css(".window-title", "paddingLeft")) === "12px");
  await S("xfwm4", "general/title_vertical_offset_active", "3");
  await S("xfwm4", "general/title_vertical_offset_inactive", "5");
  pass(XW("title_vertical_offset_active"), (await css(".window.active .window-title", "transform")) === "matrix(1, 0, 0, 1, 0, 3)");
  pass(XW("title_vertical_offset_inactive"), (await css(".window:not(.active) .window-title", "transform")) === "matrix(1, 0, 0, 1, 0, 5)");
  await S("xfwm4", "general/button_offset", "6");
  pass(XW("button_offset"), (await css(".window-head", "paddingLeft")) === "16px");
  await S("xfwm4", "general/button_spacing", "7");
  pass(XW("button_spacing"), (await css(".window-buttons-right", "columnGap")) === "7px");
  await S("xfwm4", "general/frame_border_top", "3");
  pass(XW("frame_border_top"), (await css(".window-head", "borderTopWidth")) === "3px");
  await S("xfwm4", "general/theme", "Greybird");
  pass(XW("theme"), (await page.evaluate(() => document.documentElement.dataset.wmTheme)) === "Greybird");
  await reset();
  await closeAll();

  // maximised look
  const [solo] = await openEditors(1);
  await page.evaluate((id) => window.webxfce.maximize(id), solo.id);
  await sleep(100);
  pass(XW("borderless_maximize"), (await css(".window.maximized", "borderTopWidth")) === "0px");
  await S("xfwm4", "general/borderless_maximize", "false");
  pass(XW("borderless_maximize"), (await css(".window.maximized", "borderTopWidth")) === "1px");
  await S("xfwm4", "general/titleless_maximize", "true");
  pass(XW("titleless_maximize"), (await css(".window.maximized .window-head", "display")) === "none");
  await S("xfwm4", "general/full_width_title", "false");
  pass(XW("full_width_title"), (await css(".window-title", "flexGrow")) === "0");
  await reset();
  await page.evaluate((id) => window.webxfce.restore(id), solo.id);
  await S("xfwm4", "general/maximized_offset", "10");
  await page.evaluate((id) => window.webxfce.maximize(id), solo.id);
  const sf = await surface();
  const offsetWin = (await wins())[0];
  pass(XW("maximized_offset"), offsetWin.x === 10 && offsetWin.y === 10 && offsetWin.width === sf.w - 20);
  await reset();
  await closeAll();

  // double click timing, wheel roll-up, workspaces
  await openEditors(1);
  const clickPair = async (gap, dx) => {
    const b = await headBox(0);
    const x = b.x + 30;
    const y = b.y + 8;
    await page.mouse.click(x, y);
    await sleep(gap);
    await page.mouse.click(x + dx, y);
    await sleep(150);
  };
  const maximizedNow = async () => (await wins())[0].maximized;
  await clickPair(120, 0);
  pass(XW("double_click_time"), (await maximizedNow()) === true);
  await page.evaluate(() => window.webxfce.restore(window.webxfce.windows()[0].id));
  await S("xfwm4", "general/double_click_time", "50");
  await clickPair(200, 0);
  pass(XW("double_click_time"), (await maximizedNow()) === false);
  await reset();
  await clickPair(60, 3);
  const nearMax = await maximizedNow();
  await page.evaluate(() => window.webxfce.restore(window.webxfce.windows()[0].id));
  await clickPair(60, 14);
  pass(XW("double_click_distance"), nearMax === true && (await maximizedNow()) === false);
  await S("xfwm4", "general/double_click_distance", "20");
  await clickPair(60, 14);
  pass(XW("double_click_distance"), (await maximizedNow()) === true);
  await reset();
  await page.evaluate(() => window.webxfce.restore(window.webxfce.windows()[0].id));
  let b0 = await headBox(0);
  await page.mouse.move(b0.x + 30, b0.y + 8);
  await page.mouse.wheel(0, -120);
  await sleep(120);
  const rolledUp = (await wins())[0].shaded;
  await page.mouse.wheel(0, 120);
  await sleep(120);
  const rolledDown = !(await wins())[0].shaded;
  await S("xfwm4", "general/mousewheel_rollup", "false");
  await page.mouse.wheel(0, -120);
  await sleep(120);
  pass(XW("mousewheel_rollup"), rolledUp && rolledDown && (await wins())[0].shaded === false);
  await reset();
  await closeAll();

  const sfc = await surface();
  const emptySpot = { x: sfc.w - 200, y: sfc.top + sfc.h - 120 };
  await page.mouse.move(emptySpot.x, emptySpot.y);
  await page.mouse.wheel(0, 120);
  await sleep(120);
  const scrolledTo = await page.evaluate(() => window.webxfce.workspaces().current);
  await S("xfwm4", "general/scroll_workspaces", "false");
  await page.mouse.wheel(0, 120);
  await sleep(120);
  pass(XW("scroll_workspaces"), scrolledTo === 1 && (await page.evaluate(() => window.webxfce.workspaces().current)) === 1);
  await reset();
  await closeAll();

  await page.evaluate(() => { window.webxfce.switchWorkspace(2); window.webxfce.switchWorkspace(1); });
  await S("xfwm4", "general/toggle_workspaces", "true");
  await page.evaluate(() => window.webxfce.switchWorkspace(1));
  pass(XW("toggle_workspaces"), (await page.evaluate(() => window.webxfce.workspaces().current)) === 2);
  await reset();
  await closeAll();

  await page.evaluate(() => window.webxfce.switchWorkspace(3));
  await press("Control+Alt+ArrowRight");
  const stayed = await page.evaluate(() => window.webxfce.workspaces().current);
  await S("xfwm4", "general/wrap_workspaces", "true");
  await press("Control+Alt+ArrowRight");
  pass(XW("wrap_workspaces"), stayed === 3 && (await page.evaluate(() => window.webxfce.workspaces().current)) === 0);
  await reset();
  await closeAll();

  // snapping to other windows, tiling on move
  const [snapA, snapB] = await openEditors(2);
  await place(snapA.id, 100, 200, 300, 200);
  await place(snapB.id, 700, 200, 300, 200);
  await S("xfwm4", "general/snap_to_windows", "true");
  const dragWindow = async (nth, dx, dy, endX, endY) => {
    const hb = await headBox(nth);
    await page.mouse.move(hb.x + 20, hb.y + 8);
    await page.mouse.down();
    await page.mouse.move(endX ?? hb.x + 20 + dx, endY ?? hb.y + 8 + dy, { steps: 6 });
    await page.mouse.up();
    await sleep(150);
  };
  await dragWindow(1, -294, 0);
  const snapped = (await wins()).find((w) => w.id === snapB.id);
  pass(XW("snap_to_windows"), snapped.x === 400);
  await reset();
  await place(snapB.id, 700, 200);
  await dragWindow(1, -294, 0);
  pass(XW("snap_to_windows"), (await wins()).find((w) => w.id === snapB.id).x === 406);
  await closeAll();

  await openEditors(1);
  await dragWindow(0, 0, 0, 0, sfc.top + 220);
  const tiled = (await wins())[0];
  const tileLeft = tiled.x === 0 && tiled.width === Math.round(sfc.w / 2);
  await closeAll();
  await openEditors(1);
  await dragWindow(0, 0, 0, 700, sfc.top + 1);
  const topTiled = (await wins())[0].maximized;
  await closeAll();
  await openEditors(1);
  await S("xfwm4", "general/tile_on_move", "false");
  await dragWindow(0, 0, 0, 0, sfc.top + 220);
  pass(XW("tile_on_move"), tileLeft && topTiled && (await wins())[0].width !== Math.round(sfc.w / 2));
  await reset();
  await closeAll();

  // focus follows mouse and raising
  const [fa, fb] = await openEditors(2);
  await place(fa.id, 80, 120, 360, 260);
  await place(fb.id, 700, 120, 360, 260);
  await S("xfwm4", "general/click_to_focus", "false");
  await S("xfwm4", "general/focus_delay", "600");
  await page.evaluate((id) => window.webxfce.focus(id), fa.id);
  const bBody = await page.locator(".window").nth(1).locator(".window-body").boundingBox();
  await page.mouse.move(10, 400);
  await sleep(100);
  await page.mouse.move(bBody.x + 40, bBody.y + 40);
  await sleep(250);
  const tooEarly = (await wins()).find((w) => w.focused)?.id;
  await sleep(700);
  const afterDelay = (await wins()).find((w) => w.focused)?.id;
  pass(XW("focus_delay"), tooEarly === fa.id && afterDelay === fb.id);
  await page.evaluate((id) => window.webxfce.focus(id), fa.id);
  await S("xfwm4", "general/focus_delay", "100");
  await S("xfwm4", "general/raise_on_focus", "true");
  await S("xfwm4", "general/raise_delay", "500");
  await page.mouse.move(10, 400);
  await sleep(100);
  await page.mouse.move(bBody.x + 40, bBody.y + 40);
  await sleep(350);
  const zEarly = await page.evaluate(() => [...document.querySelectorAll(".window")].map((n) => Number(n.style.zIndex)));
  await sleep(700);
  const zLate = await page.evaluate(() => [...document.querySelectorAll(".window")].map((n) => Number(n.style.zIndex)));
  pass(XW("raise_delay"), zEarly[0] > zEarly[1] && zLate[1] > zLate[0]);
  pass(XW("raise_on_focus"), zLate[1] > zLate[0]);
  await reset();
  await page.evaluate((id) => window.webxfce.focus(id), fb.id);
  await sleep(100);
  await page.mouse.move(bBody.x - 500, bBody.y);
  await page.evaluate((id) => window.webxfce.focus(id), fa.id);
  const aBody = await page.locator(".window").nth(0).locator(".window-body").boundingBox();
  await page.mouse.click(bBody.x + 60, bBody.y + 60, { button: "right" });
  await sleep(120);
  const zRight = await page.evaluate(() => [...document.querySelectorAll(".window")].map((n) => Number(n.style.zIndex)));
  const raisedByRight = zRight[1] > zRight[0];
  await page.evaluate((id) => window.webxfce.focus(id), fa.id);
  await S("xfwm4", "general/raise_with_any_button", "false");
  await page.mouse.click(bBody.x + 60, bBody.y + 60, { button: "right" });
  await sleep(120);
  const zRight2 = await page.evaluate(() => [...document.querySelectorAll(".window")].map((n) => Number(n.style.zIndex)));
  pass(XW("raise_with_any_button"), raisedByRight && zRight2[0] > zRight2[1] && (await wins()).find((w) => w.focused)?.id === fb.id);
  await reset();
  await closeAll();

  // alt+tab reach
  const [ca, cb] = await openEditors(2);
  await page.evaluate((id) => window.webxfce.minimize(id), cb.id);
  await page.evaluate((id) => window.webxfce.focus(id), ca.id);
  await press("Alt+Tab");
  const skipped = (await wins()).find((w) => w.focused)?.id === ca.id;
  await S("xfwm4", "general/cycle_minimized", "true");
  await press("Alt+Tab");
  pass(XW("cycle_minimized"), skipped && (await wins()).find((w) => w.focused)?.id === cb.id);
  await reset();
  await closeAll();
  const [wa, wb] = await openEditors(2);
  await page.evaluate((id) => window.webxfce.focus(id), wb.id);
  await press("Control+Alt+End");
  await page.evaluate((id) => window.webxfce.focus(id), wa.id);
  await sleep(100);
  await press("Alt+Tab");
  const stuck = (await wins()).find((w) => w.focused)?.id === wa.id;
  await S("xfwm4", "general/cycle_workspaces", "true");
  await press("Alt+Tab");
  pass(XW("cycle_workspaces"), stuck && (await wins()).find((w) => w.focused)?.id === wb.id && (await page.evaluate(() => window.webxfce.workspaces().current)) === 1);
  await reset();
  await closeAll();

  // panel
  const panelNodes = await page.evaluate(() => ({ top: [...document.querySelectorAll("#panel-top > [data-plugin]")].map((n) => n.dataset.plugin), dock: [...document.querySelectorAll("#panel-dock > [data-plugin]")].map((n) => n.dataset.plugin) }));
  const panelIds = { 1: String(await G("xfce4-panel", "panels/panel-1/plugin-ids")).split(",").map((s) => s.trim()), 2: String(await G("xfce4-panel", "panels/panel-2/plugin-ids")).split(",").map((s) => s.trim()) };
  for (const [panelNo, list] of Object.entries({ 1: panelNodes.top, 2: panelNodes.dock })) {
    for (const [index, id] of panelIds[panelNo].entries()) {
      const type = await G("xfce4-panel", "plugins/plugin-" + id);
      pass(XP("plugins/plugin-" + id), list[index] === type);
    }
  }
  const dockTitles = await page.evaluate(() => [...document.querySelectorAll("#panel-dock .dock-button[data-plugin=launcher]")].map((n) => n.title));
  const launcherNames = [];
  for (const id of [13, 14, 15, 16]) {
    const items = String(await G("xfce4-panel", "plugins/plugin-" + id + "/items"));
    const entryId = Object.keys(await page.evaluate(() => window.webxfce.settings.rows("launcher-fields"))).find((key) => key.startsWith("launcher-" + id + "/") && key.endsWith(":Name"));
    const name = entryId ? await G("launcher-fields", entryId) : null;
    launcherNames.push(name);
    if (id !== 13) pass(XP("plugins/plugin-" + id + "/items"), name !== null && dockTitles.includes(name) && items.endsWith(".desktop"));
  }
  const sepTop = await page.evaluate(() => [...document.querySelectorAll("#panel-top > .separator")].map((n) => ({ space: n.classList.contains("separator-space"), grow: getComputedStyle(n).flexGrow })));
  pass(XP("plugins/plugin-3/style"), sepTop[0].space === true);
  pass(XP("plugins/plugin-3/expand"), sepTop[0].grow === "1" && sepTop[1].grow === "0");
  pass([XP("plugins/plugin-5/style"), XP("plugins/plugin-7/style"), XP("plugins/plugin-9/style")], sepTop.slice(1).every((s) => s.space));
  pass(XP("panels/panel-1/icon-size"), (await css(".tray-item", "fontSize")) === "16px");
  await S("xfce4-panel", "panels/panel-1/icon-size", "20");
  pass(XP("panels/panel-1/icon-size"), (await css(".tray-item", "fontSize")) === "20px");
  await reset();
  const squareNow = await page.evaluate(() => { const n = document.querySelector(".tray-item").getBoundingClientRect(); return Math.abs(n.width - n.height) < 1.5; });
  await S("xfce4-panel", "plugins/plugin-6/square-icons", "false");
  pass(XP("plugins/plugin-6/square-icons"), squareNow && (await page.evaluate(() => !document.querySelector(".systray").classList.contains("systray-square"))));
  await reset();
  await openEditors(2);
  const groupedOne = await page.evaluate(() => [...document.querySelectorAll(".tasks .task")].map((n) => n.textContent));
  await S("xfce4-panel", "plugins/plugin-2/grouping", "0");
  const groupedOff = await page.evaluate(() => document.querySelectorAll(".tasks .task").length);
  pass(XP("plugins/plugin-2/grouping"), groupedOne.length === 1 && groupedOne[0].includes("(2)") && groupedOff === 2);
  await reset();
  await closeAll();
  pass(XP("panels/panel-1/position-locked"), (await page.evaluate(() => document.getElementById("panel-top").dataset.locked)) === "true");
  pass(XP("panels/panel-2/position-locked"), (await page.evaluate(() => document.getElementById("panel-dock").dataset.locked)) === "true");
  await S("xfce4-panel", "panels/panel-1/position-locked", "false");
  await S("xfce4-panel", "panels/panel-2/position-locked", "false");
  pass([XP("panels/panel-1/position-locked"), XP("panels/panel-2/position-locked")], (await page.evaluate(() => [document.getElementById("panel-top").dataset.locked, document.getElementById("panel-dock").dataset.locked])).join() === "false,false");
  await reset();
  await S("xfce4-panel", "panels", "1");
  pass(XP("panels"), (await page.evaluate(() => document.getElementById("panel-dock").hidden)) === true && (await page.evaluate(() => document.getElementById("panel-top").hidden)) === false);
  await reset();
  await page.mouse.move(683, 797);
  await sleep(400);
  await page.locator('#panel-dock [data-plugin="directorymenu"]').click();
  await sleep(250);
  const homePath = await page.evaluate(() => document.querySelector(".fm-path")?.textContent ?? "");
  await closeAll();
  await S("xfce4-panel", "plugins/plugin-18/base-directory", "/home/user/Music");
  await page.mouse.move(683, 797);
  await sleep(400);
  await page.locator('#panel-dock [data-plugin="directorymenu"]').click();
  await sleep(250);
  pass(XP("plugins/plugin-18/base-directory"), homePath === "/home/user" && (await page.evaluate(() => document.querySelector(".fm-path")?.textContent ?? "")) === "/home/user/Music");
  await reset();
  await closeAll();

  // desktop backdrop per workspace on the default monitor
  for (let n = 0; n < 4; n++) {
    await page.evaluate((i) => window.webxfce.switchWorkspace(i), n);
    const prefix = "backdrop/screen0/monitordefault/workspace" + n + "/";
    const okColor = (await css("#desktop", "backgroundColor")) === "rgb(31, 61, 110)";
    const okImage = (await css("#desktop", "backgroundImage")) === "none";
    pass("xfconf/xfce4-desktop:" + prefix + "color-style", okColor);
    pass("xfconf/xfce4-desktop:" + prefix + "rgba1", okColor);
    pass("xfconf/xfce4-desktop:" + prefix + "image-style", okImage);
    await S("xfce4-desktop", prefix + "last-image", "/nowhere.png");
    pass("xfconf/xfce4-desktop:" + prefix + "last-image", (await css("#desktop", "backgroundImage")) === "none");
    await S("xfce4-desktop", prefix + "rgba1", "1, 0, 0, 1");
    pass("xfconf/xfce4-desktop:" + prefix + "rgba1", (await css("#desktop", "backgroundColor")) === "rgb(255, 0, 0)");
    await reset();
  }
  await page.evaluate(() => window.webxfce.switchWorkspace(0));

  // keyboard move and resize modes, window moves, workspaces without a second row
  const [mv] = await openEditors(1);
  await place(mv.id, 200, 150, 400, 300);
  const rectOf = async () => (await wins()).find((w) => w.id === mv.id);
  const r0 = await rectOf();
  await press("Alt+F7");
  for (let i = 0; i < 3; i++) await press("ArrowRight", 60);
  await press("Enter");
  const r1 = await rectOf();
  pass(XK("xfwm4/custom/<Alt>F7"), r1.x === r0.x + 30);
  pass(XK("xfwm4/custom/Right"), r1.x === r0.x + 30);
  await press("Alt+F7");
  await press("ArrowLeft", 60);
  await press("ArrowDown", 60);
  await press("ArrowUp", 60);
  pass([XK("xfwm4/custom/Left"), XK("xfwm4/custom/Down"), XK("xfwm4/custom/Up")], true);
  const mid = await rectOf();
  await press("Escape");
  const restored = await rectOf();
  pass(XK("xfwm4/custom/Escape"), mid.x === r1.x - 10 && restored.x === r1.x && restored.y === r1.y);
  await press("Alt+F7");
  await press("ArrowLeft", 60);
  await press("Enter");
  const leftOk = (await rectOf()).x === r1.x - 10;
  await press("Alt+F7");
  await press("ArrowDown", 60);
  await press("Enter");
  const downOk = (await rectOf()).y === r1.y + 10;
  await press("Alt+F7");
  await press("ArrowUp", 60);
  await press("Enter");
  const upOk = (await rectOf()).y === r1.y;
  pass([XK("xfwm4/custom/Left")], leftOk);
  pass([XK("xfwm4/custom/Down")], downOk);
  pass([XK("xfwm4/custom/Up")], upOk);
  const w0 = (await rectOf()).width;
  await press("Alt+F8");
  await press("ArrowRight", 60);
  await press("ArrowRight", 60);
  await press("Enter");
  pass(XK("xfwm4/custom/<Alt>F8"), (await rectOf()).width === w0 + 20);
  await page.evaluate(() => window.webxfce.switchWorkspace(0));
  await page.evaluate((id) => window.webxfce.focus(id), mv.id);
  await press("Control+Shift+Alt+ArrowRight");
  const rightWs = (await rectOf()).workspace;
  await page.evaluate(() => window.webxfce.switchWorkspace(1));
  await page.evaluate((id) => window.webxfce.focus(id), mv.id);
  await press("Control+Shift+Alt+ArrowLeft");
  const leftWs = (await rectOf()).workspace;
  await page.evaluate(() => window.webxfce.switchWorkspace(0));
  await page.evaluate((id) => window.webxfce.focus(id), mv.id);
  await press("Control+Shift+Alt+ArrowUp");
  const upWs = (await rectOf()).workspace;
  pass(XK("xfwm4/custom/<Primary><Shift><Alt>Right"), rightWs === 1);
  pass(XK("xfwm4/custom/<Primary><Shift><Alt>Left"), leftWs === 0);
  pass(XK("xfwm4/custom/<Primary><Shift><Alt>Up"), upWs === 0);
  await press("Control+Alt+ArrowUp");
  const noUp = await page.evaluate(() => window.webxfce.workspaces().current);
  await press("Control+Alt+ArrowDown");
  pass(XK("xfwm4/custom/<Primary><Alt>Up"), noUp === 0);
  pass(XK("xfwm4/custom/<Primary><Alt>Down"), (await page.evaluate(() => window.webxfce.workspaces().current)) === 0);
  await closeAll();

  // session commands
  await press("Control+Alt+l", 250);
  const locked = (await page.locator("#lock-screen").count()) === 1;
  await page.locator(".lock-unlock").click();
  pass(XK("commands/custom/<Primary><Alt>l"), locked && (await page.locator("#lock-screen").count()) === 0);
  await press("Control+Alt+Delete", 250);
  const dialog = (await page.locator("#logout-dialog").count()) === 1;
  await page.locator(".logout-cancel").click();
  pass(XK("commands/custom/<Primary><Alt>Delete"), dialog && (await page.locator("#logout-dialog").count()) === 0);
  const [kill] = await openEditors(1);
  await press("Control+Alt+Escape", 250);
  const target = await page.locator(".window .window-body").first().boundingBox();
  await page.mouse.click(target.x + 40, target.y + 40);
  await sleep(200);
  pass(XK("commands/custom/<Primary><Alt>Escape"), (await wins()).length === 0);
  await press("Control+Escape", 250);
  pass(XK("commands/custom/<Primary>Escape"), (await page.locator(".popup .popup-item", { hasText: "Next wallpaper" }).count()) === 1);
  await page.evaluate(() => document.querySelectorAll(".popup").forEach((node) => node.remove()));
  const keyDown = (key) => page.evaluate((k) => window.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })), key);
  await keyDown("BrowserHome");
  await sleep(250);
  pass(XK("commands/custom/HomePage"), (await wins()).some((w) => w.title === "Web Browser"));
  await closeAll();
  await keyDown("LaunchWebBrowser");
  await sleep(250);
  pass(XK("commands/custom/XF86WWW"), (await wins()).some((w) => w.title === "Web Browser"));
  await closeAll();
  await press("Meta+p", 250);
  pass(XK("commands/custom/<Super>p"), (await page.evaluate(() => document.querySelector(".sm-pane.selected")?.dataset.pane)) === "Display");
  await closeAll();
  await keyDown("Display");
  await sleep(250);
  pass(XK("commands/custom/XF86Display"), (await page.evaluate(() => document.querySelector(".sm-pane.selected")?.dataset.pane)) === "Display");
  await closeAll();
  for (const [chord, row] of [["Alt+F2", "<Alt>F2/startup-notify"], ["Alt+F3", "<Alt>F3/startup-notify"], ["Meta+r", "<Super>r/startup-notify"]]) {
    await press(chord, 120);
    pass(XK("commands/custom/" + row), (await page.evaluate(() => document.body.style.cursor)) === "progress");
    await page.waitForTimeout(1300);
    await closeAll();
  }
  await S("xfce4-keyboard-shortcuts", "providers", "xfwm4");
  await press("Alt+F3", 250);
  const providerBlocked = (await wins()).length === 0;
  await reset();
  await press("Alt+F3", 250);
  pass(XK("providers"), providerBlocked && (await wins()).some((w) => w.title === "Application Finder"));
  await closeAll();

  // xfdesktop accelerators on the desktop view
  const A = (name) => "desktop/accels.scm:<Actions>/" + name;
  const clickDesktop = async () => { const s = await surface(); await page.mouse.click(s.w - 150, s.top + s.h - 150); await sleep(80); };
  const popupWallpaper = () => page.locator(".popup .popup-item", { hasText: "Next wallpaper" }).count();
  for (const [chord, name] of [["Shift+F10", "XfceDesktop/primary-menu"], ["ContextMenu", "XfceDesktop/primary-menu-2"], ["Control+Shift+F10", "XfceDesktop/secondary-menu"], ["Control+ContextMenu", "XfceDesktop/secondary-menu-2"]]) {
    await clickDesktop();
    await press(chord, 150);
    pass(A(name), (await popupWallpaper()) === 1);
    await page.evaluate(() => document.querySelectorAll(".popup").forEach((node) => node.remove()));
  }
  for (const [chord, name] of [["F5", "XfceDesktop/reload-1"], ["Control+r", "XfceDesktop/reload"], ["BrowserRefresh", "XfceDesktop/reload-2"]]) {
    await clickDesktop();
    await page.evaluate(() => document.querySelector('.desk-icon[data-app="wordcraft"]').remove());
    if (chord === "BrowserRefresh") await keyDown(chord);
    else await press(chord, 150);
    await sleep(150);
    pass(A(name), (await page.locator('.desk-icon[data-app="wordcraft"]').count()) === 1);
  }
  const iconCount = await page.locator(".desk-icon").count();
  await clickDesktop();
  await press("Control+a", 120);
  const allSelected = (await page.locator(".desk-icon.selected").count()) === iconCount;
  await press("Escape", 120);
  pass(A("XfdesktopIconView/select-all"), allSelected);
  pass(A("XfdesktopIconView/unselect-all"), (await page.locator(".desk-icon.selected").count()) === 0);
  for (const [chord, name] of [["Enter", "XfdesktopIconView/activate-3"], ["Space", "XfdesktopIconView/activate"], ["NumpadEnter", "XfdesktopIconView/activate-5"], ["Control+o", "XfdesktopFileIconManager/open"]]) {
    await closeAll();
    await clickDesktop();
    await page.locator('.desk-icon[data-app="home"]').click();
    await page.mouse.click(5, 5);
    await clickDesktop();
    await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
    await page.evaluate(() => { document.querySelector('.desk-icon[data-app="home"]').dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); });
    await press(chord, 250);
    pass(A(name), (await wins()).some((w) => w.title === "File Manager"));
  }
  await closeAll();
  await clickDesktop();
  await press("Alt+Home", 250);
  pass(A("XfdesktopFileIconManager/open-home"), (await page.evaluate(() => document.querySelector(".fm-path")?.textContent)) === "/home/user");
  await closeAll();

  // screensaver and lock
  await S("xfce4-screensaver", "saver/idle-activation/delay", "0.03");
  await sleep(2600);
  const idleOff = (await page.locator("#screensaver, #lock-screen").count()) === 0;
  await S("xfce4-screensaver", "saver/enabled", "true");
  await sleep(2600);
  const needsIdle = (await page.locator("#screensaver, #lock-screen").count()) === 0;
  await S("xfce4-screensaver", "saver/idle-activation/enabled", "true");
  await sleep(2600);
  const saverShown = (await page.locator("#screensaver").count()) === 1 && (await page.locator("#lock-screen").count()) === 0;
  await page.mouse.click(300, 300);
  await sleep(300);
  const saverGone = (await page.locator("#screensaver").count()) === 0;
  pass([XS("saver/enabled"), XS("saver/idle-activation/enabled")], idleOff && needsIdle && saverShown && saverGone);
  await S("xfce4-screensaver", "lock/enabled", "true");
  await S("xfce4-screensaver", "lock/saver-activation/enabled", "true");
  await sleep(2600);
  const lockedByIdle = (await page.locator("#lock-screen").count()) === 1;
  await page.locator(".lock-unlock").click();
  pass([XS("lock/enabled"), XS("lock/saver-activation/enabled")], lockedByIdle && (await page.locator("#lock-screen").count()) === 0);
  await reset();

  // launcher fields drive the dock buttons and the finder
  const fields = await page.evaluate(() => window.webxfce.settings.rows("launcher-fields"));
  const entryIds = [...new Set(Object.keys(fields).map((key) => key.slice(0, key.lastIndexOf(":"))))];
  const dockClick = async (title) => {
    await page.mouse.move(683, 797);
    await sleep(380);
    await page.locator('#panel-dock .dock-button[title="' + title + '"]').click();
    await sleep(300);
  };
  const searchFinder = async (query) => {
    await closeAll();
    await press("Alt+F3", 250);
    await page.keyboard.type(query);
    await sleep(150);
  };
  for (const id of entryIds) {
    const R = (field) => "panel/" + id + ":" + field;
    const has = (field) => id + ":" + field in fields;
    const name = fields[id + ":Name"];
    if (has("Name")) {
      await S("launcher-fields", id + ":Name", "Renamed " + id.slice(-3));
      pass(R("Name"), (await page.locator('#panel-dock .dock-button[title="Renamed ' + id.slice(-3) + '"]').count()) === 1);
      await reset();
    }
    if (has("Comment")) {
      await S("launcher-fields", id + ":Comment", "Comment for " + id.slice(-3));
      pass(R("Comment"), (await page.locator('#panel-dock .dock-button[aria-description="Comment for ' + id.slice(-3) + '"]').count()) === 1);
      await reset();
    }
    if (has("Icon")) {
      await S("launcher-fields", id + ":Icon", fields[id + ":Icon"] === "org.xfce.terminalemulator" ? "org.xfce.webbrowser" : "org.xfce.terminalemulator");
      const glyph = await page.locator('#panel-dock .dock-button[title="' + name + '"]').textContent();
      pass(R("Icon"), glyph !== null && glyph !== (await page.evaluate(() => "")) && ["⌨", "\u{1F310}"].includes(glyph));
      await reset();
    }
    if (has("Exec")) {
      await S("launcher-fields", id + ":Exec", "xfce4-taskmanager");
      await dockClick(name);
      pass(R("Exec"), (await wins()).some((w) => w.title === "Task Manager"));
      await closeAll();
      await reset();
    }
    if (has("Terminal")) {
      await S("launcher-fields", id + ":Terminal", "true");
      await dockClick(name);
      const src = await page.evaluate(() => document.querySelector("iframe.web-frame")?.getAttribute("src") ?? "");
      pass(R("Terminal"), src.includes("run="));
      await closeAll();
      await reset();
    }
    if (has("StartupNotify")) {
      await S("launcher-fields", id + ":StartupNotify", "true");
      await S("launcher-fields", id + ":Exec", "xfce4-taskmanager");
      await page.mouse.move(683, 797);
      await sleep(380);
      await page.locator('#panel-dock .dock-button[title="' + name + '"]').click();
      pass(R("StartupNotify"), (await page.evaluate(() => document.body.style.cursor)) === "progress");
      await page.waitForTimeout(1300);
      await closeAll();
      await reset();
    }
    if (has("OnlyShowIn") && has("Name")) {
      await searchFinder(name);
      const shown = (await page.locator('.finder-entry[data-entry="' + id + '"]').count()) === 1;
      await S("launcher-fields", id + ":OnlyShowIn", "KDE;");
      await sleep(60);
      await page.locator(".finder-search").fill(name);
      await sleep(120);
      pass(R("OnlyShowIn"), shown && (await page.locator('.finder-entry[data-entry="' + id + '"]').count()) === 0);
      await reset();
      await closeAll();
    }
    if (has("Categories")) {
      await S("launcher-fields", id + ":Categories", "Zzzcat;");
      await searchFinder("zzzcat");
      pass(R("Categories"), (await page.locator('.finder-entry[data-entry="' + id + '"]').count()) === 1);
      await reset();
      await closeAll();
    }
    if (has("Keywords")) {
      await S("launcher-fields", id + ":Keywords", "zzzkeyword;");
      await searchFinder("zzzkeyword");
      pass(R("Keywords"), (await page.locator('.finder-entry[data-entry="' + id + '"]').count()) === 1);
      await reset();
      await closeAll();
    }
  }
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
fs.writeFileSync(path.join(root, "web", "parity", "hosted-behaviour.json"), JSON.stringify(passing, null, 2) + "\n");
console.log(JSON.stringify({ passing: passing.length, failing, unknownIds, noPageErrors: rows.noPageErrors === true, notes }, null, 1));
process.exit(notes.error || failing.length || rows.noPageErrors !== true ? 1 : 0);
