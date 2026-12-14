import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const base = process.env.BASE_URL ?? "https://anentrypoint.github.io/web-xfce/";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const inventory = JSON.parse(fs.readFileSync(path.join(root, "docs", "parity-inventory.json"), "utf8")).rows;
const known = new Set(inventory.map((row) => row.id));
const idEnding = (suffix) => { const hits = inventory.filter((row) => row.id.endsWith(suffix)); if (hits.length !== 1) throw new Error("row lookup " + suffix + " found " + hits.length); return hits[0].id; };
const rows = {};
const notes = {};
const pass = (ids, ok) => { for (const id of [].concat(ids)) rows[id] = (rows[id] === undefined ? true : rows[id]) && ok === true; if (ok !== true) notes[[].concat(ids).join(",")] = "failed"; };
let browser;
let page;
const XW = (key) => idEnding("xfwm4:general/" + key);
const S = (channel, key, value) => page.evaluate(([c, k, v]) => window.webxfce.settings.set(c, k, v), [channel, key, String(value)]);
const wm = (key, value) => S("xfwm4", "general/" + key, value);
const wins = () => page.evaluate(() => window.webxfce.windows());
const closeAll = async () => { await page.evaluate(() => { window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)); document.querySelectorAll(".popup,#tabwin").forEach((node) => node.remove()); }); await sleep(100); };
const reset = async () => { await closeAll(); await page.evaluate(() => { window.webxfce.settings.reset(); window.webxfce.switchWorkspace(0); }); await sleep(100); };
const headCenter = async (id) => { const box = await page.evaluate((i) => window.webxfce.box(i), id); return { x: box.x + box.width / 2, y: box.y + 10 }; };
const group = async (name, fn) => { try { await fn(); } catch (error) { notes[name] = String(error.message ?? error).slice(0, 200); } finally { await reset(); } };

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

  await group("snap_resist", async () => {
    await wm("snap_to_border", "true");
    await wm("snap_width", "10");
    const results = [];
    for (const resist of ["true", "false"]) {
      await closeAll();
      await wm("snap_resist", resist);
      await page.evaluate(() => window.webxfce.launch("editor"));
      await sleep(200);
      const win = (await wins())[0];
      await page.evaluate(([id]) => window.webxfce.move(id, 200, 200), [win.id]);
      const start = await headCenter(win.id);
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x - 200 + 6 - 100, start.y, { steps: 2 });
      await page.mouse.move(start.x - 200 + 6, start.y, { steps: 2 });
      await sleep(120);
      results.push((await wins())[0].x);
      await page.mouse.up();
    }
    pass(XW("snap_resist"), results[0] === 0 && results[1] !== 0);
  });

  await group("vblank_mode", async () => {
    const outcome = {};
    for (const mode of ["off", "auto"]) {
      await closeAll();
      await wm("vblank_mode", mode);
      await page.evaluate(() => window.webxfce.launch("editor"));
      await sleep(200);
      const win = (await wins())[0];
      const start = await headCenter(win.id);
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      outcome[mode] = await page.evaluate(([id, x]) => {
        const head = document.querySelector(".window.active .window-head") ?? document.querySelector(".window-head");
        const before = window.webxfce.windows().find((w) => w.id === id).x;
        head.dispatchEvent(new PointerEvent("pointermove", { clientX: x + 90, clientY: 40, bubbles: true }));
        return window.webxfce.windows().find((w) => w.id === id).x - before;
      }, [win.id, start.x]);
      await page.mouse.up();
    }
    pass(XW("vblank_mode"), outcome.off !== 0 && outcome.auto === 0);
  });

  await group("placement_ratio", async () => {
    const xs = {};
    await wm("placement_mode", "mouse");
    for (const ratio of ["20", "50"]) {
      await closeAll();
      await wm("placement_ratio", ratio);
      await page.evaluate(() => window.webxfce.launch("filemanager"));
      await sleep(200);
      const win = (await wins())[0];
      xs[ratio] = { x: win.x, centered: Math.round((1366 - win.width) / 2) };
    }
    pass(XW("placement_ratio"), xs["20"].x === xs["20"].centered && xs["50"].x === 40);
  });

  await group("wrap_layout", async () => {
    const end = [];
    await wm("workspace_rows", "2");
    await wm("wrap_workspaces", "false");
    for (const value of ["true", "false"]) {
      await wm("wrap_layout", value);
      await page.evaluate(() => window.webxfce.switchWorkspace(0));
      await page.keyboard.press("Control+Alt+ArrowUp");
      await sleep(100);
      const vertical = (await page.evaluate(() => window.webxfce.workspaces())).current;
      await page.evaluate(() => window.webxfce.switchWorkspace(1));
      await page.keyboard.press("Control+Alt+ArrowRight");
      await sleep(100);
      end.push([vertical, (await page.evaluate(() => window.webxfce.workspaces())).current]);
    }
    notes.wrapLayoutDiag = end;
    pass(XW("wrap_layout"), end[0][0] === 2 && end[0][1] === 2 && end[1][0] === 0 && end[1][1] === 1);
  });

  await group("wrap_windows", async () => {
    const out = {};
    const attempt = async (windows, resistance, moves) => {
      await closeAll();
      await page.evaluate(() => window.webxfce.switchWorkspace(0));
      await wm("wrap_windows", windows);
      await wm("wrap_resistance", resistance);
      await page.evaluate(() => window.webxfce.launch("editor"));
      await sleep(200);
      const win = (await wins())[0];
      const start = await headCenter(win.id);
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(1365, start.y, { steps: 3 });
      for (let i = 0; i < moves; i++) await page.mouse.move(i % 2 ? 1365 : 1364, start.y);
      await page.mouse.up();
      return (await page.evaluate(() => window.webxfce.workspaces())).current;
    };
    out.on = await attempt("true", "10", 14);
    out.off = await attempt("false", "10", 14);
    out.resisted = await attempt("true", "60", 14);
    out.pushed = await attempt("true", "60", 70);
    notes.wrapDiag = out;
    pass([XW("wrap_windows"), XW("wrap_resistance")], out.on === 1 && out.off === 0 && out.resisted === 0 && out.pushed === 1);
  });

  await group("cycle_hidden", async () => {
    const active = [];
    for (const value of ["true", "false"]) {
      await closeAll();
      await wm("cycle_hidden", value);
      await page.evaluate(() => { window.webxfce.launch("editor"); window.webxfce.launch("filemanager"); });
      await sleep(250);
      await page.evaluate(() => window.webxfce.showDesktop());
      await sleep(100);
      await page.keyboard.down("Alt");
      await page.keyboard.press("Tab");
      await page.keyboard.up("Alt");
      await sleep(150);
      active.push((await wins()).filter((w) => w.focused && !w.minimized).length);
    }
    pass(XW("cycle_hidden"), active[0] === 1 && active[1] === 0);
  });

  await group("cycle_minimum", async () => {
    const landed = [];
    for (const value of ["true", "false"]) {
      await closeAll();
      await wm("cycle_minimum", value);
      await page.evaluate(() => { window.webxfce.launch("editor"); window.webxfce.launch("taskmanager"); window.webxfce.launch("filemanager"); });
      await sleep(300);
      const list = await wins();
      const middle = list.find((w) => w.title === "Task Manager");
      await page.evaluate((id) => window.webxfce.shade(id), middle.id);
      await page.keyboard.down("Alt");
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.up("Alt");
      await sleep(150);
      landed.push((await wins()).find((w) => w.focused)?.title);
    }
    pass(XW("cycle_minimum"), landed[0] === "Task Manager" && landed[1] !== "Task Manager");
  });

  await group("horiz_scroll_opacity", async () => {
    const opacity = {};
    for (const value of ["true", "false"]) {
      await closeAll();
      await wm("horiz_scroll_opacity", value);
      await page.evaluate(() => window.webxfce.launch("editor"));
      await sleep(200);
      const win = (await wins())[0];
      const at = await headCenter(win.id);
      await page.mouse.move(at.x, at.y);
      await page.mouse.wheel(120, 0);
      await sleep(100);
      opacity[value] = await page.evaluate(() => document.querySelector(".window").style.opacity || "1");
    }
    pass(XW("horiz_scroll_opacity"), Number(opacity.true) < 1 && Number(opacity.false) === 1);
  });

  await group("unredirect_overlays", async () => {
    const flagged = {};
    for (const value of ["true", "false"]) {
      await closeAll();
      await wm("unredirect_overlays", value);
      await page.evaluate(() => window.webxfce.launch("editor"));
      await sleep(200);
      await page.evaluate(() => window.webxfce.fullscreen(window.webxfce.windows()[0].id));
      await sleep(100);
      flagged[value] = await page.evaluate(() => document.querySelector(".window").classList.contains("unredirected"));
    }
    pass(XW("unredirect_overlays"), flagged.true === true && flagged.false === false);
  });

  await group("zoom_pointer", async () => {
    const shown = {};
    await wm("use_compositing", "true");
    await wm("zoom_desktop", "true");
    for (const value of ["true", "false"]) {
      await wm("zoom_pointer", value);
      await page.evaluate(() => { document.documentElement.style.zoom = "1"; });
      await page.mouse.move(600, 400);
      await page.keyboard.down("Alt");
      for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -100);
      await page.keyboard.up("Alt");
      await sleep(100);
      shown[value] = await page.evaluate(() => !document.getElementById("zoom-pointer").hidden);
      await page.evaluate(() => { document.documentElement.style.zoom = "1"; });
    }
    pass(XW("zoom_pointer"), shown.true === true && shown.false === false);
  });

  await group("accels", async () => {
    const press = (init) => page.evaluate((i) => document.body.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...i })), init);
    await closeAll();
    await page.locator(".desk-icon").first().click();
    await press({ key: " ", code: "Space", location: 3 });
    await sleep(250);
    const activated2 = (await wins()).length === 1;
    await closeAll();
    await page.locator(".desk-icon").first().click();
    await press({ key: "Enter", code: "Enter" });
    await sleep(250);
    const activated4 = (await wins()).length === 1;
    await closeAll();
    await page.evaluate(() => window.webxfce.vfs.write("/home/user/Desktop/note.txt", "hello"));
    await sleep(300);
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => Boolean(window.webxfce));
    await sleep(500);
    await page.locator(".desk-file", { hasText: "note.txt" }).first().click();
    await press({ key: "Enter", code: "Enter", altKey: true });
    await sleep(200);
    const props = (await page.locator("#properties-dialog").count()) === 1;
    await page.evaluate(() => document.getElementById("properties-dialog")?.remove());
    await page.mouse.click(700, 500);
    const before = await page.locator(".desk-icon.selected").count();
    await press({ key: " ", code: "Space", location: 3, ctrlKey: true });
    const after = await page.locator(".desk-icon.selected").count();
    pass([idEnding("XfdesktopIconView/activate-2"), idEnding("XfdesktopIconView/activate-4"), idEnding("XfdesktopFileIconManager/properties-2")], activated2 && activated4 && props);
    pass(idEnding("XfdesktopIconView/toggle-cursor-2"), before !== after);
  });

  await group("commands", async () => {
    const readerBefore = await page.evaluate(() => window.webxfce.screenReader());
    await page.keyboard.press("Alt+Meta+s");
    await sleep(100);
    const on = await page.evaluate(() => window.webxfce.screenReader());
    await page.keyboard.press("Alt+Meta+s");
    await sleep(100);
    const off = await page.evaluate(() => window.webxfce.screenReader());
    pass(idEnding("commands/custom/<Alt><Super>s"), !readerBefore && on && !off);
    const mailBefore = await page.evaluate(() => window.webxfce.mailLaunches());
    await page.evaluate(() => window.addEventListener("click", (event) => { if (event.target?.dataset?.launched === "mail") event.preventDefault(); }, true));
    await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "LaunchMail", bubbles: true, cancelable: true })));
    await sleep(100);
    pass(idEnding("commands/custom/XF86Mail"), (await page.evaluate(() => window.webxfce.mailLaunches())) === mailBefore + 1);
  });

  await group("overrides", async () => {
    const fullscreenCount = () => page.evaluate(() => document.querySelectorAll(".window.fullscreen").length);
    await closeAll();
    await page.evaluate(() => window.webxfce.launch("editor"));
    await sleep(200);
    await page.keyboard.press("Alt+F5");
    await sleep(100);
    const withOverride = await fullscreenCount();
    await S("xfce4-keyboard-shortcuts", "xfwm4/custom/override", "false");
    await page.keyboard.press("Alt+F5");
    await sleep(100);
    const withoutOverride = await fullscreenCount();
    pass(idEnding("xfwm4/custom/override"), withOverride === 0 && withoutOverride === 1);
    await closeAll();
    const shotBefore = await page.evaluate(() => window.webxfce.windows().length);
    await page.keyboard.press("Control+Alt+b");
    await sleep(300);
    const noDefault = (await wins()).length === shotBefore;
    await S("xfce4-keyboard-shortcuts", "commands/custom/override", "false");
    await page.keyboard.press("Control+Alt+b");
    await sleep(300);
    pass(idEnding("commands/custom/override"), noDefault && (await wins()).some((w) => w.title === "Web Browser"));
  });

  await group("brightness", async () => {
    const filter = () => page.evaluate(() => document.getElementById("desktop").style.filter);
    const P = (key, value) => S("xfce4-power-manager", "xfce4-power-manager/" + key, value);
    await P("brightness-switch", "0");
    await page.evaluate(() => window.webxfce.brightness(50));
    const dimmed = await filter();
    await P("brightness-switch", "1");
    const refused = await page.evaluate(() => window.webxfce.brightness(30));
    const unchanged = await filter();
    pass(idEnding("xfce4-power-manager/brightness-switch"), dimmed === "brightness(0.5)" && refused === false && unchanged === dimmed);
    await P("brightness-switch", "0");
    await P("brightness-switch-restore-on-exit", "false");
    await page.evaluate(() => window.webxfce.brightness(60));
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => Boolean(window.webxfce));
    await sleep(300);
    const keptAfterReload = (await filter()) === "brightness(0.6)";
    await P("brightness-switch-restore-on-exit", "true");
    await page.evaluate(() => window.webxfce.runExec("xfce4-session-logout"));
    await sleep(200);
    await page.locator(".logout-confirm").click();
    await sleep(200);
    const restored = (await page.evaluate(() => window.webxfce.brightness())) === 100;
    pass(idEnding("brightness-switch-restore-on-exit"), keptAfterReload && restored);
  });

  await group("geometry", async () => {
    await page.setViewportSize({ width: 1366, height: 500 });
    await page.evaluate(() => window.dispatchEvent(new Event("resize")));
    await page.evaluate(() => window.webxfce.settings.set("xfce4-desktop", "desktop-icons/show-hidden-files", "false"));
    await sleep(400);
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => Boolean(window.webxfce));
    await sleep(500);
    const clipped = await page.evaluate(() => [...document.querySelectorAll(".desk-icon")].filter((icon) => icon.getBoundingClientRect().bottom > window.innerHeight).length);
    notes.geometryDiag = await page.evaluate(() => [...document.querySelectorAll(".desk-icon")].map((icon) => [icon.dataset.app, Math.round(icon.getBoundingClientRect().bottom)]).slice(0, 20));
    pass(idEnding("icons.screen0.yaml:monitor geometry"), clipped === 0);
    await page.setViewportSize({ width: 1366, height: 800 });
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => Boolean(window.webxfce));
  });

  await group("display", async () => {
    await page.evaluate(() => window.webxfce.launch("settings"));
    await sleep(300);
    await page.locator(".sm-pane", { hasText: "Display" }).click();
    const first = await page.locator(".sm-display-info").innerText();
    await closeAll();
    await S("displays", "ActiveProfile", "Docked");
    await page.evaluate(() => window.webxfce.launch("settings"));
    await sleep(300);
    await page.locator(".sm-pane", { hasText: "Display" }).click();
    const second = await page.locator(".sm-display-info").innerText();
    pass(idEnding("displays:ActiveProfile"), first.includes("Active profile: Default") && second.includes("Active profile: Docked"));
  });

  await group("migrations", async () => {
    await S("xfce4-panel", "configver", "1");
    await S("xfce4-desktop", "last-settings-migration-version", "0");
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => Boolean(window.webxfce));
    const ran = await page.evaluate(() => window.webxfce.migrations());
    const values = await page.evaluate(() => [window.webxfce.settings.get("xfce4-panel", "configver"), window.webxfce.settings.get("xfce4-desktop", "last-settings-migration-version")]);
    const panel = ran.find((m) => m.key === "configver");
    const desktop = ran.find((m) => m.key === "last-settings-migration-version");
    pass(idEnding("xfce4-panel:configver"), panel.from === 1 && panel.to === 2 && String(values[0]) === "2");
    pass(idEnding("last-settings-migration-version"), desktop.from === 0 && desktop.to === 1 && String(values[1]) === "1");
  });

  await group("panel_length", async () => {
    const dock = () => page.evaluate(() => { const node = document.getElementById("panel-dock"); return { width: node.getBoundingClientRect().width, adjust: node.dataset.lengthAdjust, length: node.dataset.length }; });
    const adjusted = await dock();
    await S("xfce4-panel", "panels/panel-2/length-adjust", "false");
    const fixedSmall = await dock();
    await S("xfce4-panel", "panels/panel-2/length", "50");
    const fixedHalf = await dock();
    pass(idEnding("panels/panel-2/length"), adjusted.adjust === "true" && adjusted.width > 48 && fixedSmall.width <= 60 && Math.abs(fixedHalf.width - 683) < 3);
  });

  await group("decoration_layout", async () => {
    const header = async () => page.evaluate(() => { const node = document.querySelector(".csd-header"); const names = (side) => [...side.querySelectorAll("button,span")].map((n) => n.className.replace(/.*csd-/, "")); const sides = node.querySelectorAll(".csd-side"); return { layout: node.dataset.layout, left: names(sides[0]), right: names(sides[1]) }; });
    await page.evaluate(() => window.webxfce.launch("settings"));
    await sleep(300);
    const owner = await header();
    await closeAll();
    await S("xsettings", "Gtk/DecorationLayout", "close:minimize");
    await page.evaluate(() => window.webxfce.launch("settings"));
    await sleep(300);
    const custom = await header();
    pass(idEnding("xsettings:Gtk/DecorationLayout"), owner.left.join() === "icon,menu" && owner.right.join() === "minimize,maximize,close" && custom.left.join() === "close" && custom.right.join() === "minimize");
  });

  await group("launcher_fields", async () => {
    await page.evaluate(() => window.webxfce.launch("appfinder"));
    await sleep(300);
    const entries = await page.evaluate(() => [...document.querySelectorAll(".finder-entry")].map((node) => ({ id: node.dataset.entry, version: node.dataset.version, source: node.dataset.source, mime: node.dataset.mime, ignore: node.dataset.appstreamIgnore })));
    const fields = inventory.filter((row) => row.id.startsWith("panel/") && /:(Version|X-AppStream-Ignore|X-XFCE-Source|X-XFCE-MimeType)$/.test(row.id));
    for (const row of fields) {
      const match = /^panel\/(.+):(.+)$/.exec(row.id);
      const entry = entries.find((candidate) => candidate.id === match[1]);
      const shown = { Version: entry?.version, "X-XFCE-Source": entry?.source, "X-XFCE-MimeType": entry?.mime, "X-AppStream-Ignore": entry?.ignore }[match[2]];
      const expected = match[2] === "X-AppStream-Ignore" ? String(row.value).toLowerCase() : row.value;
      pass(row.id, entry !== undefined && shown === expected);
    }
    await closeAll();
    const directory = await page.evaluate(() => window.webxfce.handlerFor("inode/directory"));
    const trash = await page.evaluate(() => window.webxfce.handlerFor("x-scheme-handler/trash"));
    const http = await page.evaluate(() => window.webxfce.handlerFor("x-scheme-handler/http"));
    notes.handlers = { directory, trash, http };
    await page.evaluate(() => window.webxfce.openUri("https://example.org/"));
    await sleep(300);
    const browserOpened = (await wins()).some((w) => w.title === "Web Browser");
    pass(fields.filter((row) => row.id.endsWith("X-XFCE-MimeType")).map((row) => row.id), Boolean(directory) && Boolean(http) && browserOpened);
  });

  const real = errors.filter((message) => !message.includes("localStorage"));
  pass("noPageErrors", real.length === 0);
  if (real.length) notes.pageErrors = real.slice(0, 3);
} catch (error) {
  notes.error = String(error.message ?? error).slice(0, 300);
} finally {
  await browser?.close();
}
const failing = Object.entries(rows).filter(([id, ok]) => !ok && id !== "noPageErrors").map(([id]) => id);
const passing = Object.entries(rows).filter(([id, ok]) => ok && known.has(id)).map(([id]) => id).sort();
const unknownIds = Object.keys(rows).filter((id) => id !== "noPageErrors" && !known.has(id));
fs.writeFileSync(path.join(root, "web", "parity", "hosted-behaviour5.json"), JSON.stringify(passing, null, 2) + "\n");
console.log(JSON.stringify({ passing: passing.length, failing, unknownIds, noPageErrors: rows.noPageErrors === true, notes }, null, 1));
process.exit(notes.error || failing.length || Object.keys(notes).some((key) => !["handlers", "wrapDiag", "geometryDiag", "wrapLayoutDiag"].includes(key)) || rows.noPageErrors !== true ? 1 : 0);
