import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serveFile } from "./static.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const webRoot = path.resolve(process.env.WEB_ROOT ?? path.join(root, "web"));
const config = JSON.parse(fs.readFileSync(path.join(webRoot, "config", "apps.json"), "utf8"));
const host = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 8800);
const backend = { ...config.backend, url: (process.env.BACKEND_URL ?? process.env.THEBIRD_URL ?? config.backend?.url ?? "").replace(/\/$/, "") };

const send = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};

const serveStatic = (req, res, pathname) => {
  const relative = pathname === "/" ? "index.html" : decodeURIComponent(pathname.slice(1));
  const file = path.normalize(path.join(webRoot, relative));
  if (!file.startsWith(webRoot + path.sep)) return send(res, 403, { error: "forbidden" });
  serveFile(req, res, file, () => send(res, 404, { error: "not found" }));
};

const handleApi = (req, res, url) => {
  if (req.method === "GET" && url.pathname === "/api/config") return send(res, 200, { apps: config.apps, backend });
  return send(res, 404, { error: "no such route" });
};

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/")) return handleApi(req, res, url);
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { error: "method not allowed" });
    return serveStatic(req, res, url.pathname);
  } catch (error) {
    send(res, 500, { error: error.message });
  }
});

const shutdown = () => {
  server.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

server.listen(port, host, () => console.log(`web-xfce on http://${host}:${port}`));
