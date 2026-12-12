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
  await page.goto(base, { waitUntil: "load", timeout: 60000 });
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

  results.noPageErrors = pageErrors.length === 0;
} catch (error) {
  results.error = String(error.message ?? error).slice(0, 300);
} finally {
  await browser?.close();
}
console.log(JSON.stringify(results, null, 1));
const bad = Object.entries(results).filter(([key, value]) => key !== "error" && value !== true).map(([key]) => key);
process.exit(results.error || bad.length ? 1 : 0);
