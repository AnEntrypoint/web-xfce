import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseXfconf } from "./xfconf-parse.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const xfce = process.env.XFCE_HOME ?? "/config/.config/xfce4";
const home = process.env.OWNER_HOME ?? "/config/";
const witnessDir = path.join(root, "web", "parity");
const STORED_ONLY_WITNESS = new Set(["hosted-settings.json"]);
const applied = new Set();
const stored = new Set();
for (const name of fs.readdirSync(witnessDir).filter((file) => file.endsWith(".json")).sort()) {
  const target = STORED_ONLY_WITNESS.has(name) ? stored : applied;
  for (const id of JSON.parse(fs.readFileSync(path.join(witnessDir, name), "utf8"))) target.add(id);
}

const redact = (text) => String(text).split(home).join("~/").replace(/\/config(?=\/|\s|\||$)/g, "~");

const CATEGORY = {
  "xfce4-panel": "panel",
  xfwm4: "window manager",
  xsettings: "theme and fonts",
  "xfce4-desktop": "desktop",
  "xfce4-keyboard-shortcuts": "shortcuts",
  "xfce4-notifyd": "notifications",
  "xfce4-power-manager": "power",
  "xfce4-screensaver": "screensaver",
  thunar: "file manager",
  displays: "displays",
};

const rows = [];
const addRow = (source, category, key, value, type) => rows.push({ id: source + ":" + redact(key), source, category, setting: redact(key), value: redact(value), type: type ?? "" });

const channelDir = path.join(xfce, "xfconf", "xfce-perchannel-xml");
for (const file of fs.readdirSync(channelDir).filter((f) => f.endsWith(".xml")).sort()) {
  const channel = file.replace(/\.xml$/, "");
  const leaves = parseXfconf(fs.readFileSync(path.join(channelDir, file), "utf8"));
  for (const leaf of leaves) {
    const value = Array.isArray(leaf.value) ? leaf.value.join(", ") : leaf.value;
    addRow("xfconf/" + channel, CATEGORY[channel] ?? channel, leaf.path, value, leaf.type);
  }
}

const panelDir = path.join(xfce, "panel");
for (const dir of fs.readdirSync(panelDir).filter((d) => d.startsWith("launcher-")).sort()) {
  for (const file of fs.readdirSync(path.join(panelDir, dir)).filter((f) => f.endsWith(".desktop")).sort()) {
    const lines = fs.readFileSync(path.join(panelDir, dir, file), "utf8").split("\n");
    let inEntry = false;
    for (const line of lines) {
      if (line.startsWith("[")) { inEntry = line.trim() === "[Desktop Entry]"; continue; }
      if (!inEntry || !line.includes("=")) continue;
      const at = line.indexOf("=");
      addRow("panel/" + dir + "/" + file.replace(/\.desktop$/, ""), "launchers", line.slice(0, at), line.slice(at + 1), "desktop-entry");
    }
  }
}

const accels = path.join(xfce, "desktop", "accels.scm");
if (fs.existsSync(accels)) {
  for (const line of fs.readFileSync(accels, "utf8").split("\n")) {
    const m = /^;?\s*\(gtk_accel_path "([^"]*)" "([^"]*)"\)/.exec(line);
    if (m) addRow("desktop/accels.scm", "shortcuts", m[1], m[2], "gtk-accel");
  }
}

const iconsYaml = path.join(xfce, "desktop", "icons.screen0.yaml");
const desktopIcons = [];
if (fs.existsSync(iconsYaml)) {
  const lines = fs.readFileSync(iconsYaml, "utf8").split("\n");
  let target = null;
  for (const line of lines) {
    const keyed = /^ {4}"?(.+?)"?:\s*$/.exec(line);
    if (keyed) {
      target = keyed[1];
      continue;
    }
    if (!/^ {6}\S/.test(line) || target === null) {
      if (/^\S|^ {2}\S/.test(line)) target = null;
      continue;
    }
    const field = /^ {6}(row|col):\s*(\d+)/.exec(line);
    if (field) {
      const icon = desktopIcons.find((entry) => entry.file === target) ?? (() => {
        const created = { file: target, id: redact(target), row: null, col: null };
        desktopIcons.push(created);
        return created;
      })();
      icon[field[1]] = Number(field[2]);
    }
  }
  for (const icon of desktopIcons) {
    addRow("desktop/icons.screen0.yaml", "desktop icons", "icon " + icon.id, "row " + icon.row + " col " + icon.col, "yaml");
  }
  const geometry = lines.join("\n").match(/geometry:\n\s+x: -?\d+\n\s+y: -?\d+\n\s+width: (\d+)\n\s+height: (\d+)/);
  if (geometry) addRow("desktop/icons.screen0.yaml", "desktop icons", "monitor geometry", geometry[1] + "x" + geometry[2], "yaml");
}


