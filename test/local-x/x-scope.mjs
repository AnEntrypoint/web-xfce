import WebSocket from "ws";
import { scenario } from "../kit/kit.mjs";

const refused = (value) => value === "refused" || value === "closed";
const verdict = { noHeader: 403, evilOrigin: 403, created: 201, tokenLength: 48, configLeaksSecrets: false, deleteNoAuth: 403, deleteWrongToken: 403, socketNoToken: refused, socketWrongToken: refused, socketGoodToken: "open", socketEvilOrigin: refused, deleteGood: 200, displaysAfterDelete: 0 };

await scenario("x-scope", { serve: "desktop", browser: false, verdict }, async ({ results: checks, base }) => {
  const url = (rest) => new URL(rest, base);
  const open = (headers) => fetch(url("api/displays"), { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ app: "xclock", width: 240, height: 240 }) });
  checks.noHeader = (await open({})).status;
  checks.evilOrigin = (await open({ "x-web-xfce": "1", origin: "http://evil.example" })).status;
  const created = await open({ "x-web-xfce": "1" });
  checks.created = created.status;
  const info = await created.json();
  checks.tokenLength = String(info.token ?? "").length;
  const config = await (await fetch(url("api/config"))).text();
  checks.configLeaksSecrets = config.includes(info.token) || config.includes(info.cookie);
  const del = (headers) => fetch(url("api/displays/" + info.id), { method: "DELETE", headers });
  checks.deleteNoAuth = (await del({ "x-web-xfce": "1" })).status;
  checks.deleteWrongToken = (await del({ "x-web-xfce": "1", authorization: "Bearer " + "0".repeat(48) })).status;
  const socket = (query, origin) => new Promise((resolve) => {
    const ws = new WebSocket(url("x/" + info.id + query).href.replace(/^http/, "ws"), origin ? { headers: { origin } } : {});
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
  checks.displaysAfterDelete = (await (await fetch(url("api/config"))).json()).displays.length;
});
