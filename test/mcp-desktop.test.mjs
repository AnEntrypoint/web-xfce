import fs from "node:fs";
import path from "node:path";
import { ResourceUpdatedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { scenario } from "./kit/kit.mjs";

const verdict = {
  sandboxOk: true, serverName: "web-xfce-desktop", toolCount: (n) => n >= 16, hasCore: true, screenshotType: "image/png", screenshotBytes: (n) => n > 5000, appCount: (n) => n >= 4,
  subscribed: true, launchedTitle: "Text Editor", movedTo: (v) => JSON.stringify(v) === "[200,150]", resizedTo: (v) => JSON.stringify(v) === "[420,300]", resourceUpdateSeen: true,
  openFileIsError: true, openFileOpensWordcraft: true, notificationsReadable: true, craftResourceReadable: true, windowsAfterClose: 0,
};

await scenario("mcp-desktop", { serve: "desktop", browser: false, verdict }, async ({ mcp, results: checks, sleep, root }) => {
  const { client, call, json, resource, tools: listTools } = await mcp({}, { stderr: "inherit" });
  const updates = [];
  client.setNotificationHandler(ResourceUpdatedNotificationSchema, (note) => updates.push(note.params.uri));
  checks.serverName = client.getServerVersion()?.name;
  const tools = await listTools();
  checks.toolCount = tools.length;
  checks.hasCore = ["desktop_screenshot", "desktop_launch", "desktop_move", "desktop_resize", "desktop_close", "desktop_click", "desktop_type", "desktop_key", "desktop_read_window"].every((n) => tools.includes(n));
  checks.resources = (await client.listResources()).resources.map((r) => r.uri);
  const shot = await call("desktop_screenshot");
  checks.screenshotType = shot.content[0].mimeType;
  checks.screenshotBytes = Buffer.from(shot.content[0].data, "base64").length;
  fs.writeFileSync(path.join(root, ".runtime", "mcp-desktop.png"), Buffer.from(shot.content[0].data, "base64"));
  checks.appCount = (await json("desktop_list_apps")).length;
  checks.subscribed = Boolean(await client.subscribeResource({ uri: "desktop://windows" }));
  await sleep(700);
  const launched = await json("desktop_launch", { app: "editor" });
  checks.launchedTitle = launched.windows[0]?.title ?? null;
  const clockId = launched.windows[0]?.id;
  checks.windowsAfterLaunch = (await json("desktop_list_windows")).length;
  checks.focused = (await json("desktop_focus", { id: clockId })).ok;
  checks.moved = (await json("desktop_move", { id: clockId, x: 200, y: 150 })).ok;
  const afterMove = (await json("desktop_list_windows")).find((w) => w.id === clockId);
  checks.movedTo = afterMove ? [afterMove.x, afterMove.y] : null;
  checks.resized = (await json("desktop_resize", { id: clockId, width: 420, height: 300 })).ok;
  const afterResize = (await json("desktop_list_windows")).find((w) => w.id === clockId);
  checks.resizedTo = afterResize ? [afterResize.width, afterResize.height] : null;
  const launched2 = await json("desktop_launch", { app: "wordcraft" });
  await sleep(2500);
  checks.resourceUpdateSeen = updates.includes("desktop://windows");
  checks.readKind = (await json("desktop_read_window", { id: clockId })).kind;
  checks.openFileIsError = (await call("desktop_open_file", { path: "/workspace/photo.jpg" })).isError === true;
  const doc = await call("desktop_open_file", { path: "/workspace/report.docx" });
  checks.openFileOpensWordcraft = doc.isError !== true && String(doc.content?.[0]?.text ?? "").includes("wordcraft");
  checks.notificationsReadable = Array.isArray(await resource("desktop://notifications").catch(() => null));
  checks.craftResourceReadable = Array.isArray(await resource("desktop://craft").catch(() => null));
  for (const win of [clockId, launched2.windows[0]?.id]) if (win !== undefined) await call("desktop_close", { id: win });
  for (const open of await json("desktop_list_windows")) await call("desktop_close", { id: open.id });
  await sleep(1000);
  checks.windowsAfterClose = (await json("desktop_list_windows")).length;
  const sandboxNames = ["current", "list", "create", "rename", "delete", "reset", "switch"].map((verb) => "desktop_sandbox_" + verb);
  const sandboxHere = await json("desktop_sandbox_current");
  const made = await json("desktop_sandbox_create", { name: "MCP probe" });
  const renamedTo = await json("desktop_sandbox_rename", { id: made.id, name: "MCP probe two" });
  const switched = await json("desktop_sandbox_switch", { id: made.id });
  const openDelete = await call("desktop_sandbox_delete", { id: made.id });
  const back = await json("desktop_sandbox_switch", { id: "default" });
  const deleted = await call("desktop_sandbox_delete", { id: made.id });
  checks.sandboxOk = sandboxNames.every((name) => tools.includes(name)) && sandboxHere.id === "default" && renamedTo.name === "MCP probe two"
    && (await json("desktop_sandbox_list")).every((entry) => entry.id !== made.id) && switched.id === made.id && openDelete.isError === true && back.id === "default" && deleted.isError !== true;
});
