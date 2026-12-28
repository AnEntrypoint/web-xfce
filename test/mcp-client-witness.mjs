import { ResourceUpdatedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { scenario } from "./kit/kit.mjs";
import { findNode } from "./kit/mcp.mjs";

await scenario("mcp-client-witness", { serve: "desktop", browser: false }, async ({ mcp, check, notes, sleep }) => {
  const { client, call, json, resource, tools: listTools } = await mcp();
  check("initialized", client.getServerVersion()?.name === "web-xfce-desktop");

  const tools = await listTools();
  const required = ["desktop_screenshot", "desktop_list_windows", "desktop_focus", "desktop_move", "desktop_resize", "desktop_close", "desktop_launch", "desktop_click", "desktop_type", "desktop_key", "desktop_read_window", "desktop_open_file"];
  check("toolsListed", required.every((name) => tools.includes(name)));
  const resources = (await client.listResources()).resources.map((resource) => resource.uri);
  check("resourcesListed", ["desktop://windows", "desktop://notifications"].every((uri) => resources.includes(uri)));

  const shot = await call("desktop_screenshot");
  check("screenshot", shot.content?.[0]?.type === "image" && shot.content[0].data.length > 1000);

  const updates = [];
  client.setNotificationHandler(ResourceUpdatedNotificationSchema, (note) => updates.push(note.params.uri));
  await client.subscribeResource({ uri: "desktop://notifications" });
  await client.subscribeResource({ uri: "desktop://windows" });
  await sleep(700);

  const editorWindow = (await json("desktop_launch", { app: "editor" })).windows[0];
  check("launchEditor", Boolean(editorWindow?.id));
  await sleep(700);

  const clicked = await call("desktop_click", { window: editorWindow.id, x: 60, y: 60 });
  check("clickInWindow", !clicked.isError);
  const typed = await call("desktop_type", { window: editorWindow.id, text: "hello from the witness" });
  check("typeIntoWindow", !typed.isError);
  await call("desktop_key", { window: editorWindow.id, key: "Enter" });
  await call("desktop_type", { window: editorWindow.id, text: "second line" });
  const tree = await json("desktop_read_window", { id: editorWindow.id });
  const textarea = findNode(tree, (node) => node.role === "textbox");
  check("uiTreeHasTypedText", textarea?.value === "hello from the witness\nsecond line");

  const moved = await json("desktop_move", { id: editorWindow.id, x: 220, y: 160 });
  const resized = await json("desktop_resize", { id: editorWindow.id, width: 500, height: 360 });
  check("moveAndResize", moved.ok === true && resized.ok === true);
  const listed = await json("desktop_list_windows");
  const after = listed.find((win) => win.id === editorWindow.id);
  check("geometryReported", after && after.x === 220 && after.y === 160 && after.width === 500);
  await call("desktop_focus", { id: editorWindow.id });

  const fileOpen = await call("desktop_open_file", { path: "/workspace/notes.md", content: "# from a file" });
  check("openFileOpensEditorOrCraft", !fileOpen.isError);
  const photo = await call("desktop_open_file", { path: "/workspace/photo.jpg" });
  check("unknownFileIsError", photo.isError === true);

  await call("desktop_key", { key: "PrintScreen" });
  await sleep(900);
  const noticeList = (await json("desktop_list_apps"));
  check("appsListed", ["cadcraft", "wordcraft", "thebird", "editor"].every((id) => noticeList.some((app) => app.id === id)));
  const noticeText = (await resource("desktop://notifications")).map((entry) => entry.text);
  check("notificationResourceUpdated", noticeText.some((text) => text.includes("Screenshot")) && updates.includes("desktop://notifications"));
  check("windowResourceUpdated", updates.includes("desktop://windows"));

  const terminal = (await json("desktop_launch", { app: "thebird" }))?.windows?.[0] ?? null;
  check("terminalLaunched", Boolean(terminal?.id));
  if (terminal) {
    await sleep(12000);
    const terminalBox = await call("desktop_click", { window: terminal.id, x: Math.round(terminal.width / 2), y: Math.round(terminal.height / 2) });
    check("terminalClicked", !terminalBox.isError);
    await call("desktop_type", { window: terminal.id, text: "echo $((6*7))" });
    await call("desktop_key", { window: terminal.id, key: "Enter" });
    let output = "";
    for (let attempt = 0; attempt < 30 && !/^42$/m.test(output); attempt++) {
      await sleep(1000);
      const read = await json("desktop_read_window", { id: terminal.id });
      output = read.frameText ?? "";
    }
    check("terminalRunsTypedCommand", /^42$/m.test(output));
    notes.terminalOutput = "terminal output read through desktop_read_window's frameText: " + JSON.stringify(output.split("\n").slice(-4));
    await call("desktop_close", { id: terminal.id });
  }

  for (const win of (await json("desktop_list_windows"))) {
    await call("desktop_close", { id: win.id });
  }
  await sleep(500);
  check("closedEverything", (await json("desktop_list_windows")).length === 0);
  notes.limit = "terminal typing needs a terminal hook from thebird-almostnode (stage 4); not witnessed here";
});
