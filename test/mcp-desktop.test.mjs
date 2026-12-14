import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.PORT ?? 8830);
const base = "http://127.0.0.1:" + port + "/";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const web = spawn(process.execPath, [path.join(root, "server", "main.mjs")], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
web.stderr.on("data", (chunk) => process.stderr.write(chunk));
const mcp = spawn(process.execPath, [path.join(root, "mcp", "desktop-mcp.mjs")], { cwd: root, env: { ...process.env, DESKTOP_URL: base }, stdio: ["pipe", "pipe", "pipe"] });
mcp.stderr.on("data", (chunk) => process.stderr.write(chunk));

const replies = new Map();
const notes = [];
let buffer = "";
mcp.stdout.on("data", (chunk) => {
  buffer += chunk;
  let end = buffer.indexOf("\n");
  while (end >= 0) {
    const line = buffer.slice(0, end);
    buffer = buffer.slice(end + 1);
    if (line.trim()) {
      const message = JSON.parse(line);
      if (message.id !== undefined) replies.set(message.id, message);
      else notes.push(message);
    }
    end = buffer.indexOf("\n");
  }
});

let nextId = 1;
const rpc = (method, params = {}) => {
  const id = nextId++;
  mcp.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const poll = () => {
      if (replies.has(id)) { const reply = replies.get(id); replies.delete(id); return resolve(reply); }
      if (Date.now() - started > 120000) return reject(new Error("timeout " + method));
      setTimeout(poll, 50);
    };
    poll();
  });
};
const tool = async (name, args = {}) => {
  const reply = await rpc("tools/call", { name, arguments: args });
  if (reply.error) throw new Error(reply.error.message);
  return reply.result;
};
const textOf = (result) => JSON.parse(result.content[0].text);

const checks = {};
try {
  for (let i = 0; i < 50; i++) { if (await fetch(base + "api/config").then((r) => r.ok, () => false)) break; await sleep(200); }
  const init = await rpc("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "0" } });
  checks.serverName = init.result.serverInfo.name;
  mcp.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
  const tools = (await rpc("tools/list")).result.tools.map((t) => t.name);
  checks.toolCount = tools.length;
  checks.hasCore = ["desktop_screenshot", "desktop_launch", "desktop_move", "desktop_resize", "desktop_close", "desktop_click", "desktop_type", "desktop_key", "desktop_read_window"].every((n) => tools.includes(n));
  checks.resources = (await rpc("resources/list")).result.resources.map((r) => r.uri);
  const shot = await tool("desktop_screenshot");
  checks.screenshotType = shot.content[0].mimeType;
  checks.screenshotBytes = Buffer.from(shot.content[0].data, "base64").length;
  fs.writeFileSync(path.join(root, ".runtime", "mcp-desktop.png"), Buffer.from(shot.content[0].data, "base64"));
  const apps = textOf(await tool("desktop_list_apps"));
  checks.appCount = apps.length;
  const subscribed = await rpc("resources/subscribe", { uri: "desktop://windows" });
  checks.subscribed = Boolean(subscribed.result);
  await sleep(700);
  const launched = textOf(await tool("desktop_launch", { app: "editor" }));
  checks.launchedTitle = launched.windows[0]?.title ?? null;
  const clockId = launched.windows[0]?.id;
  const listed = textOf(await tool("desktop_list_windows"));
  checks.windowsAfterLaunch = listed.length;
  checks.focused = textOf(await tool("desktop_focus", { id: clockId })).ok;
  checks.moved = textOf(await tool("desktop_move", { id: clockId, x: 200, y: 150 })).ok;
  const afterMove = textOf(await tool("desktop_list_windows")).find((w) => w.id === clockId);
  checks.movedTo = afterMove ? [afterMove.x, afterMove.y] : null;
  checks.resized = textOf(await tool("desktop_resize", { id: clockId, width: 420, height: 300 })).ok;
  const afterResize = textOf(await tool("desktop_list_windows")).find((w) => w.id === clockId);
  checks.resizedTo = afterResize ? [afterResize.width, afterResize.height] : null;
  const launched2 = textOf(await tool("desktop_launch", { app: "wordcraft" }));
  await sleep(2500);
  checks.resourceUpdateSeen = notes.some((n) => n.method === "notifications/resources/updated" && n.params.uri === "desktop://windows");
  const read = textOf(await tool("desktop_read_window", { id: clockId }));
  checks.readKind = read.kind;
  const file = await tool("desktop_open_file", { path: "/workspace/photo.jpg" });
  checks.openFileIsError = file.isError === true;
  const doc = await tool("desktop_open_file", { path: "/workspace/report.docx" });
  checks.openFileOpensWordcraft = doc.isError !== true && String(doc.content?.[0]?.text ?? "").includes("wordcraft");
  const notices = await rpc("resources/read", { uri: "desktop://notifications" });
  checks.notificationsReadable = Array.isArray(JSON.parse(notices.result?.contents?.[0]?.text ?? "null"));
  const craftRes = await rpc("resources/read", { uri: "desktop://craft" });
  checks.craftResourceReadable = Array.isArray(JSON.parse(craftRes.result?.contents?.[0]?.text ?? "null"));
  for (const win of [clockId, launched2.windows[0]?.id]) if (win !== undefined) await tool("desktop_close", { id: win });
  const listedNow = textOf(await tool("desktop_list_windows"));
  for (const open of typeof listedNow === "string" ? JSON.parse(listedNow) : listedNow) await tool("desktop_close", { id: open.id });
  await sleep(1000);
  checks.windowsAfterClose = textOf(await tool("desktop_list_windows")).length;
  const sandboxNames = ["current", "list", "create", "rename", "delete", "reset", "switch"].map((verb) => "desktop_sandbox_" + verb);
  const sandboxHere = textOf(await tool("desktop_sandbox_current"));
  const made = textOf(await tool("desktop_sandbox_create", { name: "MCP probe" }));
  const renamedTo = textOf(await tool("desktop_sandbox_rename", { id: made.id, name: "MCP probe two" }));
  const switched = textOf(await tool("desktop_sandbox_switch", { id: made.id }));
  const openDelete = await tool("desktop_sandbox_delete", { id: made.id });
  const back = textOf(await tool("desktop_sandbox_switch", { id: "default" }));
  const deleted = await tool("desktop_sandbox_delete", { id: made.id });
  checks.sandboxOk = sandboxNames.every((name) => tools.includes(name)) && sandboxHere.id === "default" && renamedTo.name === "MCP probe two"
    && textOf(await tool("desktop_sandbox_list")).every((entry) => entry.id !== made.id) && switched.id === made.id && openDelete.isError === true && back.id === "default" && deleted.isError !== true;
} catch (error) {
  checks.error = String(error.message ?? error).slice(0, 300);
}
const ok = checks.sandboxOk === true && checks.serverName === "web-xfce-desktop" && checks.toolCount >= 16 && checks.hasCore && checks.screenshotType === "image/png" && checks.screenshotBytes > 5000 && checks.appCount >= 4 && checks.subscribed && checks.launchedTitle === "Text Editor" && JSON.stringify(checks.movedTo) === "[200,150]" && JSON.stringify(checks.resizedTo) === "[420,300]" && checks.resourceUpdateSeen && checks.openFileIsError && checks.openFileOpensWordcraft && checks.notificationsReadable && checks.craftResourceReadable && checks.windowsAfterClose === 0 && !checks.error;
console.log(JSON.stringify({ ...checks, ok }, null, 2));
mcp.kill("SIGTERM");
web.kill("SIGTERM");
process.exit(ok ? 0 : 1);
