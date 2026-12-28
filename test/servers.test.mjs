import { scenario } from "./kit/kit.mjs";

await scenario("servers", { serve: "desktop", viewport: { width: 1440, height: 900 }, pageErrors: true }, async ({ page, check, until, sleep }) => {
  const rows = () => page.evaluate(() => [...document.querySelectorAll(".servers-row")].map((row) => ({ id: row.dataset.interface, title: row.querySelector(".servers-title").textContent, url: row.querySelector(".servers-url").textContent })));
  const empty = () => page.evaluate(() => document.querySelector(".servers-empty")?.textContent ?? null);
  const windows = () => page.evaluate(() => window.webxfce.windows().map((win) => win.title));
  const announce = (type, extra) => page.evaluate(([kind, fields]) => window.postMessage({ thebirdDesktop: 1, type: kind, ...fields }, "*"), [type, extra]);
  const server = { id: "port:3111", kind: "webserver", title: "localhost:3111", url: "about:blank#3111" };

  check("iconOnDesktop", await page.evaluate(() => document.querySelector('.desk-icon[data-app="servers"] .desk-label')?.textContent === "Servers"));
  await page.click(".app-menu-button");
  await sleep(150);
  check("inApplicationsMenu", await page.evaluate(() => [...document.querySelectorAll(".popup-item")].some((node) => node.textContent.includes("Servers"))));
  await page.evaluate(() => document.querySelectorAll(".popup").forEach((node) => node.remove()));

  await page.evaluate(() => window.webxfce.launch("servers"));
  await until(async () => (await windows()).includes("Servers"), 5000);
  check("opensAWindow", (await windows()).includes("Servers"));
  check("emptyState", /No server is listening/.test((await empty()) ?? ""));

  await announce("interface.registered", { interface: server });
  await announce("interface.registered", { interface: { id: "panel:notes", kind: "panel", title: "notes", html: "<p>x</p>" } });
  await until(async () => (await rows()).length === 1, 5000);
  check("listsAnAnnouncedServer", JSON.stringify(await rows()) === JSON.stringify([{ id: server.id, title: server.title, url: server.url }]));
  check("emptyStateGone", (await empty()) === null);
  check("panelsAreNotServers", (await rows()).every((row) => row.id.startsWith("port:")));
  check("announcedServerOpenedABrowserWindow", await until(async () => (await windows()).includes(server.title), 5000));

  await page.evaluate(() => window.webxfce.windows().filter((win) => win.title === "localhost:3111").forEach((win) => window.webxfce.close(win.id)));
  await sleep(300);
  check("browserWindowClosed", !(await windows()).includes(server.title));
  const press = (button) => page.evaluate((selector) => document.querySelector(selector).click(), '.servers-row[data-interface="port:3111"] .servers-' + button);
  await press("open");
  check("openMakesABrowserWindowAtItsUrl", Boolean(await until(() => page.evaluate(() => [...document.querySelectorAll(".browser-address")].some((input) => input.value === "about:blank#3111")), 5000)));

  await page.evaluate(() => window.addEventListener("message", (event) => {
    const { op, id, replyTo } = event.data ?? {};
    if (op !== "close" || event.data.thebirdDesktop !== 1) return;
    window.__stopped = id;
    window.postMessage({ thebirdDesktop: 1, type: "reply", replyTo, ok: true, result: { ok: true } }, "*");
    window.postMessage({ thebirdDesktop: 1, type: "interface.removed", id }, "*");
  }));
  await press("stop");
  check("stopAsksTheBackendToClose", Boolean(await until(() => page.evaluate(() => window.__stopped === "port:3111"), 5000)));
  check("listUpdatesWhenTheServerGoes", Boolean(await until(async () => (await rows()).length === 0 && /No server is listening/.test((await empty()) ?? ""), 5000)));
});
