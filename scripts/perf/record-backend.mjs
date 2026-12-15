import fs from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { chromePath } from "../../test/kit/browser.mjs";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf("--" + name);
  return at < 0 ? fallback : args[at + 1];
};
const site = option("site", "https://anentrypoint.github.io/web-xfce/?sandbox=default");
const prefix = option("prefix", "/thebird-almostnode/");
const out = resolve(option("out", ".scratch/backend-mirror"));
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE ?? "playwright-core");

const browser = await chromium.launch({ executablePath: chromePath(), args: ["--no-sandbox"] });
const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
const seen = new Map();
context.on("response", async (response) => {
  const { pathname } = new URL(response.url());
  if (!pathname.startsWith(prefix) || pathname.includes("/__")) return;
  const body = await response.body().catch(() => null);
  if (body) seen.set(pathname, body);
});
const page = await context.newPage();
await page.goto(site, { waitUntil: "load" });
await page.getByText("Freddie", { exact: true }).first().dblclick();
await page.waitForTimeout(20000);
await browser.close();
for (const [pathname, body] of seen) {
  const relative = pathname.slice(prefix.length);
  const file = join(out, relative === "" || relative.endsWith("/") ? relative + "index.html" : relative);
  fs.mkdirSync(dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
  console.log(relative || "index.html", body.length);
}