const CHANNELS_EXPORTED = ["xfce4-panel", "xfwm4", "xsettings", "xfce4-keyboard-shortcuts", "xfce4-desktop", "xfce4-notifyd", "xfce4-power-manager", "xfce4-screensaver", "thunar", "displays", "xfce4-settings-manager"];
const exported = {};
for (const file of fs.readdirSync(channelDir).filter((f) => f.endsWith(".xml")).sort()) {
  const channel = file.replace(/\.xml$/, "");
  if (!CHANNELS_EXPORTED.includes(channel)) continue;
  const values = {};
  for (const leaf of parseXfconf(fs.readFileSync(path.join(channelDir, file), "utf8"))) {
    values[leaf.path] = Array.isArray(leaf.value) ? leaf.value.join(", ") : redact(leaf.value);
  }
  exported[channel] = values;
}
const launchers = [];
for (const dir of fs.readdirSync(panelDir).filter((d) => d.startsWith("launcher-")).sort()) {
  for (const file of fs.readdirSync(path.join(panelDir, dir)).filter((f) => f.endsWith(".desktop")).sort()) {
    const entry = {};
    let inEntry = false;
    for (const line of fs.readFileSync(path.join(panelDir, dir, file), "utf8").split("\n")) {
      if (line.startsWith("[")) { inEntry = line.trim() === "[Desktop Entry]"; continue; }
      if (!inEntry || !line.includes("=")) continue;
      const at = line.indexOf("=");
      const key = line.slice(0, at);
      if (["Name", "Exec", "Icon", "Comment"].includes(key)) entry[key] = line.slice(at + 1);
    }
    launchers.push({ id: dir + "/" + file.replace(/\.desktop$/, ""), file: dir + "/" + file, ...entry });
  }
}
const extra = { accels: {}, "launcher-fields": {}, "desktop-icons": {} };
for (const row of rows) {
  if (row.source === "desktop/accels.scm") extra.accels[row.setting] = row.value;
  else if (row.source.startsWith("panel/")) extra["launcher-fields"][row.source.slice("panel/".length) + ":" + row.setting] = row.value;
  else if (row.source === "desktop/icons.screen0.yaml" && row.setting === "monitor geometry") extra["desktop-icons"][row.setting] = row.value;
}
fs.mkdirSync(path.join(root, "web", "config"), { recursive: true });
fs.writeFileSync(path.join(root, "web", "config", "xfconf.json"), JSON.stringify({ channels: { ...exported, ...extra }, launchers, desktopIcons: desktopIcons.map(({ id, row, col }) => ({ id, row, col })) }, null, 2) + "\n");

const sorted = rows.sort((a, b) => a.id.localeCompare(b.id));
for (const row of sorted) row.status = applied.has(row.id) ? "implemented" : stored.has(row.id) ? "stored" : "missing";

const byCategory = {};
for (const row of sorted) (byCategory[row.category] ??= []).push(row);

const md = [];
md.push("# Parity inventory", "", "Generated by tools/parity-inventory.mjs from the owner's XFCE files (xfconf channels, panel launchers, desktop accel map and icon layout). Do not edit by hand.", "", "Status: implemented = the shell applies the value and a browser check witnesses the behaviour; stored = the Settings Manager shows the value and edits persist (browser witnessed), but nothing in the web desktop applies it yet; missing = no witness.", "", "| Category | Rows | Implemented | Stored only | Missing |", "| --- | ---: | ---: | ---: | ---: |");
for (const [category, list] of Object.entries(byCategory)) {
  const done = list.filter((r) => r.status === "implemented").length;
  const storedOnly = list.filter((r) => r.status === "stored").length;
  md.push("| " + category + " | " + list.length + " | " + done + " | " + storedOnly + " | " + (list.length - done - storedOnly) + " |");
}
md.push("| **total** | " + sorted.length + " | " + sorted.filter((r) => r.status === "implemented").length + " | " + sorted.filter((r) => r.status === "stored").length + " | " + sorted.filter((r) => r.status === "missing").length + " |", "");
for (const [category, list] of Object.entries(byCategory)) {
  md.push("## " + category, "", "| Setting | Owner value | Status |", "| --- | --- | --- |");
  for (const row of list) md.push("| " + row.setting.replace(/\|/g, "\\|") + " | " + row.value.replace(/\|/g, "\\|") + " | " + row.status + " |");
  md.push("");
}

const outDir = path.join(root, "docs");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "parity-inventory.md"), md.join("\n") + "\n");
fs.writeFileSync(path.join(outDir, "parity-inventory.json"), JSON.stringify({ rows: sorted }, null, 2) + "\n");
console.log(JSON.stringify({ rows: sorted.length, implemented: sorted.filter((r) => r.status === "implemented").length, stored: sorted.filter((r) => r.status === "stored").length, missing: sorted.filter((r) => r.status === "missing").length, categories: Object.fromEntries(Object.entries(byCategory).map(([k, v]) => [k, v.length])) }));
