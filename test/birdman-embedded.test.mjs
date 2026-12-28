import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { freePort, frameOf, redact, serve, scenario, startDesktop, thebirdDir } from "./kit/kit.mjs";
import { build } from "esbuild";

const birdmanDir = path.resolve(process.env.BIRDMAN_DIR ?? path.join(thebirdDir, "..", "birdman"));
const extension = path.resolve(process.env.BIRDMAN_EXTENSION ?? path.join(birdmanDir, ".output", "chrome-mv3"));
const liveKey = process.env.OPENROUTER_KEY ?? "";
const liveModel = process.env.LIVE_MODEL ?? "meta/muse-ember-1.1:free";
const squash = (text) => String(text).replace(/\s+/g, "");
const MARKER = "birdman-witness-marker-7f3a";
const profile = path.join(tmpdir(), "web-xfce-birdman-" + process.pid);
const need = () => (!existsSync(path.join(extension, "manifest.json")) ? `the Birdman extension is not built at ${extension}: run "npm install && npm run build" in ${birdmanDir}` : !existsSync(path.join(thebirdDir, "scripts", "start-thebird.mjs")) ? `no thebird checkout at ${thebirdDir}: set THEBIRD_DIR` : null);
const launchOptions = { headless: false, gpu: false, viewport: { width: 1280, height: 720 }, args: ["--headless=new", `--disable-extensions-except=${extension}`, `--load-extension=${extension}`, "--disable-features=DisableLoadExtensionCommandLineSwitch"] };

