import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const base = process.env.BASE_URL ?? null;
const port = Number(process.env.PORT ?? 8851);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const CRAFT_IDS = ["cadcraft", "deckcraft", "designcraft", "effectcraft", "figcraft", "filmcraft", "gridcraft", "lightcraft", "pdfcraft", "photocraft", "soundcraft", "vectorcraft", "wordcraft"];
const results = {};
const server = base ? { kill() {} } : spawn("python3", ["-m", "http.server", String(port), "--bind", "127.0.0.1"], { cwd: path.join(root, "web"), stdio: "ignore" });
let browser;
try {
  await sleep(base ? 0 : 1200);
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  const page = await browser.newPage({ viewport: { width: 1536, height: 799 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(base ?? "http://127.0.0.1:" + port + "/?sandbox=default", { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
  await sleep(500);

  const iconIds = await page.evaluate(() => [...document.querySelectorAll(".desk-icon")].map((node) => node.dataset.app));
  results.iconsForAll13 = CRAFT_IDS.every((id) => iconIds.includes(id));
  const craftApps = await page.evaluate(() => window.webxfce.apps().filter((app) => app.kind === "craft").map((app) => app.id));
  results.registryHas13 = craftApps.length === 13;
  await page.click(".app-menu-button");
  await sleep(150);
  const menu = await page.evaluate(() => ({ header: [...document.querySelectorAll(".popup-header")].some((node) => node.textContent === "Artcraft"), items: [...document.querySelectorAll(".popup-item")].filter((node) => /craft/i.test(node.textContent)).length }));
  results.menuHasArtcraft = menu.header && menu.items >= 13;
  await page.evaluate(() => document.querySelectorAll(".popup").forEach((node) => node.remove()));

  await page.evaluate(() => {
    const blank = (app) => ({ app, phase: "idle", active: null, pending: null, installed: [], latest: null, progress: null, error: null, steps: [] });
    const fake = {
      listeners: new Set(),
      data: {},
      gate: {},
      calls: [],
      subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
      emit() { for (const fn of this.listeners) fn(); },
      status(app) { return this.data[app] ?? blank(app); },
      set(app, patch) { this.data[app] = { ...this.status(app), ...patch }; this.emit(); },
      async open(app) {
        this.calls.push("open:" + app);
        if (this.status(app).active) {
          const running = this.status(app).active;
          return { app, url: "about:blank#" + app + "-" + running, version: running, latest: this.status(app).latest, switchOffered: this.status(app).pending };
        }
        if (app === "pdfcraft") {
          this.set(app, { phase: "failed", error: "pdfcraft: sha256 does not match the manifest (the running build is unchanged)" });
          throw new Error("pdfcraft: sha256 does not match the manifest");
        }
        this.set(app, { phase: "loading", latest: "0.20.0", progress: { done: 3, total: 40, file: "figcraft.wasm" }, steps: [{ step: "resolve", detail: "" }, { step: "download", detail: "" }] });
        await new Promise((resolve) => { this.gate[app] = resolve; });
        const version = this.status(app).pending && !this.status(app).active ? this.status(app).pending : this.status(app).active ?? "0.20.0";
        this.set(app, { phase: "ready", active: version, progress: null, steps: [{ step: "resolve", detail: "" }, { step: "download", detail: "" }, { step: "verify", detail: "" }, { step: "activate", detail: "" }] });
        return { app, url: "about:blank#" + app + "-" + version, version, latest: "0.20.0", switchOffered: null };
      },
      async switch(app) {
        this.calls.push("switch:" + app);
        const pending = this.status(app).pending;
        this.set(app, { active: pending, pending: null });
      },
    };
    window.__fakeCraft = fake;
    window.webxfce.craftAttach(fake);
  });

  await page.locator('.desk-icon[data-app="figcraft"]').dblclick();
  await sleep(400);
  const loading = await page.evaluate(() => ({ text: document.querySelector(".craft-progress-text")?.textContent ?? "", fill: document.querySelector(".craft-bar-fill")?.style.width ?? "", stage: document.querySelector(".craft-stage")?.textContent ?? "" }));
  results.visibleLoadingCard = loading.text.includes("file 4 of 40") && loading.text.includes("figcraft.wasm") && loading.fill === "7%";
  results.noRawJsonInWindow = !loading.stage.includes('{"error"');
  await page.evaluate(() => window.__fakeCraft.gate.figcraft());
  await sleep(400);
  const running = await page.evaluate(() => ({ src: document.querySelector(".craft-frame")?.getAttribute("src") ?? "", footer: document.querySelector(".craft-status")?.textContent ?? "" }));
  results.windowShowsRunningBuild = running.src === "about:blank#figcraft-0.20.0" && running.footer.includes("0.20.0") && running.footer.includes("verified");

  await page.evaluate(() => window.__fakeCraft.set("figcraft", { pending: "0.20.1", latest: "0.20.1" }));
  await sleep(300);
  const offer = await page.evaluate(() => ({ footer: document.querySelector(".craft-status")?.textContent ?? "", indicator: document.querySelector(".craft-indicator")?.textContent ?? "", hidden: document.querySelector(".craft-indicator")?.hidden, toasts: [...document.querySelectorAll("#toasts .toast")].map((node) => node.textContent) }));
  results.updateOfferedWithoutReplacingBuild = offer.footer.includes("0.20.0 running") && offer.footer.includes("0.20.1") && running.src.endsWith("0.20.0");
  results.panelOffersSwitch = offer.hidden === false && offer.indicator.includes("switch now");
  results.toastOffersSwitch = offer.toasts.some((text) => text.includes("0.20.1") && text.includes("Switch now"));
  await page.evaluate(() => [...document.querySelectorAll(".toast-action")][0]?.click());
  await sleep(500);
  results.switchRunsAndWindowMovesToNewBuild = (await page.evaluate(() => window.__fakeCraft.calls.includes("switch:figcraft"))) && (await page.evaluate(() => document.querySelector(".craft-frame")?.getAttribute("src"))) === "about:blank#figcraft-0.20.1";

  await page.locator('.desk-icon[data-app="pdfcraft"]').dblclick();
  await sleep(500);
  const failed = await page.evaluate(() => [...document.querySelectorAll(".craft-failed")].map((node) => node.textContent).join(" "));
  results.failedLoadShowsReasonNotJson = failed.includes("could not be loaded") && failed.includes("sha256") && !failed.includes('{"error"');

  const files = await page.evaluate(() => ({ docx: window.webxfce.openFile("report.docx"), xlsx: window.webxfce.openFile("data.xlsx"), jpg: window.webxfce.openFile("photo.jpg") }));
  results.openFileByType = files.docx === "wordcraft" && files.xlsx === "gridcraft" && files.jpg === null;
  results.noPageErrors = errors.length === 0;
  if (errors.length) results.pageErrors = errors.slice(0, 3);
} catch (error) {
  results.error = String(error.message ?? error).slice(0, 300);
} finally {
  await browser?.close();
  server.kill("SIGTERM");
}
console.log(JSON.stringify(results, null, 1));
const bad = Object.entries(results).filter(([key, value]) => key !== "error" && key !== "pageErrors" && value !== true).map(([key]) => key);
process.exit(results.error || bad.length ? 1 : 0);
