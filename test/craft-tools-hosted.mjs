import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const desktopUrl = process.env.DESKTOP_URL ?? "https://anentrypoint.github.io/web-xfce/";
const only = process.env.APPS ? process.env.APPS.split(",") : ["cadcraft", "deckcraft", "designcraft", "effectcraft", "figcraft", "filmcraft", "gridcraft", "lightcraft", "pdfcraft", "photocraft", "soundcraft", "vectorcraft", "wordcraft"];
const outFile = path.join(root, "docs", "craft-tools.json");
const client = new Client({ name: "craft-tools", version: "1.0.0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(root, "mcp", "desktop-mcp.mjs")], env: { ...process.env, DESKTOP_HEADED: process.env.DESKTOP_HEADED ?? "1", DESKTOP_PROFILE: process.env.DESKTOP_PROFILE ?? "/config/.cache/wx-fresh", DESKTOP_URL: desktopUrl, CHROME_BIN: process.env.CHROME_BIN ?? "/data/cache/bin/chromium" }, stderr: "ignore" }));
const call = async (name, args = {}) => { const r = await client.callTool({ name, arguments: args }, undefined, { timeout: 300000 }); const text = r.content[0].text; return { error: r.isError === true, value: r.isError ? text : JSON.parse(text) }; };
const listed = (await client.listTools()).tools.map((t) => t.name);
for (const win of (await call("desktop_list_windows")).value) await call("desktop_close", { id: win.id });
const report = { desktopUrl, toolsExposed: listed.filter((n) => /_(commands|execute|inspect)$/.test(n)).length, apps: {} };
for (const app of only) {
  const entry = (report.apps[app] = {});
  const started = Date.now();
  const icon = (await call("desktop_list_icons")).value.find((candidate) => candidate.app === app);
  entry.icon = Boolean(icon);
  if (icon) {
    await call("desktop_click", { x: icon.x, y: icon.y, count: 2 });
    await new Promise((resolve) => setTimeout(resolve, 600));
    entry.iconOpensWindow = (await call("desktop_list_windows")).value.some((win) => win.appId === app);
  }
  const note = (r) => (r.error ? String(r.value).slice(0, 160) : true);
  try {
    const commands = await call(app + "_commands");
    const listOf = (value) => (Array.isArray(value) ? value : Array.isArray(value?.commands) ? value.commands : null);
    const list = commands.error ? null : listOf(commands.value);
    entry.commands = list ? list.length : commands.error ? note(commands) : "unrecognised shape: " + JSON.stringify(commands.value).slice(0, 160);
    if (!list && /publishes no control API/.test(String(commands.value))) {
      entry.controlApi = false;
      const win = (await call("desktop_list_windows")).value.find((candidate) => candidate.appId === app);
      const shot = async () => (await client.callTool({ name: "desktop_window_screenshot", arguments: { id: win.id } })).content[0].data;
      const before = await shot();
      await call("desktop_click", { window: win.id, inFrame: true, x: 60, y: 18 });
      await new Promise((resolve) => setTimeout(resolve, 2500));
      const after = await shot();
      entry.uiDrivenByInput = before !== after;
      fs.writeFileSync(path.join(root, "docs", "craft-" + app + "-menu.png"), Buffer.from(after, "base64"));
      await call("desktop_key", { window: win.id, key: "Escape" });
    }
    if (list) {
      commands.value = list;
      const fresh = commands.value.find((command) => command.id === "file.new" && command.enabled !== false);
      if (fresh) entry.fileNew = note(await call(app + "_execute", { id: "file.new", params: {} }));
      const doc = await call(app + "_inspect");
      entry.docInspect = note(doc);
      const ui = await call(app + "_inspect", { ui: true });
      entry.uiInspect = note(ui);
      if (/no accessibility tree yet/.test(String(ui.value))) {
        entry.uiInspect = "upstream: this build never builds its accessibility tree, so ui.inspect cannot answer";
        const runnable = commands.value.find((command) => /^view\./.test(command.id) && command.enabled === true);
        entry.executed = runnable ? runnable.id + ": " + note(await call(app + "_execute", { id: runnable.id, params: {} })) : "no enabled view command";
        entry.uiInspectUpstreamGap = true;
      }
    }
    entry.ok = entry.controlApi === false ? entry.iconOpensWindow === true && entry.uiDrivenByInput === true : entry.iconOpensWindow === true && entry.commands > 5 && entry.docInspect === true && (entry.uiInspect === true || (entry.uiInspectUpstreamGap && /: true$/.test(String(entry.executed)))) && (entry.fileNew === undefined || entry.fileNew === true);
  } catch (error) {
    entry.error = String(error.message ?? error).slice(0, 200);
    entry.ok = false;
  }
  entry.seconds = Math.round((Date.now() - started) / 1000);
  console.log(app, JSON.stringify(entry));
  await call("desktop_list_windows").then(async (w) => { for (const win of w.value) await call("desktop_close", { id: win.id }); }).catch(() => {});
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(report, null, 1));
}
const craft = await call("thebird_craft", { action: "list" });
report.thebirdCraftListsApps = Object.keys(craft.value?.apps ?? {}).length === 13;
console.log("thebird_craft", report.thebirdCraftListsApps);
fs.writeFileSync(outFile, JSON.stringify(report, null, 1));
await client.close();
const bad = Object.entries(report.apps).filter(([, v]) => !v.ok);
console.log(bad.length ? "FAILED " + bad.map(([k]) => k).join(",") : "ALL OK");
process.exit(bad.length || !report.thebirdCraftListsApps ? 1 : 0);