await scenario("birdman-embedded", { profile, boot: false, need, skipCode: 2, browserOpts: launchOptions, errorLimit: 600 }, async (ctx) => {
  const { context, check, results, sleep, defer } = ctx;
  defer(() => rmSync(profile, { recursive: true, force: true }));
  let thebirdUrl;
  const fixture = await serve((request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    if (request.url.startsWith("/embed")) return response.end(`<!doctype html><title>Plain embedder</title><iframe src="${thebirdUrl}/" style="width:900px;height:500px"></iframe>`);
    response.end(`<!doctype html><title>Birdman fixture tab</title><body><h1>Fixture</h1><p id="secret">${MARKER}</p>`);
  });
  defer(fixture.stop);
  const fixtureUrl = `${fixture.url}witness`;
  const desktop = await startDesktop();
  defer(desktop.stop);
  const desktopUrl = desktop.url;
  const thebirdProc = await ctx.proc([path.join(thebirdDir, "scripts", "start-thebird.mjs"), "--port", String(await freePort())], { cwd: thebirdDir, stdout: /canonical host (started|already running) on (http:\/\/[^\s/]+)/ });
  thebirdUrl = thebirdProc.match[2];
  defer(() => { if (thebirdProc.match[1] === "started") { try { execFileSync(process.execPath, [path.join(thebirdDir, "bin", "thebird-web-host.js"), "stop"], { cwd: thebirdDir, stdio: "ignore" }); } catch { results.hostStopFailed = true; } } });
  const desktopOrigin = new URL(desktopUrl).origin;
  check("originsDiffer", new URL(thebirdUrl).origin !== desktopOrigin);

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
  let toolSource = null;
  const birdmanToolSource = async () => {
    toolSource ??= build({ entryPoints: [path.join(thebirdDir, "web", "birdman-browser.js")], bundle: true, format: "esm", target: "es2022", write: false, nodePaths: [path.join(thebirdDir, "node_modules")] }).then(({ outputFiles }) => outputFiles[0].text);
    return toolSource;
  };
  const toolIn = async (frame, input) =>
    frame.evaluate(async ({ source, payload }) => {
      const { createBirdmanTool } = await import(URL.createObjectURL(new Blob([source], { type: "text/javascript" })));
      return JSON.parse(await createBirdmanTool({ storage: null }).execute(payload));
    }, { source: await birdmanToolSource(), payload: input });
  const readyFrame = async (page) => {
    const frame = await frameOf(page, thebirdUrl);
    await frame.waitForFunction(() => document.body.dataset.boot === "ready", null, { timeout: 90000 });
    return frame;
  };
  const openDesktop = async () => {
    const page = await context.newPage();
    await page.goto(`${desktopUrl}?sandbox=default&backend=${encodeURIComponent(thebirdUrl)}`, { waitUntil: "load" });
    await page.waitForFunction(() => Boolean(window.webxfce), null, { timeout: 30000 });
    await page.evaluate((url) => window.webxfce.openUrl({ title: "Thebird", url }), thebirdUrl + "/");
    return { page, frame: await readyFrame(page) };
  };

  const worker = await extensionWorker();
  await worker.evaluate((origin) => chrome.storage.local.set({ allowedOrigins: [origin] }), desktopOrigin);

  const other = await context.newPage();
  await other.goto(fixtureUrl);

  const { page: desk, frame } = await openDesktop();

  const connected = await frame.evaluate(async () => {
    const { Birdman } = await import("./web/vendor/birdman/client.js");
    const client = new Birdman();
    const outcome = await client.whenReady(8000).then(() => "ready", (error) => `${error.code} ${error.message}`);
    const version = outcome === "ready" ? (await client.send("Browser.getVersion")).product : null;
    client.dispose();
    return { outcome, version };
  });
  check("frameReachesBirdmanThroughDesktop", connected.outcome === "ready" && /^Chrome\//.test(connected.version));

  const tabs = await toolIn(frame, { action: "tabs" });
  const fixtureTab = tabs.tabs?.find((tab) => tab.url === fixtureUrl);
  check("frameListsAnotherTab", Boolean(fixtureTab) && fixtureTab.title === "Birdman fixture tab");
  const read = await toolIn(frame, { action: "read", match: { url: fixtureUrl }, selector: "#secret" });
  check("frameReadsAnotherTab", read.text === MARKER && read.title === "Birdman fixture tab");
  results.readOutput = read;

  const { page: second, frame: secondFrame } = await openDesktop();
  const inactive = await toolIn(secondFrame, { action: "tabs" });
  check("secondDesktopTabIsInactiveWithTheFix", inactive.error === "birdman-inactive" && /desktop tab that embeds this window/.test(inactive.next ?? "") && /toolbar button/.test(inactive.next ?? ""));
  results.inactiveOutput = { error: inactive.error, state: inactive.state, next: inactive.next };
  const stillWorks = await toolIn(frame, { action: "tabs" });
  check("firstFrameStillWorks", Boolean(stillWorks.tabs?.some((tab) => tab.url === fixtureUrl)));
  await second.close();

  const bystander = await context.newPage();
  await bystander.goto(`${fixture.url}embed`);
  const bareFrame = await readyFrame(bystander);
  const bare = await toolIn(bareFrame, { action: "tabs" });
  check("unrelayedEmbedSaysEmbedded", bare.error === "birdman-embedded" && /own tab/.test(bare.next ?? ""));
  results.embeddedOutput = { error: bare.error, state: bare.state, next: bare.next };
  await bystander.close();

  const { startProviderServer, requestView } = await import(pathToFileURL(path.join(thebirdDir, "node_modules", "gm-lib", "src", "testing", "fake-provider.js")).href);
  const stub = await startProviderServer((body) => {
    const tool = [...requestView({ body }).messages].reverse().find((message) => message.role === "tool");
    if (tool) return { text: `The other tab says: ${tool.text.match(/birdman-witness-marker-[0-9a-f]+/)?.[0] ?? "nothing"}` };
    return { tools: [{ name: "thebird_browser", args: { action: "read", match: { url: fixtureUrl }, selector: "#secret" } }] };
  });
  defer(() => stub.close());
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
  const scripted = await ask({ apiKey: "stub-key", model: "stub-model", provider: "openai", baseUrl: stub.url }, "Read the secret on the fixture tab.", 90000, (screen) => squash(screen).includes("Theothertabsays:" + MARKER));
  const toolRequest = stub.requests.map(requestView).find((request) => request.messages.some((message) => message.role === "tool"));
  const toolResult = toolRequest?.messages.find((message) => message.role === "tool")?.text ?? "";
  check("scriptedAgentToolSawTheOtherTab", toolResult.includes(MARKER));
  check("scriptedAgentAnswered", squash(scripted).includes("Theothertabsays:" + MARKER));

  if (liveKey) {
    const screen = await ask({ apiKey: liveKey, model: liveModel, provider: "openrouter", baseUrl: "https://openrouter.ai/api/v1" }, `Use thebird_browser to read the element #secret of the tab whose url is ${fixtureUrl} and reply with exactly what it says.`, 240000, (screen) => squash(screen).includes(MARKER) || /error|limit|429/i.test(screen));
    check("liveAgentReadsAnotherTab", squash(screen).includes(MARKER));
    results.liveScreenTail = redact(screen.split("\n").filter(Boolean).slice(-12).join("\n"));
  }
});
