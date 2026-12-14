import fs from "node:fs";
import path from "node:path";
import { OPS, toolsOf } from "../web/js/ops.mjs";
import { render } from "../scripts/gen-desktop-api.mjs";
import { root, scenario } from "./kit/kit.mjs";

const doc = fs.readFileSync(path.join(root, "docs", "desktop-api.md"), "utf8");
const names = OPS.filter((op) => op.api !== false).flatMap((op) => [op.name, ...(op.also ?? [])]);
const tools = toolsOf();

await scenario("ops", { serve: "desktop", pageErrors: true }, async ({ page, mcp, check, note }) => {
  note("operations", OPS.length);
  note("apiMembers", names.length);
  note("tools", tools.length);
  const listed = (await (await mcp()).client.listTools()).tools;
  check("everyToolListed", tools.every((tool) => listed.some((entry) => entry.name === tool.name && entry.description === tool.description && JSON.stringify(entry.inputSchema) === JSON.stringify(tool.inputSchema))));
  check("noToolOutsideTable", listed.length === tools.length);
  check("readOnlyHintFromTable", listed.every((entry) => entry.annotations.readOnlyHint === Boolean(tools.find((tool) => tool.name === entry.name).op.ro)));
  check("docIsCurrent", doc === render());
  check("docListsEveryApiOperation", names.every((name) => doc.includes("`" + name + "(")));
  check("docListsEveryTool", OPS.filter((op) => op.tool).every((op) => doc.includes("`" + op.tool.replace("{app}", "<app>") + "`")));
  const present = await page.evaluate(() => { const found = []; const walk = (value, prefix) => { for (const [key, member] of Object.entries(value)) { if (typeof member === "function") found.push(prefix + key); else walk(member, prefix + key + "."); } }; walk(window.webxfce, ""); return found; });
  check("everyOperationInApi", names.every((name) => present.includes(name)));
  check("noApiMemberOutsideTable", present.length === names.length);
});
