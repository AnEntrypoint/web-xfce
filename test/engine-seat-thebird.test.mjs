import { frameOf, scenario } from "./kit/kit.mjs";

const thebird = process.env.THEBIRD_URL;
const need = () => (thebird ? null : "set THEBIRD_URL to a served thebird site (npm run host:serve in thebird-almostnode, loopback only)");

await scenario("engine-seat-thebird", { serve: "desktop", boot: false, need, pageErrors: true }, async ({ page, base, check, until, sleep }) => {
  const origin = new URL(thebird).origin;
  const backendFrames = () => page.frames().filter((frame) => frame !== page.mainFrame() && frame.url().startsWith(origin));

  await page.goto(base + "?sandbox=default&backend=" + encodeURIComponent(thebird), { waitUntil: "load" });
  await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
  await page.evaluate(() => { window.webxfce.launch("freddie"); window.webxfce.launch("figcraft"); });
  await sleep(3000);
  await page.evaluate(() => window.webxfce.launch("thebird"));
  const frame = await frameOf(page, origin, 30000);
  await frame.waitForFunction(() => document.body.dataset.boot === "ready", null, { timeout: 120000 });
  await sleep(1500);

  check("freddieCraftAndTerminalShareOneBackendPage", backendFrames().length === 1, JSON.stringify(backendFrames().map((item) => item.url())));
  check("everyWindowRoleUsesTheOneFrame", await page.evaluate((prefix) => [...document.querySelectorAll("iframe")].filter((item) => item.src.startsWith(prefix)).map((item) => item.id).join() === "backend-frame", origin));
  check("terminalWindowOverlaysTheEngine", await page.evaluate(() => { const frame = document.querySelector("#backend-frame"); const win = [...document.querySelectorAll(".window")].find((node) => node.dataset.id === frame.dataset.seated); const a = frame.getBoundingClientRect(); const b = win.querySelector(".window-body").getBoundingClientRect(); return a.width > 300 && Math.abs(a.left - b.left) <= 1 && Math.abs(a.top - b.top) <= 1 && Math.abs(a.width - b.width) <= 1 && Math.abs(a.height - b.height) <= 1; }));

  const rect = await page.evaluate(() => { const r = document.querySelector("#backend-frame").getBoundingClientRect(); return { x: r.left + r.width / 3, y: r.top + r.height / 2 }; });
  await page.mouse.click(rect.x, rect.y);
  await page.keyboard.type("echo seated-ok");
  await page.keyboard.press("Enter");
  check("typingInTheTerminalRunsACommand", Boolean(await until(() => frame.evaluate(() => /seated-ok\s*\n\s*seated-ok/.test(document.body.innerText) || document.body.innerText.split("seated-ok").length > 2), 15000, 300)));

  const ui = await frameOf(page, (item) => item.url().includes("freddie-ui"), 20000);
  check("freddieStillListsItsWorkspacesThroughTheSeatedFrame", Boolean(await until(() => ui.evaluate(() => /Workspaces/.test(document.body.innerText)), 15000, 300)));

  const bootBefore = await frame.evaluate(() => performance.timeOrigin);
  await page.evaluate(() => window.webxfce.windows().filter((win) => win.appId === "thebird").forEach((win) => window.webxfce.close(win.id)));
  await sleep(800);
  check("closingTheTerminalKeepsTheEngineRunning", backendFrames().length === 1 && (await frame.evaluate(() => performance.timeOrigin)) === bootBefore && (await frame.evaluate(() => document.body.innerText.includes("seated-ok"))));
  await page.evaluate(() => window.webxfce.launch("thebird"));
  await sleep(1200);
  check("reopeningTheTerminalShowsTheSameSession", backendFrames().length === 1 && (await frame.evaluate(() => performance.timeOrigin)) === bootBefore && (await frame.evaluate(() => document.body.innerText.includes("seated-ok"))));
});
