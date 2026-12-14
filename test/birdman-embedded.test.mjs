import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const thebirdDir = path.resolve(process.env.THEBIRD_DIR ?? path.join(root, "..", "thebird-almostnode"));
const birdmanDir = path.resolve(process.env.BIRDMAN_DIR ?? path.join(root, "..", "birdman"));
const extension = path.resolve(process.env.BIRDMAN_EXTENSION ?? path.join(birdmanDir, ".output", "chrome-mv3"));
const liveKey = process.env.OPENROUTER_KEY ?? "";
const liveModel = process.env.LIVE_MODEL ?? "meta/muse-ember-1.1:free";
const squash = (text) => String(text).replace(/\s+/g, "");
const redact = (text) => (liveKey ? String(text).split(liveKey).join("[redacted]") : String(text));

if (!existsSync(path.join(extension, "manifest.json"))) {
  console.error(`the Birdman extension is not built at ${extension}: run "npm install && npm run build" in ${birdmanDir}`);
  process.exit(2);
}
if (!existsSync(path.join(thebirdDir, "scripts", "start-thebird.mjs"))) {
  console.error(`no thebird checkout at ${thebirdDir}: set THEBIRD_DIR`);
  process.exit(2);
}

const MARKER = "birdman-witness-marker-7f3a";
const results = {};
const children = [];
let context;
let profile;
let fixture;
let stub;
let startedHost = false;

const listen = (server) => new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));

const startFixture = async (embedded) => {
  const server = createServer((request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    if (request.url.startsWith("/embed")) return response.end(`<!doctype html><title>Plain embedder</title><iframe src="${embedded()}" style="width:900px;height:500px"></iframe>`);
    response.end(`<!doctype html><title>Birdman fixture tab</title><body><h1>Fixture</h1><p id="secret">${MARKER}</p>`);
  });
  return { port: await listen(server), server };
};

const freePort = async () => {
  const server = createServer();
  const port = await listen(server);
  await new Promise((resolve) => server.close(resolve));
  return port;
};

const startDesktop = async () => {
  const child = spawn(process.execPath, [path.join(root, "server", "main.mjs")], { cwd: root, env: { ...process.env, PORT: String(await freePort()) }, stdio: ["ignore", "pipe", "inherit"] });
  children.push(child);
  const url = await new Promise((resolve, reject) => {
    let seen = "";
    child.stdout.on("data", (chunk) => {
      seen += chunk;
      const found = /web-xfce on (http:\/\/\S+)/.exec(seen);
      if (found) resolve(found[1]);
    });
    child.on("exit", () => reject(new Error("the desktop server exited: " + seen)));
  });
  return url;
};

const startThebird = async () => {
  const child = spawn(process.execPath, [path.join(thebirdDir, "scripts", "start-thebird.mjs"), "--port", "0"], { cwd: thebirdDir, stdio: ["ignore", "pipe", "inherit"] });
  children.push(child);
  return new Promise((resolve, reject) => {
    let seen = "";
    child.stdout.on("data", (chunk) => {
      seen += chunk;
      const found = /canonical host (started|already running) on (http:\/\/[^\s/]+)/.exec(seen);
      if (found) {
        startedHost = found[1] === "started";
        resolve(found[2]);
      }
    });
    child.on("exit", () => reject(new Error("thebird exited: " + seen)));
  });
};

const extensionWorker = async () => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    for (const worker of context.serviceWorkers()) {
      if (!worker.url().startsWith("chrome-extension://")) continue;
      const name = await worker.evaluate(() => chrome.runtime.getManifest().name).catch(() => null);
      if (name === "Birdman") return worker;
    }
    await sleep(100);
  }
  throw new Error("the Birdman service worker did not start");
};

const frameOf = async (page, urlPart) => {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const frame = page.frames().find((candidate) => candidate !== page.mainFrame() && candidate.url().startsWith(urlPart));
    if (frame) return frame;
    await sleep(100);
  }
  throw new Error("no frame of " + urlPart);
};

