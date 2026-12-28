import { build, transform } from "esbuild";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { materialize, root } from "./lib/artifacts.mjs";
import { minifyHtml } from "./lib/html.mjs";
import { precompress, walk } from "./lib/precompress.mjs";
import { HASHED } from "../server/static.mjs";

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : fallback;
};
const shake = !args.includes("--no-shake");
const minify = !args.includes("--no-minify");
const compress = !args.includes("--no-compress");
const metafilePath = option("metafile", null);
const dist = resolve(option("out", join(root, "dist")));
const work = join(root, ".build");
const web = join(root, "web");

const hash8 = (bytes) => createHash("sha256").update(bytes).digest("hex").slice(0, 8).toUpperCase();
const posix = (path) => path.split("\\").join("/");
const slugOf = (path) => posix(path).replace(/^\.\//, "").replace(/~[0-9a-f]+\//g, "").replace(/^(?:plugins|vendor)\/(?:@freddie\/)?/, "").replace(/\.m?js$/, "").replace(/[^\w]+/g, ".").replace(/^\.|\.$/g, "");

const [freddie, gmEvents] = await Promise.all([materialize("freddie-ui"), materialize("gm-events")]);
console.log(`freddie-ui from ${freddie.source}\ngm-events  from ${gmEvents.source}`);

const html = readFileSync(join(freddie.dir, "index.html"), "utf8");
const importmap = JSON.parse(html.match(/<script type="importmap"[^>]*>([\s\S]*?)<\/script>/)[1]).imports;
const boot = JSON.parse(html.match(/__FREDDIE_BOOT__"\] = (\{[\s\S]*?\})<\/script>/)[1]);
const mapped = (key) => resolve(freddie.dir, importmap[key]);
const externals = boot.entries.flatMap((entry) => entry.external ?? []);
const bootFiles = boot.entries.map((entry) => resolve(freddie.dir, entry.url));
const externalFiles = [...new Set(externals.map((key) => (importmap[key] ? mapped(key) : null)).filter(Boolean))];
const unresolved = externals.filter((key) => !importmap[key]);
if (unresolved.length) throw new Error(`boot externals missing from the import map: ${unresolved.join(", ")}`);

rmSync(work, { recursive: true, force: true });
rmSync(dist, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
mkdirSync(dist, { recursive: true });

const bootEntry = join(work, "freddie-boot.js");
writeFileSync(bootEntry, [
  'import { AbstractApiClient } from "@freddie/freddie-host-apiproxy/client";',
  `import { installTunnelTransport } from ${JSON.stringify(join(web, "js", "freddie-ui-transport.mjs"))};`,
  "installTunnelTransport(AbstractApiClient);",
  `await import(${JSON.stringify(join(freddie.dir, "src", "main.js"))});`,
  "",
].join("\n"));

const absent = new Set();
const RUNTIME = /freddie-runtime@[^/\\]+[/\\]src[/\\](runtime|install-browser)\.js$/;
const freddieGraph = {
  name: "freddie-graph",
  setup(b) {
    b.onLoad({ filter: RUNTIME }, (a) => {
      if (a.path.endsWith("install-browser.js")) return { contents: "export {};", loader: "js" };
      const runtimeDir = dirname(a.path);
      const install = readFileSync(join(runtimeDir, "install-browser.js"), "utf8").replace(/^import \{ installRuntime \} from '\.\/runtime\.js'\n/, "");
      if (!install.includes("installRuntime(") || install.includes("import ")) throw new Error("freddie-runtime install-browser.js changed shape: the build installs the browser runtime inside runtime.js and must be updated");
      return { contents: readFileSync(a.path, "utf8") + "\n" + install, loader: "js" };
    });
    b.onLoad({ filter: /.*/, namespace: "absent" }, (a) => ({
      contents: `module.exports = new Proxy({}, { get(_, key) { if (key === "__esModule") return false; throw new Error(${JSON.stringify(a.path + " is not available in the browser")}); } });`,
      loader: "js",
    }));
    b.onResolve({ filter: /.*/ }, (a) => {
      if (a.kind === "entry-point" || a.path.startsWith(".") || a.path.startsWith("/") || a.path.startsWith("\0")) return null;
      if (!a.importer.startsWith(freddie.dir) && !a.importer.startsWith(work)) return null;
      if (importmap[a.path]) return { path: mapped(a.path) };
      absent.add(`${a.path} <- ${posix(relative(freddie.dir, a.importer))}`);
      return { path: a.path, namespace: "absent" };
    });
  },
};

const gmEventsPlugin = {
  name: "gm-events",
  setup(b) {
    b.onResolve({ filter: /vendor\/gm-events\/event-sources\.js$/ }, () => ({ path: join(gmEvents.dir, "event-sources.js") }));
  },
};

const used = new Set();
const entryName = (prefix, file) => {
  let name = `${prefix}/${slugOf(relative(freddie.dir, file))}`;
  while (used.has(name)) name += "_";
  used.add(name);
  return name;
};
const freddieEntries = [...new Set([...bootFiles, ...externalFiles])].map((file) => ({ in: file, out: entryName("f", file) }));
const entryPoints = [
  { in: join(web, "js", "main.mjs"), out: "desktop" },
  { in: bootEntry, out: "freddie-boot" },
  ...freddieEntries,
];

const result = await build({
  absWorkingDir: root,
  entryPoints,
  bundle: true,
  splitting: true,
  format: "esm",
  target: "es2022",
  minify,
  treeShaking: shake,
  legalComments: "none",
  outdir: join(dist, "assets"),
  entryNames: "[dir]/[name]-[hash]",
  chunkNames: "chunks/[hash]",
  metafile: true,
  loader: { ".json": "json" },
  plugins: [gmEventsPlugin, freddieGraph],
  logLevel: "warning",
});
if (absent.size) console.log(`browser-unavailable modules stubbed (reached only through never-run dynamic imports):\n  ${[...absent].join("\n  ")}`);

if (metafilePath) writeFileSync(resolve(metafilePath), JSON.stringify(result.metafile));
const outputs = result.metafile.outputs;
const outputOf = new Map();
for (const [file, meta] of Object.entries(outputs)) if (meta.entryPoint) outputOf.set(resolve(root, meta.entryPoint.replace(/^[^:]*:/, "")), resolve(root, file));
const outputFor = (entryFile) => {
  const found = outputOf.get(entryFile);
  if (!found) throw new Error(`no bundle was emitted for ${entryFile}`);
  return found;
};
const urlFrom = (fromDir, outFile) => {
  const rel = posix(relative(fromDir, outFile));
  return rel.startsWith(".") ? rel : "./" + rel;
};
const staticClosure = (file) => {
  const seen = new Set();
  const visit = (path) => {
    const key = posix(relative(root, path));
    if (seen.has(key) || !outputs[key]) return;
    seen.add(key);
    for (const edge of outputs[key].imports) if (edge.kind === "import-statement") visit(resolve(root, edge.path));
  };
  visit(file);
  return [...seen].map((key) => resolve(root, key));
};

const emitCss = async (text, name) => {
  const code = (await transform(text, { loader: "css", minify: true })).code;
  const file = join(dist, "assets", `${name}-${hash8(code)}.css`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, code);
  return file;
};

const desktopOut = outputFor(join(web, "js", "main.mjs"));
const desktopCss = await emitCss(["css/desktop.css", "css/sandbox.css"].map((file) => readFileSync(join(web, file), "utf8")).join("\n"), "desktop");
const preloads = (fromDir, files) => files.map((file) => `<link rel="modulepreload" href="${urlFrom(fromDir, file)}">`).join("");

const SW_REGISTER = 'if("serviceWorker"in navigator)addEventListener("load",()=>navigator.serviceWorker.register("sw.js").then(()=>navigator.serviceWorker.ready).then((registration)=>(window.requestIdleCallback||setTimeout)(()=>registration.active.postMessage("precache"),{timeout:10000})).catch(()=>{}))';
let index = readFileSync(join(web, "index.html"), "utf8")
  .replace(/<link rel="stylesheet" href="css\/desktop\.css">\s*<link rel="stylesheet" href="css\/sandbox\.css">/, `<link rel="stylesheet" href="${urlFrom(dist, desktopCss)}">${preloads(dist, staticClosure(desktopOut))}${["apps", "xfconf"].map((name) => `<link rel="preload" href="config/${name}.json" as="fetch" crossorigin>`).join("")}`)
  .replace('<script type="module" src="js/main.mjs"></script>', `<script type="module" src="${urlFrom(dist, desktopOut)}"></script>`);
index = index.replace("</body>", `<script>${SW_REGISTER}</script></body>`);
if (index.includes("js/main.mjs") || index.includes("css/desktop.css")) throw new Error("web/index.html still references unbundled sources");
writeFileSync(join(dist, "index.html"), await minifyHtml(index));

const freddieDir = join(dist, "vendor", "freddie-ui");
mkdirSync(freddieDir, { recursive: true });
const appCss = await emitCss(readFileSync(join(freddie.dir, "styles", "app.css"), "utf8"), "freddie-app");
const katexHref = html.match(/href="(\.\/vendor\/katex@[^"]+\.css)"/)?.[1];
const FONT_SET = /url\(fonts\/([^)]+?)\.woff2\) format\("woff2"\),url\([^)]*\) format\("woff"\),url\([^)]*\) format\("truetype"\)/g;
const katexText = () => {
  const source = readFileSync(join(freddie.dir, katexHref), "utf8");
  let fonts = 0;
  const text = source.replace(FONT_SET, (_, name) => {
    const bytes = readFileSync(join(freddie.dir, dirname(katexHref), "fonts", `${name}.woff2`));
    const file = join(dist, "assets", "fonts", `${name}-${hash8(bytes)}.woff2`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
    fonts++;
    return `url(./fonts/${basename(file)}) format("woff2")`;
  });
  if (!fonts) throw new Error("katex.min.css no longer lists woff2, woff and ttf fonts in the form the build rewrites");
  return text;
};
const katexCss = katexHref ? await emitCss(katexText(), "katex") : null;

const remapped = {};
for (const [key, target] of Object.entries(importmap)) {
  const out = outputOf.get(resolve(freddie.dir, target));
  if (out && (externals.includes(key) || bootFiles.includes(resolve(freddie.dir, target)) || key === "@freddie/freddie-client-web")) remapped[key] = urlFrom(freddieDir, out);
}
const bootOut = outputFor(bootEntry);
const bootDescriptor = { ...boot, entries: boot.entries.map((entry) => ({ ...entry, url: urlFrom(freddieDir, outputOf.get(resolve(freddie.dir, entry.url))) })) };
const swap = (text, pattern, replacement) => {
  if (!pattern.test(text)) throw new Error(`freddie-ui index.html no longer matches ${pattern}`);
  return text.replace(pattern, replacement);
};
let freddieHtml = html;
freddieHtml = swap(freddieHtml, /<link rel="modulepreload"[^>]*>/g, "");
freddieHtml = swap(freddieHtml, /<script type="importmap"[^>]*>[\s\S]*?<\/script>/, () => `<script type="importmap">${JSON.stringify({ imports: remapped })}</script>`);
freddieHtml = swap(freddieHtml, /globalThis\["__FREDDIE_BOOT__"\] = \{[\s\S]*?\}<\/script>/, () => `globalThis["__FREDDIE_BOOT__"] = ${JSON.stringify(bootDescriptor)}</script>`);
freddieHtml = swap(freddieHtml, /<link rel="stylesheet" data-css-manifest href="[^"]*">/, () => `<link rel="stylesheet" data-css-manifest href="${urlFrom(freddieDir, appCss)}">`);
if (katexHref) freddieHtml = swap(freddieHtml, /<link rel="stylesheet" href="\.\/vendor\/katex@[^"]*">/, () => `<link rel="stylesheet" href="${urlFrom(freddieDir, katexCss)}">`);
freddieHtml = swap(freddieHtml, /<script type="module"[^>]*>[\s\S]*?<\/script>/, () => `<script type="module" src="${urlFrom(freddieDir, bootOut)}"></script>`);
freddieHtml = freddieHtml.replace(/<script>for \(const entry of globalThis\.__FREDDIE_BOOT__\.entries\)[^<]*<\/script>/, "");
freddieHtml = swap(freddieHtml, /(globalThis\["__FREDDIE_BOOT__"\] = [^<]*<\/script>)/, (boot) => `${boot}<script>for (const entry of globalThis.__FREDDIE_BOOT__.entries) entry.url = new URL(entry.url, document.baseURI).href</script>`);
freddieHtml = swap(freddieHtml, /<\/head>/, () => `${preloads(freddieDir, staticClosure(bootOut))}</head>`);
writeFileSync(join(freddieDir, "index.html"), await minifyHtml(freddieHtml));
cpSync(join(freddie.dir, "favicon.svg"), join(freddieDir, "favicon.svg"));
cpSync(join(freddie.dir, "manifest.webmanifest"), join(freddieDir, "manifest.webmanifest"));

mkdirSync(join(dist, "config"), { recursive: true });
for (const name of ["apps.json", "xfconf.json"]) writeFileSync(join(dist, "config", name), JSON.stringify(JSON.parse(readFileSync(join(web, "config", name), "utf8"))));
writeFileSync(join(dist, ".nojekyll"), "");

const files = walk(dist).map((file) => posix(relative(dist, file)));
const hashed = files.filter((file) => HASHED.test(file));
const shell = files.filter((file) => !HASHED.test(file) && file !== ".nojekyll");
const version = createHash("sha256").update(hashed.join("\n")).update(shell.map((file) => readFileSync(join(dist, file))).join("\0")).digest("hex").slice(0, 16);
writeFileSync(join(dist, "sw.js"), readFileSync(join(import.meta.dirname, "lib", "sw-template.js"), "utf8").replace("__VERSION__", version).replace("__HASHED__", JSON.stringify(hashed)).replace("__SHELL__", JSON.stringify(shell)));

rmSync(work, { recursive: true, force: true });
const table = compress ? precompress(dist) : walk(dist).map((file) => ({ file: posix(relative(dist, file)), raw: readFileSync(file).length }));
writeFileSync(join(dist, "build-manifest.json"), JSON.stringify({ treeShaking: shake, freddie: freddie.source, gmEvents: gmEvents.source, files: table }, null, 1));
const total = table.reduce((sum, row) => ({ raw: sum.raw + row.raw, gzip: sum.gzip + (row.gzip ?? row.raw), brotli: sum.brotli + (row.brotli ?? row.raw) }), { raw: 0, gzip: 0, brotli: 0 });
console.log(`dist ${posix(relative(root, dist))}: ${table.length} files, raw ${total.raw}, gzip ${total.gzip}, brotli ${total.brotli}, treeShaking ${shake}`);
