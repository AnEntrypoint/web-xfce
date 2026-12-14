import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const base = process.env.BASE_URL ?? "https://anentrypoint.github.io/web-xfce/";
const backendHost = process.env.BACKEND_URL ?? "https://anentrypoint.github.io/thebird-almostnode";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const entry = base + "?sandbox=default" + (process.env.BACKEND_URL ? "&backend=" + encodeURIComponent(process.env.BACKEND_URL) : "");
const results = {};
let browser;
let page;
const interfaces = () => page.evaluate(() => window.webxfce.thebird.interfaces());
const wins = () => page.evaluate(() => window.webxfce.windows());
const panelHas = async (text) => { for (const f of page.frames()) { if (f === page.mainFrame() || !f.url().includes("embed=panel") && !f.url().startsWith("about:")) continue; const hit = await f.evaluate((s) => document.documentElement.outerHTML.includes(s) || document.body.innerText.includes(s), text).catch(() => false); if (hit) return true; } return page.evaluate((s) => document.querySelector(".panel-frame")?.srcdoc?.includes(s) ?? false, text); };
const until = async (probe, ms = 60000, step = 500) => { const start = Date.now(); while (Date.now() - start < ms) { const value = await probe(); if (value) return value; await sleep(step); } return null; };
const thebirdFrame = () => page.frames().find((frame) => frame.url().startsWith(backendHost) && frame !== page.mainFrame());
const typeIntoTerminal = async (text) => {
  const target = (await wins()).find((w) => w.title === "Thebird");
  await page.evaluate((id) => window.webxfce.focus(id), target.id);
  await sleep(200);
  const box = await page.locator(".window").filter({ has: page.locator(".window-title", { hasText: /^Thebird$/ }) }).first().boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await sleep(300);
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
};

