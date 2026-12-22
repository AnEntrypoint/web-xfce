import { frameOf, scenario } from "./kit/kit.mjs";

const thebird = process.env.THEBIRD_URL;
const need = () => (thebird ? null : "set THEBIRD_URL to a served thebird site (npm run host:serve in thebird-almostnode, loopback only)");

await scenario("sandbox-thebird", { serve: "desktop", boot: false, need, pageErrors: true }, async ({ page, base, check, onDesktop, opfs }) => {
  const desktop = (id) => base + "?sandbox=" + id + "&backend=" + encodeURIComponent(thebird);
  const bootThebird = async (page, win) => {
    await page.evaluate((app) => window.webxfce.launch(app), win);
    await page.waitForFunction((origin) => [...document.querySelectorAll("iframe")].some((frame) => frame.src.startsWith(origin)), thebird, { timeout: 30000 });
    const frame = await frameOf(page, thebird, 30000);
    await frame.waitForFunction(() => document.body.dataset.boot === "ready", null, { timeout: 120000 });
    return frame;
  };

  await page.goto(desktop("default"), { waitUntil: "load" });
  await onDesktop("default");
  const made = await page.evaluate(() => window.webxfce.sandbox.create("Embedded"));

  await page.goto(desktop(made.id), { waitUntil: "load" });
  await onDesktop(made.id);
  const frame = await bootThebird(page, "thebird");
  const src = new URL(frame.url());
  check("thebirdWindowUrlCarriesSandbox", src.searchParams.get("sandbox") === made.id, frame.url());
  check("thebirdPageSeesSandbox", (await frame.evaluate(() => new URLSearchParams(location.search).get("sandbox"))) === made.id);

  await page.waitForFunction(() => window.webxfce.thebird.interfaces().some((entry) => entry.kind === "terminal" && entry.url), null, { timeout: 60000 });
  const terminal = await page.evaluate(() => window.webxfce.thebird.interfaces().find((entry) => entry.kind === "terminal").url);
  check("terminalEmbedUrlCarriesSandbox", new URL(terminal).searchParams.get("sandbox") === made.id && new URL(terminal).searchParams.get("embed") === "term", terminal);
  await page.evaluate(() => window.webxfce.fs.writeText("/workspace/embedded.txt", "in the sandbox"));
  const mine = await page.evaluate(() => window.webxfce.fs.scan());
  check("fileLandsInSandbox", mine.includes("/workspace/embedded.txt"), JSON.stringify(mine));
  const disks = await opfs(frame, "kwdisk");
  check("thebirdUsesDiskOfSandbox", disks.includes("thebird-" + made.id + "-v1"), JSON.stringify(disks));
  await frame.evaluate(() => globalThis.thebird.pty.runLine("echo live > /workspace/from-shell.txt"));
  await page.waitForFunction(() => window.webxfce.fs.exists("/workspace/from-shell.txt"), null, { timeout: 15000 });
  check("shellFileAppearsOnDesktop", true);
  await page.evaluate(() => { window.webxfce.craftOpen("wordcraft").catch(() => {}); });
  await page.waitForSelector("#backend-frame", { state: "attached", timeout: 30000 });
  const craftSrc = await page.getAttribute("#backend-frame", "src");
  check("craftLoaderFrameCarriesSandbox", new URL(craftSrc).searchParams.get("sandbox") === made.id, craftSrc);

  const termId = await page.evaluate(() => { window.webxfce.launch("thebird"); return window.webxfce.windows().filter((w) => w.appId === "thebird").length; });
  check("secondThebirdWindowOpens", termId >= 1);
  const srcs = await page.$$eval("iframe.web-frame", (frames) => frames.map((frame) => frame.src));
  check("everyThebirdFrameCarriesSandbox", srcs.filter((url) => url.startsWith(thebird)).every((url) => new URL(url).searchParams.get("sandbox") === made.id), JSON.stringify(srcs));

  await page.goto(desktop("default"), { waitUntil: "load" });
  await onDesktop("default");
  const defaultFrame = await bootThebird(page, "thebird");
  check("defaultThebirdKeepsOriginalFolder", (await defaultFrame.evaluate(() => new URLSearchParams(location.search).get("sandbox"))) === "default");
  await page.waitForFunction(() => window.webxfce.thebird.interfaces().some((entry) => entry.kind === "terminal"), null, { timeout: 60000 });
  const defaultFiles = await page.evaluate(() => window.webxfce.fs.scan());
  check("defaultDoesNotSeeSandboxFile", !defaultFiles.includes("/workspace/embedded.txt"), JSON.stringify(defaultFiles));
});
