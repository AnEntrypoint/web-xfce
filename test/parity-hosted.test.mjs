import { artifact, readJson, scenario, split } from "./kit/kit.mjs";

const settings = readJson("web", "config", "xfconf.json").channels.xfwm4;

await scenario("parity", { settle: 400, finish: (ctx) => (artifact("web/parity/hosted-parity.json", split(ctx).passing), ctx.results) }, async ({ page, check, sleep }) => {

  await page.evaluate(() => window.webxfce.launch("editor"));
  await sleep(200);
  const editor = await page.evaluate(() => window.webxfce.windows()[0]);
  const windowNode = page.locator(".window").first();

  const titleAlign = await page.evaluate(() => getComputedStyle(document.querySelector(".window-title")).textAlign);
  check("xfconf/xfwm4:general/title_alignment", titleAlign === settings["general/title_alignment"]);

  const iconVisible = await page.evaluate(() => getComputedStyle(document.querySelector(".window-icon")).display !== "none");
  check("xfconf/xfwm4:general/show_app_icon", iconVisible === (settings["general/show_app_icon"] === "true"));

  const before = await page.evaluate((id) => window.webxfce.windows().find((w) => w.id === id), editor.id);
  await page.keyboard.down("Alt");
  const body = await windowNode.locator(".window-body").boundingBox();
  await page.mouse.move(body.x + body.width / 2, body.y + body.height / 2);
  await page.mouse.down();
  await page.mouse.move(body.x + body.width / 2 + 60, body.y + body.height / 2 + 40, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await sleep(150);
  const after = await page.evaluate((id) => window.webxfce.windows().find((w) => w.id === id), editor.id);
  check("xfconf/xfwm4:general/easy_click", settings["general/easy_click"] === "Alt" && Math.abs(after.x - before.x - 60) < 4 && Math.abs(after.y - before.y - 40) < 4);

  await page.evaluate(() => { window.webxfce.launch("editor"); window.webxfce.launch("editor"); });
  await sleep(200);
  const ids = await page.evaluate(() => window.webxfce.windows().map((w) => w.id));
  const wrapStart = await page.evaluate(() => window.webxfce.windows().find((w) => w.focused)?.id ?? null);
  for (let i = 0; i < ids.length; i++) await page.keyboard.press("Alt+Tab");
  const wrapped = await page.evaluate(() => window.webxfce.windows().find((w) => w.focused)?.id ?? null);
  check("xfconf/xfwm4:general/wrap_cycle", settings["general/wrap_cycle"] === "true" && wrapStart !== null && wrapped === wrapStart);
});
