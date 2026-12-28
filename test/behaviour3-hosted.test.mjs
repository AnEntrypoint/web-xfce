import { parity, scenario } from "./kit/kit.mjs";

const XW = (key) => "xfconf/xfwm4:general/" + key;
const A = (name) => "desktop/accels.scm:<Actions>/" + name;

await scenario("behaviour3", { clear: true, settle: 400, close: ".popup, #properties-dialog", workspace: true, pageErrors: true, ...parity("hosted-behaviour3") }, async ({ page, check, sleep, boot, S, reset, wins, closeAll, press, css, surface, clickDesktop, desk, list }) => {
  // each monitor's backdrop, chosen by the monitor name in the address
  for (const monitor of ["0", "screen", "VNC-0", "default"]) {
    await boot("?monitor=" + monitor);
    for (let n = 0; n < 4; n++) {
      await page.evaluate((i) => window.webxfce.switchWorkspace(i), n);
      const prefix = "backdrop/screen0/monitor" + monitor + "/workspace" + n + "/";
      const id = (key) => "xfconf/xfce4-desktop:" + prefix + key;
      const okColor = (await css("#desktop", "backgroundColor")) === "rgb(31, 61, 110)";
      check([id("color-style"), id("rgba1")], okColor);
      check(id("image-style"), (await css("#desktop", "backgroundImage")) === "none");
      await S("xfce4-desktop", prefix + "last-image", "/nowhere.png");
      check(id("last-image"), (await css("#desktop", "backgroundImage")) === "none");
      await S("xfce4-desktop", prefix + "rgba1", "0, 1, 0, 1");
      check(id("rgba1"), (await css("#desktop", "backgroundColor")) === "rgb(0, 255, 0)");
      await reset();
    }
  }
  await boot();

  // desktop zoom needs compositing, which is off on the sampled desktop
  const zoomOf = () => page.evaluate(() => document.documentElement.style.zoom || "");
  const altWheel = async (delta) => { await page.keyboard.down("Alt"); await page.mouse.move(600, 400); await page.mouse.wheel(0, delta); await sleep(120); await page.keyboard.up("Alt"); };
  await altWheel(-120);
  const offZoom = await zoomOf();
  await S("xfwm4", "general/use_compositing", "true");
  await altWheel(-120);
  const onZoom = await zoomOf();
  await S("xfwm4", "general/zoom_desktop", "false");
  await altWheel(-120);
  check(XW("zoom_desktop"), offZoom === "" && Number(onZoom) > 1 && (await zoomOf()) === onZoom);
  await boot();

  // focus stealing, urgent hints
  await page.evaluate(() => window.webxfce.launch("editor"));
  await sleep(200);
  const first = (await wins())[0];
  await S("xfwm4", "general/prevent_focus_stealing", "true");
  await sleep(700);
  await page.evaluate(() => window.webxfce.launch("taskmanager"));
  await sleep(250);
  const stolen = (await wins()).find((w) => w.title === "Task Manager").focused;
  check(XW("prevent_focus_stealing"), stolen === false && (await wins()).find((w) => w.id === first.id).focused === true);
  check(XW("focus_hint"), (await page.locator(".task-urgent").count()) === 1);
  await S("xfwm4", "general/urgent_blink", "true");
  check(XW("urgent_blink"), (await page.locator(".task-blink").count()) === 1);
  await S("xfwm4", "general/repeat_urgent_blink", "true");
  check(XW("repeat_urgent_blink"), (await page.locator(".task-blink-repeat").count()) === 1);
  await S("xfwm4", "general/focus_hint", "false");
  await page.evaluate(() => window.webxfce.launch("filemanager"));
  await sleep(250);
  check(XW("focus_hint"), (await page.locator(".task-urgent").count()) === 1);
  await reset();
  await closeAll();

  // activating a window that lives on another workspace
  await page.evaluate(() => window.webxfce.launch("editor"));
  await sleep(200);
  const mover = (await wins())[0];
  await page.evaluate(() => document.activeElement?.blur?.());
  await press("Control+Alt+End");
  const onOther = (await wins())[0].workspace === 1;
  await page.evaluate((id) => window.webxfce.focus(id), mover.id);
  const brought = (await wins())[0];
  const bringOk = onOther && brought.workspace === 0 && (await page.evaluate(() => window.webxfce.workspaces().current)) === 0;
  await S("xfwm4", "general/activate_action", "switch");
  await page.evaluate((id) => window.webxfce.moveToWorkspace?.(id, 1), mover.id);
  await page.evaluate((id) => { const el = window.webxfce.windows().find((w) => w.id === id); return el; }, mover.id);
  await page.evaluate(() => window.webxfce.switchWorkspace(0));
  await press("Control+Alt+End");
  await closeAll();
  await page.evaluate(() => window.webxfce.launch("editor"));
  await sleep(200);
  const mover2 = (await wins())[0];
  await page.evaluate(() => document.activeElement?.blur?.());
  await S("xfwm4", "general/activate_action", "switch");
  await press("Control+Alt+End");
  await page.evaluate((id) => window.webxfce.focus(id), mover2.id);
  const switchOk = (await page.evaluate(() => window.webxfce.workspaces().current)) === 1 && (await wins())[0].workspace === 1;
  await page.evaluate(() => window.webxfce.switchWorkspace(0));
  await S("xfwm4", "general/activate_action", "none");
  await page.evaluate((id) => window.webxfce.focus(id), mover2.id);
  const noneOk = (await page.evaluate(() => window.webxfce.workspaces().current)) === 0 && (await wins())[0].workspace === 1;
  check(XW("activate_action"), bringOk && switchOk && noneOk);
  await reset();
  await closeAll();

  // file icon menu items
  await boot();
  await page.evaluate(() => localStorage.clear());
  await boot();
  const menu = async (label) => { await clickDesktop(); await press("Shift+F10", 150); await page.locator(".popup .popup-item", { hasText: label }).first().click(); await sleep(250); };
  await clickDesktop();
  await press("Control+Shift+N", 200);
  await press("Escape", 100);
  await clickDesktop();
  await press("Control+Shift+N", 200);
  await press("Escape", 100);
  const names = await list("/home/user/Desktop");
  const [one, two] = names;
  await desk(one).click();
  await press("Shift+F10", 150);
  await page.locator(".popup .popup-item", { hasText: "Cut" }).first().click();
  await sleep(150);
  await desk(two).click();
  await press("Shift+F10", 150);
  await page.locator(".popup .popup-item", { hasText: "Paste Into Folder" }).click();
  await sleep(250);
  check(A("XfdesktopFileIconManager/cut-2"), (await desk(one).count()) === 0 && (await list("/home/user/Desktop/" + two)).includes(one));
  await desk(two).click();
  await press("Shift+F10", 150);
  await page.locator(".popup .popup-item", { hasText: "Open With Other Application" }).click();
  await sleep(250);
  check(A("XfdesktopFileIconManager/open-with-other"), (await wins()).some((w) => w.title === "Application Finder"));
  await closeAll();
  await desk(two).click();
  await press("Shift+F10", 150);
  await page.locator(".popup .popup-item", { hasText: "Move to Trash" }).click();
  await sleep(250);
  check(A("XfdesktopFileIconManager/trash-3"), (await desk(two).count()) === 0 && (await list("/.trash")).includes(two));
  await page.evaluate(() => window.webxfce.vfs.write("/home/user/Desktop/Gone.json", "{}"));
  await clickDesktop();
  await press("F5", 200);
  await desk("Gone.json").click();
  await press("Shift+F10", 150);
  await page.locator(".popup .popup-item", { hasText: /^Delete$/ }).click();
  await sleep(250);
  check(A("XfdesktopFileIconManager/delete-3"), (await desk("Gone.json").count()) === 0 && !(await list("/.trash")).includes("Gone.json"));

});
