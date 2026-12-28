import { artifact, readJson, scenario } from "./kit/kit.mjs";

const COLUMN = 81;
const ROW = 108;
const apps = readJson("web", "config", "apps.json").apps;
const expected = (readJson("web", "config", "xfconf.json").desktopIcons ?? []).map((entry) => ({ key: entry.id, app: apps.find((candidate) => candidate.desktop === entry.id)?.id ?? null, left: 8 + entry.col * COLUMN, top: entry.row * ROW }));

await scenario("desktop-icons", { serve: "desktop", viewport: { width: 1440, height: 900 }, settle: 0, pageErrors: "pageErrors" }, async ({ page, check, results, api, sleep }) => {
  const placed = await page.evaluate(() => [...document.querySelectorAll(".desk-icon")].map((node) => ({ app: node.dataset.app, left: parseFloat(node.style.left), top: parseFloat(node.style.top) })));
  const verified = expected.filter((entry) => {
    const found = placed.find((icon) => icon.app === entry.app);
    return check(entry.key, Boolean(entry.app && found && found.left === entry.left && found.top === entry.top));
  });
  const cells = placed.map((icon) => icon.left + "," + icon.top);
  check("noOverlap", new Set(cells).size === cells.length);
  const beforeCraft = (await api("windows")).length;
  await api("launch", "filmcraft");
  await sleep(300);
  check("craftIconOpensWindow", (await api("windows")).length === beforeCraft + 1);
  artifact("web/parity/desktop-icons.json", verified.map((entry) => "desktop/icons.screen0.yaml:icon " + entry.key));
});
