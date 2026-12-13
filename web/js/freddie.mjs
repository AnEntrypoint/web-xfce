// Where the Freddie host lives. Freddie is the front end for the backend: its web
// UI runs in a desktop window and talks to a Freddie host, so web-xfce only needs
// the host's address. It comes from the "freddie" block of web/config/apps.json,
// or from ?freddie= on a loopback page.

export const PLACEHOLDER = "{freddie}";
const PROBE_MS = 2500;

export const createFreddie = (config = {}) => {
  const url = String(config.url ?? "").replace(/\/$/, "");
  const origin = url ? new URL(url).origin : null;
  return {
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
