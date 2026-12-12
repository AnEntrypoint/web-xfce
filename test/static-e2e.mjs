import { createRequire } from "node:module";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "/data/workspace/ccvdemo/node_modules/playwright-core/index.js");
const base = process.env.BASE_URL ?? "http://127.0.0.1:8801";
const chrome = process.env.CHROME_BIN ?? "/data/cache/bin/chromium";
const shotDir = path.join(process.cwd(), ".runtime");
fs.mkdirSync(shotDir, { recursive: true });

const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ["--no-sandbox", "--disable-gpu"] });
const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
await page.route("**/*", (route) => (route.request().url().startsWith(base) ? route.continue() : route.abort()));
const errors = [];
const checks = {};
page.on("pageerror", (error) => errors.push("pageerror: " + error.message));
page.on("console", (message) => {
  if (message.type() !== "error") return;
  if (message.location().url.includes("/api/config") || message.location().url.includes("/__thebird/craft")) return;
  errors.push("console: " + message.text());
});

await page.goto(base + "/", { waitUntil: "load" });
await page.waitForSelector(".desk-icon");
const icons = await page.locator(".desk-icon").allInnerTexts();
const note = await page.locator("#hosted-note").innerText().catch(() => "");
checks.hostedNote = note.includes("Hosted demo");
await page.locator(".desk-icon", { hasText: "Clock (X)" }).dblclick();
await page.waitForSelector(".window:has-text('needs the desktop server')", { timeout: 10000 });
await page.keyboard.press("Escape");
await page.waitForTimeout(1500);
await page.screenshot({ path: path.join(shotDir, "static-pages.png") });
await browser.close();

const result = { icons, errors, hostedNote: checks.hostedNote };
console.log(JSON.stringify(result, null, 2));
const hostedApps = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "web", "config", "apps.json"), "utf8")).apps.filter((app) => !app.local);
process.exit(icons.length === hostedApps.length && errors.length === 0 && checks.hostedNote ? 0 : 1);
