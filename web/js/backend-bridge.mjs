// The backend reaches the desktop with window and notification requests over
// postMessage. A request is {ns: "webxfce", v: 1, id, op, args}; the reply goes
// back to the sender as {ns: "webxfce", v: 1, id, ok, result | error}.
// Requests are accepted from the desktop's own origin and from the backend's
// origin only (web/config/apps.json, backend.url).

export const BRIDGE_NS = "webxfce";
export const BRIDGE_VERSION = 1;

export const installBackendBridge = ({ backend, api = window.webxfce, target = window }) => {
  const trusted = (origin) => origin === location.origin || (backend.origin !== null && origin === backend.origin);

  const perform = (op, args = {}) => {
    switch (op) {
      case "window.open":
        if (args.url) return { id: api.openUrl({ title: args.title, url: args.url, width: args.width, height: args.height }) };
        return { ok: api.launch(args.app) };
      case "window.focus":
        return { ok: api.focus(args.id) };
      case "window.close":
        return { ok: api.close(args.id) };
      case "window.list":
        return api.windows();
      case "notify":
        return { ok: api.notify(args.text, args.app) };
      default:
        throw new Error("unknown op " + op);
    }
  };

  const listener = (event) => {
    const message = event.data;
    if (!message || message.ns !== BRIDGE_NS || message.v !== BRIDGE_VERSION) return;
    if (!trusted(event.origin)) return;
    const reply = (body) => event.source?.postMessage({ ns: BRIDGE_NS, v: BRIDGE_VERSION, id: message.id, ...body }, event.origin);
    try {
      reply({ ok: true, result: perform(message.op, message.args) });
    } catch (error) {
      reply({ ok: false, error: error.message });
    }
  };
  target.addEventListener("message", listener);
  return () => target.removeEventListener("message", listener);
};