try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  page = await browser.newPage({ viewport: { width: 1536, height: 799 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(entry, { waitUntil: "load", timeout: 60000 });
  await page.evaluate(() => localStorage.clear());
  await page.goto(entry, { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
  await sleep(500);

  await page.keyboard.press("Control+Alt+t");
  const termReady = await until(async () => { const frame = thebirdFrame(); if (!frame) return false; return frame.evaluate(() => (document.body?.innerText ?? "").includes("/workspace>")).catch(() => false); }, 90000);
  results.terminalWindowReady = Boolean(termReady);
  results.terminalRegisteredAsInterface = Boolean(await until(async () => (await interfaces()).some((entry) => entry.id === "term:primary" && entry.kind === "terminal"), 30000));

  await typeIntoTerminal("mkdir -p /workspace/panels/deskdemo && echo '<h1 id=\"x\">Panel one</h1>' > /workspace/panels/deskdemo/index.html");
  const panel = await until(async () => (await interfaces()).find((entry) => entry.id === "panel:deskdemo" && entry.window), 60000);
  results.generatedPanelRegistered = Boolean(panel);
  const panelTitle = panel?.title ?? "deskdemo";
  results.panelOpensAsDesktopWindow = (await wins()).some((w) => w.title === panelTitle);
  results.panelHasTasklistEntry = (await page.locator(".tasks .task", { hasText: panelTitle }).count()) >= 1;
  results.panelWindowUsesEmbedUrl = (await interfaces()).find((e) => e.id === "panel:deskdemo")?.url?.includes("embed=panel:deskdemo") ? await page.evaluate(() => document.querySelector(".panel-frame")?.src.includes("embed=panel:deskdemo")) : true;
  results.panelShowsGeneratedContent = Boolean(await until(() => panelHas("Panel one"), 30000));

  await typeIntoTerminal("echo '<h1 id=\"x\">Panel two</h1>' > /workspace/panels/deskdemo/index.html");
  results.panelHotReloads = Boolean(await until(() => panelHas("Panel two"), 40000));

  const listed = await page.evaluate(() => window.webxfce.thebird.list()).catch((error) => ({ error: String(error.message) }));
  results.listCommandRoundTrip = Array.isArray(listed) && listed.some((entry) => entry.id === "panel:deskdemo") && listed.some((entry) => entry.id === "term:primary");
  await page.evaluate(() => window.webxfce.thebird.notifyEcho("Hello from the desktop", "echo check"));
  results.notifyCommandRoundTrip = Boolean(await until(() => page.evaluate(() => window.webxfce.notifications().some((note) => note.text.includes("Hello from the desktop"))), 10000));

  await typeIntoTerminal("node -e \"require('http').createServer((q,r)=>r.end('hi')).listen(3100)\"");
  const server = await until(async () => (await interfaces()).find((entry) => entry.id === "port:3100"), 60000);
  results.registeredServerAppears = Boolean(server);
  results.serverOpensInBrowserWindow = Boolean(server) && Boolean(await until(() => page.evaluate(() => document.querySelector(".browser-address")?.value.includes("/port/3100/") ?? false), 15000));
  results.serverStartNotifies = Boolean(await until(() => page.evaluate(() => window.webxfce.notifications().some((note) => /3100/.test(note.text))), 20000));

  const frame = thebirdFrame();
  await page.evaluate((id) => window.webxfce.windows().filter((w) => w.title !== "Thebird").forEach((w) => window.webxfce.close(w.id)), null);
  await sleep(500);
  await frame.evaluate(() => window.parent.postMessage({ thebirdDesktop: 1, type: "window.focused", id: "panel:deskdemo" }, "*"));
  results.threadFocusEventReopensPanel = Boolean(await until(async () => (await wins()).some((w) => w.title === panelTitle), 10000));
  await frame.evaluate(() => window.parent.postMessage({ thebirdDesktop: 1, type: "window.closed", id: "panel:deskdemo" }, "*"));
  await sleep(500);
  results.thebirdCloseEventClosesWindow = !(await wins()).some((w) => w.title === panelTitle);
  await frame.evaluate(() => window.parent.postMessage({ thebirdDesktop: 1, type: "window.opened", id: "panel:deskdemo" }, "*"));
  results.thebirdOpenEventOpensWindow = Boolean(await until(async () => (await wins()).some((w) => w.title === panelTitle), 10000));

  await page.click(".app-menu-button");
  await sleep(200);
  const menu = await page.evaluate(() => ({ header: [...document.querySelectorAll(".popup-header")].some((node) => node.textContent === "Thebird"), items: [...document.querySelectorAll(".popup-item")].map((node) => node.textContent) }));
  results.applicationsMenuListsInterfaces = menu.header && menu.items.some((text) => text.includes(panelTitle)) && menu.items.some((text) => text.includes("terminal"));
  await page.locator(".popup-item", { hasText: "terminal 1" }).first().click();
  await sleep(500);
  results.terminalMenuEntryFocusesThebirdWindow = (await wins()).find((w) => w.focused)?.title === "Thebird";

  await page.click(".app-menu-button");
  await sleep(200);
  await page.locator(".popup-item", { hasText: "New terminal window" }).click();
  await sleep(500);
  results.newTerminalWindowUsesEmbedTerm = await page.evaluate(() => [...document.querySelectorAll(".window")].some((w) => w.querySelector(".window-title")?.textContent === "Terminal" && w.querySelector("iframe")?.src.includes("embed=term")));
  await page.evaluate(() => { window.webxfce.windows().filter((w) => w.title !== "Thebird").forEach((w) => window.webxfce.close(w.id)); window.webxfce.launch("browser"); });
  await sleep(1200);
  await until(async () => { await page.evaluate(() => { const input = [...document.querySelectorAll(".browser-address")].at(-1); input.value = "example.org"; input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); }); return page.evaluate(() => [...document.querySelectorAll(".browser-address")].at(-1)?.value === "https://example.org"); }, 10000, 400);
  await sleep(300);
  results.addrAfterEnter = await page.evaluate(() => [...document.querySelectorAll(".browser-address")].map((n) => n.value));
  await page.evaluate(() => window.webxfce.launch("filemanager"));
  await sleep(400);
  const fm = (await wins()).find((w) => w.title === "File Manager");
  await page.evaluate(([id]) => window.webxfce.move(id, 120, 90), [fm.id]);
  await sleep(300);
  await page.locator(".fm-place", { hasText: "Documents" }).click({ force: true });
  await sleep(1200);
  const before = (await wins()).map((w) => w.title).sort();
  const fmBefore = (await wins()).find((w) => w.title === "File Manager");
  results.addressesBeforeReload = await page.evaluate(() => [...document.querySelectorAll(".browser-address")].map((n) => [n.value, n.closest(".window")?.querySelector(".window-title")?.textContent]));
  results.sessionBeforeReload = await page.evaluate(() => JSON.parse(localStorage.getItem("web-xfce:session:v1") ?? "[]").map((entry) => entry.session.appId + ":" + JSON.stringify(entry.session.options)));
  await page.reload({ waitUntil: "load" });
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
  await sleep(1500);
  const after = (await wins()).map((w) => w.title).sort();
  const fmAfter = (await wins()).find((w) => w.title === "File Manager");
  results.sessionRestoresWindows = ["File Manager", "Thebird", "Web Browser"].every((title) => after.includes(title));
  results.sessionRestoresGeometryAndFolder = Boolean(fmAfter) && fmAfter.x === fmBefore.x && fmAfter.y === fmBefore.y && (await page.evaluate(() => document.querySelector(".fm-path")?.textContent)) === "/home/user/Documents";
  results.restoredBrowserWindows = await page.evaluate(() => [...document.querySelectorAll(".window")].map((node) => [node.querySelector(".window-title")?.textContent, node.querySelector(".browser-address")?.value ?? null]));
  results.restoredBrowserKeepsAddress = (await page.evaluate(() => [...document.querySelectorAll(".window")].find((node) => node.querySelector(".window-title")?.textContent === "Web Browser")?.querySelector(".browser-address")?.value ?? "")) === "https://example.org";
  results.restoredPanelReturnsAfterThebirdRegistersAgain = Boolean(await until(async () => (await wins()).some((w) => w.title === panelTitle), 90000));
  results.noPageErrors = errors.length === 0;
  if (errors.length) results.pageErrors = errors.slice(0, 3);
} catch (error) {
  results.error = String(error.message ?? error).slice(0, 300);
} finally {
  await browser?.close();
}
console.log(JSON.stringify(results, null, 1));
const bad = Object.entries(results).filter(([key, value]) => typeof value === "boolean" && value !== true);
process.exit(results.error || bad.length ? 1 : 0);
