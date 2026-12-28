const VERSION = "__VERSION__";
const HASHED = new Set(__HASHED__);
const SHELL = __SHELL__;
const ASSETS = "xfce-assets";
const SHELL_CACHE = "xfce-shell";
const META = "__generations__";
const base = new URL("./", self.location).pathname;
const shellSet = new Set(SHELL);
const urlOf = (path) => base + path;
const pathOf = (url) => (url.pathname.startsWith(base) ? url.pathname.slice(base.length) : null);
const shellKey = (path) => new Request(urlOf(path === "" ? "index.html" : path));

const generations = async (cache) => {
  const stored = await cache.match(urlOf(META));
  return stored ? stored.json() : [];
};

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await Promise.all(SHELL.map(async (path) => cache.put(shellKey(path), await fetch(urlOf(path), { cache: "reload" }).then((response) => {
      if (!response.ok) throw new Error(`${path} HTTP ${response.status}`);
      return response;
    }))));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const assets = await caches.open(ASSETS);
    const history = await generations(assets);
    const keep = new Set([...HASHED, ...(history.at(-1) ?? [])].map(urlOf));
    keep.add(urlOf(META));
    for (const request of await assets.keys()) if (!keep.has(new URL(request.url).pathname)) await assets.delete(request);
    await assets.put(urlOf(META), new Response(JSON.stringify([[...HASHED]])));
    for (const name of await caches.keys()) if (name.startsWith("xfce-") && name !== ASSETS && name !== SHELL_CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});

const cacheFirst = async (request) => {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
};

const staleWhileRevalidate = async (event, path) => {
  const cache = await caches.open(SHELL_CACHE);
  const key = shellKey(path);
  const hit = await cache.match(key);
  const refresh = fetch(urlOf(path === "" ? "index.html" : path), { cache: "no-cache" }).then(async (response) => {
    if (response.ok) await cache.put(key, response.clone());
    return response;
  });
  if (hit) {
    event.waitUntil(refresh.catch(() => null));
    return hit;
  }
  return refresh;
};

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const path = pathOf(url);
  if (path === null) return;
  if (HASHED.has(path)) event.respondWith(cacheFirst(request));
  else if (shellSet.has(path) || (path === "" && request.mode === "navigate")) event.respondWith(staleWhileRevalidate(event, path));
});

const precache = async () => {
  const cache = await caches.open(ASSETS);
  const missing = [];
  for (const path of HASHED) if (!(await cache.match(urlOf(path)))) missing.push(path);
  const queue = missing.slice();
  const worker = async () => {
    for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
      const response = await fetch(urlOf(path)).catch(() => null);
      if (response?.ok) await cache.put(urlOf(path), response);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
};

self.addEventListener("message", (event) => {
  if (event.data === "precache") event.waitUntil(precache());
  else if (event.data === "version") event.source.postMessage({ version: VERSION });
});
