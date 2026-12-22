import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join } from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { chromium } from "playwright-core";

const root = join(import.meta.dirname, "..");
const LAST_OLD_WORKER = "b826000:scripts/lib/sw-template.js";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8" };

const oldDesktop = {
  "index.html": '<!doctype html><title>Web XFCE</title><script src="assets/desktop-0A1B2C3D.js"></script>',
  "assets/desktop-0A1B2C3D.js": 'addEventListener("load", async () => { await navigator.serviceWorker.register("sw.js"); (await navigator.serviceWorker.ready).active.postMessage("precache"); });',
  "assets/later-0A1B2C3D.js": "0;",
  "sw.js": execFileSync("git", ["show", LAST_OLD_WORKER], { cwd: root, encoding: "utf8" })
    .replace("__VERSION__", "old")
    .replace("__HASHED__", JSON.stringify(["assets/desktop-0A1B2C3D.js", "assets/later-0A1B2C3D.js"]))
    .replace("__SHELL__", JSON.stringify(["index.html"])),
};
const newSite = Object.fromEntries(await Promise.all(["index.html", "forward.js", "sw.js"].map(async (name) => [name, await readFile(join(root, "web", name), "utf8")])));

let site;
let server;
let origin;
let browser;
let page;
let errors;

before(async () => {
  server = createServer((request, response) => {
    const { pathname } = new URL(request.url, "http://localhost");
    const files = pathname.startsWith("/web-xfce/") ? site : { "index.html": "<!doctype html><title>desktop</title>" };
    const name = pathname.split("/").slice(2).join("/") || "index.html";
    const body = files[name];
    response.writeHead(body === undefined ? 404 : 200, { "content-type": TYPES[extname(name)] ?? "text/plain", "cache-control": "max-age=600" });
    response.end(body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/usr/bin/chromium" });
});

after(async () => {
  await browser?.close();
  server.close();
});

beforeEach(async () => {
  site = newSite;
  page = await browser.newPage();
  errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
});

const arrivesAt = async (search) => {
  await page.waitForURL(`${origin}/thebird-almostnode/${search}`);
  assert.equal(await page.title(), "desktop");
};
const workers = () => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length);
const cacheNames = () => page.evaluate(() => caches.keys());

test("forwards to the desktop and carries only the sandbox", async () => {
  for (const [from, to] of [["", ""], ["index.html", ""], ["?sandbox=work-a1b2", "?sandbox=work-a1b2"], ["?sandbox=default&backend=http://127.0.0.1:1&freddie=http://127.0.0.1:2&monitor=x", "?sandbox=default"], ["?sandbox=", ""]]) {
    await page.goto(`${origin}/web-xfce/${from}`).catch(() => {});
    await arrivesAt(to);
  }
  assert.equal(await workers(), 0);
  assert.deepEqual(errors, []);
});

test("replaces the installed old desktop, deletes its caches and keeps the user's data", async () => {
  site = oldDesktop;
  await page.goto(`${origin}/web-xfce/?sandbox=work-a1b2`);
  await page.waitForFunction(async () => navigator.serviceWorker.controller && await caches.match("assets/later-0A1B2C3D.js"));
  await page.evaluate(async () => {
    localStorage.setItem("web-xfce:sandboxes:v1", "[]");
    await (await navigator.storage.getDirectory()).getDirectoryHandle("kwdisk", { create: true });
    await caches.open("thebird-cache");
  });
  await page.goto("about:blank");

  site = newSite;
  await page.goto(`${origin}/web-xfce/?sandbox=work-a1b2`);
  assert.equal(await page.title(), "Web XFCE");
  await page.evaluate(async () => void (await navigator.serviceWorker.getRegistration())?.update()).catch(() => {});
  await arrivesAt("?sandbox=work-a1b2");
  await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistrations()).length === 0);
  assert.deepEqual(await cacheNames(), ["thebird-cache"]);
  assert.deepEqual(await page.evaluate(async () => [localStorage.getItem("web-xfce:sandboxes:v1"), (await (await navigator.storage.getDirectory()).getDirectoryHandle("kwdisk")).kind]), ["[]", "directory"]);

  await page.goto(`${origin}/web-xfce/`).catch(() => {});
  await arrivesAt("");
  assert.equal(await workers(), 0);
  assert.deepEqual(errors, []);
});

test("forwards an old page that the browser still holds in its HTTP cache", async () => {
  site = oldDesktop;
  await page.goto(`${origin}/web-xfce/`);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).unregister());
  await page.goto("about:blank");

  site = newSite;
  await page.goto(`${origin}/web-xfce/`);
  assert.equal(await page.title(), "Web XFCE");
  await arrivesAt("");
  await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistrations()).length === 0);
  assert.deepEqual(errors, []);
});
