import path from "node:path";
import { scenario, startDesktop } from "../kit/kit.mjs";

const verdict = { tabUrlPrefix: "thebird", drawnLine: true, displaysAfterClose: 0, pageErrors: (errors) => errors.length === 0 };

await scenario("edge-app", { boot: false, viewport: { width: 1366, height: 800 }, errorLimit: 400, verdict }, async ({ page, context, results: checks, root, errors, sleep, defer, relay: newRelay }) => {
  const relay = await newRelay();
  const desktop = await startDesktop({ THEBIRD_URL: relay.url.replace(/\/$/, "") });
  defer(desktop.stop);
  const desk = desktop.url + "?sandbox=default";
  checks.thebird = relay.url;
  if (process.env.SHIM_MISSING_MODULE === "1") await context.route(/\/web\/vendor\/fx\/curl-fetch\.js$/, (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: "export default {};" }));
  await page.goto(desk, { waitUntil: "load" });
  await page.locator(".desk-icon", { hasText: "Edge X demo" }).dblclick();
  await page.waitForFunction(() => document.querySelectorAll(".window").length >= 2, null, { timeout: 15000 });
  checks.windowsAfterOpen = await page.locator(".window").count();
  const startButton = page.locator(".window", { hasText: "Edge X demo process" }).locator("button", { hasText: "Start the process in Thebird" });
  await startButton.waitFor({ timeout: 60000 });
  const popupPromise = context.waitForEvent("page", { timeout: 60000 });
  await startButton.click();
  const tab = await popupPromise;
  checks.tabUrlPrefix = tab.url().startsWith(relay.url) ? "thebird" : tab.url().slice(0, 60);
  const deadline = Date.now() + 1500000;
  let text = "";
  while (Date.now() < deadline && !text.includes('"stage":"drawn"')) {
    text = await tab.evaluate(() => document.body.innerText).catch(() => "");
    if (!text.includes('"stage":"drawn"')) await sleep(3000);
  }
  checks.drawnLine = text.includes('"stage":"drawn"');
  checks.drawnText = (text.match(/\{"stage":"drawn"[^\n]*/) ?? [""])[0].slice(0, 300);
  await sleep(2000);
  checks.viewCanvas = await page.locator(".window canvas").count();
  await page.screenshot({ path: path.join(root, ".runtime", "edge-app.png") });
  await page.locator(".window", { hasText: "Edge X demo display" }).locator(".window-close").click();
  await sleep(2500);
  checks.displaysAfterClose = (await (await fetch(desktop.url + "api/config")).json()).displays.length;
  checks.pageErrors = errors;
});
