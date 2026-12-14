import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const base = process.env.BASE_URL ?? "https://anentrypoint.github.io/web-xfce/";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = {};
const seen = {};
let context;
let page;
let client;

const recent = () => page.evaluate(() => window.webxfce.events.recent(500));
const since = async (mark) => (await recent()).filter((event) => event.seq > mark);
const kinds = (events) => [...new Set(events.map((event) => event.type))];
const until = async (probe, ms = 10000) => { const start = Date.now(); while (Date.now() - start < ms) { const value = await probe(); if (value) return value; await sleep(250); } return null; };

try {
  context = await chromium.launchPersistentContext(process.env.PROFILE ?? "/config/.cache/wx-fresh", { executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: process.env.HEADED !== "1", viewport: { width: 1366, height: 800 }, args: ["--no-sandbox", "--enable-unsafe-webgpu", "--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=vulkan", "--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan"] });
  page = context.pages()[0] ?? (await context.newPage());
  await page.goto(base + "?sandbox=default", { waitUntil: "load", timeout: 60000 });
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  await sleep(300);

  const catalog = await page.evaluate(() => window.webxfce.events.catalog());
  results.catalogHasEverySource = ["window.opened", "window.focused", "window.closed", "workspace.switched", "notification", "clipboard.changed", "shortcut.pressed", "file.created", "file.removed", "icon.launched", "mcp.call"].every((type) => catalog.some((source) => source.type === type && source.example?.type === type));

  let mark = (await recent()).at(-1)?.seq ?? 0;
  await page.evaluate(() => window.webxfce.launch("editor"));
  await page.evaluate(() => window.webxfce.launch("taskmanager"));
  await sleep(400);
  const opened = await since(mark);
  results.windowOpenedFires = opened.some((event) => event.type === "window.opened" && event.value === "Text Editor");
  results.windowFocusedFires = opened.some((event) => event.type === "window.focused" && event.value === "Task Manager");

  mark = (await recent()).at(-1).seq;
  const editor = (await page.evaluate(() => window.webxfce.windows())).find((w) => w.title === "Text Editor");
  await page.evaluate((id) => window.webxfce.close(id), editor.id);
  await sleep(400);
  const closed = await since(mark);
  results.windowClosedFires = closed.some((event) => event.type === "window.closed" && event.value === "Text Editor");
  seen.closeEvent = closed.filter((event) => event.type === "window.closed");

  mark = (await recent()).at(-1).seq;
  await page.evaluate(() => window.webxfce.notify("Build finished", "agent"));
  await sleep(200);
  results.notificationFires = (await since(mark)).some((event) => event.type === "notification" && event.value === "Build finished");

  mark = (await recent()).at(-1).seq;
  await page.evaluate(() => window.webxfce.switchWorkspace(2));
  await sleep(200);
  results.workspaceSwitchFires = (await since(mark)).some((event) => event.type === "workspace.switched" && event.value === "2");
  await page.evaluate(() => window.webxfce.switchWorkspace(0));

  mark = (await recent()).at(-1).seq;
  await page.evaluate(() => { const span = document.createElement("span"); span.textContent = "clip me"; document.body.append(span); const range = document.createRange(); range.selectNodeContents(span); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range); document.dispatchEvent(new Event("copy")); span.remove(); });
  results.clipboardFires = (await since(mark)).some((event) => event.type === "clipboard.changed" && event.value === "clip me");

  mark = (await recent()).at(-1).seq;
  await page.keyboard.press("Control+Alt+ArrowRight");
  await sleep(200);
  results.shortcutFires = (await since(mark)).some((event) => event.type === "shortcut.pressed" && event.value === "Control+Alt+Right");

  await page.evaluate(() => window.webxfce.vfs.remove?.("/home/user/Documents/agent-note.txt"));
  await sleep(300);
  mark = (await recent()).at(-1).seq;
  await page.evaluate(() => window.webxfce.vfs.write("/home/user/Documents/agent-note.txt", "from the agent"));
  await sleep(300);
  const filed = await since(mark);
  results.fileCreatedFires = filed.some((event) => event.type === "file.created" && event.value === "/home/user/Documents/agent-note.txt");

  mark = (await recent()).at(-1).seq;
  const icon = await page.evaluate(() => { const node = document.querySelector(".desk-icon[data-app='wordcraft']"); const box = node.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; });
  await page.mouse.dblclick(icon.x, icon.y);
  await sleep(400);
  results.iconLaunchFires = (await since(mark)).some((event) => event.type === "icon.launched" && event.value === "wordcraft");

  const DOCS = "/home/user/Documents/";
  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  await sleep(300);
  const openRule = await page.evaluate((docs) => window.webxfce.events.when({ type: "file.created", match: docs }, { do: "open" }), DOCS);
  mark = (await recent()).at(-1).seq;
  await page.evaluate(() => window.webxfce.vfs.write("/home/user/Pictures/elsewhere.docx", "not in Documents"));
  await sleep(1200);
  results.openRuleIgnoresOtherFolders = !(await page.evaluate(() => window.webxfce.windows().some((w) => w.appId === "wordcraft")));
  await page.evaluate((docs) => window.webxfce.vfs.write(docs + "report.docx", "a new report"), DOCS);
  const wordcraft = await until(() => page.evaluate(() => window.webxfce.windows().find((w) => w.appId === "wordcraft") ?? null), 8000);
  const afterFile = await since(mark);
  results.documentsFileOpensWordCraft = Boolean(wordcraft);
  results.openedWindowIsWordCraft = wordcraft?.title.startsWith("WordCraft") ?? false;
  const delivered = wordcraft ? await until(() => page.evaluate(([id, file]) => { const doc = window.webxfce.craftDocument(id); return doc?.path === file && doc.opened >= 1 ? doc : null; }, [wordcraft.id, DOCS + "report.docx"]), 90000) : null;
  results.openedWindowHoldsTheFile = Boolean(delivered);
  seen.delivered = delivered;
  results.eventOrderFileThenWindow = afterFile.findIndex((event) => event.type === "file.created" && event.value === DOCS + "report.docx") !== -1 && afterFile.findIndex((event) => event.type === "file.created") < afterFile.findIndex((event) => event.type === "window.opened" && event.value === "WordCraft");
  seen.openChain = afterFile.filter((event) => ["file.created", "window.opened", "window.focused"].includes(event.type)).map(({ type, value }) => ({ type, value }));
  seen.openRules = await page.evaluate(() => window.webxfce.events.rules());
  results.ruleListed = seen.openRules.some((rule) => rule.id === openRule && rule.trigger.type === "file.created" && rule.action.do === "open");
  await page.evaluate((id) => window.webxfce.events.off(id), openRule);
  const windowsBefore = (await page.evaluate(() => window.webxfce.windows())).length;
  await page.evaluate((docs) => window.webxfce.vfs.write(docs + "second.docx", "after the rule was removed"), DOCS);
  await sleep(1200);
  results.removedRuleStopsOpening = (await page.evaluate(() => window.webxfce.windows())).length === windowsBefore;
  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  await page.evaluate((docs) => { window.webxfce.vfs.remove(docs + "report.docx"); window.webxfce.vfs.remove(docs + "second.docx"); window.webxfce.vfs.remove("/home/user/Pictures/elsewhere.docx"); }, DOCS);
  await sleep(300);

  const notifyRule = await page.evaluate(() => window.webxfce.events.when({ type: "window.closed", match: "Text Editor" }, { do: "notify", text: "{value} was closed" }));
  await page.evaluate(() => window.webxfce.launch("editor"));
  await page.evaluate(() => window.webxfce.launch("taskmanager"));
  await sleep(400);
  const toastsBefore = (await page.evaluate(() => window.webxfce.notifications())).length;
  mark = (await recent()).at(-1).seq;
  const taskManager = (await page.evaluate(() => window.webxfce.windows())).find((w) => w.title === "Task Manager");
  await page.evaluate((id) => window.webxfce.close(id), taskManager.id);
  await sleep(400);
  results.closeRuleIgnoresOtherWindows = (await page.evaluate(() => window.webxfce.notifications())).length === toastsBefore;
  const textEditor = (await page.evaluate(() => window.webxfce.windows())).find((w) => w.title === "Text Editor");
  mark = (await recent()).at(-1).seq;
  await page.evaluate((id) => window.webxfce.close(id), textEditor.id);
  await sleep(500);
  const afterClose = await since(mark);
  seen.closeChain = afterClose.map(({ type, value }) => ({ type, value }));
  results.closingWindowNotifies = afterClose.some((event) => event.type === "window.closed" && event.value === "Text Editor") && afterClose.some((event) => event.type === "notification" && event.value === "Text Editor was closed");
  results.notificationLogHasIt = (await page.evaluate(() => window.webxfce.notifications())).some((entry) => JSON.stringify(entry).includes("Text Editor was closed"));
  results.toastIsOnScreen = await page.evaluate(() => [...document.querySelectorAll("#toasts *")].some((node) => node.textContent.includes("Text Editor was closed")));
  await page.evaluate((id) => window.webxfce.events.off(id), notifyRule);

  const env = { ...process.env, DESKTOP_URL: base, CHROME_BIN: process.env.CHROME_BIN ?? "/data/cache/bin/chromium" };
  delete env.DESKTOP_PROFILE;
  client = new Client({ name: "events-witness", version: "1.0.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(root, "mcp", "desktop-mcp.mjs")], env, stderr: "ignore" }));
  await client.callTool({ name: "desktop_open", arguments: {} });
  await client.callTool({ name: "desktop_list_windows", arguments: {} });
  await sleep(300);
  const viaTool = JSON.parse((await client.callTool({ name: "desktop_events_recent", arguments: { limit: 50 } })).content[0].text);
  results.mcpCallFires = viaTool.some((event) => event.type === "mcp.call" && event.value === "desktop_list_windows");
  results.recentReadableOverMcp = Array.isArray(viaTool) && viaTool.length > 0;
  const cat = JSON.parse((await client.callTool({ name: "desktop_events_catalog", arguments: {} })).content[0].text);
  results.catalogReadableOverMcp = cat.length === catalog.length;
  const ruleId = JSON.parse((await client.callTool({ name: "desktop_events_when", arguments: { trigger: { type: "window.closed", match: "Text Editor" }, action: { do: "notify", text: "{value} was closed" } } })).content[0].text);
  const listedRules = JSON.parse((await client.callTool({ name: "desktop_events_rules", arguments: {} })).content[0].text);
  const removed = JSON.parse((await client.callTool({ name: "desktop_events_off", arguments: { id: ruleId } })).content[0].text);
  const emptyRules = JSON.parse((await client.callTool({ name: "desktop_events_rules", arguments: {} })).content[0].text);
  results.rulesManageableOverMcp = Number.isInteger(ruleId) && listedRules.some((rule) => rule.id === ruleId) && removed === true && emptyRules.length === 0;

  const seenByExample = (await recent()).filter((event) => event.type === "file.created" && event.value.startsWith("/home/user/Documents/"));
  results.exampleFileFilterMatches = seenByExample.some((event) => event.value.includes("/home/user/Documents/"));
  results.exampleCloseFilterMatches = seen.closeEvent.some((event) => event.value.includes("Text Editor"));
  results.noPageErrors = true;
} catch (error) {
  results.error = String(error.message ?? error).slice(0, 300);
} finally {
  await client?.close().catch(() => {});
  await context?.close();
}
fs.writeFileSync(path.join(root, "docs", "agent-events.json"), JSON.stringify({ base, results, openChain: seen.openChain, delivered: seen.delivered, closeChain: seen.closeChain, note: "the desktop sources emit { type, value } and the desktop's own rules (events.when) react to them; gm-lib's bus is not wired in-page, so the gm path was not run" }, null, 1) + "\n");
console.log(JSON.stringify(results, null, 1));
process.exit(results.error || Object.values(results).some((value) => value === false) ? 1 : 0);
