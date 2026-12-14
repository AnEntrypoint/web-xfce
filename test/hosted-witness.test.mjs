import path from "node:path";
import { frameOf, readJson, scenario } from "./kit/kit.mjs";

const backendUrl = readJson("web", "config", "apps.json").backend.url;
const CRAFT_IDS = ["cadcraft", "deckcraft", "designcraft", "effectcraft", "figcraft", "filmcraft", "gridcraft", "lightcraft", "pdfcraft", "photocraft", "soundcraft", "vectorcraft", "wordcraft"];

await scenario("hosted-witness", { viewport: { width: 1536, height: 799 }, pageErrors: true }, async ({ page, root, check, results, sleep, bridge }) => {

  check("noLocalServerNotice", (await page.locator("#hosted-note").count()) === 0 && !(await page.content()).includes("Hosted demo"));
  const icons = await page.evaluate(() => [...document.querySelectorAll(".desk-icon")].map((node) => node.dataset.app));
  check("craftIconsOnDesktop", CRAFT_IDS.every((id) => icons.includes(id)));
  check("noNativeXIcons", !icons.some((id) => ["xterm", "xclock", "edge-demo"].includes(id)));

  await page.keyboard.press("Control+Alt+t");
  await page.waitForFunction(() => document.querySelectorAll('iframe.web-frame').length > 0, null, { timeout: 15000 }).catch(() => {});
  const terminalFrame = await page.evaluate(() => [...document.querySelectorAll("iframe.web-frame")].map((frame) => frame.getAttribute("src")));
  check("terminalWindowOpensThebirdAlmostnode", terminalFrame.some((src) => src && src.startsWith(backendUrl)));
  results.terminalSrc = terminalFrame[0] ?? null;

  await page.locator('.desk-icon[data-app="wordcraft"]').dblclick();
  await sleep(800);
  const craftStage = await page.evaluate(() => document.querySelector(".craft-stage")?.textContent ?? "");
  check("craftWindowShowsStateNotJson", /is starting|Loading|could not be loaded/.test(craftStage) && !craftStage.includes('{"error"'));

  const reply = await bridge({ id: "hosted-1", op: "notify", args: { text: "hosted bridge" } });
  check("backendBridgeOnHostedPage", reply.ok === true);

  const gmWindow = await page.evaluate((url) => window.webxfce.openUrl({ title: "Thebird gm", url: url + "/?run=gm", width: 980, height: 620 }), backendUrl);
  check("gmWindowOpened", typeof gmWindow === "number");
  const gmFrame = await frameOf(page, (frame) => frame.url().includes("run=gm"), 60000);
  check("thebirdFrameLoaded", Boolean(gmFrame));
  if (gmFrame) {
    let text = "";
    for (let attempt = 0; attempt < 60; attempt++) {
      await sleep(1000);
      text = await gmFrame.evaluate(() => document.body?.innerText ?? "").catch((error) => "frame error: " + error.message);
      if (text.includes("gm exited") || text.includes("gm is not configured")) break;
    }
    check("gmNoFilesystemError", !text.includes("filesystem operation"));
    check("gmRanInTerminal", text.includes("thebird /workspace> gm") && /gm (exited|:)|gm is not configured|gm exited with status/.test(text));
    results.gmOutputSample = text.slice(0, 300);
  }
  await page.screenshot({ path: path.join(root, ".runtime", "hosted-witness.png") });
});
