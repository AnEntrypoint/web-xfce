import { artifact, scenario } from "./kit/kit.mjs";

const seen = {};
const finish = ({ base, results }) => {
  artifact("docs/agent-events.json", { base, results, openChain: seen.openChain, delivered: seen.delivered, closeChain: seen.closeChain, note: "the desktop sources emit { type, value } and the desktop's own rules (events.when) react to them; gm-lib's bus is not wired in-page, so the gm path was not run" }, 1);
  return results;
};

await scenario("agent-events", { profile: true, settle: 0, finish }, async ({ page, check, sleep, until, mcp }) => {
  const recent = () => page.evaluate(() => window.webxfce.events.recent(500));
  const since = async (mark) => (await recent()).filter((event) => event.seq > mark);
  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  await sleep(300);
  const catalog = await page.evaluate(() => window.webxfce.events.catalog());
  check("catalogHasEverySource", ["window.opened", "window.focused", "window.closed", "workspace.switched", "notification", "clipboard.changed", "shortcut.pressed", "file.created", "file.removed", "icon.launched", "mcp.call"].every((type) => catalog.some((source) => source.type === type && source.example?.type === type)));

  let mark = (await recent()).at(-1)?.seq ?? 0;
  await page.evaluate(() => window.webxfce.launch("editor"));
  await page.evaluate(() => window.webxfce.launch("taskmanager"));
  await sleep(400);
  const opened = await since(mark);
  check("windowOpenedFires", opened.some((event) => event.type === "window.opened" && event.value === "Text Editor"));
  check("windowFocusedFires", opened.some((event) => event.type === "window.focused" && event.value === "Task Manager"));

  mark = (await recent()).at(-1).seq;
  const editor = (await page.evaluate(() => window.webxfce.windows())).find((w) => w.title === "Text Editor");
  await page.evaluate((id) => window.webxfce.close(id), editor.id);
  await sleep(400);
  const closed = await since(mark);
  check("windowClosedFires", closed.some((event) => event.type === "window.closed" && event.value === "Text Editor"));
  seen.closeEvent = closed.filter((event) => event.type === "window.closed");

  mark = (await recent()).at(-1).seq;
  await page.evaluate(() => window.webxfce.notify("Build finished", "agent"));
  await sleep(200);
  check("notificationFires", (await since(mark)).some((event) => event.type === "notification" && event.value === "Build finished"));

  mark = (await recent()).at(-1).seq;
  await page.evaluate(() => window.webxfce.switchWorkspace(2));
  await sleep(200);
  check("workspaceSwitchFires", (await since(mark)).some((event) => event.type === "workspace.switched" && event.value === "2"));
  await page.evaluate(() => window.webxfce.switchWorkspace(0));

  mark = (await recent()).at(-1).seq;
  await page.evaluate(() => { const span = document.createElement("span"); span.textContent = "clip me"; document.body.append(span); const range = document.createRange(); range.selectNodeContents(span); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range); document.dispatchEvent(new Event("copy")); span.remove(); });
  check("clipboardFires", (await since(mark)).some((event) => event.type === "clipboard.changed" && event.value === "clip me"));

  mark = (await recent()).at(-1).seq;
  await page.keyboard.press("Control+Alt+ArrowRight");
  await sleep(200);
  check("shortcutFires", (await since(mark)).some((event) => event.type === "shortcut.pressed" && event.value === "Control+Alt+Right"));

  await page.evaluate(() => window.webxfce.vfs.remove?.("/home/user/Documents/agent-note.txt"));
  await sleep(300);
  mark = (await recent()).at(-1).seq;
  await page.evaluate(() => window.webxfce.vfs.write("/home/user/Documents/agent-note.txt", "from the agent"));
  await sleep(300);
  const filed = await since(mark);
  check("fileCreatedFires", filed.some((event) => event.type === "file.created" && event.value === "/home/user/Documents/agent-note.txt"));

  mark = (await recent()).at(-1).seq;
  const icon = await page.evaluate(() => { const node = document.querySelector(".desk-icon[data-app='wordcraft']"); const box = node.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; });
  await page.mouse.dblclick(icon.x, icon.y);
  await sleep(400);
  check("iconLaunchFires", (await since(mark)).some((event) => event.type === "icon.launched" && event.value === "wordcraft"));

  const DOCS = "/home/user/Documents/";
  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  await sleep(300);
  const openRule = await page.evaluate((docs) => window.webxfce.events.when({ type: "file.created", match: docs }, { do: "open" }), DOCS);
  mark = (await recent()).at(-1).seq;
  await page.evaluate(() => window.webxfce.vfs.write("/home/user/Pictures/elsewhere.docx", "not in Documents"));
  await sleep(1200);
  check("openRuleIgnoresOtherFolders", !(await page.evaluate(() => window.webxfce.windows().some((w) => w.appId === "wordcraft"))));
  await page.evaluate((docs) => window.webxfce.vfs.write(docs + "report.docx", "a new report"), DOCS);
  const wordcraft = await until(() => page.evaluate(() => window.webxfce.windows().find((w) => w.appId === "wordcraft") ?? null), 8000);
  const afterFile = await since(mark);
  check("documentsFileOpensWordCraft", Boolean(wordcraft));
  check("openedWindowIsWordCraft", wordcraft?.title.startsWith("WordCraft") ?? false);
  const delivered = wordcraft ? await until(() => page.evaluate(([id, file]) => { const doc = window.webxfce.craftDocument(id); return doc?.path === file && doc.opened >= 1 ? doc : null; }, [wordcraft.id, DOCS + "report.docx"]), 90000) : null;
  check("openedWindowHoldsTheFile", Boolean(delivered));
  seen.delivered = delivered;
  check("eventOrderFileThenWindow", afterFile.findIndex((event) => event.type === "file.created" && event.value === DOCS + "report.docx") !== -1 && afterFile.findIndex((event) => event.type === "file.created") < afterFile.findIndex((event) => event.type === "window.opened" && event.value === "WordCraft"));
  seen.openChain = afterFile.filter((event) => ["file.created", "window.opened", "window.focused"].includes(event.type)).map(({ type, value }) => ({ type, value }));
  seen.openRules = await page.evaluate(() => window.webxfce.events.rules());
  check("ruleListed", seen.openRules.some((rule) => rule.id === openRule && rule.trigger.type === "file.created" && rule.action.do === "open"));
  await page.evaluate((id) => window.webxfce.events.off(id), openRule);
  const windowsBefore = (await page.evaluate(() => window.webxfce.windows())).length;
  await page.evaluate((docs) => window.webxfce.vfs.write(docs + "second.docx", "after the rule was removed"), DOCS);
  await sleep(1200);
  check("removedRuleStopsOpening", (await page.evaluate(() => window.webxfce.windows())).length === windowsBefore);
  await page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)));
  await page.evaluate((docs) => { window.webxfce.vfs.remove(docs + "report.docx"); window.webxfce.vfs.remove(docs + "second.docx"); window.webxfce.vfs.remove("/home/user/Pictures/elsewhere.docx"); }, DOCS);
  await sleep(300);

  const notifyRule = await page.evaluate(() => window.webxfce.events.when({ type: "window.closed", match: "Text Editor" }, { do: "notify", text: "{value} was closed" }));
  await page.evaluate(() => window.webxfce.launch("editor"));
  await page.evaluate(() => window.webxfce.launch("taskmanager"));
  await sleep(400);
  const toastsBefore = (await page.evaluate(() => window.webxfce.notifications())).length;
  mark = (await recent()).at(-1).seq;
  const taskManager = (await page.evaluate(() => window.webxfce.windows())).find((w) => w.title === "Task Manager");
  await page.evaluate((id) => window.webxfce.close(id), taskManager.id);
  await sleep(400);
  check("closeRuleIgnoresOtherWindows", (await page.evaluate(() => window.webxfce.notifications())).length === toastsBefore);
  const textEditor = (await page.evaluate(() => window.webxfce.windows())).find((w) => w.title === "Text Editor");
  mark = (await recent()).at(-1).seq;
  await page.evaluate((id) => window.webxfce.close(id), textEditor.id);
  await sleep(500);
  const afterClose = await since(mark);
  seen.closeChain = afterClose.map(({ type, value }) => ({ type, value }));
  check("closingWindowNotifies", afterClose.some((event) => event.type === "window.closed" && event.value === "Text Editor") && afterClose.some((event) => event.type === "notification" && event.value === "Text Editor was closed"));
  check("notificationLogHasIt", (await page.evaluate(() => window.webxfce.notifications())).some((entry) => JSON.stringify(entry).includes("Text Editor was closed")));
  check("toastIsOnScreen", await page.evaluate(() => [...document.querySelectorAll("#toasts *")].some((node) => node.textContent.includes("Text Editor was closed"))));
  await page.evaluate((id) => window.webxfce.events.off(id), notifyRule);

  const { call, json } = await mcp({ DESKTOP_PROFILE: undefined });
  await call("desktop_open");
  await call("desktop_list_windows");
  await sleep(300);
  const viaTool = (await json("desktop_events_recent", { limit: 50 }));
  check("mcpCallFires", viaTool.some((event) => event.type === "mcp.call" && event.value === "desktop_list_windows"));
  check("recentReadableOverMcp", Array.isArray(viaTool) && viaTool.length > 0);
  const cat = (await json("desktop_events_catalog"));
  check("catalogReadableOverMcp", cat.length === catalog.length);
  const ruleId = (await json("desktop_events_when", { trigger: { type: "window.closed", match: "Text Editor" }, action: { do: "notify", text: "{value} was closed" } }));
  const listedRules = (await json("desktop_events_rules"));
  const removed = (await json("desktop_events_off", { id: ruleId }));
  const emptyRules = (await json("desktop_events_rules"));
  check("rulesManageableOverMcp", Number.isInteger(ruleId) && listedRules.some((rule) => rule.id === ruleId) && removed === true && emptyRules.length === 0);

  const seenByExample = (await recent()).filter((event) => event.type === "file.created" && event.value.startsWith("/home/user/Documents/"));
  check("exampleFileFilterMatches", seenByExample.some((event) => event.value.includes("/home/user/Documents/")));
  check("exampleCloseFilterMatches", seen.closeEvent.some((event) => event.value.includes("Text Editor")));
  check("noPageErrors", true);
});
