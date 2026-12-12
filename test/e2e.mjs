import { createRequire } from "node:module";
import path from "node:path";
import fs from "node:fs";

const require = createRequire(import.meta.url);
const playwrightPath = process.env.PLAYWRIGHT_CORE ?? "/data/workspace/ccvdemo/node_modules/playwright-core/index.js";
const { chromium } = require(playwrightPath);
const base = process.env.BASE_URL ?? "http://127.0.0.1:8800";
const chrome = process.env.CHROME_BIN ?? "/data/cache/bin/chromium";
const shotDir = process.env.SHOT_DIR ?? path.join(process.cwd(), ".runtime");
fs.mkdirSync(shotDir, { recursive: true });

const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox", "--disable-gpu"] });
const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
const errors = [];
page.on("pageerror", (error) => errors.push("pageerror: " + error.message));
page.on("console", (message) => { if (message.type() === "error" && !message.location().url.includes("/__thebird/craft")) errors.push("console: " + message.text()); });

await page.goto(base + "/", { waitUntil: "load" });
await page.waitForSelector(".desk-icon");
const icons = await page.locator(".desk-icon").allInnerTexts();

await page.locator(".desk-icon", { hasText: "Clock (X)" }).dblclick();
await page.waitForSelector(".window:has(canvas)", { timeout: 30000 });
await page.waitForTimeout(3000);
const canvasBox = await page.locator(".window:has(canvas) canvas").first().boundingBox();
const bodyBox = await page.locator(".window:has(canvas) .window-body").first().boundingBox();
const windowCount = await page.locator(".window").count();
await page.screenshot({ path: path.join(shotDir, "e2e-x-window.png") });

await page.locator(".window:has(canvas) .window-close").click();
await page.waitForTimeout(1500);
const remaining = await (await fetch(base + "/api/config")).json();

await browser.close();
const result = { icons, windowCount, canvasBox, bodyBox, remainingDisplays: remaining.displays.length, errors };
console.log(JSON.stringify(result, null, 2));
const ok = icons.length >= 6 && windowCount >= 1 && canvasBox && canvasBox.width > 0 && canvasBox.width <= bodyBox.width + 2 && remaining.displays.length === 0 && errors.length === 0;
process.exit(ok ? 0 : 1);
