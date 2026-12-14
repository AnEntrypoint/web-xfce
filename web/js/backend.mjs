// The one place web-xfce learns where its backend lives. The backend is set by
// the "backend" block of web/config/apps.json (or BACKEND_URL on the server);
// switching backends is a configuration change, not a code change.

export const PLACEHOLDER = "{backend}";

export const createBackend = (config = {}, sandbox = "default") => {
  const url = String(config.url ?? "").replace(/\/$/, "");
  const origin = url ? new URL(url).origin : null;
  const resolve = (text) => String(text ?? "").replaceAll(PLACEHOLDER, url);
  const scope = (href) => {
    if (!href) return href;
    const target = new URL(href, location.href);
    if (target.origin !== (origin ?? location.origin)) return href;
    target.searchParams.set("sandbox", sandbox);
    return /^[a-z][a-z0-9+.-]*:/i.test(href) ? target.href : target.pathname + target.search + target.hash;
  };
  const craft = Object.fromEntries(Object.entries(config.craft ?? {}).map(([key, value]) => [key, resolve(value)]));
  return {
    kind: config.kind ?? "none",
    url,
    origin,
    hooks: config.hooks ?? {},
    sandbox,
    resolve,
    scope,
    craft,
    appUrl: (app, query = "") => scope(resolve(app.url) + query),
    rootUrl: () => scope(url + "/"),
    terminalUrl: (command = "") => scope(url + (config.terminal ?? "/") + (command ? "?" + new URLSearchParams({ run: command }).toString() : "")),
  };
};
