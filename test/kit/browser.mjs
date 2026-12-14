import fs from "node:fs";
import { createRequire } from "node:module";
import { sleep, until } from "./util.mjs";

const GPU = ["--enable-unsafe-webgpu", "--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=vulkan", "--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan"];
export const chromePath = () => process.env.CHROME_BIN ?? ["/data/cache/bin/chromium", "/usr/bin/chromium"].find((file) => fs.existsSync(file));

export const launch = async ({ viewport = { width: 1366, height: 800 }, profile, gpu = Boolean(profile), headless = process.env.HEADED !== "1", args = [] } = {}) => {
  const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE ?? "playwright-core");
  const options = { executablePath: chromePath(), headless, viewport, args: ["--no-sandbox", ...(gpu ? GPU : ["--disable-gpu"]), ...args] };
  if (profile) {
    const context = await chromium.launchPersistentContext(profile, options);
    return { context, page: context.pages()[0] ?? (await context.newPage()), close: () => context.close() };
  }
  const browser = await chromium.launch(options);
  const context = await browser.newContext({ viewport });
  return { browser, context, page: await context.newPage(), close: () => browser.close() };
};

export const opfs = (target, ...parts) =>
  target.evaluate(async (names) => {
    let handle = await navigator.storage.getDirectory();
    for (const part of names) {
      try {
        handle = await handle.getDirectoryHandle(part);
      } catch (error) {
        if (error.name === "NotFoundError") return null;
        throw error;
      }
    }
    const out = [];
    for await (const [name] of handle.entries()) out.push(name);
    return out.sort();
  }, parts.filter(Boolean));

export const frameOf = (page, match, ms = 20000) =>
  until(() => page.frames().find((frame) => frame !== page.mainFrame() && (typeof match === "function" ? match(frame) : frame.url().startsWith(match))), ms, 100);

export const driver = (page, { close = ".popup", workspace = false } = {}) => {
  const api = (name, ...args) => page.evaluate(([path, values]) => { const parts = path.split("."); let target = window.webxfce; for (const part of parts.slice(0, -1)) target = target[part]; return target[parts.at(-1)](...values); }, [name, args]);
  const wins = () => api("windows");
  const press = async (chord, wait = 150) => { await page.keyboard.press(chord); await sleep(wait); };
  const closeAll = async () => {
    await page.evaluate(([selector, home]) => { window.webxfce.windows().forEach((w) => window.webxfce.close(w.id)); document.querySelectorAll(selector).forEach((node) => node.remove()); if (home) window.webxfce.switchWorkspace(0); }, [close, workspace]);
    await sleep(120);
  };
  const stolen = (ms) => page.waitForFunction(() => document.activeElement?.tagName === "IFRAME", null, { timeout: ms }).then(() => true, () => false);
  const park = async (first = 8000, quiet = 800) => {
    await Promise.all(page.frames().filter((frame) => frame !== page.mainFrame()).map((frame) => frame.waitForLoadState("load", { timeout: 20000 }).catch(() => null)));
    for (let wait = first; await stolen(wait); wait = quiet) await page.evaluate(() => document.activeElement?.blur?.());
  };
  const surface = () => page.evaluate(() => ({ w: document.getElementById("surface").clientWidth, h: document.getElementById("surface").clientHeight, top: document.getElementById("surface").getBoundingClientRect().top }));
  return {
    api,
    opfs,
    onDesktop: (id) => page.waitForFunction((want) => window.webxfce?.sandbox?.current().id === want, id, { timeout: 30000 }),
    wins,
    closeWindows: () => page.evaluate(() => window.webxfce.windows().forEach((w) => window.webxfce.close(w.id))),
    press,
    park,
    closeAll,
    surface,
    titles: async () => (await wins()).map((w) => w.title),
    S: (channel, key, value) => api("settings.set", channel, key, String(value)),
    G: (channel, key) => api("settings.get", channel, key),
    reset: async () => { await api("settings.reset"); await sleep(60); },
    css: (selector, property, nth = 0) => page.evaluate(([s, p, n]) => { const node = document.querySelectorAll(s)[n]; return node ? getComputedStyle(node)[p] : null; }, [selector, property, nth]),
    list: (dir) => page.evaluate((d) => window.webxfce.vfs.list(d).map((entry) => entry.name), dir),
    desk: (name) => page.locator('.desk-file[data-file="/home/user/Desktop/' + name + '"]'),
    headBox: (nth) => page.locator(".window").nth(nth).locator(".window-title").boundingBox(),
    clickDesktop: async () => { const s = await surface(); await page.mouse.click(s.w - 150, s.top + s.h - 150); await sleep(80); },
    openEditors: async (count) => { for (let i = 0; i < count; i++) await api("launch", "editor"); await sleep(250); await page.evaluate(() => document.activeElement?.blur?.()); return wins(); },
    bridge: (message, ms = 3000) => page.evaluate(([msg, wait]) => new Promise((resolve) => {
      const onReply = (event) => { if (event.data?.ns === "webxfce" && event.data.id === msg.id && "ok" in event.data) { window.removeEventListener("message", onReply); resolve(event.data); } };
      window.addEventListener("message", onReply);
      window.postMessage({ ns: "webxfce", v: 1, ...msg }, location.origin);
      setTimeout(() => resolve({ timeout: true }), wait);
    }), [message, ms]),
  };
};
