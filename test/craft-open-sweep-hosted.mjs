import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const base = process.env.BASE_URL ?? "https://anentrypoint.github.io/web-xfce/";
const APPS = (process.env.APPS ?? "cadcraft,deckcraft,designcraft,effectcraft,figcraft,filmcraft,gridcraft,lightcraft,pdfcraft,photocraft,soundcraft,vectorcraft,wordcraft").split(",");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const report = {};
const context = await chromium.launchPersistentContext(process.env.DESKTOP_PROFILE ?? "/config/.cache/wx-fresh", { executablePath: "/data/cache/bin/chromium", headless: process.env.HEADED !== "1", viewport: { width: 1366, height: 800 }, args: ["--no-sandbox", "--enable-unsafe-webgpu", "--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=vulkan", "--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan"] });
const page = context.pages()[0];
await (await context.newCDPSession(page)).send("Network.clearBrowserCache");
await page.goto(base + "?sandbox=default", { waitUntil: "load" });
await page.waitForFunction(() => Boolean(window.webxfce));
for (const app of APPS) {
  const entry = (report[app] = {});
  const started = Date.now();
  await page.evaluate(() => { window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)); document.getElementById("file-chooser")?.remove(); });
  await page.evaluate((id) => window.webxfce.launch(id), app);
  const win = (await page.evaluate(() => window.webxfce.windows()))[0];
  for (let i = 0; i < 90; i++) {
    await sleep(1000);
    const state = await page.evaluate((id) => window.webxfce.craftDocument(id), win.id);
    if (state?.hostBridge) break;
  }
  const state = await page.evaluate((id) => window.webxfce.craftDocument(id), win.id);
  entry.hostBridge = Boolean(state?.hostBridge);
  entry.pickerPatched = await page.evaluate((id) => { try { return Boolean(document.querySelector('.window[data-id="' + id + '"] iframe.craft-frame')?.contentWindow?.__webxfceFiles); } catch { return false; } }, win.id);
  const opener = await page.evaluate(async ([id, name]) => {
    const g = document.querySelector('.window[data-id="' + id + '"] iframe.craft-frame')?.contentWindow?.[name];
    if (typeof g?.commands !== "function") return { command: null, reason: "no command API" };
    const list = await g.commands();
    const ids = (Array.isArray(list) ? list : list.commands ?? []).filter((c) => c.enabled !== false).map((c) => c.id);
    const command = ["file.open", "file.openDialog", "doc.open", "project.open", "app.open", "session.open", "file.import"].find((candidate) => ids.includes(candidate)) ?? ids.find((candidate) => /^(file|doc|project|session)\.open$/.test(candidate)) ?? ids.find((candidate) => /\.open$/.test(candidate) && !/recent|sample|folder/.test(candidate));
    if (!command) return { command: null, reason: "no open command among " + ids.length };
    try { await Promise.race([g.execute(command, {}), new Promise((resolve) => setTimeout(resolve, 8000))]); } catch (error) { return { command, error: String(error.message).slice(0, 120) }; }
    return { command };
  }, [win.id, app]).catch((error) => ({ command: null, error: String(error.message).slice(0, 120) }));
  Object.assign(entry, opener);
  if (opener.command) {
    let shown = false;
    for (let i = 0; i < 20 && !shown; i++) { await sleep(500); shown = await page.evaluate(() => document.querySelector("#file-chooser[data-mode=open]") !== null); }
    entry.openUsesDesktopChooser = shown;
    entry.chooserShowsWorkspace = shown && (await page.evaluate(() => document.querySelector("#file-chooser .chooser-path")?.textContent)) === "/workspace";
  }
  if (!entry.openUsesDesktopChooser) {
    await page.evaluate(() => document.getElementById("file-chooser")?.remove());
    const box = await page.evaluate((id) => window.webxfce.box(id), win.id);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await sleep(500);
    await page.keyboard.press("Control+o");
    let shown = false;
    for (let i = 0; i < 16 && !shown; i++) { await sleep(500); shown = await page.evaluate(() => document.querySelector("#file-chooser[data-mode=open]") !== null); }
    entry.ctrlOUsesDesktopChooser = shown;
    if (shown) entry.chooserShowsWorkspace = (await page.evaluate(() => document.querySelector("#file-chooser .chooser-path")?.textContent)) === "/workspace";
  }
  entry.ok = Boolean(entry.openUsesDesktopChooser || entry.ctrlOUsesDesktopChooser);
  entry.seconds = Math.round((Date.now() - started) / 1000);
  console.log(app, JSON.stringify(entry));
}
await context.close();
fs.writeFileSync(path.join(root, "docs", "craft-open-sweep.json"), JSON.stringify(report, null, 1) + "\n");
process.exit(0);
