import { execFileSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { artifact, dry, ghost, readJson, redact, root, sleep, until } from "./util.mjs";
import { SERVERS, spawnWait } from "./server.mjs";
import { driver, launch } from "./browser.mjs";

export { artifact, dry, readJson, redact, root, sleep, until };
import * as servers from "./server.mjs";

const live = (fn) => (...args) => (dry ? ghost() : fn(...args));
export const freePort = live(servers.freePort);
export const serve = live(servers.serve);
export const startDesktop = live(SERVERS.desktop);
export { frameOf } from "./browser.mjs";
export const DEPLOYED = "https://anentrypoint.github.io/web-xfce/";
export const thebirdDir = path.resolve(process.env.THEBIRD_DIR ?? path.join(root, "..", "thebird-almostnode"));

export const split = ({ results, graded }) => ({ passing: [...graded].filter((id) => results[id] === true).sort(), failing: [...graded].filter((id) => results[id] !== true) });

export const parity = (file, { diag } = {}) => ({
  fail: ({ results, notes }) => results.noPageErrors !== true || (diag ? Object.keys(notes).some((key) => !diag.includes(key)) : false),
  finish: ({ results, notes, graded }) => {
    const known = new Set(readJson("docs", "parity-inventory.json").rows.map((row) => row.id));
    const ids = [...graded].filter((id) => id !== "noPageErrors");
    const passing = ids.filter((id) => results[id] === true && known.has(id)).sort();
    artifact("web/parity/" + file + ".json", passing);
    return { passing: passing.length, failing: ids.filter((id) => results[id] !== true), unknownIds: ids.filter((id) => !known.has(id)), noPageErrors: results.noPageErrors === true, notes: { ...notes, ...(results.error && { error: results.error }), ...(results.pageErrors && { pageErrors: results.pageErrors }) } };
  },
});

export const scenario = async (name, opts, body) => {
  const o = { serve: null, browser: true, boot: true, clear: false, query: "sandbox=default", settle: 500, viewport: { width: 1366, height: 800 }, pageErrors: false, errorLimit: 400, ...opts };
  const results = {};
  const graded = new Set();
  const rows = {};
  const notes = {};
  const errors = [];
  const defers = [];
  const ctx = { name, root, sleep, until, results, rows, notes, errors, graded, thebirdDir, defer: (fn) => defers.unshift(fn) };
  ctx.check = (ids, ok, detail = "", rowIds = []) => {
    for (const id of [].concat(ids)) { results[id] = (results[id] ?? true) && ok === true; graded.add(id); }
    for (const id of rowIds) (rows[id] ??= []).push(ok === true);
    if (ok !== true && !dry) console.error("FAIL " + [].concat(ids).join(",") + " " + detail);
    return ok === true;
  };
  ctx.note = (key, value) => { results[key] = value; graded.delete(key); return value; };
  ctx.noErrors = (key = "noPageErrors", ignore = null) => {
    const real = ignore ? errors.filter((message) => !ignore.test(message)) : errors;
    ctx.check(key, real.length === 0, JSON.stringify(real));
    if (real.length) ctx.note("pageErrors", real.slice(0, 3));
  };
  ctx.proc = async (args, spec) => { if (dry) return ghost(); const proc = await spawnWait(args, spec); ctx.defer(proc.stop); return proc; };
  ctx.run = (file, args, opts) => (dry ? "{}" : execFileSync(file, args, { encoding: "utf8", ...opts }));
  ctx.xdisplay = async (id) => {
    if (dry) return ghost();
    const { Displays } = await import("../../server/displays.mjs");
    const displays = new Displays({ root });
    const session = await displays.open({ app: { id }, width: 320, height: 240 });
    ctx.defer(() => displays.close(session.id));
    return session;
  };
  ctx.relay = async () => {
    if (dry) return ghost();
    process.env.THEBIRD_WISP_ALLOW_LOCAL_PORTS ??= "6100-6199";
    const relay = await (await import(pathToFileURL(path.join(thebirdDir, "src", "relay.js")).href)).startRelay({ port: 0, projectRoot: thebirdDir, log: () => {} });
    ctx.defer(() => relay.close());
    return relay;
  };
  ctx.mcp = async (env, opts) => (dry ? ghost() : (await import("./mcp.mjs")).connectMcp(ctx, env, opts));
  if (dry) setTimeout(() => { console.log(JSON.stringify({ dry: name, stoppedBy: "watchdog: the dry body loops on ghost values", checksReached: graded.size })); process.exit(0); }, 15000).unref();
  const skipped = o.need?.() ?? null;
  let failure = null;
  try {
    if (skipped) throw skipped;
    const given = process.env.BASE_URL ?? process.env.DESKTOP_URL;
    const kind = process.env.KIT_SERVE ?? o.serve;
    const server = !given && kind && !dry ? await SERVERS[kind]() : null;
    if (server) ctx.defer(server.stop);
    ctx.base = (given ?? server?.url ?? o.hosted ?? DEPLOYED).replace(/\/?$/, "/");
    if (o.browser) {
      const session = dry ? { browser: ghost(), context: ghost(), page: ghost(), close() {} } : await launch({ viewport: o.viewport, ...(o.profile && { profile: typeof o.profile === "string" ? o.profile : process.env.PROFILE ?? process.env.DESKTOP_PROFILE ?? "/config/.cache/wx-fresh" }), ...o.browserOpts });
      Object.assign(ctx, session, driver(session.page, { close: o.close, workspace: o.workspace }));
      ctx.defer(session.close);
      if (!dry) {
        const watch = (page) => page.on("pageerror", (error) => errors.push(error.message));
        session.context.pages().forEach(watch);
        session.context.on("page", watch);
      }
      ctx.boot = async (extra = "") => {
        await session.page.goto(ctx.base + "?" + o.query + extra.replace(/^\?/, "&"), { waitUntil: "load", timeout: 60000 });
        await session.page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
        await sleep(o.settle);
      };
      await o.before?.(ctx);
      if (o.clear) {
        await session.page.goto(ctx.base + "?" + o.query, { waitUntil: "load", timeout: 60000 });
        await session.page.evaluate(() => localStorage.clear());
      }
      if (o.boot) await ctx.boot();
    }
    await body(ctx);
    if (o.pageErrors) ctx.noErrors(o.pageErrors === true ? "noPageErrors" : o.pageErrors, o.ignoreErrors);
  } catch (error) {
    failure = error;
    if (!skipped) results.error = redact(String(error.message ?? error)).slice(0, o.errorLimit);
  } finally {
    for (const fn of defers) await Promise.race([Promise.resolve().then(fn).catch(() => {}), new Promise((resolve) => setTimeout(resolve, 15000).unref())]);
  }
  if (o.verdict) {
    const unmet = Object.entries(o.verdict).filter(([key, want]) => { try { return typeof want === "function" ? !want(results[key], results) : results[key] !== want; } catch { return true; } }).map(([key]) => key);
    ctx.check(o.verdictKey ?? "ok", !failure && unmet.length === 0, "unmet: " + unmet.join(", "));
  }
  if (skipped) { console.log("SKIPPED: " + skipped); process.exit(o.skipCode ?? 0); }
  if (dry) {
    const broken = failure instanceof ReferenceError || failure instanceof SyntaxError;
    console.log(JSON.stringify({ dry: name, base: ctx.base, checksReached: graded.size, stoppedBy: failure ? String(failure.message).slice(0, 120) : null }));
    process.exit(broken ? 1 : 0);
  }
  const printed = o.finish ? await o.finish(ctx) : { ...results, ...(Object.keys(notes).length && { notes }) };
  const extra = o.fail?.(ctx, printed);
  const reasons = [...[...graded].filter((id) => results[id] !== true), ...(results.error ? ["error"] : []), ...(extra ? [typeof extra === "string" ? extra : "failure condition"] : [])];
  console.log(redact(JSON.stringify(printed, null, 1)));
  console.log(reasons.length ? "FAILED: " + reasons.join(", ") : "ALL " + graded.size + " CHECKS PASSED");
  process.exit(reasons.length ? 1 : 0);
};
