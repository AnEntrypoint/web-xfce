import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const base = process.env.BASE_URL ?? "https://anentrypoint.github.io/web-xfce/";
const backendUrl = JSON.parse(fs.readFileSync(path.join(root, "web", "config", "apps.json"), "utf8")).backend.url;
const CRAFT_IDS = ["cadcraft", "deckcraft", "designcraft", "effectcraft", "figcraft", "filmcraft", "gridcraft", "lightcraft", "pdfcraft", "photocraft", "soundcraft", "vectorcraft", "wordcraft"];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const results = {};
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  const page = await browser.newPage({ viewport: { width: 1536, height: 799 } });
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(base + "?sandbox=default", { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
  await sleep(500);

  results.noLocalServerNotice = (await page.locator("#hosted-note").count()) === 0 && !(await page.content()).includes("Hosted demo");
  const icons = await page.evaluate(() => [...document.querySelectorAll(".desk-icon")].map((node) => node.dataset.app));
  results.craftIconsOnDesktop = CRAFT_IDS.every((id) => icons.includes(id));
  results.noNativeXIcons = !icons.some((id) => ["xterm", "xclock", "edge-demo"].includes(id));

  await page.keyboard.press("Control+Alt+t");
  await page.waitForFunction(() => document.querySelectorAll('iframe.web-frame').length > 0, null, { timeout: 15000 }).catch(() => {});
  const terminalFrame = await page.evaluate(() => [...document.querySelectorAll("iframe.web-frame")].map((frame) => frame.getAttribute("src")));
  results.terminalWindowOpensThebirdAlmostnode = terminalFrame.some((src) => src && src.startsWith(backendUrl));
  results.terminalSrc = terminalFrame[0] ?? null;

  await page.locator('.desk-icon[data-app="wordcraft"]').dblclick();
  await sleep(800);
  const craftStage = await page.evaluate(() => document.querySelector(".craft-stage")?.textContent ?? "");
  results.craftWindowShowsStateNotJson = /is starting|Loading|could not be loaded/.test(craftStage) && !craftStage.includes('{"error"');

  const bridge = await page.evaluate(() => new Promise((resolve) => {
    const onReply = (event) => {
      if (event.data?.ns === "webxfce" && event.data.id === "hosted-1" && "ok" in event.data) {
        window.removeEventListener("message", onReply);
        resolve(event.data);
      }
    };
    window.addEventListener("message", onReply);
    window.postMessage({ ns: "webxfce", v: 1, id: "hosted-1", op: "notify", args: { text: "hosted bridge" } }, location.origin);
    setTimeout(() => resolve({ timeout: true }), 3000);
  }));
  results.backendBridgeOnHostedPage = bridge.ok === true;

  const gmWindow = await page.evaluate((url) => window.webxfce.openUrl({ title: "Thebird gm", url: url + "/?run=gm", width: 980, height: 620 }), backendUrl);
  results.gmWindowOpened = typeof gmWindow === "number";
  let gmFrame = null;
  for (let attempt = 0; attempt < 60 && !gmFrame; attempt++) {
    await sleep(1000);
    gmFrame = page.frames().find((frame) => frame.url().includes("run=gm")) ?? null;
  }
  results.thebirdFrameLoaded = Boolean(gmFrame);
  if (gmFrame) {
    let text = "";
    for (let attempt = 0; attempt < 60; attempt++) {
      await sleep(1000);
      text = await gmFrame.evaluate(() => document.body?.innerText ?? "").catch((error) => "frame error: " + error.message);
      if (text.includes("gm exited") || text.includes("gm is not configured")) break;
    }
    results.gmNoFilesystemError = !text.includes("filesystem operation");
    results.gmRanInTerminal = text.includes("thebird /workspace> gm") && /gm (exited|:)|gm is not configured|gm exited with status/.test(text);
    results.gmOutputSample = text.slice(0, 300);
  }
  results.noPageErrors = pageErrors.length === 0;
  if (pageErrors.length) results.pageErrors = pageErrors.slice(0, 3);
  await page.screenshot({ path: path.join(root, ".runtime", "hosted-witness.png") });
} catch (error) {
  results.error = String(error.message ?? error).slice(0, 300);
} finally {
  await browser?.close();
}
console.log(JSON.stringify(results, null, 1));
const bad = Object.entries(results).filter(([key, value]) => !["error", "pageErrors", "terminalSrc", "gmOutputSample"].includes(key) && value !== true).map(([key]) => key);
process.exit(results.error || bad.length ? 1 : 0);
