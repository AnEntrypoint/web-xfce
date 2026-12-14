import path from "node:path";
import { scenario } from "../kit/kit.mjs";

const requests = [];
const verdict = { distinctColors: (n) => n >= 2, canvasWidth: (n) => n > 0, displaysAfterClose: 0, novncRequests: 0, pageErrors: (errors) => errors.length === 0 };

await scenario("x-view", { serve: "desktop", boot: false, errorLimit: 400, verdict, before: ({ page }) => page.on("request", (request) => requests.push(request.url())) }, async ({ page, base, results: checks, root, errors, sleep }) => {
  await page.goto(base + "?sandbox=default", { waitUntil: "load" });
  await page.locator(".desk-icon", { hasText: "Clock (X)" }).dblclick();
  await page.waitForSelector(".x-canvas", { timeout: 20000 });
  const sample = () => page.evaluate(() => {
    const canvas = document.querySelector(".x-canvas");
    if (!canvas || !canvas.width) return { width: 0, colors: 0, hash: "" };
    const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    const seen = new Set();
    let hash = 0;
    for (let i = 0; i < data.length; i += 4) {
      const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
      if (seen.size < 64) seen.add(key);
      hash = (hash * 31 + key) >>> 0;
    }
    return { width: canvas.width, colors: seen.size, hash: String(hash) };
  });
  let first = { width: 0, colors: 0, hash: "" };
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline && first.colors < 2) {
    await sleep(500);
    first = await sample();
  }
  checks.canvasWidth = first.width;
  checks.distinctColors = first.colors;
  await sleep(2500);
  const framesFirst = Number(await page.evaluate(() => document.querySelector(".x-canvas").dataset.frames));
  await sleep(2000);
  const framesSecond = Number(await page.evaluate(() => document.querySelector(".x-canvas").dataset.frames));
  const second = await sample();
  checks.framesAdvanced = framesSecond > framesFirst;
  checks.framesPerSecond = Math.round((framesSecond - framesFirst) / 2);
  checks.framesDrawn = second.colors >= 2;
  checks.novncRequests = requests.filter((url) => /novnc|rfb\.js|\/x\/\d+$/.test(url) && !url.includes("/x/0")).length;
  checks.vncWebSocket = requests.filter((url) => url.startsWith("ws")).length;
  await page.screenshot({ path: path.join(root, ".runtime", "x-view.png") });
  await page.locator(".window", { hasText: "Clock (X)" }).locator(".window-close").click();
  await sleep(2500);
  checks.displaysAfterClose = (await (await fetch(base + "api/config")).json()).displays.length;
  checks.pageErrors = errors;
});
