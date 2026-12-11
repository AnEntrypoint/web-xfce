import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const WebSocket = require("ws");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const port = Number(process.env.PORT ?? 8818);
const base = "http://127.0.0.1:" + port;
const server = spawn(process.execPath, [path.join(root, "server", "main.mjs")], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
server.stderr.on("data", (chunk) => process.stderr.write(chunk));
const checks = {};
try {
  for (let i = 0; i < 50; i++) {
    if (await fetch(base + "/api/config").then((r) => r.ok, () => false)) break;
    await sleep(200);
  }
  const open = (headers) => fetch(base + "/api/displays", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ app: "xclock", width: 240, height: 240 }) });
  checks.noHeader = (await open({})).status;
  checks.evilOrigin = (await open({ "x-web-xfce": "1", origin: "http://evil.example" })).status;
  const created = await open({ "x-web-xfce": "1" });
  checks.created = created.status;
  const info = await created.json();
  checks.tokenLength = String(info.token ?? "").length;
  const config = await (await fetch(base + "/api/config")).text();
  checks.configLeaksSecrets = config.includes(info.token) || config.includes(info.cookie);
  const del = (headers) => fetch(base + "/api/displays/" + info.id, { method: "DELETE", headers });
  checks.deleteNoAuth = (await del({ "x-web-xfce": "1" })).status;
  checks.deleteWrongToken = (await del({ "x-web-xfce": "1", authorization: "Bearer " + "0".repeat(48) })).status;
  const socket = (query, origin) => new Promise((resolve) => {
    const ws = new WebSocket("ws://127.0.0.1:" + port + "/x/" + info.id + query, origin ? { headers: { origin } } : {});
    const timer = setTimeout(() => resolve("timeout"), 5000);
    ws.on("open", () => { clearTimeout(timer); ws.close(); resolve("open"); });
    ws.on("error", () => { clearTimeout(timer); resolve("refused"); });
    ws.on("close", () => { clearTimeout(timer); resolve("closed"); });
  });
  checks.socketNoToken = await socket("");
  checks.socketWrongToken = await socket("?token=" + "0".repeat(48));
  checks.socketGoodToken = await socket("?token=" + info.token);
  checks.socketEvilOrigin = await socket("?token=" + info.token, "http://evil.example");
  checks.deleteGood = (await del({ "x-web-xfce": "1", authorization: "Bearer " + info.token })).status;
  checks.displaysAfterDelete = (await (await fetch(base + "/api/config")).json()).displays.length;
} catch (error) {
  checks.error = String(error.message ?? error).slice(0, 300);
}
const refused = (value) => value === "refused" || value === "closed";
const ok = checks.noHeader === 403 && checks.evilOrigin === 403 && checks.created === 201 && checks.tokenLength === 48 && checks.configLeaksSecrets === false && checks.deleteNoAuth === 403 && checks.deleteWrongToken === 403 && refused(checks.socketNoToken) && refused(checks.socketWrongToken) && checks.socketGoodToken === "open" && refused(checks.socketEvilOrigin) && checks.deleteGood === 200 && checks.displaysAfterDelete === 0 && !checks.error;
console.log(JSON.stringify({ ...checks, ok }, null, 2));
server.kill("SIGTERM");
process.exit(ok ? 0 : 1);
