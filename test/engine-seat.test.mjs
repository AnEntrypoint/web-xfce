import http from "node:http";
import { scenario, serve } from "./kit/kit.mjs";

const PAGE = `<!doctype html><title>fake backend</title>
<style>html,body{margin:0;height:100%;background:#123}input{position:absolute;left:20px;top:20px;width:300px;height:36px}</style>
<input id="t">
<script>
window.__boot = Math.random().toString(36).slice(2);
const entry = { id: "term:x", kind: "terminal", title: "terminal 1", url: location.origin + "/?embed=term" };
parent.postMessage({ thebirdDesktop: 1, type: "interface.registered", interface: entry }, "*");
addEventListener("message", (event) => {
  const message = event.data;
  if (message?.thebirdDesktop !== 1 || message.op !== "list") return;
  event.source.postMessage({ thebirdDesktop: 1, type: "reply", replyTo: message.replyTo, ok: true, result: { interfaces: [entry] } }, "*");
});
</script>`;

await scenario("engine-seat", { serve: "desktop", boot: false, pageErrors: true }, async ({ page, base, check, until, sleep, defer }) => {
  const loads = [];
  const fake = await serve((request, response) => {
    if (new URL(request.url, "http://x").pathname === "/") loads.push(request.headers["sec-fetch-dest"] ?? "");
    response.writeHead(200, { "content-type": "text/html" }).end(PAGE);
  });
  defer(fake.stop);
  const origin = new URL(fake.url).origin;
  const rootUrl = fake.url + "?sandbox=default";

  const frames = () => page.evaluate((prefix) => [...document.querySelectorAll("iframe")].filter((frame) => frame.src.startsWith(prefix)).length, origin);
  const box = (rect) => (rect ? { l: rect.left, t: rect.top, w: rect.width, h: rect.height } : null);
  const view = () => page.evaluate(() => {
    const frame = document.querySelector("#backend-frame");
    const win = [...document.querySelectorAll(".window")].find((node) => node.querySelector(".window-title")?.textContent === "Terminal" && !node.querySelector("iframe"));
    const body = win?.querySelector(".window-body");
    const rect = (node) => node && (({ left, top, width, height }) => ({ l: left, t: top, w: width, h: height }))(node.getBoundingClientRect());
    return { frame: rect(frame), body: rect(body), style: frame && { vis: frame.style.visibility, pe: frame.style.pointerEvents, z: frame.style.zIndex, seated: frame.dataset.seated ?? null, src: frame.getAttribute("src") }, winZ: win?.style.zIndex ?? null, active: Boolean(win?.classList.contains("active")), head: win && rect(win.querySelector(".window-head")), grip: win && rect(win.querySelector(".window-grip")), id: win?.dataset.id ?? null, inner: frame?.contentDocument ? null : undefined };
  });
  const follows = (state) => state.frame && state.body && ["l", "t", "w", "h"].every((key) => Math.abs(state.frame[key] - state.body[key]) <= 1);
  const token = async () => (await page.frames().find((frame) => frame !== page.mainFrame() && frame.url().startsWith(origin)).evaluate(() => window.__boot));
  const topAt = (x, y) => page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.id === "backend-frame", [x, y]);
  const button = (id, title) => page.evaluate(([winId, label]) => document.querySelector('.window[data-id="' + winId + '"] button[title="' + label + '"]').click(), [id, title]);
  const drag = async (from, to) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
    await sleep(300);
  };
  const interfaces = () => page.evaluate(() => window.webxfce.thebird.interfaces().map((entry) => entry.id));

  await page.goto(base + "?sandbox=default&backend=" + encodeURIComponent(fake.url), { waitUntil: "load" });
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });

  await page.evaluate(async (url) => (await import("/js/engine-frame.mjs")).engineFrame(url), rootUrl);
  await until(() => loads.length === 1, 10000);
  await sleep(500);
  const hidden = await view();
  check("engineStartsHidden", hidden.style.vis === "visible" && hidden.style.pe === "none" && hidden.frame.w === 720 && hidden.frame.h === 440, JSON.stringify(hidden.frame));
  const hiddenViewport = await page.frames().find((frame) => frame !== page.mainFrame() && frame.url().startsWith(origin)).evaluate(() => [innerWidth, innerHeight]);
  check("hiddenEngineHasARealViewport", hiddenViewport[0] === 720 && hiddenViewport[1] === 440, JSON.stringify(hiddenViewport));
  check("hiddenEngineRegistrationsAreDropped", (await interfaces()).length === 0, JSON.stringify(await interfaces()));

  await page.evaluate(() => window.webxfce.launch("thebird"));
  await until(async () => (await view()).id, 5000);
  await sleep(600);
  let state = await view();
  check("terminalSeatsTheEngineFrame", follows(state) && state.style.seated === state.id && state.frame.w > 300, JSON.stringify(state));
  check("terminalWindowHoldsNoSecondFrame", (await frames()) === 1, String(await frames()));
  check("openingTerminalDidNotBootASecondPage", loads.length === 1, JSON.stringify(loads));
  check("seatedFramePassesPointerAndFocus", state.style.pe === "auto" && state.active);
  check("seatingReplaysTheInterfaceList", (await interfaces()).includes("term:x"), JSON.stringify(await interfaces()));
  const bootToken = await token();

  const inside = { x: state.frame.l + 80, y: state.frame.t + 38 };
  await page.mouse.click(inside.x, inside.y);
  await page.keyboard.type("typed-in-terminal");
  const typed = await page.frames().find((frame) => frame !== page.mainFrame() && frame.url().startsWith(origin)).evaluate(() => document.getElementById("t").value);
  check("typingReachesTheSeatedEngine", typed === "typed-in-terminal", typed);

  await page.evaluate(() => window.webxfce.launch("servers"));
  await until(() => page.evaluate(() => window.webxfce.windows().some((win) => win.title === "Servers")), 5000);
  await sleep(300);
  const servers = await page.evaluate(() => { const rect = [...document.querySelectorAll(".window")].find((node) => node.querySelector(".window-title")?.textContent === "Servers").querySelector(".window-body").getBoundingClientRect(); return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }; });
  state = await view();
  check("windowRaisedOverTheTerminalCoversIt", !state.active && !(await topAt(servers.x, servers.y)));
  check("inactiveSeatTakesNoPointer", state.style.pe === "none", state.style.pe);
  const free = { x: state.frame.l + state.frame.w - 40, y: state.frame.t + state.frame.h - 60 };
  check("freePartOfTerminalIsTheFrame", await topAt(free.x, free.y) || state.style.pe === "none");
  await page.mouse.click(free.x, free.y);
  await sleep(300);
  state = await view();
  check("clickRaisesTheTerminalOverTheOtherWindow", state.active && state.style.pe === "auto" && Number(state.style.z) === Number(state.winZ) && (await topAt(servers.x, servers.y)));
  await page.evaluate(() => window.webxfce.windows().filter((win) => win.title === "Servers").forEach((win) => window.webxfce.close(win.id)));

  await drag({ x: state.head.l + state.head.w / 2 - 100, y: state.head.t + 15 }, { x: state.head.l + state.head.w / 2 - 220, y: state.head.t - 5 });
  const moved = await view();
  check("framefollowsADrag", follows(moved) && Math.abs(moved.body.l - (state.body.l - 120)) <= 2, JSON.stringify([state.body, moved.body, moved.frame]));
  await drag({ x: moved.grip.l + 11, y: moved.grip.t + 11 }, { x: moved.grip.l + 71, y: moved.grip.t - 29 });
  const resized = await view();
  check("frameFollowsAResize", follows(resized) && Math.abs(resized.body.w - (moved.body.w + 60)) <= 2 && Math.abs(resized.body.h - (moved.body.h - 40)) <= 2, JSON.stringify([moved.body, resized.body, resized.frame]));
  check("gripStaysReachable", resized.style.pe === "auto" && (await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.classList.contains("window-grip"), [resized.grip.l + 7, resized.grip.t + 7])));

  await button(resized.id, "Minimize");
  await sleep(300);
  const minimized = await view();
  check("minimizeParksTheFrame", minimized.style.vis === "hidden" && minimized.style.pe === "none", JSON.stringify(minimized.style));
  await page.click('.task:has-text("Terminal")');
  await sleep(400);
  const restored = await view();
  check("restoreSeatsTheFrameAgain", restored.style.vis === "visible" && follows(restored) && restored.style.pe === "auto");
  await button(resized.id, "Maximize");
  await sleep(400);
  const maximized = await view();
  check("maximizeFillsTheBody", follows(maximized) && maximized.frame.w >= 1360, JSON.stringify(maximized.frame));
  await button(resized.id, "Maximize");
  await sleep(300);

  await page.evaluate((id) => window.webxfce.close(Number(id)), resized.id);
  await sleep(500);
  const closed = await view();
  const parked = await page.evaluate(() => { const frame = document.querySelector("#backend-frame"); return { vis: frame.style.visibility, pe: frame.style.pointerEvents, left: frame.style.left, seated: frame.dataset.seated ?? null, hidden: frame.getAttribute("aria-hidden"), connected: frame.isConnected }; });
  check("closeParksTheFrameInPlace", parked.vis === "hidden" && parked.pe === "none" && parked.seated === null && parked.hidden === "true" && parked.connected && closed.id === null, JSON.stringify(parked));
  check("closeDidNotReloadTheEngine", loads.length === 1 && (await token()) === bootToken, JSON.stringify(loads));

  await page.evaluate(() => window.webxfce.launch("thebird"));
  await until(async () => (await view()).id, 5000);
  await sleep(400);
  state = await view();
  check("reopenSeatsTheSameEngine", follows(state) && loads.length === 1 && (await token()) === bootToken && (await frames()) === 1, JSON.stringify(loads));

  await page.evaluate(() => window.webxfce.launch("thebird"));
  await sleep(1500);
  check("aSecondTerminalWindowBootsItsOwnPage", loads.length === 2 && (await frames()) === 2, JSON.stringify(loads));
  check("seatStaysWithTheFirstWindow", follows(await view()));
});
