import { scenario } from "./kit/kit.mjs";

const VIEWPORT = { width: 1280, height: 800 };

const clipboardImage = (page) => page.evaluate(async () => {
  const items = await navigator.clipboard.read();
  const item = items.find((entry) => entry.types.includes("image/png"));
  if (!item) return null;
  const bitmap = await createImageBitmap(await item.getType("image/png"));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("2d");
  context.drawImage(bitmap, 0, 0);
  const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
  const colors = new Set();
  for (let at = 0; at < pixels.length; at += 4 * 97) colors.add(pixels[at] + "," + pixels[at + 1] + "," + pixels[at + 2]);
  return { width: bitmap.width, height: bitmap.height, colors: colors.size };
});

await scenario("screenshot-clipboard", { serve: "desktop", viewport: VIEWPORT, settle: 0, pageErrors: "pageErrors", browserOpts: { args: ["--auto-accept-this-tab-capture", "--use-fake-ui-for-media-stream"] } }, async ({ page, check, sleep, until, api }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const choose = async (label) => {
    await page.click(".screenshot-button");
    await page.getByRole("menuitem", { name: label }).or(page.locator(".popup-item", { hasText: label })).first().click();
  };
  check("panelButtonExists", (await page.locator(".screenshot-button").count()) === 1);
  check("buttonOpensThreeChoices", (await (async () => { await page.click(".screenshot-button"); const labels = await page.locator(".popup-item").allInnerTexts(); await page.keyboard.press("Escape"); return labels.length === 3; })()));

  await page.evaluate(() => navigator.clipboard.writeText("before"));
  await choose("Copy whole screen");
  await until(async () => (await clipboardImage(page).catch(() => null)) !== null, 15000, 300);
  const whole = await clipboardImage(page);
  check("wholeScreenCopied", Boolean(whole) && whole.width >= VIEWPORT.width && whole.height >= VIEWPORT.height, JSON.stringify(whole));
  check("wholeScreenHasContent", Boolean(whole) && whole.colors > 8, JSON.stringify(whole));

  await api("launch", "editor");
  await sleep(400);
  const box = await page.evaluate(() => { const rect = document.querySelector(".window.active, .win.active")?.getBoundingClientRect(); return rect ? { width: rect.width, height: rect.height } : null; });
  await choose("Copy active window");
  await until(async () => { const image = await clipboardImage(page).catch(() => null); return image && image.width < (whole?.width ?? 0); }, 15000, 300);
  const win = await clipboardImage(page);
  check("activeWindowIsCropped", Boolean(win && box) && win.width < whole.width && Math.abs(win.width - box.width * (whole.width / VIEWPORT.width)) <= 3, JSON.stringify({ win, box }));

  await page.evaluate(() => { Object.defineProperty(navigator.mediaDevices, "getDisplayMedia", { value: undefined, configurable: true }); navigator.clipboard.writeText("reset"); });
  await choose("Copy whole screen");
  await until(async () => (await clipboardImage(page).catch(() => null)) !== null, 15000, 300);
  const fallback = await clipboardImage(page);
  check("fallsBackToDomRaster", Boolean(fallback) && fallback.width === VIEWPORT.width, JSON.stringify(fallback));
});
