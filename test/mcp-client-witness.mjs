import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ResourceUpdatedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.PORT ?? 8860);
const hostedUrl = process.env.DESKTOP_URL ?? null;
const desktopUrl = hostedUrl ?? "http://127.0.0.1:" + port + "/";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const textOf = (result) => result.content[0].text;
const require = createRequire(import.meta.url);

const server = hostedUrl ? { kill() {} } : spawn(process.execPath, [path.join(root, "server", "main.mjs")], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: "ignore" });
const report = { checks: {}, notes: [] };
const check = (name, value) => { report.checks[name] = value === true; };
let client = null;
try {
  for (let i = 0; i < 50 && !hostedUrl; i++) { if (await fetch(desktopUrl + "api/config").then((r) => r.ok, () => false)) break; await sleep(200); }
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(root, "mcp", "desktop-mcp.mjs")],
    env: { ...process.env, DESKTOP_URL: desktopUrl, CHROME_BIN: process.env.CHROME_BIN ?? "/data/cache/bin/chromium" },
    stderr: "ignore",
  });
  client = new Client({ name: "desktop-witness", version: "1.0.0" });
  await client.connect(transport);
  check("initialized", client.getServerVersion()?.name === "web-xfce-desktop");

  const tools = (await client.listTools()).tools.map((tool) => tool.name);
  const required = ["desktop_screenshot", "desktop_list_windows", "desktop_focus", "desktop_move", "desktop_resize", "desktop_close", "desktop_launch", "desktop_click", "desktop_type", "desktop_key", "desktop_read_window", "desktop_open_file"];
  check("toolsListed", required.every((name) => tools.includes(name)));
  const resources = (await client.listResources()).resources.map((resource) => resource.uri);
  check("resourcesListed", ["desktop://windows", "desktop://notifications"].every((uri) => resources.includes(uri)));

  const shot = await client.callTool({ name: "desktop_screenshot", arguments: {} });
  check("screenshot", shot.content?.[0]?.type === "image" && shot.content[0].data.length > 1000);

  const notices = [];
  const updates = [];
  client.setNotificationHandler(ResourceUpdatedNotificationSchema, (note) => updates.push(note.params.uri));
  await client.subscribeResource({ uri: "desktop://notifications" });
  await client.subscribeResource({ uri: "desktop://windows" });
  await sleep(700);

  const launchedEditor = await client.callTool({ name: "desktop_launch", arguments: { app: "editor" } });
  const editorWindow = JSON.parse(launchedEditor.content[0].text).windows[0];
  check("launchEditor", Boolean(editorWindow?.id));
  await sleep(700);

  const clicked = await client.callTool({ name: "desktop_click", arguments: { window: editorWindow.id, x: 60, y: 60 } });
  check("clickInWindow", !clicked.isError);
  const typed = await client.callTool({ name: "desktop_type", arguments: { window: editorWindow.id, text: "hello from the witness" } });
  check("typeIntoWindow", !typed.isError);
  await client.callTool({ name: "desktop_key", arguments: { window: editorWindow.id, key: "Enter" } });
  await client.callTool({ name: "desktop_type", arguments: { window: editorWindow.id, text: "second line" } });
  const tree = JSON.parse((await client.callTool({ name: "desktop_read_window", arguments: { id: editorWindow.id } })).content[0].text);
  const textarea = (function find(node) { if (!node) return null; if (node.role === "textbox") return node; for (const child of node.children ?? []) { const hit = find(child); if (hit) return hit; } return null; })(tree);
  check("uiTreeHasTypedText", textarea?.value === "hello from the witness\nsecond line");

  const moved = await client.callTool({ name: "desktop_move", arguments: { id: editorWindow.id, x: 220, y: 160 } });
  const resized = await client.callTool({ name: "desktop_resize", arguments: { id: editorWindow.id, width: 500, height: 360 } });
  check("moveAndResize", JSON.parse(moved.content[0].text).ok === true && JSON.parse(resized.content[0].text).ok === true);
  const listed = JSON.parse((await client.callTool({ name: "desktop_list_windows", arguments: {} })).content[0].text);
  const after = listed.find((win) => win.id === editorWindow.id);
  check("geometryReported", after && after.x === 220 && after.y === 160 && after.width === 500);
  await client.callTool({ name: "desktop_focus", arguments: { id: editorWindow.id } });

  const fileOpen = await client.callTool({ name: "desktop_open_file", arguments: { path: "/workspace/notes.md", content: "# from a file" } });
  check("openFileOpensEditorOrCraft", !fileOpen.isError);
  const photo = await client.callTool({ name: "desktop_open_file", arguments: { path: "/workspace/photo.jpg" } });
  check("unknownFileIsError", photo.isError === true);

  await client.callTool({ name: "desktop_key", arguments: { key: "PrintScreen" } });
  await sleep(900);
  const noticeList = JSON.parse((await client.callTool({ name: "desktop_list_apps", arguments: {} })).content[0].text);
  check("appsListed", ["cadcraft", "wordcraft", "thebird", "editor"].every((id) => noticeList.some((app) => app.id === id)));
  const notifications = await client.readResource({ uri: "desktop://notifications" });
  const noticeText = JSON.parse(notifications.contents[0].text).map((entry) => entry.text);
  check("notificationResourceUpdated", noticeText.some((text) => text.includes("Screenshot")) && updates.includes("desktop://notifications"));
  check("windowResourceUpdated", updates.includes("desktop://windows"));

  const terminal = JSON.parse(textOf(await client.callTool({ name: "desktop_launch", arguments: { app: "thebird" } })))?.windows?.[0] ?? null;
  check("terminalLaunched", Boolean(terminal?.id));
  if (terminal) {
    await sleep(12000);
    const terminalBox = await client.callTool({ name: "desktop_click", arguments: { window: terminal.id, x: Math.round(terminal.width / 2), y: Math.round(terminal.height / 2) } });
    check("terminalClicked", !terminalBox.isError);
    await client.callTool({ name: "desktop_type", arguments: { window: terminal.id, text: "echo $((6*7))" } });
    await client.callTool({ name: "desktop_key", arguments: { window: terminal.id, key: "Enter" } });
    let output = "";
    for (let attempt = 0; attempt < 30 && !/^42$/m.test(output); attempt++) {
      await sleep(1000);
      const read = JSON.parse((await client.callTool({ name: "desktop_read_window", arguments: { id: terminal.id } })).content[0].text);
      output = read.frameText ?? "";
    }
    check("terminalRunsTypedCommand", /^42$/m.test(output));
    report.notes.push("terminal output read through desktop_read_window's frameText: " + JSON.stringify(output.split("\n").slice(-4)));
    await client.callTool({ name: "desktop_close", arguments: { id: terminal.id } });
  }

  for (const win of JSON.parse((await client.callTool({ name: "desktop_list_windows", arguments: {} })).content[0].text)) {
    await client.callTool({ name: "desktop_close", arguments: { id: win.id } });
  }
  await sleep(500);
  check("closedEverything", JSON.parse((await client.callTool({ name: "desktop_list_windows", arguments: {} })).content[0].text).length === 0);
  report.notes.push("terminal typing needs a terminal hook from thebird-almostnode (stage 4); not witnessed here");
} catch (error) {
  report.error = String(error.message ?? error).slice(0, 400);
} finally {
  await client?.close().catch(() => {});
  server.kill("SIGTERM");
}
console.log(JSON.stringify(report, null, 1));
const failed = Object.entries(report.checks).filter(([, value]) => value !== true).map(([key]) => key);
process.exit(report.error || failed.length ? 1 : 0);
