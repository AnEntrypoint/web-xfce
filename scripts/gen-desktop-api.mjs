import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { OPS, CRAFT_APPS, argsOf } from "../web/js/ops.mjs";

const out = fileURLToPath(new URL("../docs/desktop-api.md", import.meta.url));
const type = ({ schema }) => schema.enum?.join("/") ?? schema.type;
const sig = (op, name) => "`" + name + "(" + argsOf(op).map((arg) => arg.name + (arg.required ? "" : "?")).join(", ") + ")`";
const cell = (text) => text.replaceAll("{app}", "<app>").replaceAll("|", "\\|");
const row = (cells) => "| " + cells.join(" | ") + " |";
const table = (head, rows) => [row(head), row(head.map(() => "---")), ...rows.map(row)].join("\n");

export const render = () => [
  "# Desktop API and MCP tools",
  "",
  "Generated from the operation table in web/js/ops.mjs by `node scripts/gen-desktop-api.mjs`; test/ops.test.mjs fails when this file drifts. Edit the table, never this file.",
  "",
  "Each row is one operation. `window.webxfce.<name>` is the in-page API (desk-api.mjs builds it from the table); the MCP tool is the same operation served by mcp/desktop-mcp.mjs, which lists tools, schemas and annotations (`readOnlyHint`) from the table and calls the page through the API. A read-only operation changes nothing. Operations marked MCP only have no API member: the MCP server drives the browser page for them.",
  "",
  table(["Operation", "MCP tool", "Read-only", "Arguments", "Description"], OPS.map((op) => [
    op.api === false ? "MCP only" : [op.name, ...(op.also ?? [])].map((name) => sig(op, name)).join(", "),
    op.tool ? "`" + op.tool.replace("{app}", "<app>") + "`" : "",
    op.ro ? "yes" : "no",
    argsOf(op).map((arg) => "`" + arg.name + (arg.required ? "" : "?") + ": " + type(arg) + "`").join(", "),
    cell(op.desc),
  ])),
  "",
  "`<app>` is one of " + CRAFT_APPS.join(", ") + ".",
  "",
  "## MCP resources",
  "",
  table(["URI", "Read through", "Description"], OPS.filter((op) => op.res).map((op) => ["`desktop://" + op.res[0] + "`", "`" + op.name + "`", cell(op.res[1])])),
  "",
].join("\n");

if (process.argv[1] === fileURLToPath(import.meta.url)) fs.writeFileSync(out, render());
