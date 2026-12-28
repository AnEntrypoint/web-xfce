import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const execFileBuffer = (file, args, options) => new Promise((resolve, reject) => execFile(file, args, { ...options, encoding: "buffer" }, (error, stdout) => (error ? reject(error) : resolve({ stdout }))));
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const agentDesktop = path.join(root, "node_modules", ".bin", "agent-desktop");
const shotDir = process.env.SAMPLE_SHOT_DIR ?? "";
const CHROME_APPS = { "xfce4-panel": "panel", "xfce4-settings-manager": "settings", "xfce4-appfinder": "appfinder", thunar: "file-manager" };

const ad = async (args) => {
  const { stdout } = await run(agentDesktop, args, { env: process.env, timeout: 60000 });
  const json = JSON.parse(stdout);
  if (!json.ok) throw new Error(json.error?.message ?? "agent-desktop failed");
  return json.data;
};

const walk = (node, out = []) => {
  if (!node || typeof node !== "object") return out;
  if (node.role && node.role !== "cell" && node.role !== "window") {
    const entry = { role: node.role };
    if (node.name) entry.name = node.name;
    if (node.states?.length) entry.states = node.states;
    if (node.available_actions?.length) entry.actions = node.available_actions;
    out.push(entry);
  }
  for (const child of node.children ?? []) walk(child, out);
  return out;
};

const windows = (await ad(["list-windows"])).filter((win) => CHROME_APPS[win.app_name]);
const sampled = [];
for (const win of windows) {
  const snapshot = await ad(["snapshot", "-i", "--window-id", win.id]);
  sampled.push({
    surface: CHROME_APPS[win.app_name],
    app: win.app_name,
    bounds: win.bounds,
    nodes: walk(snapshot.tree),
  });
}

if (shotDir) {
  fs.mkdirSync(shotDir, { recursive: true });
  const { stdout } = await execFileBuffer("xwd", ["-root", "-silent"], { env: process.env, maxBuffer: 1 << 26 });
  fs.writeFileSync(path.join(shotDir, "desktop.xwd"), stdout);
}

const out = {
  note: "Accessibility sample of the owner's desktop: XFCE chrome only (panel, dock, settings, application finder, file manager). Other applications' titles are not recorded.",
  surfaces: sampled,
};
fs.writeFileSync(path.join(root, "docs", "desktop-sample.json"), JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify({ surfaces: sampled.map((s) => ({ surface: s.surface, nodes: s.nodes.length })) }));
