// The named hosts web-xfce talks to, one row each (docs/hosts.md).

import { DEFAULT_ID, PARAM } from "./sandbox.mjs";

const LOOPBACK = new Set(["127.0.0.1", "localhost"]);
const PREWARM = ["open", "idle"];

const prewarmOf = (value = "open") => {
  if (!PREWARM.includes(value)) throw new Error("freddie.prewarm must be one of " + PREWARM.join(", ") + ", not " + JSON.stringify(value));
  return value;
};

export const HOSTS = {
  backend: {
    placeholder: "{backend}",
    query: "backend",
    scoped: true,
    extend: (config, host) => ({
      kind: config.kind ?? "none",
      terminalUrl: (command = "") => host.scope(host.url + (config.terminal ?? "/") + (command ? "?" + new URLSearchParams({ run: command }) : "")),
    }),
  },
  freddie: {
    placeholder: "{freddie}",
    query: "freddie",
    override: { mode: "server" },
    home: "{freddie}/",
    probeMs: 2500,
    extend: (config, host, base) => ({
      inPage: (config.mode ?? "page") === "page",
      uiUrl: new URL(config.ui ?? "vendor/freddie-ui/index.html", base).href,
      start: config.start ?? "",
      prewarm: prewarmOf(config.prewarm),
    }),
  },
};

export const createHost = (name, config = {}, { sandbox = DEFAULT_ID, base = globalThis.document?.baseURI ?? "http://localhost/" } = {}) => {
  const row = HOSTS[name];
  const url = String(config.url ?? "").replace(/\/$/, "");
  const origin = url ? new URL(url).origin : null;
  const resolve = (text) => String(text ?? "").replaceAll(row.placeholder, url);
  const scope = (href) => {
    if (!row.scoped || !href) return href;
    const target = new URL(href, location.href);
    if (target.origin !== (origin ?? location.origin)) return href;
    target.searchParams.set(PARAM, sandbox);
    return /^[a-z][a-z0-9+.-]*:/i.test(href) ? target.href : target.pathname + target.search + target.hash;
  };
  const host = { url, origin, resolve, scope, appUrl: (app, query = "") => scope(resolve(app.url ?? row.home) + query), rootUrl: () => scope(url + "/") };
  if (row.probeMs) host.reachable = async (fetcher = fetch) => (origin ? fetcher(url + "/", { mode: "no-cors", signal: AbortSignal.timeout(row.probeMs), cache: "no-store" }).then(() => true, () => false) : false);
  return Object.assign(host, row.extend(config, host, base));
};

export const createHosts = (config, { search = globalThis.location.search, hostname = globalThis.location.hostname, ...options } = {}) =>
  Object.fromEntries(
    Object.entries(HOSTS).map(([name, row]) => {
      const query = new URLSearchParams(search).get(row.query);
      const overridden = query && LOOPBACK.has(hostname) && LOOPBACK.has(new URL(query).hostname);
      return [name, createHost(name, overridden ? { ...config[name], ...row.override, url: query } : config[name], options)];
    }),
  );
