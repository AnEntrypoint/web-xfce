import { scenario, serve } from "./kit/kit.mjs";

const ENGINE = `<!doctype html><title>stub engine</title><script>
const seat = { got: [], kinds: [], media: null };
window.seat = seat;
seat.say = (kind, extra) => parent.postMessage({ ns: "freefall-seat", kind, ...extra }, "*");
seat.reply = (type, data) => seat.say("message", { data: JSON.stringify({ type, data }) });
addEventListener("message", (event) => {
  const message = event.data;
  if (event.source !== parent || message?.ns !== "freefall-seat") return;
  seat.kinds.push(message.kind);
  if (message.kind === "connect") seat.say("open");
  if (message.kind !== "send") return;
  if (typeof message.data !== "string") {
    seat.media = { kind: message.data[0], bytes: message.data.length };
    seat.jpeg = message.data.slice(13);
    return;
  }
  const sent = JSON.parse(message.data);
  seat.got.push(sent);
  if (sent.type === "session.create") seat.reply("session.created", { session: "stub", provider: "stub:model" });
});
seat.say("ready");
</script>`;

await scenario("freefall-seat", { serve: "desktop", boot: false, clear: true, pageErrors: true }, async ({ page, base, check, until, defer }) => {
  const stub = await serve((request, response) => response.writeHead(200, { "content-type": "text/html" }).end(ENGINE));
  defer(stub.stop);
  const origin = new URL(stub.url).origin;

  await page.goto(base + "?sandbox=default&backend=" + encodeURIComponent(stub.url), { waitUntil: "load" });
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
  await page.evaluate(() => window.webxfce.launch("freefall"));
  await until(() => page.frames().some((frame) => frame.name() === "freefall-desktop" && frame.url().startsWith(origin)), 15000);
  const engine = page.frames().find((frame) => frame.name() === "freefall-desktop");

  const sent = (type) => engine.evaluate((wanted) => window.seat.got.filter((message) => message.type === wanted).map((message) => message.data), type);
  const reply = (type, data) => engine.evaluate(([kind, body]) => window.seat.reply(kind, body), [type, data]);
  await until(async () => (await sent("client.state")).length > 0, 20000);

  const [created] = await sent("session.create");
  check("sessionDescribesTheDesktop", created.client === "web-xfce" && created.mode === "background" && created.input_backend === "dom" && created.capabilities.includes("ax.hit") && !created.drive_consent, JSON.stringify(created));
  check("screenshotIsSent", (await engine.evaluate(() => window.seat.media))?.kind === 1, "no video frame");

  const table = async () => (await sent("ax.elements")).filter((data) => data.elements).at(-1);
  const look = async () => {
    const before = await engine.evaluate(() => window.seat.kinds.filter((kind) => kind === "looked").length);
    await engine.evaluate(() => window.seat.say("look"));
    await until(() => engine.evaluate((count) => window.seat.kinds.filter((kind) => kind === "looked").length > count, before), 20000);
  };
  const find = async (predicate) => {
    await look();
    const current = await table();
    const at = current.elements.findIndex(predicate);
    return at < 0 ? null : { table: current.table, n: at + 1 };
  };
  let id = 0;
  const results = async () => (await sent("computer.command.results")).flatMap((data) => data.results);
  const start = async (command) => {
    const cmd_id = "c" + (id += 1);
    await reply("computer.commands", { cmds: [{ cmd_id, args: {}, line: command.verb, ...command }] });
    return cmd_id;
  };
  const finished = async (cmd_id) => {
    await until(async () => (await results()).some((result) => result.cmd_id === cmd_id), 20000);
    return (await results()).find((result) => result.cmd_id === cmd_id);
  };
  const run = async (command) => finished(await start(command));
  const windows = () => page.evaluate(() => [...document.querySelectorAll(".window-title")].map((node) => node.textContent));

  const planned = await run({ verb: "open", args: { text: "Text Editor" }, mode: "dry-run" });
  check("dryRunPostsNothing", planned.observed?.via === "dry-run" && !(await windows()).includes("Text Editor"), JSON.stringify(planned));

  const opened = await run({ verb: "open", args: { text: "Text Editor" } });
  check("opensAnApp", opened.ok && (await windows()).includes("Text Editor"), JSON.stringify(opened));

  const field = await find((entry) => entry.role === "field");
  const typed = await run({ verb: "el_type", args: { text: "typed by the agent" }, element: field });
  const value = await page.evaluate(() => [...document.querySelectorAll("textarea")].map((node) => node.value).join(""));
  check("typesIntoANumberedElement", typed.ok && value.includes("typed by the agent"), JSON.stringify(typed) + " " + value);

  await page.evaluate(() => {
    const field = document.querySelector("textarea.editor");
    window.times = [];
    for (const type of ["input", "keydown"]) field.addEventListener(type, () => window.times.push(performance.now()));
    field.focus();
  });
  await reply("computer.commands", { cmds: [{ cmd_id: "g1", verb: "type", args: { text: "a" }, line: "type" }, { cmd_id: "g2", verb: "press", args: { keys: ["return"] }, line: "press" }] });
  await finished("g2");
  const times = await page.evaluate(() => window.times);
  check("actionsReachAnAppAFrameApart", times[1] - times[0] >= 80, JSON.stringify(times));

  await page.evaluate(() => {
    const panel = document.createElement("div");
    panel.id = "settings-panel";
    panel.style.cssText = "position:fixed;left:700px;top:600px;z-index:99999";
    const button = document.createElement("button");
    button.textContent = "Only the person";
    button.addEventListener("click", () => (window.pressed = true));
    panel.append(button);
    document.body.append(panel);
  });
  const theirs = await find((entry) => entry.title === "Only the person");
  const refused = await run({ verb: "el_press", element: theirs });
  check("thePersonsControlsAreRefused", !refused.ok && refused.error.startsWith("system_prompt_in_front") && !(await page.evaluate(() => window.pressed)), JSON.stringify(refused));

  await page.evaluate(() => window.webxfce.launch("freefall"));
  await look();
  const listed = (await table()).elements.map((entry) => entry.title);
  check("freefallsOwnControlsAreNotOffered", !listed.some((title) => ["Start task", "Task for Freefall", "Use the real screen (the browser asks)"].includes(title)), JSON.stringify(listed));

  await reply("confirm.request", { confirm_id: "q1", summary: "send the message", countdown_s: 60 });
  await page.waitForSelector(".freefall-dialog .freefall-allow");
  const allow = await page.evaluate(() => {
    const rect = document.querySelector(".freefall-allow").getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, width: innerWidth };
  });
  await look();
  const shown = (await sent("media.frame.meta")).at(-1);
  const scale = shown.width / allow.width;
  const clicked = await run({ verb: "click", args: { x: Math.round(allow.x * scale), y: Math.round(allow.y * scale) }, frame_seq: shown.seq });
  const pressed = await run({ verb: "press", args: { keys: ["return"] } });
  check("anAgentCannotAnswerTheQuestion", [clicked, pressed].every((result) => !result.ok && result.error.startsWith("system_prompt_in_front")) && (await sent("confirm.reply")).length === 0, JSON.stringify([clicked, pressed]));
  await page.click(".freefall-dialog .freefall-allow");
  await until(async () => (await sent("confirm.reply")).length > 0, 5000);
  check("thePersonAnswersTheQuestion", (await sent("confirm.reply"))[0].approved === true, "not approved");

  await page.evaluate(() => {
    const frame = document.createElement("iframe");
    frame.dataset.craft = "stubcraft";
    frame.style.cssText = "position:fixed;left:900px;top:500px;width:200px;height:100px;border:0;z-index:99999";
    frame.srcdoc = `<body style="margin:0"><canvas width="200" height="100" style="display:block"></canvas><script>
      document.querySelector("canvas").getContext("webgl2");
      const picture = document.createElement("canvas");
      picture.width = 200;
      picture.height = 100;
      const ink = picture.getContext("2d");
      ink.fillStyle = "#f00";
      ink.fillRect(0, 0, 200, 100);
      window.stubcraft = { screenshot: async () => ({ base64: picture.toDataURL("image/png").split(",")[1] }) };
    </scr` + `ipt>`;
    document.body.append(frame);
  });
  await until(() => page.evaluate(() => Boolean(document.querySelector('iframe[data-craft="stubcraft"]').contentWindow.stubcraft)), 5000);
  await look();
  const seen = await engine.evaluate(async (width) => {
    const bitmap = await createImageBitmap(new Blob([window.seat.jpeg], { type: "image/jpeg" }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ink = canvas.getContext("2d");
    ink.drawImage(bitmap, 0, 0);
    const scale = bitmap.width / width;
    return [...ink.getImageData(Math.round(1000 * scale), Math.round(550 * scale), 1, 1).data];
  }, await page.evaluate(() => innerWidth));
  check("anAppThatPaintsItsOwnCanvasIsSeen", seen[0] > 200 && seen[1] < 60 && seen[2] < 60, JSON.stringify(seen));

  const app = page.frames().find((frame) => frame.parentFrame() === page.mainFrame() && frame.url() === "about:srcdoc");
  const ask = async (confirm_id) => {
    await app.evaluate(() => {
      const field = document.querySelector("input") ?? document.body.appendChild(document.createElement("input"));
      window.lost = 0;
      window.keys = 0;
      field.onblur = () => (window.lost += 1);
      field.onkeydown = () => (window.keys += 1);
      field.focus();
    });
    await reply("confirm.request", { confirm_id, summary: "press return", countdown_s: 60 });
    await page.waitForSelector(".freefall-dialog");
  };
  const answered = async (confirm_id) => {
    await until(async () => (await sent("confirm.reply")).some((data) => data.confirm_id === confirm_id), 5000);
    return (await sent("confirm.reply")).find((data) => data.confirm_id === confirm_id).approved;
  };
  await page.click('iframe[data-craft="stubcraft"]', { position: { x: 5, y: 5 } });
  await ask("q2");
  await page.click(".freefall-dialog .freefall-allow");
  const allowed = await answered("q2");
  check("askingLeavesTheAppItsKeyboard", allowed === true && (await app.evaluate(() => window.lost)) === 0, JSON.stringify([allowed, await app.evaluate(() => window.lost)]));
  await ask("q3");
  await page.keyboard.press("Enter");
  const byKey = await answered("q3");
  check("thePersonsReturnRefusesAndStaysOutOfTheApp", byKey === false && (await app.evaluate(() => window.keys)) === 0, JSON.stringify([byKey, await app.evaluate(() => window.keys)]));

  const before = await engine.evaluate(() => window.seat.got.length);
  await page.locator(".freefall-task").fill("say hello");
  await page.click(".freefall-run");
  await until(async () => (await sent("input.text.append")).length > 0, 20000);
  const order = await engine.evaluate((from) => window.seat.got.slice(from).map((message) => message.type), before);
  check("aTypedTaskFollowsAFreshScreenshot", order.includes("media.frame.meta") && order.indexOf("media.frame.meta") < order.indexOf("input.text.append"), JSON.stringify(order));
  check("startingATaskLeavesNoButtonFocused", await page.evaluate(() => document.activeElement === document.body));

  const box = await page.evaluate(() => {
    const field = document.querySelector("textarea.editor");
    field.closest(".window").style.zIndex = "100000";
    const rect = field.getBoundingClientRect();
    return { x: rect.left + 2, y: rect.top + 2, w: rect.width - 24, h: 40, width: innerWidth };
  });
  const darkIn = async (text) => {
    await page.evaluate((value) => (document.querySelector("textarea.editor").value = value), text);
    await look();
    return engine.evaluate(async (area) => {
      const bitmap = await createImageBitmap(new Blob([window.seat.jpeg], { type: "image/jpeg" }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ink = canvas.getContext("2d");
      ink.drawImage(bitmap, 0, 0);
      const scale = bitmap.width / area.width;
      const pixels = ink.getImageData(area.x * scale, area.y * scale, area.w * scale, area.h * scale).data;
      let dark = 0;
      for (let at = 0; at < pixels.length; at += 4) if (pixels[at] < 128) dark += 1;
      return dark;
    }, box);
  };
  const [blank, written] = [await darkIn(""), await darkIn("WWWWWWWWWWWWWWWW")];
  check("textTypedIntoAFieldIsSeen", written - blank > 100, JSON.stringify([blank, written]));
  await page.evaluate(() => (document.querySelector("textarea.editor").closest(".window").style.zIndex = ""));

  const asking = await start({ verb: "open", args: { text: "Video" }, mode: "drive" });
  await page.click(".freefall-dialog button:not(.freefall-allow)");
  const driven = await finished(asking);
  check("driveNeedsConsent", !driven.ok && driven.error.includes("drive needs consent"), JSON.stringify(driven));
});
