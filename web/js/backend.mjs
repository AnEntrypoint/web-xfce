// The one place web-xfce learns where its backend lives. The backend is set by
// the "backend" block of web/config/apps.json (or BACKEND_URL on the server);
// switching backends is a configuration change, not a code change.

export const PLACEHOLDER = "{backend}";

export const createBackend = (config = {}) => {
  const url = String(config.url ?? "").replace(/\/$/, "");
  const origin = url ? new URL(url).origin : null;
  const resolve = (text) => String(text ?? "").replaceAll(PLACEHOLDER, url);
  const craft = Object.fromEntries(Object.entries(config.craft ?? {}).map(([key, value]) => [key, resolve(value)]));
  return {
    kind: config.kind ?? "none",
    url,
    origin,
    hooks: config.hooks ?? {},
    resolve,
    craft,
    appUrl: (app, query = "") => resolve(app.url) + query,
    terminalUrl: (command = "") => url + (config.terminal ?? "/") + (command ? "?" + new URLSearchParams({ run: command }).toString() : ""),
  };
};
