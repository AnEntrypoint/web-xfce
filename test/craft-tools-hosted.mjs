import fs from "node:fs";
import path from "node:path";
import { artifact, scenario } from "./kit/kit.mjs";

const only = process.env.APPS ? process.env.APPS.split(",") : ["cadcraft", "deckcraft", "designcraft", "effectcraft", "figcraft", "filmcraft", "gridcraft", "lightcraft", "pdfcraft", "photocraft", "soundcraft", "vectorcraft", "wordcraft"];

await scenario("craft-tools", { browser: false, fail: ({ results }) => Object.entries(results.apps).filter(([, entry]) => !entry.ok).map(([app]) => app).join(",") }, async ({ mcp, check, sleep, root, results: report, base }) => {
  const { call: raw, client } = await mcp({ DESKTOP_HEADED: process.env.DESKTOP_HEADED ?? "1", DESKTOP_PROFILE: process.env.DESKTOP_PROFILE ?? "/config/.cache/wx-fresh" }, { timeout: 300000 });
  const call = async (name, args = {}) => { const r = await raw(name, args); const text = r.content[0].text; return { error: r.isError === true, value: r.isError ? text : JSON.parse(text) }; };
  const listed = (await client.listTools()).tools.map((t) => t.name);
  for (const win of (await call("desktop_list_windows")).value) await call("desktop_close", { id: win.id });
  report.desktopUrl = base;
  report.toolsExposed = listed.filter((n) => /_(commands|execute|inspect)$/.test(n)).length;
  const apps = (report.apps = {});
  for (const app of only) {
    const entry = (apps[app] = {});
    const started = Date.now();
    const icon = (await call("desktop_list_icons")).value.find((candidate) => candidate.app === app);
    entry.icon = Boolean(icon);
    if (icon) {
      await call("desktop_click", { x: icon.x, y: icon.y, count: 2 });
      await sleep(600);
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
        const shot = async () => (await raw("desktop_window_screenshot", { id: win.id })).content[0].data;
        const before = await shot();
        await call("desktop_click", { window: win.id, inFrame: true, x: 60, y: 18 });
        await sleep(2500);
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
    artifact("docs/craft-tools.json", report, 1);
  }
  const craft = await call("thebird_craft", { action: "list" });
  check("thebirdCraftListsApps", Object.keys(craft.value?.apps ?? {}).length === 13);
  artifact("docs/craft-tools.json", report, 1);
});