const toolIn = (frame, input) =>
  frame.evaluate(async (payload) => {
    const { createBirdmanTool } = await import("./web/birdman-browser.js");
    return JSON.parse(await createBirdmanTool({ storage: null }).execute(payload));
  }, input);

try {
  let thebirdUrl;
  fixture = await startFixture(() => thebirdUrl + "/");
  const fixtureUrl = `http://127.0.0.1:${fixture.port}/witness`;
  const desktopUrl = await startDesktop();
  thebirdUrl = await startThebird();
  const desktopOrigin = new URL(desktopUrl).origin;
  results.originsDiffer = new URL(thebirdUrl).origin !== desktopOrigin;

  profile = mkdtempSync(path.join(tmpdir(), "web-xfce-birdman-"));
  context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROME_BIN,
    headless: false,
    args: ["--headless=new", "--no-sandbox", "--disable-gpu", `--disable-extensions-except=${extension}`, `--load-extension=${extension}`, "--disable-features=DisableLoadExtensionCommandLineSwitch"],
  });
  const worker = await extensionWorker();
  await worker.evaluate((origin) => chrome.storage.local.set({ allowedOrigins: [origin] }), desktopOrigin);

  const other = await context.newPage();
  await other.goto(fixtureUrl);

  const desk = await context.newPage();
  await desk.goto(`${desktopUrl}/?sandbox=default&backend=${encodeURIComponent(thebirdUrl)}`, { waitUntil: "load" });
  await desk.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
  await desk.evaluate((url) => window.webxfce.openUrl({ title: "Thebird", url }), thebirdUrl + "/");
  const frame = await frameOf(desk, thebirdUrl);
  await frame.waitForFunction(() => document.body.dataset.boot === "ready", null, { timeout: 90000 });

  const connected = await frame.evaluate(async () => {
    const { Birdman } = await import("./web/vendor/birdman/client.js");
    const client = new Birdman();
    const outcome = await client.whenReady(8000).then(() => "ready", (error) => `${error.code} ${error.message}`);
    const version = outcome === "ready" ? (await client.send("Browser.getVersion")).product : null;
    client.dispose();
    return { outcome, version };
  });
  results.frameReachesBirdmanThroughDesktop = connected.outcome === "ready" && /^Chrome\//.test(connected.version);

  const tabs = await toolIn(frame, { action: "tabs" });
  const fixtureTab = tabs.tabs?.find((tab) => tab.url === fixtureUrl);
  results.frameListsAnotherTab = Boolean(fixtureTab) && fixtureTab.title === "Birdman fixture tab";
  const read = await toolIn(frame, { action: "read", match: { url: fixtureUrl }, selector: "#secret" });
  results.frameReadsAnotherTab = read.text === MARKER && read.title === "Birdman fixture tab";
  results.readOutput = read;

  const second = await context.newPage();
  await second.goto(`${desktopUrl}/?sandbox=default&backend=${encodeURIComponent(thebirdUrl)}`, { waitUntil: "load" });
  await second.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
  await second.evaluate((url) => window.webxfce.openUrl({ title: "Thebird", url }), thebirdUrl + "/");
  const secondFrame = await frameOf(second, thebirdUrl);
  await secondFrame.waitForFunction(() => document.body.dataset.boot === "ready", null, { timeout: 90000 });
  const inactive = await toolIn(secondFrame, { action: "tabs" });
  results.secondDesktopTabIsInactiveWithTheFix = inactive.error === "birdman-inactive" && /desktop tab that embeds this window/.test(inactive.next ?? "") && /toolbar button/.test(inactive.next ?? "");
  results.inactiveOutput = { error: inactive.error, state: inactive.state, next: inactive.next };
  const stillWorks = await toolIn(frame, { action: "tabs" });
  results.firstFrameStillWorks = Boolean(stillWorks.tabs?.some((tab) => tab.url === fixtureUrl));
  await second.close();

  const bystander = await context.newPage();
  await bystander.goto(`http://127.0.0.1:${fixture.port}/embed`);
  const bareFrame = await frameOf(bystander, thebirdUrl);
  await bareFrame.waitForFunction(() => document.body.dataset.boot === "ready", null, { timeout: 90000 });
  const bare = await toolIn(bareFrame, { action: "tabs" });
  results.unrelayedEmbedSaysEmbedded = bare.error === "birdman-embedded" && /own tab/.test(bare.next ?? "");
  results.embeddedOutput = { error: bare.error, state: bare.state, next: bare.next };
  await bystander.close();

  const { startStubOpenAi } = await import(pathToFileURL(path.join(thebirdDir, "test", "support", "stub-openai.mjs")).href);
  stub = await startStubOpenAi({
    respond: (record) => {
      const tool = [...record.messages].reverse().find((message) => message.role === "tool");
      if (tool) return { text: `The other tab says: ${tool.text.match(/birdman-witness-marker-[0-9a-f]+/)?.[0] ?? "nothing"}` };
      return { toolCalls: [{ name: "thebird_browser", args: { action: "read", match: { url: fixtureUrl }, selector: "#secret" } }] };
    },
  });
  const ask = async (config, prompt, settleMs, finished) => {
    await frame.evaluate((value) => { globalThis.THEBIRD_GM = value; }, config);
    await frame.locator(".xterm-helper-textarea").focus();
    await desk.keyboard.type("clear");
    await desk.keyboard.press("Enter");
    await sleep(1000);
    await desk.keyboard.type(`gm -p ${JSON.stringify(prompt)}`);
    await desk.keyboard.press("Enter");
    const deadline = Date.now() + settleMs;
    let screen = "";
    while (Date.now() < deadline && !finished(screen)) {
      await sleep(500);
      screen = await frame.evaluate(() => document.querySelector(".xterm-rows")?.innerText ?? "");
    }
    return screen;
  };
  const scripted = await ask({ apiKey: "stub-key", model: "stub-model", provider: "openai", baseUrl: `http://127.0.0.1:${stub.port}/v1` }, "Read the secret on the fixture tab.", 90000, (screen) => squash(screen).includes("Theothertabsays:" + MARKER));
  const toolRequest = stub.requests.find((request) => request.messages.some((message) => message.role === "tool"));
  const toolResult = toolRequest?.messages.find((message) => message.role === "tool")?.text ?? "";
  results.scriptedAgentToolSawTheOtherTab = toolResult.includes(MARKER);
  results.scriptedAgentAnswered = squash(scripted).includes("Theothertabsays:" + MARKER);

  if (liveKey) {
    const screen = await ask({ apiKey: liveKey, model: liveModel, provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1" }, `Use thebird_browser to read the element #secret of the tab whose url is ${fixtureUrl} and reply with exactly what it says.`, 240000, (screen) => squash(screen).includes(MARKER) || /error|limit|429/i.test(screen));
    results.liveAgentReadsAnotherTab = squash(screen).includes(MARKER);
    results.liveScreenTail = redact(screen.split("\n").filter(Boolean).slice(-12).join("\n"));
  }
} catch (error) {
  results.error = redact(String(error.stack ?? error)).slice(0, 600);
} finally {
  await context?.close().catch(() => {});
  await stub?.close().catch(() => {});
  fixture?.server.close();
  for (const child of children) child.kill("SIGTERM");
  if (startedHost) {
    try {
      execFileSync(process.execPath, [path.join(thebirdDir, "bin", "thebird-web-host.js"), "stop"], { cwd: thebirdDir, stdio: "ignore" });
    } catch {
      results.hostStopFailed = true;
    }
  }
  if (profile) rmSync(profile, { recursive: true, force: true });
}

console.log(JSON.stringify(results, null, 1));
const flags = Object.entries(results).filter(([key, value]) => typeof value === "boolean" && !value && key !== "hostStopFailed");
process.exit(results.error || flags.length ? 1 : 0);
