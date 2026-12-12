import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const browser = await chromium.launch({ executablePath: "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
const errs = []; page.on("pageerror", (e) => errs.push(e.message.slice(0, 160) + " @ " + (e.stack ?? "").split("\n").slice(1, 2).join("").slice(0, 120)));
await page.goto("http://127.0.0.1:8951/", { waitUntil: "load" });
await page.waitForFunction(() => Boolean(window.webxfce));
await new Promise((r) => setTimeout(r, 500));
const steps = [
  ["finder", async () => { await page.mouse.move(683, 795); await new Promise((r) => setTimeout(r, 400)); await page.locator('button[title="Application Finder"]').click(); await new Promise((r) => setTimeout(r, 300)); await page.keyboard.type("word"); await page.keyboard.press("Enter"); await new Promise((r) => setTimeout(r, 400)); }],
  ["craft window", async () => { await new Promise((r) => setTimeout(r, 1500)); }],
  ["browser", async () => { await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id))); await page.click(".app-menu-button"); await page.locator(".popup .popup-item", { hasText: /Web Browser/ }).first().click(); await new Promise((r) => setTimeout(r, 500)); await page.locator(".browser-address").fill("example.org"); await page.keyboard.press("Enter"); await new Promise((r) => setTimeout(r, 500)); }],
];
for (const [name, fn] of steps) { const before = errs.length; await fn(); console.log(name, JSON.stringify(errs.slice(before))); }
await browser.close(); process.exit(0);
