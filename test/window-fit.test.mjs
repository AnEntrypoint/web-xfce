import { scenario } from "./kit/kit.mjs";

await scenario("window-fit", { serve: "desktop", viewport: { width: 1440, height: 900 }, settle: 0, pageErrors: "pageErrors" }, async ({ page, check, api, sleep }) => {
  await api("launch", "filmcraft");
  await sleep(300);
  const before = (await api("windows")).at(-1);
  check("openedWide", before.width > 500);
  await page.setViewportSize({ width: 375, height: 667 });
  await sleep(300);
  const after = (await api("windows")).find((win) => win.id === before.id);
  check("shrunkToViewport", after.width <= 375 && after.height <= 667);
  check("insideViewport", after.x >= 0 && after.x + after.width <= 375 && after.y >= 0);
  await api("maximize", before.id);
  await api("restore", before.id);
  await sleep(200);
  const restored = (await api("windows")).find((win) => win.id === before.id);
  check("restoreFits", restored.width <= 375 && restored.x >= 0 && restored.x + restored.width <= 375);
});
