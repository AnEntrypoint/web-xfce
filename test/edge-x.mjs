import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Displays } from "../server/displays.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const thebird = process.env.THEBIRD_DIR ?? "/data/workspace/thebird";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE ?? "/data/workspace/ccvdemo/node_modules/playwright-core/index.js");
const xclient = fs.readFileSync(path.join(root, "web", "xclient", "xclient.cjs"), "utf8");
const host = process.env.XHOST ?? "127.0.0.1";
const bounded = (promise, ms, fallback) => Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(fallback), ms))]);

process.env.THEBIRD_WISP_ALLOW_LOCAL_PORTS = process.env.THEBIRD_WISP_ALLOW_LOCAL_PORTS ?? "6100-6199";
const { startRelay } = await import(pathToFileURL(path.join(thebird, "src", "relay.js")).href);
const relay = await startRelay({ port: 0, projectRoot: thebird, log: () => {} });
const displays = new Displays({ root });
const session = await displays.open({ app: { id: "edge-x" }, width: 320, height: 240 });
const display = session.xDisplay;
const checks = { display, policy: process.env.THEBIRD_WISP_ALLOW_LOCAL_PORTS };
const pageErrors = [];
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/data/cache/bin/chromium", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  const page = await browser.newPage();
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(relay.url + "?edge=1", { waitUntil: "load" });
  await page.waitForFunction(() => ["ready", "failed"].includes(document.body.dataset.edge), null, { timeout: 1200000 });
  checks.engine = await page.evaluate(() => document.body.dataset.edge);
  const runX = (env) => bounded(page.evaluate(async ([code, env]) => THEBIRD_EDGE.run(["-e", code], { env }).then((r) => r, (e) => ({ exitCode: -1, stdout: "", stderr: String(e) })), [xclient, env]), 120000, { exitCode: -2, stdout: "", stderr: "timed out" });
  const good = await runX({ DISPLAY: display, XCOOKIE: session.cookie });
  checks.good = { exitCode: good.exitCode, out: (good.stdout + good.stderr).slice(0, 600) };
  const badCookie = await runX({ DISPLAY: display, XCOOKIE: "00".repeat(16) });
  checks.badCookie = { exitCode: badCookie.exitCode, out: (badCookie.stdout + badCookie.stderr).slice(0, 300) };
  const blocked = await runX({ DISPLAY: session.xDisplay.replace(/:[0-9]+$/, ":50"), XCOOKIE: session.cookie });
  checks.blockedPort = { exitCode: blocked.exitCode, out: (blocked.stdout + blocked.stderr).slice(0, 300) };
} catch (error) {
  checks.error = String(error.message ?? error);
}
const goodResult = (() => { try { return JSON.parse(checks.good?.out.trim().split("\n").pop() ?? "{}"); } catch { return {}; } })();
checks.goodResult = goodResult;
const ok = checks.engine === "ready" && goodResult.filled === "0xff8800" && goodResult.background === "0x3a6ea5" && checks.good.exitCode === 0 && checks.badCookie.exitCode !== 0 && checks.blockedPort.exitCode !== 0 && pageErrors.length === 0;
console.log(JSON.stringify({ ...checks, pageErrors, ok }, null, 2));
await bounded(browser?.close() ?? Promise.resolve(), 15000, null);
await bounded(displays.close(session.id), 15000, null);
await bounded(relay.close(), 15000, null);
process.exit(ok ? 0 : 1);
