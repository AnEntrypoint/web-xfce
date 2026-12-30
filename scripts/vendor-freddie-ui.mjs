import { execFileSync } from "node:child_process";
import { init, parse } from "es-module-lexer";
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "web", "vendor", "freddie-ui");
const source = (process.env.FREDDIE_WEB_URL ?? "http://127.0.0.1:3080").replace(/\/$/, "");
const freddieRepo = process.env.FREDDIE_REPO ?? join(root, "..", "freddie");

const fetched = new Map();
const queue = [];

const HMR = /freddie-client-hmr/;
const LEGACY_FONT = /\.(?:woff|ttf|otf|eot)(?:[?#]|$)/;

const enqueue = (pathname) => {
  if (!pathname.startsWith("/") || pathname.startsWith("//") || fetched.has(pathname) || HMR.test(pathname) || LEGACY_FONT.test(pathname)) return;
  fetched.set(pathname, null);
  queue.push(pathname);
};

const NEW_URL = /\bnew URL\(\s*(["'])([^"']+)\1\s*,\s*$/;
const moduleSpecifiers = (text) => parse(text)[0].flatMap((entry) => {
  if (typeof entry.specifier === "string") return [entry.specifier];
  if (entry.type === "import-meta" && text.startsWith(".url", entry.end)) return [NEW_URL.exec(text.slice(Math.max(0, entry.start - 400), entry.start))?.[2]].filter(Boolean);
  return [];
});
const styleSpecifiers = (text) => [
  ...text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g),
  ...text.matchAll(/@import\s+["']([^"']+)["']/g),
].map((match) => match[1]);

const resolveFrom = (from, specifier, css) => {
  if (/^[a-z][a-z0-9+.-]*:/i.test(specifier) || specifier.startsWith("data:")) return null;
  if (css && !specifier.startsWith("/") && !specifier.startsWith(".")) specifier = "./" + specifier;
  if (!specifier.startsWith("/") && !specifier.startsWith("./") && !specifier.startsWith("../")) return null;
  const url = new URL(specifier, source + from);
  return url.origin === source ? url.pathname : null;
};

await init();
const index = await (await fetch(source + "/")).text();
const importmap = JSON.parse(index.match(/<script type="importmap"[^>]*>([\s\S]*?)<\/script>/)[1]);
const boot = JSON.parse(index.match(/__FREDDIE_BOOT__"\] = (\{[\s\S]*?\})<\/script>/)[1]);

for (const [key, value] of Object.entries(importmap.imports)) if (!HMR.test(key)) enqueue(value);
for (const entry of boot.entries) enqueue(entry.url);
for (const match of index.matchAll(/(?:href|src)="(\/[^"]+)"/g)) enqueue(match[1].split("?")[0]);
enqueue("/styles/app.css");
enqueue("/src/main.js");

const failures = [];
while (queue.length) {
  const pathname = queue.shift();
  const response = await fetch(source + pathname);
  if (!response.ok) {
    failures.push(`${pathname} ${response.status}`);
    continue;
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  fetched.set(pathname, bytes);
  const type = response.headers.get("content-type") ?? "";
  if (/javascript|css/.test(type) || /\.(m?js|css)$/.test(pathname)) {
    const css = /css/.test(type) || pathname.endsWith(".css");
    for (const specifier of (css ? styleSpecifiers : moduleSpecifiers)(bytes.toString("utf8"))) {
      const next = resolveFrom(pathname, specifier, css);
      if (next) enqueue(next);
    }
  }
}

const BOOT = `<script type="module">
import { AbstractApiClient } from "@freddie/freddie-host-apiproxy/client";
import { installTunnelTransport } from "../../js/freddie-ui-transport.mjs";
installTunnelTransport(AbstractApiClient);
await import("./src/main.js");
</script>`;

const prefix = (path) => (path.startsWith("/") && !path.startsWith("//") ? "." + path : path);
const withoutHmrAssets = (html) => html
  .replace(/<link rel="modulepreload" href="[^"]*freddie-client-hmr[^"]*">/g, "")
  .replace(/"@freddie\/freddie-client-hmr(?:\/[a-z]+)?":"[^"]*",?/g, "")
  .replace(/,\}/g, "}");
const withoutHmr = (html) => withoutHmrAssets(html).replace(/\{"id":"@freddie\/freddie-client-hmr"[^{}]*(?:\{[^{}]*\}[^{}]*)*\},?/, "").replace(/,\]\}/, "]}");

const relativeIndex = withoutHmr(index)
  .replace(/<script type="importmap"[^>]*>([\s\S]*?)<\/script>/, (_, json) => {
    const map = JSON.parse(json);
    for (const key of Object.keys(map.imports)) map.imports[key] = prefix(map.imports[key]);
    return `<script type="importmap">${JSON.stringify(map)}</script>`;
  })
  .replace(/(href|src)="(\/[^"/][^"]*)"/g, (_, attribute, value) => `${attribute}="${prefix(value)}"`)
  .replace(/"url":"(\/[^"]+)"/g, (_, value) => `"url":"${prefix(value)}"`)
  .replace(/<script type="module" src="\.\/src\/main\.js"><\/script>/, BOOT)
  .replace("</head>", '<script>for (const entry of globalThis.__FREDDIE_BOOT__.entries) entry.url = new URL(entry.url, document.baseURI).href</script></head>');

const connection = [...fetched].find(([path]) => /\/freddie-client-connection\/[^/]+\/client\/index\.js$/.test(path));
if (!connection?.[1]?.includes("__FREDDIE_TRANSPORT__")) throw new Error("the Freddie client no longer reads __FREDDIE_TRANSPORT__, so it would bypass the desktop's tunnel and never connect: see web/js/freddie-ui-transport.mjs");

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const written = [];
for (const [pathname, bytes] of fetched) {
  if (bytes === null) continue;
  const file = join(out, pathname);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytes);
  written.push({ path: pathname, bytes: bytes.length });
}
writeFileSync(join(out, "index.html"), relativeIndex);

const git = (...args) => execFileSync("git", args, { cwd: freddieRepo, encoding: "utf8" }).trim();
const total = written.reduce((sum, file) => sum + file.bytes, 0);
const manifest = {
  generator: "scripts/vendor-freddie-ui.mjs",
  source: "freddie web (client snapshot)",
  commit: git("rev-parse", "HEAD"),
  files: written.length,
  bytes: total,
  sha256: createHash("sha256").update(JSON.stringify(written)).digest("hex"),
  failures,
};
writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`freddie ui snapshot: ${written.length} files, ${total} bytes, ${failures.length} failures at ${out}`);
if (failures.length) console.log(failures.join("\n"));
