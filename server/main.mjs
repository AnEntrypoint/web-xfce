import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { Displays } from "./displays.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const webRoot = path.join(root, "web");
const config = JSON.parse(fs.readFileSync(path.join(webRoot, "config", "apps.json"), "utf8"));
const host = process.env.HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 8800);
const thebirdUrl = (process.env.THEBIRD_URL ?? "http://127.0.0.1:4173").replace(/\/$/, "");
const displays = new Displays({ root });
const OPEN = 1;
const wss = new WebSocketServer({
  noServer: true,
  handleProtocols: (protocols) => (protocols.has("binary") ? "binary" : false),
});

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

const send = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};

const readJson = async (req) => {
  let text = "";
  for await (const chunk of req) text += chunk;
  return text ? JSON.parse(text) : {};
};

const clientApps = () =>
  config.apps.map((app) => ({ ...app, url: app.url?.replaceAll("{thebird}", thebirdUrl) }));

const dimension = (value, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(Math.max(Math.round(number), 320), 2560) : fallback;
};

const serveStatic = (req, res, pathname) => {
  const relative = pathname === "/" ? "index.html" : decodeURIComponent(pathname.slice(1));
  const file = path.normalize(path.join(webRoot, relative));
  if (!file.startsWith(webRoot + path.sep)) return send(res, 403, { error: "forbidden" });
  fs.readFile(file, (error, data) => {
    if (error) return send(res, 404, { error: "not found" });
    res.writeHead(200, {
      "content-type": mime[path.extname(file)] ?? "application/octet-stream",
      "cache-control": "no-cache",
    });
    res.end(req.method === "HEAD" ? undefined : data);
  });
};

const trusted = (req) => req.headers["x-web-xfce"] === "1" && (!req.headers.origin || req.headers.origin === "http://" + req.headers.host);
const bearer = (req) => (req.headers.authorization ?? "").replace(/^Bearer /, "");
const authorized = (token, session) => Boolean(session && session.token) && typeof token === "string" && token.length === session.token.length && crypto.timingSafeEqual(Buffer.from(token), Buffer.from(session.token));

const handleApi = async (req, res, url) => {

  if (req.method === "GET" && url.pathname === "/api/config") {
    return send(res, 200, { apps: clientApps(), displays: displays.list(), thebirdUrl, craft: config.craft ?? null });
  }
  if (req.method === "POST" && url.pathname === "/api/displays") {
    if (!trusted(req)) return send(res, 403, { error: "untrusted request" });
    const body = await readJson(req);
    const app = config.apps.find((candidate) => candidate.id === body.app && (candidate.kind === "x" || candidate.kind === "edge"));
    if (!app) return send(res, 404, { error: "no X app with that id" });
    const session = await displays.open({
      app,
      width: dimension(body.width, app.width ?? 1024),
      height: dimension(body.height, app.height ?? 700),
    });
    return send(res, 201, session);
  }
  const match = url.pathname.match(/^\/api\/displays\/(\d+)$/);
  if (match && req.method === "DELETE") {
    const session = displays.get(Number(match[1]));
    if (!trusted(req) || !authorized(bearer(req), session)) return send(res, 403, { error: "forbidden" });
    await displays.close(Number(match[1]));
    return send(res, 200, { closed: true });
  }
  return send(res, 404, { error: "no such route" });
};

const bridge = (ws, session) => {
  displays.attach(session);
  const tcp = net.connect(session.xPort, "127.0.0.1");
  tcp.on("data", (chunk) => {
    if (ws.readyState === OPEN) ws.send(chunk);
  });
  tcp.on("error", () => ws.close());
  tcp.on("close", () => ws.close());
  ws.on("message", (data) => tcp.write(data));
  ws.on("close", () => {
    tcp.destroy();
    displays.detach(session);
  });
  ws.on("error", () => tcp.destroy());
  session.onEnd(() => ws.close());
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/")) return await handleApi(req, res, url);
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { error: "method not allowed" });
    return serveStatic(req, res, url.pathname);
  } catch (error) {
    send(res, 500, { error: error.message });
  }
});

server.on("upgrade", (req, socket, head) => {
  const match = new URL(req.url, "http://localhost").pathname.match(/^\/x\/(\d+)$/);
  const session = match ? displays.get(Number(match[1])) : undefined;
  const socketUrl = new URL(req.url, "http://localhost");
  if (!session || !authorized(socketUrl.searchParams.get("token"), session) || (req.headers.origin && req.headers.origin !== "http://" + req.headers.host)) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => bridge(ws, session));
});

const shutdown = async () => {
  await displays.closeAll();
  server.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

server.listen(port, host, () => console.log(`web-xfce on http://${host}:${port}`));
