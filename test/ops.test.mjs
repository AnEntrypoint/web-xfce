import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { OPS, toolsOf } from "../web/js/ops.mjs";
import { render } from "../scripts/gen-desktop-api.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const port = Number(process.env.PORT ?? 4430);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const doc = fs.readFileSync(path.join(root, "docs", "desktop-api.md"), "utf8");
const names = OPS.filter((op) => op.api !== false).flatMap((op) => [op.name, ...(op.also ?? [])]);
const tools = toolsOf();

const mcp = spawn(process.execPath, [path.join(root, "mcp", "desktop-mcp.mjs")], { stdio: ["pipe", "pipe", "inherit"] });
const replies = new Map();
let buffer = "";
mcp.stdout.on("data", (chunk) => {
  buffer += chunk;
  for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
    const message = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    replies.get(message.id)?.(message);
  }
});
let nextId = 0;
const rpc = (method, params = {}) => new Promise((resolve) => {
  replies.set(++nextId, resolve);
  mcp.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: nextId, method, params }) + "\n");
});

const server = spawn(process.execPath, [path.join(root, "server", "main.mjs")], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: "ignore" });
const checks = {};
let browser;
try {
  await rpc("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "ops-test", version: "0" } });
  const listed = (await rpc("tools/list")).result.tools;
  checks.everyToolListed = tools.every((tool) => listed.some((entry) => entry.name === tool.name && entry.description === tool.description && JSON.stringify(entry.inputSchema) === JSON.stringify(tool.inputSchema)));
  checks.noToolOutsideTable = listed.length === tools.length;
  checks.readOnlyHintFromTable = listed.every((entry) => entry.annotations.readOnlyHint === Boolean(tools.find((tool) => tool.name === entry.name).op.ro));
  checks.docIsCurrent = doc === render();
  checks.docListsEveryApiOperation = names.every((name) => doc.includes("`" + name + "("));
  checks.docListsEveryTool = OPS.filter((op) => op.tool).every((op) => doc.includes("`" + op.tool.replace("{app}", "<app>") + "`"));
  for (let i = 0; i < 50; i++) { if (await fetch("http://127.0.0.1:" + port + "/api/config").then((r) => r.ok, () => false)) break; await sleep(200); }
  browser = await require("playwright-core").chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  const page = await browser.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("http://127.0.0.1:" + port + "/?sandbox=default", { waitUntil: "load" });
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
  const present = await page.evaluate(() => { const found = []; const walk = (value, prefix) => { for (const [key, member] of Object.entries(value)) { if (typeof member === "function") found.push(prefix + key); else walk(member, prefix + key + "."); } }; walk(window.webxfce, ""); return found; });
  checks.everyOperationInApi = names.every((name) => present.includes(name));
  checks.noApiMemberOutsideTable = present.length === names.length;
  checks.noPageErrors = pageErrors.length === 0;
} catch (error) {
  checks.error = String(error.message ?? error).slice(0, 300);
}
const ok = !checks.error && Object.values(checks).every((value) => value === true);
console.log(JSON.stringify({ operations: OPS.length, apiMembers: names.length, tools: tools.length, ...checks, ok }, null, 2));
await browser?.close();
mcp.kill("SIGTERM");
server.kill("SIGTERM");
process.exit(ok ? 0 : 1);
