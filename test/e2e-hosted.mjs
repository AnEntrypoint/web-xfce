import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const desktopUrl = process.env.DESKTOP_URL ?? "https://anentrypoint.github.io/web-xfce/";
const shotDir = path.join(root, "docs", "e2e");
fs.mkdirSync(shotDir, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const report = { desktopUrl, steps: {}, screenshots: [] };
const step = (name, value) => { report.steps[name] = value === true; };
const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(root, "mcp", "desktop-mcp.mjs")], env: { ...process.env, DESKTOP_URL: desktopUrl, CHROME_BIN: process.env.CHROME_BIN ?? "/data/cache/bin/chromium" }, stderr: "ignore" });
const client = new Client({ name: "e2e", version: "1.0.0" });
const call = async (name, args = {}) => client.callTool({ name, arguments: args });
const json = async (name, args = {}) => JSON.parse((await call(name, args)).content[0].text);
const resource = async (uri) => JSON.parse((await client.readResource({ uri })).contents[0].text);
const until = async (probe, ms = 60000) => { const start = Date.now(); while (Date.now() - start < ms) { const value = await probe(); if (value) return value; await sleep(700); } return null; };
const shot = async (name) => {
  const result = await call("desktop_screenshot");
  const file = path.join(shotDir, name + ".png");
  fs.writeFileSync(file, Buffer.from(result.content[0].data, "base64"));
  report.screenshots.push(path.relative(root, file));
};
const find = (node, test) => { if (!node) return null; if (test(node)) return node; for (const child of node.children ?? []) { const hit = find(child, test); if (hit) return hit; } return null; };
const runInTerminal = async (terminal, command, expect, ms = 40000) => {
  await call("desktop_focus", { id: terminal.id });
  await call("desktop_click", { window: terminal.id, x: Math.round(terminal.width / 2), y: Math.round(terminal.height / 2) });
  await call("desktop_type", { window: terminal.id, text: command });
  await call("desktop_key", { window: terminal.id, key: "Enter" });
  return until(async () => { const read = await json("desktop_read_window", { id: terminal.id }); return expect.test(read.frameText ?? "") ? read.frameText : null; }, ms);
};

try {
  await client.connect(transport);
  await call("desktop_open");
  await shot("01-desktop");
  step("desktopOpens", (await json("desktop_list_apps")).length > 10);

  const terminal = (await json("desktop_launch", { app: "thebird" })).windows[0];
  step("terminalWindowOpens", Boolean(terminal));
  await until(async () => (await json("desktop_read_window", { id: terminal.id })).frameText?.includes("/workspace>"), 90000);
  const out = await runInTerminal(terminal, "echo e2e-$((6*7))", /^e2e-42$/m);
  step("terminalRunsCommand", Boolean(out));
  await shot("02-terminal");

  const written = await runInTerminal(terminal, "echo hello-from-e2e > /workspace/e2e.txt && cat /workspace/e2e.txt", /^hello-from-e2e$/m);
  step("terminalWritesFile", Boolean(written));
  const listing = await runInTerminal(terminal, "ls /workspace", /e2e\.txt/);
  step("fileVisibleInListing", Boolean(listing));
  const installed = await runInTerminal(terminal, "cd /workspace && npm install left-pad && node -e \"console.log('pad:' + require('left-pad')('7', 3, '0'))\"", /^pad:007$/m, 180000);
  step("agentInstallsAToolThroughTheDesktop", Boolean(installed));
  if (!installed) report.installTail = ((await json("desktop_read_window", { id: terminal.id })).frameText ?? "").split("\n").slice(-8);

  await runInTerminal(terminal, "mkdir -p /workspace/panels/e2epanel && echo '<h1>E2E panel</h1>' > /workspace/panels/e2epanel/index.html", /\$|>/);
  const iface = await until(async () => (await resource("desktop://interfaces")).find((entry) => entry.id === "panel:e2epanel" && entry.window), 60000);
  step("generatedInterfaceRegistered", Boolean(iface));
  const panelWindow = await until(async () => (await json("desktop_list_windows")).find((win) => win.title === (iface?.title ?? "e2epanel")), 10000);
  step("generatedInterfaceIsDesktopWindow", Boolean(panelWindow));
  await call("desktop_focus", { id: panelWindow.id });
  await shot("03-generated-interface");
  await runInTerminal(terminal, "echo '<h1>E2E panel reloaded</h1>' > /workspace/panels/e2epanel/index.html", /\$|>/);
  const reloaded = await until(async () => { const tree = await json("desktop_read_window", { id: panelWindow.id }); return JSON.stringify(tree).includes("frame"); }, 5000);
  step("interfaceWindowReadable", Boolean(reloaded));

  const editor = (await json("desktop_launch", { app: "editor" })).windows[0];
  const editorBox = find(await json("desktop_read_window", { id: editor.id }), (node) => node.role === "textbox" && node.bounds)?.bounds;
  await call("desktop_click", { x: editorBox.x + 20, y: editorBox.y + 10 });
  await call("desktop_type", { window: editor.id, text: "written through the MCP server" });
  const tree = await json("desktop_read_window", { id: editor.id });
  step("editorTypedText", find(tree, (node) => node.role === "textbox")?.value === "written through the MCP server");
  await shot("04-editor");

  await call("desktop_key", { key: "PrintScreen" });
  await sleep(900);
  const notes = (await resource("desktop://notifications")).map((entry) => entry.text);
  step("screenshotNotified", notes.some((text) => /screenshot/i.test(text)));
  const settingsWindow = (await json("desktop_launch", { app: "settings" })).windows[0];
  await sleep(600);
  const settingsTree = await json("desktop_read_window", { id: settingsWindow.id });
  const box = find(settingsTree, (node) => ["checkbox", "textbox", "combobox"].includes(node.role) && node.bounds && /\//.test(node.name ?? ""));
  step("settingsHasControls", Boolean(box));
  const before = JSON.stringify(await resource("desktop://settings"));
  await call("desktop_click", { x: box.bounds.x + Math.round(box.bounds.width / 2), y: box.bounds.y + Math.round(box.bounds.height / 2) });
  if (box.role === "checkbox") await call("desktop_key", { key: "space" });
  else {
    await call("desktop_key", { key: "Control+a" });
    await call("desktop_type", { text: "menu,minimize,maximize,close" });
  }
  await call("desktop_key", { key: "Tab" });
  await sleep(500);
  const after = JSON.stringify(await resource("desktop://settings"));
  step("settingChangeRecorded", before !== after);
  report.settingsDiag = { before, after, role: box.role, name: box.name };
  await shot("05-settings");

  await runInTerminal(terminal, "node -e \"require('http').createServer((q,r)=>r.end('ok')).listen(3101)\"", /./);
  step("webserverBecomesDesktopInterface", Boolean(await until(async () => (await resource("desktop://interfaces")).find((entry) => entry.id === "port:3101"), 60000)));
  step("thebirdNotificationsPresent", Boolean(await until(async () => (await resource("desktop://notifications")).some((entry) => /3101/.test(entry.text)), 20000)));
  await shot("06-final");
} catch (error) {
  report.error = String(error.message ?? error).slice(0, 400);
} finally {
  await client.close().catch(() => {});
}
fs.writeFileSync(path.join(shotDir, "report.json"), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
const bad = Object.entries(report.steps).filter(([, v]) => v !== true);
process.exit(report.error || bad.length ? 1 : 0);
