import fs from "node:fs";
import http from "node:http";
import http2 from "node:http2";
import path from "node:path";
import zlib from "node:zlib";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map((arg) => arg.replace(/^--/, "").split("=")));
const mounts = (args.mounts ?? "").split(",").filter(Boolean).map((mount) => mount.split(":"));
if (!mounts.length) throw new Error("usage: node scripts/perf/serve-pages.mjs --mounts=<port>:<dir>[,<port>:<dir>...] [--ctl=4899] [--cert=<dir>]");

const certDir = resolve(args.cert ?? join(here, "..", "..", ".scratch", "perf-cert"));
if (!fs.existsSync(join(certDir, "key.pem"))) {
  fs.mkdirSync(certDir, { recursive: true });
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(certDir, "key.pem"), "-out", join(certDir, "cert.pem"), "-days", "30", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1,DNS:localhost"], { stdio: "ignore" });
  const spki = execFileSync("sh", ["-c", `openssl x509 -in ${join(certDir, "cert.pem")} -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | base64`]);
  fs.writeFileSync(join(certDir, "spki.txt"), spki.toString().trim());
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".wasm": "application/wasm" };
const GZIPPED = new Set([".html", ".js", ".mjs", ".css", ".json", ".webmanifest", ".svg"]);
const CHUNK = 16384;

const shape = { mbps: Number(args.mbps ?? 0), rtt: Number(args.rtt ?? 0), maxage: Number(args.maxage ?? 600) };
const stats = { requests: 0, n304: 0, bytes: 0, raw: 0, byPort: {} };
let linkFree = 0;

const paced = (stream, chunks) => {
  let at = 0;
  const next = () => {
    if (stream.destroyed) return;
    if (at >= chunks.length) return stream.end();
    const chunk = chunks[at++];
    const now = Date.now();
    const perSecond = shape.mbps ? (shape.mbps * 1e6) / 8 : Infinity;
    linkFree = Math.max(now, linkFree) + (chunk.length / perSecond) * 1000;
    stats.bytes += chunk.length;
    setTimeout(() => {
      if (stream.destroyed) return;
      stream.write(chunk);
      next();
    }, Math.max(0, linkFree - now));
  };
  next();
};

const files = new Map();
const entryFor = (file) => {
  if (!files.has(file)) {
    const raw = fs.readFileSync(file);
    const ext = path.extname(file);
    files.set(file, { raw, ext, gz: GZIPPED.has(ext) ? zlib.gzipSync(raw, { level: 6 }) : null, etag: '"' + createHash("md5").update(raw).digest("hex").slice(0, 8) + '"' });
  }
  return files.get(file);
};

const handler = (port, dir) => (req, res) => {
  stats.requests++;
  stats.byPort[port] = (stats.byPort[port] ?? 0) + 1;
  const relative = decodeURIComponent(new URL(req.url, "https://x").pathname).replace(/^\//, "");
  const file = path.join(dir, relative === "" || relative.endsWith("/") ? relative + "index.html" : relative);
  const reply = (status, headers, body) => setTimeout(() => {
    res.writeHead(status, headers);
    if (!body) return res.end();
    const chunks = [];
    for (let at = 0; at < body.length; at += CHUNK) chunks.push(body.subarray(at, at + CHUNK));
    paced(res.stream ?? res, chunks);
  }, shape.rtt);
  if (!path.resolve(file).startsWith(path.resolve(dir)) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return reply(404, { "content-type": "text/plain" }, Buffer.from("not found"));
  const entry = entryFor(file);
  const gzip = entry.gz && /\bgzip\b/.test(req.headers["accept-encoding"] ?? "");
  const body = gzip ? entry.gz : entry.raw;
  const headers = { "content-type": TYPES[entry.ext] ?? "application/octet-stream", "cache-control": "max-age=" + shape.maxage, etag: entry.etag, "access-control-allow-origin": "*", "timing-allow-origin": "*", vary: "Accept-Encoding" };
  if (gzip) headers["content-encoding"] = "gzip";
  if (req.headers["if-none-match"] === entry.etag) {
    stats.n304++;
    return reply(304, headers);
  }
  stats.raw += entry.raw.length;
  return reply(200, { ...headers, "content-length": body.length }, body);
};

for (const [port, dir] of mounts) http2.createSecureServer({ key: fs.readFileSync(join(certDir, "key.pem")), cert: fs.readFileSync(join(certDir, "cert.pem")), allowHTTP1: true }, handler(port, resolve(dir))).listen(Number(port), "127.0.0.1");

http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/shape") {
    for (const key of Object.keys(shape)) if (url.searchParams.has(key)) shape[key] = Number(url.searchParams.get(key));
    linkFree = 0;
  } else if (url.pathname === "/reset") {
    Object.assign(stats, { requests: 0, n304: 0, bytes: 0, raw: 0, byPort: {} });
    linkFree = 0;
  }
  res.end(JSON.stringify({ shape, stats }));
}).listen(Number(args.ctl ?? 4899), "127.0.0.1");

console.log("serve-pages " + mounts.map(([port, dir]) => `${port} -> ${dir}`).join(", "));
