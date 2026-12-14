import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const port = Number(process.env.PORT ?? 8851);
const base = "http://127.0.0.1:" + port + "/";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const shots = Boolean(process.env.SANDBOX_SHOTS);

const server = spawn(process.execPath, [path.join(root, "server", "main.mjs")], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: "ignore" });
const results = {};
const pageErrors = [];
let browser;
const check = (name, ok, detail = "") => {
  results[name] = Boolean(ok);
  if (!ok) console.error("FAIL " + name + " " + detail);
};

const watch = (page) => page.on("pageerror", (error) => pageErrors.push(error.message));
const onPicker = (page) => page.waitForSelector("#sandbox-picker", { timeout: 15000 });
const onDesktop = (page, id) => page.waitForFunction((want) => window.webxfce?.sandbox?.current().id === want, id, { timeout: 30000 });
const names = (page) => page.$$eval(".sb-item .sb-name", (nodes) => nodes.map((node) => node.textContent));
const idOf = (page, name) => page.evaluate((want) => [...document.querySelectorAll(".sb-item")].find((item) => item.querySelector(".sb-name").textContent === want)?.dataset.id ?? null, name);
const keys = (page) => page.evaluate(() => Object.keys(localStorage).sort());
const opfs = (page, folder = null, inner = null) =>
  page.evaluate(async ([dir, sub]) => {
    let handle = await navigator.storage.getDirectory();
    for (const part of [dir, sub].filter(Boolean)) {
      try {
        handle = await handle.getDirectoryHandle(part);
      } catch (error) {
        if (error.name === "NotFoundError") return null;
        throw error;
      }
    }
    const out = [];
    for await (const [name] of handle.entries()) out.push(name);
    return out.sort();
  }, [folder, inner]);
const createViaUi = async (page, name) => {
  await page.click(".sb-new");
  await page.fill("#sb-name", name);
  await page.keyboard.press("Enter");
  await page.waitForFunction((want) => [...document.querySelectorAll(".sb-name")].some((node) => node.textContent === want), name);
};
const openViaUi = async (page, name) => {
  await page.click('.sb-open[aria-label="Open sandbox ' + name + '"]');
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
};
const focusedId = (page) => page.evaluate(() => document.activeElement.closest(".sb-item")?.dataset.id ?? null);

