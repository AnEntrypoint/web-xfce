import { parity, scenario } from "./kit/kit.mjs";

const XK = (key) => "xfconf/xfce4-keyboard-shortcuts:" + key;
const XPM = (key) => "xfconf/xfce4-power-manager:xfce4-power-manager/" + key;

await scenario("behaviour4", { clear: true, pageErrors: true, ...parity("hosted-behaviour4") }, async ({ page, check, sleep, S, reset, closeAll }) => {
  const pictures = () => page.evaluate(() => window.webxfce.vfs.list("/home/user/Pictures").map((entry) => entry.name));
  const imageSize = (name) => page.evaluate(async (file) => {
    const data = window.webxfce.vfs.read("/home/user/Pictures/" + file);
    if (!data || !data.startsWith("data:image/png")) return null;
    const image = new Image();
    image.src = data;
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  }, name);
  const waitNew = async (before) => { for (let i = 0; i < 40; i++) { await sleep(250); const now = await pictures(); const added = now.filter((name) => !before.includes(name)); if (added.length) return added[0]; } return null; };
  let before = await pictures();
  await page.keyboard.press("PrintScreen");
  const screenFile = await waitNew(before);
  const screenSize = screenFile ? await imageSize(screenFile) : null;
  check(XK("commands/custom/Print"), Boolean(screenSize) && screenSize[0] === 1366 && screenSize[1] === 800);

  await page.evaluate(() => window.webxfce.launch("editor"));
  await sleep(300);
  await page.evaluate(() => document.activeElement?.blur?.());
  const box = await page.locator(".window").first().boundingBox();
  before = await pictures();
  await page.keyboard.press("Alt+PrintScreen");
  const windowFile = await waitNew(before);
  const windowSize = windowFile ? await imageSize(windowFile) : null;
  check(XK("commands/custom/<Alt>Print"), Boolean(windowSize) && Math.abs(windowSize[0] - box.width) <= 1 && Math.abs(windowSize[1] - box.height) <= 1);
  await closeAll();

  before = await pictures();
  await page.keyboard.press("Shift+PrintScreen");
  await sleep(300);
  await page.mouse.move(300, 300);
  await page.mouse.down();
  await page.mouse.move(500, 420, { steps: 5 });
  await page.mouse.up();
  const regionFile = await waitNew(before);
  const regionSize = regionFile ? await imageSize(regionFile) : null;
  check(XK("commands/custom/<Shift>Print"), Boolean(regionSize) && regionSize[0] === 200 && regionSize[1] === 120);

  const session = async (label) => { await page.locator(".actions-button").click(); await sleep(150); await page.locator(".popup .popup-item", { hasText: label }).click(); await sleep(200); };
  await session("Suspend");
  const asleep = (await page.locator("#suspended").count()) === 1;
  await page.locator("#suspended").click();
  await sleep(200);
  const noLockByDefault = (await page.locator("#lock-screen").count()) === 0;
  await S("xfce4-power-manager", "xfce4-power-manager/lock-screen-suspend-hibernate", "true");
  await session("Suspend");
  await page.locator("#suspended").click();
  await sleep(200);
  const locked = (await page.locator("#lock-screen").count()) === 1;
  await page.locator(".lock-unlock").click();
  check(XPM("lock-screen-suspend-hibernate"), asleep && noLockByDefault && locked);
  await reset();
  await session("Sleep Display");
  const dark = (await page.locator("#display-sleep").count()) === 1;
  await page.locator("#display-sleep").click();
  await sleep(200);
  const plainWake = (await page.locator("#lock-screen").count()) === 0;
  await S("xfce4-power-manager", "xfce4-power-manager/lock-screen-sleep", "true");
  await session("Sleep Display");
  await page.locator("#display-sleep").click();
  await sleep(200);
  const lockedAfterSleep = (await page.locator("#lock-screen").count()) === 1;
  await page.locator(".lock-unlock").click();
  check(XPM("lock-screen-sleep"), dark && plainWake && lockedAfterSleep);
  await reset();
});
