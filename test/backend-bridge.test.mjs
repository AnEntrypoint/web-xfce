import { scenario } from "./kit/kit.mjs";

await scenario("backend-bridge", { serve: "desktop", settle: 300, before: ({ page, base }) => page.route("**/*", (route) => (route.request().url().startsWith(base) ? route.continue() : route.abort())) }, async ({ page, check, sleep, bridge, api }) => {
  const config = await page.evaluate(async () => (await fetch("api/config")).json());
  check("backendFromConfig", config.backend?.kind === "thebird-almostnode" && typeof config.backend.url === "string");

  const count = async () => (await api("windows")).length;
  const before = await count();
  const opened = await bridge({ id: "open-1", op: "window.open", args: { title: "Registered panel", url: "about:blank" } });
  check("windowOpenedByBackend", opened.ok === true && (await count()) === before + 1);
  const panelId = opened.result?.id;

  const focused = await bridge({ id: "focus-1", op: "window.focus", args: { id: panelId } });
  check("windowFocusedByBackend", focused.ok === true && focused.result?.ok === true);

  const notified = await bridge({ id: "notify-1", op: "notify", args: { text: "backend says hello" } });
  const hasNote = async (text) => (await api("notifications")).some((note) => note.text === text);
  check("notificationFromBackend", notified.ok === true && (await hasNote("backend says hello")));

  const listed = await bridge({ id: "list-1", op: "window.list", args: {} });
  check("windowListReplies", Array.isArray(listed.result) && listed.result.some((win) => win.id === panelId));

  const closed = await bridge({ id: "close-1", op: "window.close", args: { id: panelId } });
  check("windowClosedByBackend", closed.ok === true && closed.result?.ok === true && (await count()) === before);

  check("unknownOpRefused", (await bridge({ id: "bad-1", op: "window.explode", args: {} })).ok === false);

  await page.evaluate(() => window.postMessage({ ns: "webxfce", v: 1, id: "foreign-1", op: "notify", args: { text: "from elsewhere" } }, "https://example.invalid"));
  await sleep(200);
  check("foreignOriginIgnored", !(await hasNote("from elsewhere")));
});
