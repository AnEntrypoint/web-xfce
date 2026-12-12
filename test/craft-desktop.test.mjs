import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const port = Number(process.env.PORT ?? 8851);
const thebird = "https://anentrypoint.github.io/thebird-almostnode";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const CRAFT_IDS = ["cadcraft", "deckcraft", "designcraft", "effectcraft", "figcraft", "filmcraft", "gridcraft", "lightcraft", "pdfcraft", "photocraft", "soundcraft", "vectorcraft", "wordcraft"];
const JSON_HEADERS = { "content-type": "application/json", "access-control-allow-origin": "*" };
const posts = [];

const server = spawn(process.execPath, [path.join(root, "server", "main.mjs")], { cwd: root, env: { ...process.env, PORT: String(port), THEBIRD_URL: thebird }, stdio: "ignore" });
const results = {};
let browser;
try {
  for (let i = 0; i < 50; i++) { if (await fetch("http://127.0.0.1:" + port + "/api/config").then((r) => r.ok, () => false)) break; await sleep(200); }
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  const page = await browser.newPage({ viewport: { width: 1536, height: 799 } });
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.route(thebird + "/__thebird/craft-web/manifest.json", (route) => route.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify({ version: 1, apps: { wordcraft: { title: "WordCraft", version: "0.21.0", file: "wordcraft-web-0.21.0.zip" } } }) }));
  await page.route(thebird + "/__thebird/events", (route) => route.fulfill({
    status: 200,
    headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" },
    body: 'data: {"type":"progress","app":"pdfcraft","version":"0.15.0","received":63500000,"total":127000000,"speed":8000000}\n\ndata: {"type":"loaded","app":"wordcraft","version":"0.21.0","source":"cache"}\n\ndata: {"type":"progress","app":"wordcraft","version":"0.22.0","received":500,"total":1000,"speed":2048}\n\ndata: {"type":"update-ready","app":"wordcraft","version":"0.22.0"}\n\n',
  }));
  await page.route(thebird + "/__thebird/craft-web/wordcraft/switch", async (route) => {
    posts.push(route.request().method());
    await route.fulfill({ status: 200, headers: JSON_HEADERS, body: JSON.stringify({ version: "0.22.0" }) });
  });
  const siteRequests = [];
  await page.route(thebird + "/sites/**", (route) => (siteRequests.push(route.request().url()), route.fulfill({ status: 200, headers: { "content-type": "text/html", "access-control-allow-origin": "*" }, body: "<title>craft fixture</title>" })));

  await page.goto("http://127.0.0.1:" + port + "/", { waitUntil: "load" });
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 15000 });
  await sleep(600);

  const iconIds = await page.evaluate(() => [...document.querySelectorAll(".desk-icon")].map((node) => node.dataset.app));
  results.iconsForAll13 = CRAFT_IDS.every((id) => iconIds.includes(id));
  const craftApps = await page.evaluate(() => window.webxfce.apps().filter((app) => app.kind === "craft").map((app) => app.id));
  results.registryHas13 = craftApps.length === 13 && CRAFT_IDS.every((id) => craftApps.includes(id));

  await page.click(".app-menu-button");
  await sleep(150);
  const menu = await page.evaluate(() => {
    const header = [...document.querySelectorAll(".popup-header")].find((node) => node.textContent === "Artcraft");
    const items = [...document.querySelectorAll(".popup-item")].map((node) => node.textContent);
    return { hasHeader: Boolean(header), craftItems: items.filter((text) => /craft/i.test(text)).length };
  });
  results.menuHasArtcraft = menu.hasHeader && menu.craftItems >= 13;
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.querySelectorAll(".popup").forEach((node) => node.remove()));

  results.noFetchBeforeUse = siteRequests.length === 0;
  await page.locator('.desk-icon[data-app="pdfcraft"]').dblclick();
  await sleep(600);
  const loading = await page.evaluate(() => ({ text: document.querySelector(".craft-progress-text")?.textContent ?? "", fill: document.querySelector(".craft-bar-fill")?.style.width ?? "" }));
  results.visibleLoadingCard = loading.text.includes("50%") && loading.text.includes("MB") && loading.fill === "50%";
  await page.evaluate(() => { const win = [...document.querySelectorAll(".window")].find((node) => node.textContent.includes("PDFCraft")); win?.querySelector(".window-close")?.click(); });
  await page.locator('.desk-icon[data-app="wordcraft"]').dblclick();
  await sleep(300);
  results.fetchedOnFirstUse = siteRequests.length === 1;
  const opened = await page.evaluate(() => {
    const frame = document.querySelector(".craft-frame");
    const footer = document.querySelector(".craft-status");
    const stage = document.querySelector(".craft-stage")?.textContent ?? "";
    return { src: frame?.getAttribute("src") ?? "", footer: footer?.textContent ?? "", stage };
  });
  results.windowOpensFromIcon = (opened.src === "" || opened.src.endsWith("/sites/wordcraft/")) && !opened.stage.includes('{"error"');
  results.stageShowsUnavailableOrApp = opened.src !== "" || opened.stage.includes("not available yet");
  results.footerShowsVersion = opened.footer.includes("0.21.0");
  results.footerShowsUpdate = opened.footer.includes("0.22.0");

  await sleep(500);
  const footerNow = await page.evaluate(() => document.querySelector(".craft-status")?.textContent ?? "");
  results.footerShowsVersion = footerNow.includes("0.21.0") && footerNow.includes("0.22.0");
  const indicator = await page.evaluate(() => ({ text: document.querySelector(".craft-indicator")?.textContent ?? "", hidden: document.querySelector(".craft-indicator")?.hidden }));
  results.panelOffersUpdate = indicator.hidden === false && indicator.text.includes("switch now");
  const toast = await page.evaluate(() => [...document.querySelectorAll("#toasts .toast")].map((node) => node.textContent));
  results.toastOffersSwitch = toast.some((text) => text.includes("0.22.0") && text.includes("Switch now"));
  await page.evaluate(() => [...document.querySelectorAll(".toast-action")][0]?.click());
  await sleep(300);
  results.switchPosted = posts.includes("POST");

  const files = await page.evaluate(() => ({ docx: window.webxfce.openFile("report.docx"), xlsx: window.webxfce.openFile("data.xlsx"), jpg: window.webxfce.openFile("photo.jpg") }));
  results.openFileByType = files.docx === "wordcraft" && files.xlsx === "gridcraft" && files.jpg === null;
  results.noPageErrors = pageErrors.length === 0;
  if (pageErrors.length) results.pageErrors = pageErrors.slice(0, 3);
  await page.screenshot({ path: path.join(root, ".runtime", "craft-desktop.png") });
} catch (error) {
  results.error = String(error.message ?? error).slice(0, 300);
} finally {
  await browser?.close();
  server.kill("SIGTERM");
}
console.log(JSON.stringify(results, null, 1));
const bad = Object.entries(results).filter(([key, value]) => key !== "error" && key !== "pageErrors" && value !== true).map(([key]) => key);
process.exit(results.error || bad.length ? 1 : 0);
