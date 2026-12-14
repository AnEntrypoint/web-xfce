// Where the Freddie host lives. Freddie is the front end for the backend: its web
// UI runs in a desktop window and talks to a Freddie host. In "page" mode (the
// default) the UI is the vendored snapshot under web/vendor/freddie-ui and the
// host is the Thebird page, reached through the tunnel in freddie-tunnel.mjs, so
// no server is needed. In "server" mode web-xfce frames the web UI of a running
// Freddie at the "freddie" block's url of web/config/apps.json; ?freddie= on a
// loopback page selects that mode with its own address.

export const PLACEHOLDER = "{freddie}";
const PROBE_MS = 2500;

export const createFreddie = (config = {}, base = globalThis.document?.baseURI ?? "http://localhost/") => {
  const url = String(config.url ?? "").replace(/\/$/, "");
  const origin = url ? new URL(url).origin : null;
  const inPage = (config.mode ?? "page") === "page";
  return {
    inPage,
    uiUrl: new URL(config.ui ?? "vendor/freddie-ui/index.html", base).href,
    url,
    origin,
    resolve: (text) => String(text ?? "").replaceAll(PLACEHOLDER, url),
    appUrl: (app) => String(app.url ?? PLACEHOLDER + "/").replaceAll(PLACEHOLDER, url),
    start: config.start ?? "",
    reachable: async (fetcher = fetch) => {
      if (!origin) return false;
      const signal = AbortSignal.timeout(PROBE_MS);
      return fetcher(url + "/", { mode: "no-cors", signal, cache: "no-store" }).then(() => true, () => false);
    },
  };
};
