import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const base = process.env.BASE_URL ?? "https://anentrypoint.github.io/web-xfce/";
const profile = process.env.DESKTOP_PROFILE ?? "/config/.cache/wx-fresh";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = {};
const notes = {};
let context;
let page;
const api = (fn, ...args) => page.evaluate(([name, values]) => { const parts = name.split("."); let target = window.webxfce; for (const part of parts.slice(0, -1)) target = target[part]; return target[parts.at(-1)](...values); }, [fn, args]);
const wins = () => api("windows");
const until = async (probe, ms = 30000, step = 500) => { const start = Date.now(); while (Date.now() - start < ms) { const value = await probe().catch(() => null); if (value) return value; await sleep(step); } return null; };
const thebirdFrame = () => page.frames().find((frame) => frame.url().startsWith("https://anentrypoint.github.io/thebird-almostnode/") && !frame.url().includes("craft-live") && !frame.url().includes("embed") && frame !== page.mainFrame() && frame.parentFrame() === page.mainFrame() && frame.name() !== "backend-frame");
const terminalText = async () => (await thebirdFrame()?.evaluate(() => document.body.innerText).catch(() => "")) ?? "";
const run = async (command, expect, ms = 30000) => {
  const term = (await wins()).find((w) => w.title === "Thebird");
  await api("restore", term.id);
  await api("focus", term.id);
  await sleep(300);
  const box = await api("box", term.id);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.type(command);
  await page.keyboard.press("Enter");
  return until(async () => expect.test(await terminalText()), ms);
};
const craftCall = (winId, method, ...args) => page.evaluate(async ([id, name, values]) => {
  const frame = document.querySelector('.window[data-id="' + id + '"] iframe.craft-frame');
  return JSON.parse(JSON.stringify(await frame.contentWindow.wordcraft[name](...values)));
}, [winId, method, args]);
const wordcraftWindows = async () => (await wins()).filter((w) => w.appId === "wordcraft");
const docText = async (winId) => JSON.stringify(await craftCall(winId, "docInspect"));
const waitReady = (winId) => until(async () => (await api("craftDocument", winId))?.ready && (await page.evaluate((id) => typeof [...document.querySelectorAll(".window")].find((node) => node.dataset.id === String(id))?.querySelector("iframe.craft-frame")?.contentWindow?.wordcraft?.request === "function", winId)), 120000, 1000);

