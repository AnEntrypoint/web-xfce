import { scenario } from "./kit/kit.mjs";

const CRAFT_IDS = ["cadcraft", "deckcraft", "designcraft", "effectcraft", "figcraft", "filmcraft", "gridcraft", "lightcraft", "pdfcraft", "photocraft", "soundcraft", "vectorcraft", "wordcraft"];

await scenario("craft-desktop", { serve: "static", viewport: { width: 1536, height: 799 }, pageErrors: true }, async ({ page, check, sleep }) => {
  const iconIds = await page.evaluate(() => [...document.querySelectorAll(".desk-icon")].map((node) => node.dataset.app));
  check("iconsForAll13", CRAFT_IDS.every((id) => iconIds.includes(id)));
  const craftApps = await page.evaluate(() => window.webxfce.apps().filter((app) => app.kind === "craft").map((app) => app.id));
  check("registryHas13", craftApps.length === 13);
  await page.click(".app-menu-button");
  await sleep(150);
  const menu = await page.evaluate(() => { const nodes = [...document.querySelectorAll(".popup-header, .popup-item, .popup-separator")]; const at = nodes.findIndex((node) => node.textContent === "Artcraft"); let items = 0; for (const node of nodes.slice(at + 1)) { if (!node.classList.contains("popup-item")) break; items++; } return { header: at >= 0, items }; });
  check("menuHasArtcraft", menu.header && menu.items >= 13);
  await page.evaluate(() => document.querySelectorAll(".popup").forEach((node) => node.remove()));

  await page.evaluate(() => {
    const blank = (app) => ({ app, phase: "idle", active: null, pending: null, installed: [], latest: null, progress: null, error: null, steps: [] });
    const fake = {
      listeners: new Set(),
      data: {},
      gate: {},
      calls: [],
      subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
      emit() { for (const fn of this.listeners) fn(); },
      status(app) { return this.data[app] ?? blank(app); },
      set(app, patch) { this.data[app] = { ...this.status(app), ...patch }; this.emit(); },
      async open(app) {
        this.calls.push("open:" + app);
        if (this.status(app).active) {
          const running = this.status(app).active;
          return { app, url: "about:blank#" + app + "-" + running, version: running, latest: this.status(app).latest, switchOffered: this.status(app).pending };
        }
        if (app === "pdfcraft") {
          this.set(app, { phase: "failed", error: "pdfcraft: sha256 does not match the manifest (the running build is unchanged)" });
          throw new Error("pdfcraft: sha256 does not match the manifest");
        }
        this.set(app, { phase: "loading", latest: "0.20.0", progress: { done: 3, total: 40, file: "figcraft.wasm" }, steps: [{ step: "resolve", detail: "" }, { step: "download", detail: "" }] });
        await new Promise((resolve) => { this.gate[app] = resolve; });
        const version = this.status(app).pending && !this.status(app).active ? this.status(app).pending : this.status(app).active ?? "0.20.0";
        this.set(app, { phase: "ready", active: version, progress: null, steps: [{ step: "resolve", detail: "" }, { step: "download", detail: "" }, { step: "verify", detail: "" }, { step: "activate", detail: "" }] });
        return { app, url: "about:blank#" + app + "-" + version, version, latest: "0.20.0", switchOffered: null };
      },
      async switch(app) {
        this.calls.push("switch:" + app);
        const pending = this.status(app).pending;
        this.set(app, { active: pending, pending: null });
      },
    };
    window.__fakeCraft = fake;
    window.webxfce.craftAttach(fake);
  });

  await page.locator('.desk-icon[data-app="figcraft"]').dblclick();
  await sleep(400);
  const loading = await page.evaluate(() => ({ text: document.querySelector(".craft-progress-text")?.textContent ?? "", fill: document.querySelector(".craft-bar-fill")?.style.width ?? "", stage: document.querySelector(".craft-stage")?.textContent ?? "" }));
  check("visibleLoadingCard", loading.text.includes("file 4 of 40") && loading.text.includes("figcraft.wasm") && loading.fill === "7%");
  check("noRawJsonInWindow", !loading.stage.includes('{"error"'));
  await page.evaluate(() => window.__fakeCraft.gate.figcraft());
  await sleep(400);
  const running = await page.evaluate(() => ({ src: document.querySelector(".craft-frame")?.getAttribute("src") ?? "", footer: document.querySelector(".craft-status")?.textContent ?? "" }));
  check("windowShowsRunningBuild", running.src.startsWith("about:blank#figcraft-0.20.0") && running.footer.includes("0.20.0") && running.footer.includes("verified"));

  await page.evaluate(() => window.__fakeCraft.set("figcraft", { pending: "0.20.1", latest: "0.20.1" }));
  await sleep(300);
  const offer = await page.evaluate(() => ({ footer: document.querySelector(".craft-status")?.textContent ?? "", indicator: document.querySelector(".craft-indicator")?.textContent ?? "", hidden: document.querySelector(".craft-indicator")?.hidden, toasts: [...document.querySelectorAll("#toasts .toast")].map((node) => node.textContent) }));
  check("updateOfferedWithoutReplacingBuild", offer.footer.includes("0.20.0 running") && offer.footer.includes("0.20.1") && running.src.startsWith("about:blank#figcraft-0.20.0"));
  check("panelOffersSwitch", offer.hidden === false && offer.indicator.includes("switch now"));
  check("toastOffersSwitch", offer.toasts.some((text) => text.includes("0.20.1") && text.includes("Switch now")));
  await page.evaluate(() => [...document.querySelectorAll(".toast-action")][0]?.click());
  await sleep(500);
  check("switchRunsAndWindowMovesToNewBuild", (await page.evaluate(() => window.__fakeCraft.calls.includes("switch:figcraft"))) && (await page.evaluate(() => document.querySelector(".craft-frame")?.getAttribute("src"))).startsWith("about:blank#figcraft-0.20.1"));

  await page.locator('.desk-icon[data-app="pdfcraft"]').dblclick();
  await sleep(500);
  const failed = await page.evaluate(() => [...document.querySelectorAll(".craft-failed")].map((node) => node.textContent).join(" "));
  check("failedLoadShowsReasonNotJson", failed.includes("could not be loaded") && failed.includes("sha256") && !failed.includes('{"error"'));

  const files = await page.evaluate(() => ({ docx: window.webxfce.openFile("report.docx"), xlsx: window.webxfce.openFile("data.xlsx"), jpg: window.webxfce.openFile("photo.jpg") }));
  check("openFileByType", files.docx === "wordcraft" && files.xlsx === "gridcraft" && files.jpg === null);

  await page.evaluate(() => {
    document.querySelectorAll('[aria-label="Close"]').forEach((node) => node.click());
    window.__fakeCraft.set("deckcraft", { phase: "ready", active: "0.20.0", latest: "0.20.0" });
    window.__fakeCraft.set("lightcraft", { phase: "ready", active: "0.20.0", latest: "0.20.0" });
  });
  const handle = await page.evaluate(async () => {
    const win = window.webxfce.craftWindow("deckcraft");
    for (let i = 0; i < 50 && !win.frame(); i++) await new Promise((done) => setTimeout(done, 100));
    await new Promise((done) => setTimeout(done, 300));
    const view = win.frame().contentWindow;
    view.deckcraft = { screenshot: () => Promise.reject(new Error("unknown field data")), request: async (channel) => ({ channel }), execute: () => Promise.reject(new Error("ran once")) };
    const shot = await window.webxfce.craftCall("deckcraft", "screenshot");
    const run = await window.webxfce.craftCall("deckcraft", "execute", "file.new").catch((error) => error.message);
    const saved = [];
    const release = win.capture((name, bytes) => saved.push([name, bytes.length]));
    view.eval('parent.postMessage({ type: "deckcraft:save", name: "a.pptx", bytes: new Uint8Array([1, 2, 3]) }, "*")');
    for (let i = 0; i < 50 && !saved.length; i++) await new Promise((done) => setTimeout(done, 100));
    release();
    return { shot: shot.channel, run, saved, dialogs: document.querySelectorAll(".window").length, none: window.webxfce.craftWindow("figcraft", false), unknown: window.webxfce.craftWindow("editor") };
  });
  check("screenshotFallsBackToTheRequestChannel", handle.shot === "ui.screenshot");
  check("aFailedCommandIsNotRunTwice", handle.run.includes("ran once"));
  check("agentSaveIsCapturedWithoutADialog", JSON.stringify(handle.saved) === '[["a.pptx",3]]' && handle.dialogs === 1);
  check("noHandleWithoutAWindowOrForAnotherApp", handle.none === null && handle.unknown === null);

  const refused = await page.evaluate(async () => {
    const win = window.webxfce.craftWindow("lightcraft");
    for (let i = 0; i < 50 && !win.frame(); i++) await new Promise((done) => setTimeout(done, 100));
    await new Promise((done) => setTimeout(done, 300));
    win.frame().contentWindow.lightcraft = { command: async () => "{}" };
    const started = Date.now();
    const message = await window.webxfce.craftCall("lightcraft", "screenshot").catch((error) => error.message);
    return { message, seconds: (Date.now() - started) / 1000 };
  });
  check("anUnsupportedMethodFailsAtOnce", refused.message.includes("has no screenshot") && refused.seconds < 5);
});