try {
  for (let i = 0; i < 50; i++) { if (await fetch(base + "api/config").then((r) => r.ok, () => false)) break; await sleep(200); }
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  watch(page);

  await page.goto(base, { waitUntil: "load" });
  await onPicker(page);
  check("pickerShowsOnRoot", (await page.textContent("#sb-title")) === "Choose a sandbox" && (await page.evaluate(() => window.webxfce === undefined)));
  check("startsWithDefaultOnly", JSON.stringify(await names(page)) === '["Default"]');
  check("defaultOffersResetNotDelete", (await page.locator('.sb-item[data-id="default"] .sb-delete').textContent()) === "Reset");

  await openViaUi(page, "Default");
  check("openingSetsUrlParam", new URL(page.url()).searchParams.get("sandbox") === "default");
  check("defaultShownInPanel", (await page.locator(".panel-sandbox").textContent()).includes("Default") && (await page.title()) === "Web XFCE - Default");
  await page.evaluate(() => window.webxfce.vfs.write("/home/user/Documents/default.txt", "D"));
  await page.evaluate(() => window.webxfce.fs.writeText("/workspace/default-ws.txt", "D"));
  await page.mouse.click(700, 400, { button: "right" });
  await page.locator(".popup-item", { hasText: "Next wallpaper" }).click();
  await sleep(300);
  const defaultKeys = await keys(page);
  check("defaultKeepsUnprefixedKeys", ["wallpaper", "web-xfce:vfs:v1", "web-xfce:sandboxes:v1"].every((key) => defaultKeys.includes(key)) && !defaultKeys.some((key) => key.startsWith("web-xfce:sb:")), JSON.stringify(defaultKeys));
  check("defaultWorkspaceIsOriginalFolder", JSON.stringify(await opfs(page, "thebird-workspace", "workspace")) === '["default-ws.txt"]', JSON.stringify(await opfs(page, "thebird-workspace", "workspace")));

  const toPicker = await page.evaluate(() => window.webxfce.sandbox.picker());
  await onPicker(page);
  check("switchDropsParam", !new URL(page.url()).searchParams.has("sandbox") && toPicker.picker === true);

  await createViaUi(page, "Alpha");
  await createViaUi(page, "Beta");
  await createViaUi(page, "Gamma");
  check("createdThree", JSON.stringify(await names(page)) === '["Default","Alpha","Beta","Gamma"]');
  await page.click(".sb-new");
  await page.fill("#sb-name", "alpha");
  await page.keyboard.press("Enter");
  const duplicate = await page.textContent("#sb-name-error");
  check("duplicateNameRefused", /already exists/.test(duplicate) && (await page.locator(".sb-dialog").count()) === 1, duplicate);
  await page.fill("#sb-name", "");
  await page.keyboard.press("Enter");
  check("emptyNameRefused", /Enter a name/.test(await page.textContent("#sb-name-error")));
  await page.keyboard.press("Escape");
  check("escapeClosesDialog", (await page.locator(".sb-dialog").count()) === 0 && (await names(page)).length === 4);
  const registry = await page.evaluate(() => JSON.parse(localStorage.getItem("web-xfce:sandboxes:v1")));
  check("registryShape", registry.length === 4 && registry.every((entry) => entry.id && entry.name && "created" in entry && "lastOpened" in entry && entry.color && entry.icon) && registry.find((entry) => entry.name === "Alpha").created > 0);

  const gridTops = () => page.$$eval(".sb-open", (nodes) => nodes.slice(0, 2).map((node) => node.offsetTop));
  check("gridIsDefaultView", (await page.getAttribute("#sandbox-picker", "data-view")) === "grid" && (await page.getAttribute('.sb-toggle[data-view="grid"]', "aria-pressed")) === "true");
  const gridRow = await gridTops();
  check("gridPlacesCardsSideBySide", gridRow[0] === gridRow[1], JSON.stringify(gridRow));
  await page.click('.sb-toggle[data-view="list"]');
  const listRow = await gridTops();
  check("listStacksRows", (await page.getAttribute("#sandbox-picker", "data-view")) === "list" && listRow[1] > listRow[0] && (await page.getAttribute('.sb-toggle[data-view="list"]', "aria-pressed")) === "true");
  await page.reload({ waitUntil: "load" });
  await onPicker(page);
  check("listViewPersists", (await page.getAttribute("#sandbox-picker", "data-view")) === "list" && (await page.evaluate(() => localStorage.getItem("web-xfce:sandbox-view:v1"))) === "list");
  await page.focus('.sb-item[data-id="default"] .sb-open');
  await page.keyboard.press("ArrowDown");
  const listAlpha = await idOf(page, "Alpha");
  check("arrowDownMovesFocusInList", (await focusedId(page)) === listAlpha);
  if (shots) {
    const wide = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
    const shotPage = await wide.newPage();
    await shotPage.goto(base, { waitUntil: "load" });
    await shotPage.evaluate((registryText) => localStorage.setItem("web-xfce:sandboxes:v1", registryText), JSON.stringify(registry));
    await shotPage.reload({ waitUntil: "load" });
    await onPicker(shotPage);
    await shotPage.evaluate(() => localStorage.setItem("web-xfce:sandbox-view:v1", "grid"));
    await shotPage.reload({ waitUntil: "load" });
    await onPicker(shotPage);
    await shotPage.screenshot({ path: path.join(root, "docs", "sandboxes-grid.png") });
    await shotPage.click('.sb-toggle[data-view="list"]');
    await shotPage.screenshot({ path: path.join(root, "docs", "sandboxes-list.png") });
    await wide.close();
  }
  await page.click('.sb-toggle[data-view="grid"]');
  await page.reload({ waitUntil: "load" });
  await onPicker(page);
  check("gridViewPersists", (await page.getAttribute("#sandbox-picker", "data-view")) === "grid");

  const alpha = await idOf(page, "Alpha");
  const beta = await idOf(page, "Beta");
  const gamma = await idOf(page, "Gamma");
  check("idsAreValidAndDistinct", [alpha, beta, gamma].every((id) => /^[A-Za-z0-9-]{1,40}$/.test(id)) && new Set([alpha, beta, gamma, "default"]).size === 4);

  await page.focus('.sb-item[data-id="default"] .sb-open');
  await page.keyboard.press("ArrowRight");
  check("arrowRightMovesFocus", (await focusedId(page)) === alpha);
  await page.keyboard.press("End");
  check("endMovesToLast", (await focusedId(page)) === gamma);
  await page.keyboard.press("Home");
  check("homeMovesToFirst", (await focusedId(page)) === "default");
  await page.focus('.sb-item[data-id="' + gamma + '"] .sb-open');
  await page.keyboard.press("F2");
  check("f2OpensRename", (await page.inputValue("#sb-name")) === "Gamma" && (await page.getAttribute(".sb-dialog", "role")) === "dialog");
  await page.fill("#sb-name", "Gamma Two");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => [...document.querySelectorAll(".sb-name")].some((node) => node.textContent === "Gamma Two"));
  const renamed = await page.evaluate(() => JSON.parse(localStorage.getItem("web-xfce:sandboxes:v1")).find((entry) => entry.name === "Gamma Two")?.id);
  check("renameKeepsIdAndPersists", renamed === gamma && (await focusedId(page)) === gamma);
  await page.keyboard.press("F2");
  await page.fill("#sb-name", "beta");
  await page.keyboard.press("Enter");
  check("renameToTakenNameRefused", /already exists/.test(await page.textContent("#sb-name-error")));
  await page.keyboard.press("Escape");
  await page.keyboard.press("Delete");
  check("deleteKeyAsksFirst", (await page.getAttribute(".sb-dialog", "role")) === "alertdialog" && /cannot be undone/.test(await page.textContent(".sb-message")));
  await page.keyboard.press("Escape");
  check("escapeKeepsSandbox", (await names(page)).includes("Gamma Two") && (await page.locator(".sb-dialog").count()) === 0 && (await focusedId(page)) === gamma);

  await openViaUi(page, "Alpha");
  await onDesktop(page, alpha);
  check("openAlphaSetsParamAndTitle", new URL(page.url()).searchParams.get("sandbox") === alpha && (await page.title()) === "Web XFCE - Alpha" && (await page.locator(".panel-sandbox").textContent()).includes("Alpha"));
  check("alphaStartsClean", (await page.evaluate(() => window.webxfce.windows().length)) === 0 && !(await page.evaluate(() => window.webxfce.vfs.exists("/home/user/Documents/default.txt"))) && !(await page.evaluate(() => window.webxfce.fs.exists("/workspace/default-ws.txt"))));
  await page.evaluate(() => window.webxfce.vfs.write("/home/user/Documents/alpha.txt", "A"));
  await page.evaluate(() => window.webxfce.fs.writeText("/workspace/alpha-ws.txt", "A"));
  await page.mouse.click(700, 400, { button: "right" });
  await page.locator(".popup-item", { hasText: "Next wallpaper" }).click();
  await page.mouse.click(700, 400, { button: "right" });
  await page.locator(".popup-item", { hasText: "Next wallpaper" }).click();
  await page.evaluate(() => window.webxfce.brightness(60));
  await page.evaluate(() => window.webxfce.settings.set("xfwm4", "general/sandbox_probe", "alpha"));
  await page.evaluate(() => window.webxfce.launch("browser"));
  await page.locator(".browser-address").fill("about:blank");
  await page.locator(".browser-go").click();
  await page.locator(".browser-bookmark").click();
  await page.evaluate(() => window.webxfce.launch("filemanager"));
  await sleep(900);
  const alphaKeys = await keys(page);
  const prefix = "web-xfce:sb:" + alpha + ":";
  check("alphaUsesNamespacedKeys", ["web-xfce:session:v1", "web-xfce:vfs:v1", "web-xfce:settings:v1", "wallpaper", "web-xfce:bookmarks", "web-xfce:brightness"].every((key) => alphaKeys.includes(prefix + key)), JSON.stringify(alphaKeys));
  const unprefixed = await page.evaluate(() => ({ wallpaper: localStorage.getItem("wallpaper"), vfs: localStorage.getItem("web-xfce:vfs:v1"), bookmarks: localStorage.getItem("web-xfce:bookmarks"), brightness: localStorage.getItem("web-xfce:brightness") }));
  check("alphaLeavesDefaultKeysAlone", unprefixed.wallpaper === "wallpaper-dusk" && !unprefixed.vfs.includes("alpha.txt") && unprefixed.bookmarks === null && unprefixed.brightness !== "60", JSON.stringify({ ...unprefixed, vfs: unprefixed.vfs?.length }));
  const alphaWallpaper = await page.evaluate((key) => localStorage.getItem(key), prefix + "wallpaper");
  check("alphaWallpaperIsItsOwn", alphaWallpaper === "wallpaper-slate", alphaWallpaper);
  check("alphaSessionHasItsWindows", (await page.evaluate((key) => localStorage.getItem(key), prefix + "web-xfce:session:v1")).includes("filemanager"));
  check("alphaWorkspaceFolder", JSON.stringify(await opfs(page, "thebird-workspace--" + alpha, "workspace")) === '["alpha-ws.txt"]', JSON.stringify(await opfs(page, "thebird-workspace--" + alpha, "workspace")));
  check("defaultWorkspaceUntouchedByAlpha", JSON.stringify(await opfs(page, "thebird-workspace", "workspace")) === '["default-ws.txt"]');
  await page.evaluate(() => window.webxfce.launch("thebird"));
  await sleep(300);
  const termSrc = await page.evaluate(() => { const win = window.webxfce.windows().find((w) => w.appId === "thebird"); return win ? window.webxfce.read(win.id)?.src ?? "" : ""; });
  check("thebirdWindowCarriesSandbox", new URL(termSrc, base).searchParams.get("sandbox") === alpha, termSrc);

  const switched = await page.evaluate((id) => window.webxfce.sandbox.switch(id), beta);
  check("switchApiReturnsTarget", switched.switching === beta);
  await onDesktop(page, beta);
  check("betaStartsClean", (await page.evaluate(() => window.webxfce.windows().length)) === 0
    && !(await page.evaluate(() => window.webxfce.vfs.exists("/home/user/Documents/alpha.txt")))
    && !(await page.evaluate(() => window.webxfce.fs.exists("/workspace/alpha-ws.txt")))
    && (await page.evaluate((key) => localStorage.getItem(key), "web-xfce:sb:" + beta + ":wallpaper")) === "wallpaper-xfce"
    && (await page.evaluate(() => window.webxfce.settings.get("xfwm4", "general/sandbox_probe"))) !== "alpha"
    && (await page.evaluate(() => window.webxfce.brightness())) === 100);
  await page.evaluate(() => window.webxfce.vfs.write("/home/user/Documents/beta.txt", "B"));
  await page.evaluate(() => window.webxfce.fs.writeText("/workspace/beta-ws.txt", "B"));
  await page.evaluate(() => window.webxfce.launch("browser"));
  await page.locator(".browser-bookmarks").click();
  check("betaHasNoBookmarks", (await page.locator(".popup-item").count()) <= 1 && !(await page.locator(".popup-item", { hasText: "about:blank" }).count()));
  await page.keyboard.press("Escape");
  await sleep(700);
  check("betaWorkspaceFolder", JSON.stringify(await opfs(page, "thebird-workspace--" + beta, "workspace")) === '["beta-ws.txt"]');
  check("alphaWorkspaceUntouchedByBeta", JSON.stringify(await opfs(page, "thebird-workspace--" + alpha, "workspace")) === '["alpha-ws.txt"]');

  await page.locator(".app-menu-button").click();
  await page.locator(".popup-item", { hasText: "Switch sandbox" }).click();
  await onPicker(page);
  check("menuSwitchReturnsToPicker", !new URL(page.url()).searchParams.has("sandbox"));
  const betaOpened = await page.evaluate((id) => JSON.parse(localStorage.getItem("web-xfce:sandboxes:v1")).find((entry) => entry.id === id).lastOpened, beta);
  check("lastOpenedRecorded", betaOpened > 0 && (await page.textContent('.sb-item[data-id="' + beta + '"] .sb-opened')).includes("20"));

  await openViaUi(page, "Alpha");
  await onDesktop(page, alpha);
  await sleep(500);
  check("alphaRestoresItsState", (await page.evaluate(() => window.webxfce.windows().some((w) => w.appId === "filemanager")))
    && (await page.evaluate(() => window.webxfce.vfs.exists("/home/user/Documents/alpha.txt")))
    && (await page.evaluate(() => window.webxfce.fs.exists("/workspace/alpha-ws.txt")))
    && !(await page.evaluate(() => window.webxfce.fs.exists("/workspace/beta-ws.txt")))
    && (await page.evaluate((key) => localStorage.getItem(key), prefix + "wallpaper")) === "wallpaper-slate"
    && (await page.evaluate(() => window.webxfce.brightness())) === 60
    && (await page.evaluate(() => window.webxfce.settings.get("xfwm4", "general/sandbox_probe"))) === "alpha"
    && (await page.evaluate(() => JSON.parse(localStorage.getItem("web-xfce:sb:" + window.webxfce.sandbox.current().id + ":web-xfce:bookmarks")))).includes("about:blank"));

  await page.goto(base + "?sandbox=default", { waitUntil: "load" });
  await onDesktop(page, "default");
  check("defaultIntact", (await page.evaluate(() => window.webxfce.vfs.exists("/home/user/Documents/default.txt")))
    && !(await page.evaluate(() => window.webxfce.vfs.exists("/home/user/Documents/alpha.txt")))
    && !(await page.evaluate(() => window.webxfce.vfs.exists("/home/user/Documents/beta.txt")))
    && (await page.evaluate(() => localStorage.getItem("wallpaper"))) === "wallpaper-dusk"
    && (await page.evaluate(() => window.webxfce.windows().length)) === 0
    && JSON.stringify(await opfs(page, "thebird-workspace", "workspace")) === '["default-ws.txt"]');
  const refusedOpen = await page.evaluate(() => window.webxfce.sandbox.remove("default").then(() => "removed", (error) => error.message));
  check("apiRefusesDeletingDefault", /cannot be deleted/.test(refusedOpen), refusedOpen);
  const refusedCurrent = await page.evaluate(() => window.webxfce.sandbox.reset("default").then(() => "reset", (error) => error.message));
  check("apiRefusesResettingOpenSandbox", /open in this tab/.test(refusedCurrent), refusedCurrent);

  await page.goto(base + "?sandbox=" + alpha, { waitUntil: "load" });
  await onDesktop(page, alpha);
  check("sandboxParamSkipsPicker", (await page.locator("#sandbox-picker").count()) === 0);
  const created = await page.evaluate(() => window.webxfce.sandbox.create("Made by api"));
  check("apiCreateAndList", (await page.evaluate(() => window.webxfce.sandbox.list().map((entry) => entry.name))).includes("Made by api") && created.id !== "default");
  const apiDuplicate = await page.evaluate(() => { try { window.webxfce.sandbox.create("made by API"); return "created"; } catch (error) { return error.message; } });
  check("apiCreateRefusesDuplicate", /already exists/.test(apiDuplicate));
  await page.evaluate((id) => window.webxfce.sandbox.rename(id, "Renamed by api"), created.id);
  check("apiRename", (await page.evaluate((id) => window.webxfce.sandbox.list().find((entry) => entry.id === id).name, created.id)) === "Renamed by api");
  await page.evaluate((id) => window.webxfce.sandbox.remove(id), created.id);
  check("apiRemove", !(await page.evaluate(() => window.webxfce.sandbox.list().map((entry) => entry.name))).includes("Renamed by api"));

  for (const [query, pattern, label] of [
    ["?sandbox=zz-not-created", /No sandbox with id zz-not-created/, "unknownIdShowsPickerWithNotice"],
    ["?sandbox=..%2F..%2Fx", /not a valid sandbox id/, "pathIdRejected"],
    ["?sandbox=a%20b", /not a valid sandbox id/, "spaceIdRejected"],
    ["?sandbox=", /not a valid sandbox id/, "emptyIdRejected"],
    ["?sandbox=" + "a".repeat(41), /not a valid sandbox id/, "longIdRejected"],
  ]) {
    await page.goto(base + query, { waitUntil: "load" });
    await onPicker(page);
    const notice = await page.textContent(".sb-notice");
    check(label, pattern.test(notice) && (await page.evaluate(() => window.webxfce === undefined)), notice);
  }
  check("rejectedIdsCreatedNoStorage", !(await keys(page)).some((key) => key.includes("zz-not-created") || key.includes("..")));

  await page.goto(base, { waitUntil: "load" });
  await onPicker(page);
  await page.focus('.sb-item[data-id="' + beta + '"] .sb-open');
  await page.keyboard.press("Delete");
  await page.locator(".sb-dialog .sb-danger").click();
  await page.waitForFunction((id) => !document.querySelector('.sb-item[data-id="' + id + '"]'), beta);
  const afterDelete = await keys(page);
  check("deleteRemovesNamespacedKeys", !afterDelete.some((key) => key.startsWith("web-xfce:sb:" + beta + ":")), JSON.stringify(afterDelete));
  check("deleteRemovesWorkspaceFolder", !(await opfs(page)).includes("thebird-workspace--" + beta), JSON.stringify(await opfs(page)));
  check("deleteLeavesOthers", afterDelete.some((key) => key.startsWith("web-xfce:sb:" + alpha + ":")) && (await opfs(page)).includes("thebird-workspace--" + alpha) && (await opfs(page)).includes("thebird-workspace"));
  check("deleteRemovesFromRegistry", !(await names(page)).includes("Beta") && JSON.stringify(await names(page)) === '["Default","Alpha","Gamma Two"]');
  check("focusMovesAfterDelete", Boolean(await focusedId(page)));

  await page.click('.sb-item[data-id="default"] .sb-delete');
  check("resetAsksFirst", (await page.getAttribute(".sb-dialog", "role")) === "alertdialog");
  await page.keyboard.press("Escape");
  check("resetCancelKeepsData", (await keys(page)).includes("wallpaper"));
  await page.click('.sb-item[data-id="default"] .sb-delete');
  await page.locator(".sb-dialog .sb-danger").click();
  await page.waitForFunction(() => document.querySelector(".sb-notice").textContent === "Reset Default.");
  check("resetClearsUnprefixedKeys", await page.evaluate(() => !localStorage.getItem("wallpaper") && !localStorage.getItem("web-xfce:vfs:v1") && !localStorage.getItem("web-xfce:session:v1")));
  check("resetErasesDefaultOnly", !(await opfs(page)).includes("thebird-workspace") && (await names(page)).includes("Default") && (await keys(page)).some((key) => key.startsWith("web-xfce:sb:" + alpha + ":")) && (await opfs(page)).includes("thebird-workspace--" + alpha));

  check("noPageErrors", pageErrors.length === 0, JSON.stringify(pageErrors));
} finally {
  await browser?.close();
  server.kill();
}

console.log(JSON.stringify(results, null, 2));
const failed = Object.entries(results).filter(([, ok]) => !ok).map(([name]) => name);
console.log(failed.length ? "FAILED: " + failed.join(", ") : "ALL " + Object.keys(results).length + " CHECKS PASSED");
process.exit(failed.length ? 1 : 0);
