import fs from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { chromePath } from "../../test/kit/browser.mjs";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf("--" + name);
  return at < 0 ? fallback : (args[at + 1] ?? true);
};
const base = option("base", "https://127.0.0.1:4801");
const backend = option("backend", "https://127.0.0.1:4802");
const ctl = "http://127.0.0.1:" + option("ctl", "4899");
const throttled = option("throttle", "0") === "1";
const mode = option("mode", "cold");
const runs = Number(option("runs", "3"));
const idleMs = Number(option("idle", "3000"));
const settleMs = Number(option("settle", "6000"));
const extra = option("query", "");
const cert = resolve(option("cert", join(import.meta.dirname, "..", "..", ".scratch", "perf-cert")));
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE ?? "playwright-core");

const probe = () => {
  const now = () => performance.timeOrigin + performance.now();
  const marks = (window.__perf = { events: [] });
  const mark = (name) => {
    if (!(name in marks)) marks[name] = now();
  };
  if (window.top === window) {
    addEventListener("dblclick", () => mark("click"), true);
    addEventListener("message", (event) => {
      const data = event.data;
      if (!data || data.ns !== "freddie-tunnel") return;
      marks.events.push([now(), data.kind, data.id, data.path ?? null]);
      if (data.kind === "ready") mark("hostReady");
    }, true);
  } else if (/freddie-ui/.test(location.pathname)) {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (entry.name === "first-contentful-paint") marks.fcp = performance.timeOrigin + entry.startTime;
    }).observe({ type: "paint", buffered: true });
    const observer = new MutationObserver(() => {
      if (document.getElementById("root")?.firstElementChild) mark("rootRender");
      const composer = document.querySelector("textarea, [contenteditable='true'], [role='textbox']");
      if (composer && !composer.disabled && composer.offsetParent !== null) {
        mark("composer");
        observer.disconnect();
      }
    });
    observer.observe(document, { subtree: true, childList: true, attributes: true });
  }
};

const control = (path) => fetch(ctl + path).then((response) => response.json());
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const median = (values) => {
  const kept = values.filter((value) => value != null).sort((a, b) => a - b);
  return kept.length ? kept[Math.floor(kept.length / 2)] : null;
};

const uiFrame = (page) => page.frames().find((frame) => /freddie-ui/.test(frame.url()));
const open = async (page) => {
  await page.getByText("Freddie", { exact: true }).first().dblclick();
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    const ui = await uiFrame(page)?.evaluate(() => window.__perf).catch(() => null);
    const top = await page.evaluate(() => window.__perf);
    if (ui?.composer && top.events.some((event) => event[1] === "end")) return;
    await pause(100);
  }
  throw new Error("the Freddie window never became usable");
};

const run = async () => {
  const browser = await chromium.launch({ executablePath: chromePath(), args: ["--no-sandbox", "--ignore-certificate-errors-spki-list=" + fs.readFileSync(join(cert, "spki.txt"), "utf8").trim()] });
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await context.addInitScript(probe);
  const url = base + "/?sandbox=default&backend=" + encodeURIComponent(backend) + (extra ? "&" + extra : "");
  let result;
  for (let pass = 0; pass < (mode === "cold" ? 1 : 2); pass++) {
    const last = pass === (mode === "cold" ? 1 : 2) - 1;
    const page = await context.newPage();
    const session = await context.newCDPSession(page);
    await session.send("Network.enable");
    if (throttled) await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const requests = new Map();
    session.on("Network.requestWillBeSent", (event) => requests.has(event.requestId) || requests.set(event.requestId, { url: event.request.url, initiator: event.initiator }));
    const errors = [];
    page.on("pageerror", (error) => errors.push(String(error).slice(0, 140)));
    await control("/reset");
    const started = Date.now();
    await page.goto(url, { waitUntil: "load" });
    const loaded = Date.now() - started;
    await page.waitForSelector("#icons *", { timeout: 60000 });
    const iconsAt = Date.now() - started;
    const desktop = (await control("/stats")).stats;
    await page.waitForTimeout(idleMs);
    if (!last) {
      await open(page);
      await page.waitForTimeout(throttled ? 12000 : 4000);
      await page.locator(".window-close").first().click();
      await page.waitForTimeout(1200);
      await page.close();
      continue;
    }
    await control("/reset");
    requests.clear();
    await page.getByText("Freddie", { exact: true }).first().dblclick();
    await open(page).catch(() => {});
    const toUsable = (await control("/stats")).stats;
    await page.waitForTimeout(settleMs);
    const settled = (await control("/stats")).stats;
    const top = await page.evaluate(() => window.__perf);
    const ui = (await uiFrame(page)?.evaluate(() => window.__perf).catch(() => null)) ?? {};
    const at = (time) => (time ? Math.round(time - top.click) : null);
    const calls = top.events.filter((event) => event[1] === "request");
    const listing = calls.findIndex((event) => /session\.list/.test(event[3] ?? ""));
    const finished = (index) => top.events.find((event) => event[1] === "end" && event[2] === "relay-" + (index + 1));
    const byUrl = new Map([...requests.values()].map((request) => [request.url, request]));
    const memo = new Map();
    const depth = (target) => {
      if (memo.has(target)) return memo.get(target);
      memo.set(target, 1);
      const request = byUrl.get(target);
      const parent = request?.initiator?.url || request?.initiator?.stack?.callFrames?.[0]?.url;
      const value = parent && parent !== target && byUrl.has(parent) ? depth(parent) + 1 : 1;
      memo.set(target, value);
      return value;
    };
    result = {
      desktop: { loadMs: loaded, iconsMs: iconsAt, requests: desktop.requests, wireBytes: desktop.bytes },
      fcp: at(ui.fcp),
      rootRender: at(ui.rootRender),
      composer: at(ui.composer),
      hostReady: at(top.hostReady),
      sessions: listing >= 0 ? at(finished(listing)?.[0]) : null,
      toUsable: { requests: toUsable.requests, revalidated: toUsable.n304, wireBytes: toUsable.bytes, decodedBytes: toUsable.raw },
      settled: { requests: settled.requests, revalidated: settled.n304, wireBytes: settled.bytes, decodedBytes: settled.raw },
      chainDepth: Math.max(0, ...[...byUrl.keys()].map(depth)),
      errors,
    };
    await page.close();
  }
  await browser.close();
  return result;
};

const all = [];
for (let index = 0; index < runs; index++) all.push(await run());
const pick = (read) => median(all.map(read));
const summary = {
  mode,
  throttled,
  runs,
  composerMs: pick((r) => r.composer),
  hostReadyMs: pick((r) => r.hostReady),
  sessionsMs: pick((r) => r.sessions),
  fcpMs: pick((r) => r.fcp),
  requestsToUsable: pick((r) => r.toUsable.requests),
  revalidated: pick((r) => r.toUsable.revalidated),
  wireKBToUsable: Math.round(pick((r) => r.toUsable.wireBytes) / 1024),
  decodedKBToUsable: Math.round(pick((r) => r.toUsable.decodedBytes) / 1024),
  requestsSettled: pick((r) => r.settled.requests),
  wireKBSettled: Math.round(pick((r) => r.settled.wireBytes) / 1024),
  chainDepth: pick((r) => r.chainDepth),
  errors: all.flatMap((r) => r.errors),
};
console.log(JSON.stringify({ summary, runs: all }, null, 1));
