import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const base = process.env.BASE_URL ?? "https://anentrypoint.github.io/web-xfce/";
const app = process.env.CRAFT_APP ?? "figcraft";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = {};
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  const context = await browser.newContext({ viewport: { width: 1536, height: 799 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(base + "?sandbox=default", { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
  await sleep(500);
  results.noFetchBeforeUse = (await page.evaluate(() => performance.getEntriesByType("resource").filter((entry) => entry.name.includes("/craft/")).length)) === 0;
  await page.locator('.desk-icon[data-app="' + app + '"]').dblclick();
  let sawCard = false;
  let sawProgress = false;
  let src = "";
  const started = Date.now();
  while (Date.now() - started < 420000) {
    const state = await page.evaluate(() => ({ starting: Boolean(document.querySelector(".craft-waiting")), progress: document.querySelector(".craft-progress-text")?.textContent ?? "", failed: document.querySelector(".craft-failed")?.textContent ?? "", src: document.querySelector(".craft-frame")?.getAttribute("src") ?? "" }));
    if (state.starting || state.progress) sawCard = true;
    if (/file \d+ of \d+/.test(state.progress)) sawProgress = true;
    if (state.failed) { results.failure = state.failed.slice(0, 300); break; }
    if (state.src) { src = state.src; break; }
    await sleep(500);
  }
  results.windowShowedALoadingCard = sawCard;
  results.progressShownAsFiles = sawProgress;
  results.openedFromCraftLive = src.includes("/craft-live/" + app + "/");
  results.craftUrl = src;
  if (src) {
    await sleep(8000);
    const frame = page.frames().find((candidate) => candidate.url().includes("/craft-live/" + app + "/"));
    results.frameLoadedFromServiceWorker = Boolean(frame);
    if (frame) {
      const info = await frame.evaluate(() => ({ title: document.title, canvases: document.querySelectorAll("canvas").length, text: (document.body?.innerText ?? "").slice(0, 120) })).catch((error) => ({ error: String(error.message) }));
      results.frameInfo = info;
      results.appRendered = !info.error && (info.canvases > 0 || info.text.length > 0 || info.title.length > 0);
    }
    const status = await page.evaluate((id) => window.webxfce.craft().find((entry) => entry.id === id), app);
    results.footerShowsVersion = (await page.evaluate(() => document.querySelector(".craft-status")?.textContent ?? "")).includes(status?.version ?? "?");
    results.stepsVerified = Boolean(status?.steps?.some((step) => step.step === "verify"));
    const mirrorRequests = [];
    page.on("request", (request) => { if (request.url().includes("/craft/" + app + "/")) mirrorRequests.push(request.url()); });
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
    await sleep(500);
    await page.locator('.desk-icon[data-app="' + app + '"]').dblclick();
    let secondSrc = "";
    const secondStarted = Date.now();
    while (Date.now() - secondStarted < 180000 && !secondSrc) {
      secondSrc = await page.evaluate(() => document.querySelector(".craft-frame")?.getAttribute("src") ?? "");
      await sleep(500);
    }
    await sleep(3000);
    results.secondOpenAfterReloadFromCache = secondSrc === src && mirrorRequests.length === 0;
    results.secondOpenMirrorRequests = mirrorRequests.length;
  }
  results.noPageErrors = errors.length === 0;
  if (errors.length) results.pageErrors = errors.slice(0, 3);
} catch (error) {
  results.error = String(error.message ?? error).slice(0, 300);
} finally {
  await browser?.close();
}
console.log(JSON.stringify(results, null, 1));
const bad = Object.entries(results).filter(([key, value]) => typeof value === "boolean" && value !== true);
process.exit(results.error || results.failure || bad.length ? 1 : 0);
