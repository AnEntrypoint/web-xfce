import fs from "node:fs";
import path from "node:path";
import { scenario, thebirdDir } from "../kit/kit.mjs";

const bounded = (promise, ms, fallback) => Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(fallback), ms))]);
const webDir = path.join(thebirdDir, "web");
const servesEdge = () => fs.existsSync(webDir) && fs.readdirSync(webDir).some((name) => name.endsWith(".js") && fs.readFileSync(path.join(webDir, name), "utf8").includes("THEBIRD_EDGE"));
const need = () => (servesEdge() ? null : `the thebird checkout at ${thebirdDir} has no edgejs runtime (THEBIRD_EDGE behind ?edge=1): set THEBIRD_DIR to a thebird checkout that serves it`);
const verdict = { engine: "ready", good: (good) => good.exitCode === 0, goodResult: (got) => got.filled === "0xff8800" && got.background === "0x3a6ea5", badCookie: (bad) => bad.exitCode !== 0, blockedPort: (blocked) => blocked.exitCode !== 0, pageErrors: (errors) => errors.length === 0 };

await scenario("edge-x", { boot: false, need, verdict, errorLimit: 4000 }, async ({ page, results: checks, root, errors, xdisplay, relay: relay_ }) => {
  const xclient = fs.readFileSync(path.join(root, "web", "xclient", "xclient.cjs"), "utf8");
  const relay = await relay_();
  const session = await xdisplay("edge-x");
  const display = session.xDisplay;
  checks.display = display;
  checks.policy = process.env.THEBIRD_WISP_ALLOW_LOCAL_PORTS;
  await page.goto(relay.url + "?edge=1", { waitUntil: "load" });
  await page.waitForFunction(() => ["ready", "failed"].includes(document.body.dataset.edge), null, { timeout: 1200000 });
  checks.engine = await page.evaluate(() => document.body.dataset.edge);
  const runX = (env) => bounded(page.evaluate(async ([code, env]) => THEBIRD_EDGE.run(["-e", code], { env }).then((r) => r, (e) => ({ exitCode: -1, stdout: "", stderr: String(e) })), [xclient, env]), 120000, { exitCode: -2, stdout: "", stderr: "timed out" });
  const outcome = async (env, limit) => { const run = await runX(env); return { exitCode: run.exitCode, out: (run.stdout + run.stderr).slice(0, limit) }; };
  checks.good = await outcome({ DISPLAY: display, XCOOKIE: session.cookie }, 600);
  checks.badCookie = await outcome({ DISPLAY: display, XCOOKIE: "00".repeat(16) }, 300);
  checks.blockedPort = await outcome({ DISPLAY: session.xDisplay.replace(/:[0-9]+$/, ":50"), XCOOKIE: session.cookie }, 300);
  checks.goodResult = (() => { try { return JSON.parse(checks.good.out.trim().split("\n").pop() ?? "{}"); } catch { return {}; } })();
  checks.pageErrors = errors;
});
