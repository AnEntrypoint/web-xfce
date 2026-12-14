import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const base = process.env.BASE_URL ?? "https://anentrypoint.github.io/web-xfce/";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = {};
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(base + "?sandbox=default", { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
  await sleep(400);
  const titles = () => page.evaluate(() => window.webxfce.windows().map((w) => w.title));

  await page.mouse.move(683, 795);
  await sleep(400);
  await page.locator('button[title="Application Finder"]').click();
  await sleep(300);
  results.finderOpensFromDock = (await titles()).includes("Application Finder");

  await page.keyboard.type("word");
  await sleep(150);
  const matches = await page.evaluate(() => [...document.querySelectorAll(".finder-item")].map((node) => node.dataset.app));
  results.searchFiltersToWordcraft = JSON.stringify(matches) === JSON.stringify(["wordcraft"]);

  await page.keyboard.press("Enter");
  await sleep(400);
  const after = await titles();
  results.enterLaunchesWordcraft = after.includes("WordCraft");
  results.finderClosesAfterLaunch = !after.includes("Application Finder");

  await page.mouse.move(683, 795);
  await sleep(400);
  await page.locator('button[title="Application Finder"]').click();
  await sleep(300);
  await page.keyboard.type("text editor");
  await sleep(150);
  await page.locator(".finder-item").first().click();
  await sleep(300);
  results.clickLaunchesFromFinder = (await page.evaluate(() => document.querySelectorAll(".editor").length)) === 1;

  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  await sleep(200);

  await page.evaluate(() => window.webxfce.launch("editor"));
  await sleep(200);
  await page.evaluate(() => { document.activeElement?.blur?.(); });
  await page.keyboard.press("Control+Shift+Escape");
  await sleep(300);
  const rowsBefore = await page.evaluate(() => [...document.querySelectorAll(".taskman-row .taskman-title")].map((node) => node.textContent));
  results.taskManagerListsWindows = rowsBefore.includes("Text Editor");
  await page.locator(".taskman-row", { hasText: "Text Editor" }).locator(".taskman-end").click();
  await sleep(300);
  results.endTaskClosesWindow = !(await titles()).includes("Text Editor") && (await titles()).includes("Task Manager");
  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  await sleep(200);

  await page.locator('.desk-icon[data-app="home"]').dblclick();
  await sleep(300);
  results.homeIconOpensFileManager = (await titles()).includes("File Manager");
  await page.locator(".fm-place", { hasText: "Documents" }).click();
  await page.locator(".fm-new-file").click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("notes.js");
  await page.keyboard.press("Enter");
  await sleep(200);
  results.newFileAppears = (await page.locator('.fm-item[data-name="notes.js"]').count()) === 1;
  await page.locator('.fm-item[data-name="notes.js"]').dblclick();
  await sleep(300);
  results.fileOpensInEditor = (await titles()).includes("notes.js");
  await page.locator(".editor").click();
  await page.keyboard.type("const answer = 42;");
  await page.keyboard.press("Control+s");
  await sleep(200);
  await page.evaluate(() => window.webxfce.windows().filter((w) => w.title === "notes.js").forEach((w) => window.webxfce.close(w.id)));
  await page.locator('.fm-item[data-name="notes.js"]').dblclick();
  await sleep(300);
  results.savedContentPersists = (await page.locator(".editor").inputValue()) === "const answer = 42;";
  await page.evaluate(() => window.webxfce.windows().filter((w) => w.title === "notes.js").forEach((w) => window.webxfce.close(w.id)));
  await sleep(150);
  await page.locator(".fm-new-folder").click();
  await page.keyboard.press("Enter");
  await sleep(200);
  results.newFolderCreated = (await page.locator('.fm-dir[data-name="New Folder"]').count()) === 1;
  await page.locator('.fm-item[data-name="notes.js"]').click();
  await page.locator(".fm-delete").click();
  await sleep(150);
  results.trashRemovesFromFolder = (await page.locator('.fm-item[data-name="notes.js"]').count()) === 0;
  await page.locator(".fm-place", { hasText: "Trash" }).click();
  results.trashHoldsDeletedFile = (await page.locator('.fm-item[data-name="notes.js"]').count()) === 1;

  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  await sleep(200);

  const menuOpen = async (label) => {
    await page.click(".app-menu-button");
    await sleep(150);
    await page.locator(".popup .popup-item", { hasText: new RegExp("^.{0,4}\\s*" + label + "$") }).first().click();
    await sleep(300);
  };
  await menuOpen("Web Browser");
  results.browserOpensFromMenu = (await titles()).includes("Web Browser");
  await page.locator(".browser-address").fill("example.org");
  await page.keyboard.press("Enter");
  await sleep(200);
  const firstSrc = await page.evaluate(() => document.querySelector(".browser-frame").getAttribute("src"));
  await page.locator(".browser-address").fill("example.com/path");
  await page.keyboard.press("Enter");
  await sleep(200);
  const secondSrc = await page.evaluate(() => document.querySelector(".browser-frame").getAttribute("src"));
  await page.locator(".browser-back").click();
  await sleep(200);
  results.browserLoadsAndGoesBack = firstSrc === "https://example.org" && secondSrc === "https://example.com/path" && (await page.evaluate(() => document.querySelector(".browser-frame").getAttribute("src"))) === "https://example.org";
  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  await sleep(200);

  await menuOpen("Settings");
  results.settingsOpensFromMenu = (await titles()).includes("Settings");
  await page.locator(".sm-pane", { hasText: /^Window Manager$/ }).click();
  await page.locator(".sm-search").fill("snap_width");
  const widthInput = page.locator('input[data-row="xfconf/xfwm4:general/snap_width"]');
  await widthInput.fill("16");
  await widthInput.dispatchEvent("change");
  results.settingsPaneEditsApply = (await page.evaluate(() => window.webxfce.settings.get("xfwm4", "general/snap_width"))) === "16";
  await page.evaluate(() => window.webxfce.settings.reset());
  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  await sleep(200);

  await menuOpen("File Manager");
  results.fileManagerOpensFromMenu = (await titles()).includes("File Manager");
  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  await menuOpen("Task Manager");
  results.taskManagerOpensFromMenu = (await titles()).includes("Task Manager");

  results.noPageErrors = pageErrors.length === 0;
} catch (error) {
  results.error = String(error.message ?? error).slice(0, 300);
} finally {
  await browser?.close();
}
console.log(JSON.stringify(results, null, 1));
const bad = Object.entries(results).filter(([key, value]) => key !== "error" && value !== true).map(([key]) => key);
process.exit(results.error || bad.length ? 1 : 0);
