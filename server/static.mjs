import fs from "node:fs";
import path from "node:path";

export const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".wasm": "application/wasm",
};

const VARIANTS = [
  ["br", ".br"],
  ["gzip", ".gz"],
];

export const acceptedEncodings = (header = "") => {
  const accepted = new Map();
  for (const part of header.split(",")) {
    const [name, ...params] = part.trim().toLowerCase().split(";");
    if (!name) continue;
    const q = params.map((param) => param.trim().match(/^q=([\d.]+)$/)).find(Boolean);
    accepted.set(name, q ? Number(q[1]) : 1);
  }
  return accepted;
};

export const chooseVariant = (header, exists) => {
  const accepted = acceptedEncodings(header);
  const wildcard = accepted.get("*") ?? 0;
  return VARIANTS.find(([encoding, suffix]) => (accepted.get(encoding) ?? wildcard) > 0 && exists(suffix)) ?? null;
};

export const HASHED = /(?:-[A-Z0-9]{8}\.(?:m?js|css|woff2)|\/chunks\/[A-Z0-9]{8}\.js)$/;

export const cacheControlFor = (file) => (HASHED.test(file) ? "public, max-age=31536000, immutable" : "no-cache");

export const serveFile = (req, res, file, fail) => {
  const exists = (suffix) => fs.existsSync(file + suffix);
  const variant = req.method === "GET" || req.method === "HEAD" ? chooseVariant(req.headers["accept-encoding"], exists) : null;
  const target = variant ? file + variant[1] : file;
  fs.readFile(target, (error, data) => {
    if (error) return fail();
    const headers = {
      "content-type": mime[path.extname(file)] ?? "application/octet-stream",
      "cache-control": cacheControlFor(file),
      vary: "Accept-Encoding",
      "content-length": data.length,
    };
    if (variant) headers["content-encoding"] = variant[0];
    res.writeHead(200, headers);
    res.end(req.method === "HEAD" ? undefined : data);
  });
};
