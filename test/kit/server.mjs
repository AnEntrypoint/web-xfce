import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { root, sleep } from "./util.mjs";

const MIME = { html: "text/html", js: "text/javascript", mjs: "text/javascript", css: "text/css", json: "application/json", wasm: "application/wasm", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", ico: "image/x-icon", woff2: "font/woff2", yaml: "text/plain", txt: "text/plain" };
const staticHandler = (dir) => (request, response) => {
  const file = path.join(dir, decodeURIComponent(new URL(request.url, "http://x").pathname));
  const target = file.endsWith("/") ? file + "index.html" : file;
  if (!target.startsWith(dir) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) return response.writeHead(404).end();
  response.writeHead(200, { "content-type": MIME[path.extname(target).slice(1)] ?? "application/octet-stream" });
  fs.createReadStream(target).pipe(response);
};

const bindable = (port) => new Promise((resolve) => {
  const probe = http.createServer().once("error", () => resolve(false)).listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
});
let pinned = process.env.PORT ? Number(process.env.PORT) : null;
export const freePort = async () => {
  const first = pinned;
  pinned = null;
  if (first) return first;
  for (let port = 4500; port <= 4599; port++) if (await bindable(port)) return port;
  throw new Error("no free port in 4500-4599");
};

export const serve = async (handler) => {
  const port = await freePort();
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return { port, url: `http://127.0.0.1:${port}/`, server, stop: () => server.close() };
};

export const spawnWait = async (args, { cwd = root, env = {}, ready, stdout } = {}) => {
  const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", process.env.KIT_VERBOSE ? "inherit" : "ignore"] });
  let seen = "";
  child.stdout.on("data", (chunk) => (seen += chunk));
  const exited = new Promise((_, reject) => child.once("exit", () => reject(new Error(`${path.basename(args[0])} exited: ${seen}`))));
  const up = stdout ? new Promise((resolve) => child.stdout.on("data", () => stdout.test(seen) && resolve(stdout.exec(seen)))) : (async () => { for (let i = 0; i < 100; i++) { if (await fetch(ready).then((r) => r.ok, () => false)) return ready; await sleep(100); } throw new Error("never answered " + ready); })();
  const match = await Promise.race([up, exited]);
  return { child, match, stop: () => child.kill("SIGTERM") };
};

export const SERVERS = {
  desktop: async (env) => {
    const port = await freePort();
    const proc = await spawnWait([path.join(root, "server", "main.mjs")], { env: { ...env, PORT: String(port) }, ready: `http://127.0.0.1:${port}/api/config` });
    return { url: `http://127.0.0.1:${port}/`, stop: proc.stop };
  },
  static: async () => serve(staticHandler(path.resolve(process.env.WEB_ROOT ?? path.join(root, "web")))),
};
