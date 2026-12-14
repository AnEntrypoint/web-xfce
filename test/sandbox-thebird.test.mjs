import { spawn } from "node:child_process";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const thebird = process.env.THEBIRD_URL;
if (!thebird) {
  console.log("SKIPPED: set THEBIRD_URL to a served thebird site (npm run host:serve in thebird-almostnode, loopback only)");
  process.exit(0);
}
const port = Number(process.env.PORT ?? 8852);
const base = "http://127.0.0.1:" + port + "/";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const server = spawn(process.execPath, [path.join(root, "server", "main.mjs")], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: "ignore" });
const results = {};
const pageErrors = [];
let browser;
const check = (name, ok, detail = "") => {
  results[name] = Boolean(ok);
  if (!ok) console.error("FAIL " + name + " " + detail);
};
const desktop = (id) => base + "?sandbox=" + id + "&backend=" + encodeURIComponent(thebird);
const up = (page, id) => page.waitForFunction((want) => window.webxfce?.sandbox?.current().id === want, id, { timeout: 30000 });
const opfsOf = (frame, folder) =>
  frame.evaluate(async (dir) => {
    const root = await navigator.storage.getDirectory();
    const out = [];
    for await (const [name] of root.entries()) out.push(name);
    if (!dir) return out.sort();
    let handle;
    try {
      handle = await (await root.getDirectoryHandle(dir)).getDirectoryHandle("workspace");
    } catch (error) {
      if (error.name === "NotFoundError") return null;
      throw error;
    }
    const files = [];
    for await (const [name] of handle.entries()) files.push(name);
    return files.sort();
  }, folder);
const thebirdFrame = (page) => page.frames().find((frame) => frame.url().startsWith(thebird) && frame !== page.mainFrame());
const bootThebird = async (page, win) => {
  await page.evaluate((app) => window.webxfce.launch(app), win);
  await page.waitForFunction((origin) => [...document.querySelectorAll("iframe")].some((frame) => frame.src.startsWith(origin)), thebird, { timeout: 30000 });
  const frame = await (async () => {
    for (let i = 0; i < 120; i++) {
      const found = thebirdFrame(page);
      if (found) return found;
      await sleep(250);
    }
    return null;
  })();
  await frame.waitForFunction(() => document.body.dataset.boot === "ready", null, { timeout: 120000 });
  return frame;
};

try {
  for (let i = 0; i < 50; i++) { if (await fetch(base + "api/config").then((r) => r.ok, () => false)) break; await sleep(200); }
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto(desktop("default"), { waitUntil: "load" });
  await up(page, "default");
  const made = await page.evaluate(() => window.webxfce.sandbox.create("Embedded"));

  await page.goto(desktop(made.id), { waitUntil: "load" });
  await up(page, made.id);
  const frame = await bootThebird(page, "thebird");
  const src = new URL(frame.url());
  check("thebirdWindowUrlCarriesSandbox", src.searchParams.get("sandbox") === made.id, frame.url());
  check("thebirdPageSeesSandbox", (await frame.evaluate(() => new URLSearchParams(location.search).get("sandbox"))) === made.id);

  await page.waitForFunction(() => window.webxfce.thebird.interfaces().some((entry) => entry.kind === "terminal" && entry.url), null, { timeout: 60000 });
  const terminal = await page.evaluate(() => window.webxfce.thebird.interfaces().find((entry) => entry.kind === "terminal").url);
  check("terminalEmbedUrlCarriesSandbox", new URL(terminal).searchParams.get("sandbox") === made.id && new URL(terminal).searchParams.get("embed") === "term", terminal);
  await page.evaluate(() => window.webxfce.fs.writeText("/workspace/embedded.txt", "in the sandbox"));
  await sleep(1500);
  const folders = (await opfsOf(frame, null)).filter((name) => name.startsWith("thebird-workspace"));
  check("thebirdUsesSandboxFolder", folders.includes("thebird-workspace--" + made.id), JSON.stringify(folders));
  const mine = await opfsOf(frame, "thebird-workspace--" + made.id);
  check("fileLandsInSandboxFolder", Array.isArray(mine) && mine.includes("embedded.txt"), JSON.stringify(mine));
  const original = await opfsOf(frame, "thebird-workspace");
  check("originalFolderUntouched", original === null || !original.includes("embedded.txt"), JSON.stringify(original));
  await page.evaluate(() => { window.webxfce.craftOpen("wordcraft").catch(() => {}); });
  await page.waitForSelector("#backend-frame", { state: "attached", timeout: 30000 });
  const craftSrc = await page.getAttribute("#backend-frame", "src");
  check("craftLoaderFrameCarriesSandbox", new URL(craftSrc).searchParams.get("sandbox") === made.id, craftSrc);

  const termId = await page.evaluate(() => { window.webxfce.launch("thebird"); return window.webxfce.windows().filter((w) => w.appId === "thebird").length; });
  check("secondThebirdWindowOpens", termId >= 1);
  const srcs = await page.$$eval("iframe.web-frame", (frames) => frames.map((frame) => frame.src));
  check("everyThebirdFrameCarriesSandbox", srcs.filter((url) => url.startsWith(thebird)).every((url) => new URL(url).searchParams.get("sandbox") === made.id), JSON.stringify(srcs));

  await page.goto(desktop("default"), { waitUntil: "load" });
  await up(page, "default");
  const defaultFrame = await bootThebird(page, "thebird");
  check("defaultThebirdKeepsOriginalFolder", (await defaultFrame.evaluate(() => new URLSearchParams(location.search).get("sandbox"))) === "default");
  const defaultFiles = await opfsOf(defaultFrame, "thebird-workspace");
  check("defaultDoesNotSeeSandboxFile", defaultFiles === null || !defaultFiles.includes("embedded.txt"), JSON.stringify(defaultFiles));
  check("noPageErrors", pageErrors.length === 0, JSON.stringify(pageErrors));
} finally {
  await browser?.close();
  server.kill();
}

console.log(JSON.stringify(results, null, 2));
const failed = Object.entries(results).filter(([, ok]) => !ok).map(([name]) => name);
console.log(failed.length ? "FAILED: " + failed.join(", ") : "ALL " + Object.keys(results).length + " CHECKS PASSED");
process.exit(failed.length ? 1 : 0);