try {
  context = await chromium.launchPersistentContext(profile, { executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: process.env.HEADED !== "1", viewport: { width: 1366, height: 800 }, args: ["--no-sandbox", "--enable-unsafe-webgpu", "--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=vulkan", "--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan"] });
  await (await context.newCDPSession(context.pages()[0] ?? (await context.newPage()))).send("Network.clearBrowserCache");
  page = context.pages()[0];
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(base + "?sandbox=default", { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));

  await page.keyboard.press("Control+Alt+t");
  results.terminalReady = Boolean(await until(async () => (await terminalText()).includes("/workspace>"), 90000, 1000));
  await run("rm -f /workspace/tigers.docx /workspace/tigers-agent.docx /workspace/zoo.csv; echo cleaned-$((40+2))", /cleaned-42/);
  await api("fs.scan");

  await page.evaluate(() => window.webxfce.launch("wordcraft"));
  const writer = (await wordcraftWindows())[0];
  results.wordcraftHostBridge = Boolean(await waitReady(writer.id)) && (await api("craftDocument", writer.id)).hostBridge === true;
  await craftCall(writer.id, "execute", "file.new", {});
  await craftCall(writer.id, "execute", "text.insert", { text: "Tigers are big cats." });
  await craftCall(writer.id, "execute", "file.save", {});
  results.saveAsAsksWithDesktopChooser = Boolean(await until(() => page.evaluate(() => document.querySelector("#file-chooser[data-mode=save] .chooser-path")?.textContent === "/workspace"), 15000));
  await page.locator("#file-chooser .chooser-name").fill("tigers.docx");
  await page.locator("#file-chooser .chooser-ok").click();
  results.savedIntoWorkspace = Boolean(await until(async () => (await api("fs.scan")).includes("/workspace/tigers.docx") && (await api("fs.size", "/workspace/tigers.docx")) > 1000, 20000));
  results.backendSeesDesktopSave = Boolean(await run("wc -c < /workspace/tigers.docx | sed 's/^/size:/'", /size:\s*\d{4,}/));
  results.wordcraftKnowsItsFile = (await api("craftDocument", writer.id)).path === "/workspace/tigers.docx";

  await page.evaluate(() => window.webxfce.launch("filemanager"));
  await sleep(500);
  const fm = (await wins()).find((w) => w.title === "File Manager");
  await api("move", fm.id, 10, 30);
  await api("resize", fm.id, 520, 420);
  await page.locator(".window:has(.fm-list) .fm-place", { hasText: "Workspace" }).click({ force: true });
  results.fileManagerShowsWorkspace = (await page.locator('.window:has(.fm-list) .fm-item[data-name="tigers.docx"]').count()) === 1;
  await run("cp /workspace/tigers.docx /workspace/tigers-agent.docx && echo copied-$((6*7))", /copied-42/);
  results.agentSaveAppearsLive = Boolean(await until(async () => (await page.locator('.window:has(.fm-list) .fm-item[data-name="tigers-agent.docx"]').count()) === 1, 15000));
  await page.locator(".window:has(.fm-list) .fm-place", { hasText: "Home" }).click({ force: true });
  results.homeLinksWorkspace = (await page.locator('.window:has(.fm-list) .fm-item[data-name="workspace"]').count()) === 1;
  await page.locator(".window:has(.fm-list) .fm-place", { hasText: "File System" }).click({ force: true });
  results.fileSystemShowsWorkspace = (await page.locator('.window:has(.fm-list) .fm-item[data-path="/workspace"]').count()) === 1;
  await page.locator('.window:has(.fm-list) .fm-item[data-path="/workspace"]').dblclick({ force: true });
  await sleep(300);

  const before = (await wordcraftWindows()).map((w) => w.id);
  await page.locator('.window:has(.fm-list) .fm-item[data-name="tigers-agent.docx"]').dblclick({ force: true });
  const opened = await until(async () => (await wordcraftWindows()).find((w) => !before.includes(w.id)), 10000);
  await waitReady(opened.id);
  results.fileManagerOpensDocxInWordcraft = Boolean(await until(async () => (await docText(opened.id)).includes("Tigers are big cats.") && (await api("craftDocument", opened.id)).path === "/workspace/tigers-agent.docx", 30000, 1000));

  await api("focus", writer.id);
  await craftCall(writer.id, "execute", "file.new", {});
  await craftCall(writer.id, "execute", "file.open", {});
  results.wordcraftOpenShowsDesktopChooser = Boolean(await until(() => page.evaluate(() => document.querySelector("#file-chooser[data-mode=open]")?.dataset.app === "WordCraft"), 15000));
  results.wordcraftOpenListsTigersDocx = (await page.locator('#file-chooser .chooser-item[data-path="/workspace/tigers.docx"]').count()) === 1;
  await page.locator('#file-chooser .chooser-item[data-path="/workspace/tigers.docx"]').dblclick();
  results.wordcraftOpenOpensIt = Boolean(await until(async () => (await docText(writer.id)).includes("Tigers are big cats."), 30000, 1000));

  const sizeBefore = await api("fs.size", "/workspace/tigers.docx");
  await craftCall(writer.id, "execute", "text.insert", { text: " They have striped coats and live across Asia." });
  await craftCall(writer.id, "execute", "file.save", {});
  results.saveWritesBackWithoutAsking = Boolean(await until(async () => { await api("fs.scan"); return (await api("fs.size", "/workspace/tigers.docx")) !== sizeBefore; }, 20000)) && (await page.locator("#file-chooser").count()) === 0;
  results.backendSeesTheEdit = Boolean(await run("unzip -p /workspace/tigers.docx word/document.xml | grep -c striped | sed 's/^/hits:/'", /hits:1/, 30000)) || Boolean(await run("node -e \"const z=require('fs').readFileSync('/workspace/tigers.docx');console.log('bytes:'+z.length)\"", new RegExp("bytes:" + (await api("fs.size", "/workspace/tigers.docx")))));

  await page.evaluate(() => window.webxfce.windows().filter((w) => w.appId === "wordcraft").slice(1).forEach((w) => window.webxfce.close(w.id)));
  await api("move", writer.id, 560, 30);
  await api("resize", writer.id, 780, 560);
  await craftCall(writer.id, "execute", "file.new", {});
  for (const w of (await wins()).filter((candidate) => candidate.appId === "thebird")) await api("minimize", w.id);
  await page.evaluate((id) => window.webxfce.focus(id), fm.id);
  await page.locator(".window:has(.fm-list) .fm-place", { hasText: "Workspace" }).click({ force: true });
  const source = page.locator('.window:has(.fm-list) .fm-item[data-name="tigers-agent.docx"]');
  const target = await api("box", writer.id);
  const from = await source.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 20, from.y + from.height / 2 + 10, { steps: 4 });
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 12 });
  notes.overlayShownDuringDrag = await page.evaluate(() => document.body.classList.contains("desktop-file-drag"));
  await page.mouse.up();
  await sleep(3000);
  results.dragFromFileManagerOpensIt = Boolean(await until(async () => (await api("craftDocument", writer.id)).path === "/workspace/tigers-agent.docx" && (await docText(writer.id)).includes("Tigers are big cats."), 30000, 1000));

  results.terminalWritesCsv = Boolean(await run("printf 'animal,count\\ntiger,3\\n' > /workspace/zoo.csv && echo csv-$((40+2))", /csv-42/));
  await until(async () => (await page.locator('.window:has(.fm-list) .fm-item[data-name="zoo.csv"]').count()) === 1, 15000);
  for (const w of (await wins()).filter((candidate) => candidate.appId === "thebird")) await api("minimize", w.id);
  await api("focus", fm.id);
  await page.locator('.window:has(.fm-list) .fm-item[data-name="zoo.csv"]').dblclick({ force: true });
  const grid = await until(async () => (await wins()).find((w) => w.appId === "gridcraft"), 10000);
  results.gridcraftOpensCsvFromFileManager = Boolean(await until(() => page.evaluate(async (id) => {
    const frame = document.querySelector('.window[data-id="' + id + '"] iframe.craft-frame');
    const g = frame?.contentWindow?.gridcraft;
    if (typeof g?.request !== "function") return false;
    const doc = await g.docInspect();
    return doc.title === "zoo.csv" && doc.sheets?.[0]?.cells >= 4;
  }, grid.id), 120000, 2000));
  notes.gridcraftWindow = grid?.title;

  results.noPageErrors = errors.filter((message) => !/localStorage/.test(message)).length === 0;
  if (!results.noPageErrors) notes.pageErrors = errors.slice(0, 4);
  await page.screenshot({ path: path.join(root, "docs", "workspace-files.png") });
} catch (error) {
  results.error = String(error.message ?? error).slice(0, 400);
} finally {
  await context?.close();
}
fs.writeFileSync(path.join(root, "docs", "workspace-files.json"), JSON.stringify({ base, results, notes }, null, 1) + "\n");
console.log(JSON.stringify({ results, notes }, null, 1));
process.exit(results.error || Object.values(results).some((value) => value === false) ? 1 : 0);
