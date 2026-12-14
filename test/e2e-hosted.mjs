import fs from "node:fs";
import path from "node:path";
import { artifact, scenario } from "./kit/kit.mjs";
import { findNode } from "./kit/mcp.mjs";

await scenario("e2e", { browser: false, finish: ({ results }) => (artifact("docs/e2e/report.json", results, 1), results) }, async ({ mcp, check, note, sleep, until, base, root }) => {
  const { call, json, resource } = await mcp();
  note("desktopUrl", base);
  const screenshots = note("screenshots", []);
  const shotDir = path.join(root, "docs", "e2e");
  fs.mkdirSync(shotDir, { recursive: true });
  const shot = async (name) => {
    const result = await call("desktop_screenshot");
    const file = path.join(shotDir, name + ".png");
    fs.writeFileSync(file, Buffer.from(result.content[0].data, "base64"));
    screenshots.push(path.relative(root, file));
  };
  const runInTerminal = async (terminal, command, expect, ms = 40000) => {
    await call("desktop_focus", { id: terminal.id });
    await call("desktop_click", { window: terminal.id, x: Math.round(terminal.width / 2), y: Math.round(terminal.height / 2) });
    await call("desktop_type", { window: terminal.id, text: command });
    await call("desktop_key", { window: terminal.id, key: "Enter" });
    return until(async () => { const read = await json("desktop_read_window", { id: terminal.id }); return expect.test(read.frameText ?? "") ? read.frameText : null; }, ms);
  };
  await call("desktop_open");
  await shot("01-desktop");
  check("desktopOpens", (await json("desktop_list_apps")).length > 10);

  const terminal = (await json("desktop_launch", { app: "thebird" })).windows[0];
  check("terminalWindowOpens", Boolean(terminal));
  await until(async () => (await json("desktop_read_window", { id: terminal.id })).frameText?.includes("/workspace>"), 90000);
  const out = await runInTerminal(terminal, "echo e2e-$((6*7))", /^e2e-42$/m);
  check("terminalRunsCommand", Boolean(out));
  await shot("02-terminal");

  const written = await runInTerminal(terminal, "echo hello-from-e2e > /workspace/e2e.txt && cat /workspace/e2e.txt", /^hello-from-e2e$/m);
  check("terminalWritesFile", Boolean(written));
  const listing = await runInTerminal(terminal, "ls /workspace", /e2e\.txt/);
  check("fileVisibleInListing", Boolean(listing));
  const installed = await runInTerminal(terminal, "cd /workspace && npm install left-pad && node -e \"console.log('pad:' + require('left-pad')('7', 3, '0'))\"", /^pad:007$/m, 180000);
  check("agentInstallsAToolThroughTheDesktop", Boolean(installed));
  if (!installed) note("installTail", ((await json("desktop_read_window", { id: terminal.id })).frameText ?? "").split("\n").slice(-8));

  await runInTerminal(terminal, "mkdir -p /workspace/panels/e2epanel && echo '<h1>E2E panel</h1>' > /workspace/panels/e2epanel/index.html", /\$|>/);
  const iface = await until(async () => (await resource("desktop://interfaces")).findNode((entry) => entry.id === "panel:e2epanel" && entry.window), 60000);
  check("generatedInterfaceRegistered", Boolean(iface));
  const panelWindow = await until(async () => (await json("desktop_list_windows")).findNode((win) => win.title === (iface?.title ?? "e2epanel")), 10000);
  check("generatedInterfaceIsDesktopWindow", Boolean(panelWindow));
  await call("desktop_focus", { id: panelWindow.id });
  await shot("03-generated-interface");
  await runInTerminal(terminal, "echo '<h1>E2E panel reloaded</h1>' > /workspace/panels/e2epanel/index.html", /\$|>/);
  const reloaded = await until(async () => { const tree = await json("desktop_read_window", { id: panelWindow.id }); return JSON.stringify(tree).includes("frame"); }, 5000);
  check("interfaceWindowReadable", Boolean(reloaded));

  const editor = (await json("desktop_launch", { app: "editor" })).windows[0];
  const editorBox = findNode(await json("desktop_read_window", { id: editor.id }), (node) => node.role === "textbox" && node.bounds)?.bounds;
  await call("desktop_click", { x: editorBox.x + 20, y: editorBox.y + 10 });
  await call("desktop_type", { window: editor.id, text: "written through the MCP server" });
  const tree = await json("desktop_read_window", { id: editor.id });
  check("editorTypedText", findNode(tree, (node) => node.role === "textbox")?.value === "written through the MCP server");
  await shot("04-editor");

  await call("desktop_key", { key: "PrintScreen" });
  await sleep(900);
  const notes = (await resource("desktop://notifications")).map((entry) => entry.text);
  check("screenshotNotified", notes.some((text) => /screenshot/i.test(text)));
  const settingsWindow = (await json("desktop_launch", { app: "settings" })).windows[0];
  await sleep(600);
  const settingsTree = await json("desktop_read_window", { id: settingsWindow.id });
  const box = findNode(settingsTree, (node) => ["checkbox", "textbox", "combobox"].includes(node.role) && node.bounds && /\//.test(node.name ?? ""));
  check("settingsHasControls", Boolean(box));
  const before = JSON.stringify(await resource("desktop://settings"));
  await call("desktop_click", { x: box.bounds.x + Math.round(box.bounds.width / 2), y: box.bounds.y + Math.round(box.bounds.height / 2) });
  if (box.role === "checkbox") await call("desktop_key", { key: "space" });
  else {
    await call("desktop_key", { key: "Control+a" });
    await call("desktop_type", { text: "menu,minimize,maximize,close" });
  }
  await call("desktop_key", { key: "Tab" });
  await sleep(500);
  const after = JSON.stringify(await resource("desktop://settings"));
  check("settingChangeRecorded", before !== after);
  note("settingsDiag", { before, after, role: box.role, name: box.name });
  await shot("05-settings");

  await runInTerminal(terminal, "node -e \"require('http').createServer((q,r)=>r.end('ok')).listen(3101)\"", /./);
  check("webserverBecomesDesktopInterface", Boolean(await until(async () => (await resource("desktop://interfaces")).findNode((entry) => entry.id === "port:3101"), 60000)));
  check("thebirdNotificationsPresent", Boolean(await until(async () => (await resource("desktop://notifications")).some((entry) => /3101/.test(entry.text)), 20000)));
  await shot("06-final");
});
