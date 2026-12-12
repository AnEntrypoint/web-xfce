import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
execFileSync(process.execPath, [path.join(root, "tools", "parity-inventory.mjs")], { stdio: "pipe", env: process.env });
const generated = JSON.parse(fs.readFileSync(path.join(root, "docs", "parity-inventory.json"), "utf8")).rows;
const table = fs.readFileSync(path.join(root, "docs", "parity-inventory.md"), "utf8");
const missingFromTable = generated.filter((row) => !table.includes("| " + row.setting.replace(/\|/g, "\\|") + " |")).length;
const missing = generated.filter((row) => row.status === "missing").length;
const complete = missingFromTable === 0 && generated.length > 0;
console.log(JSON.stringify({ rows: generated.length, notInTable: missingFromTable, implemented: generated.filter((row) => row.status === "implemented").length, storedOnly: generated.filter((row) => row.status === "stored").length, missing, complete }));
process.exit(complete ? 0 : 1);
