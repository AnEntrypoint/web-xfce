// The Freddie window is the Freddie web UI; the Freddie host is the Thebird
// page. The UI and the host are both frames of this page and cannot see each
// other, so this relay carries the UI's API calls to the host and the host's
// responses (including the event streams) back.
//
// UI to host: {ns: "freddie-tunnel", kind: "request" | "abort"} from a frame
// marked data-freddie-ui, at this page's origin. Ids are rewritten to relay ids
// because every UI frame mints its own.
// Host to UI: head, chunk, end and fail messages from the host frame, at the
// backend's origin. A response goes to the UI frame that asked, with its own id.
// The host is a hidden Thebird page, created on the first request. The page
// tells this relay {kind: "ready"} once it listens; requests wait for that.

export const NAMESPACE = "freddie-tunnel";

export const installFreddieTunnel = ({ backend, win = window } = {}) => {
  const routes = new Map();
  const waiting = [];
  let host = null;
  let ready = false;
  let sequence = 0;

  const hostFrame = () => {
    if (host) return host;
    host = win.document.createElement("iframe");
    host.hidden = true;
    host.dataset.freddieHost = "1";
    host.title = "Freddie host";
    host.src = backend.terminalUrl();
    win.document.body.append(host);
    return host;
  };

  const sendToHost = (message) => hostFrame().contentWindow.postMessage({ ns: NAMESPACE, ...message }, backend.origin);

  const fromUi = (event, message) => {
    if (event.origin !== win.location.origin) return;
    const frame = [...win.document.querySelectorAll("iframe[data-freddie-ui]")].find((node) => node.contentWindow === event.source);
    if (!frame) return;
    if (message.kind === "request") {
      const id = "relay-" + ++sequence;
      routes.set(id, { source: event.source, id: message.id });
      const forwarded = { ...message, id };
      if (ready) sendToHost(forwarded);
      else {
        hostFrame();
        waiting.push(forwarded);
      }
      return;
    }
    if (message.kind === "abort") {
      for (const [id, route] of routes) {
        if (route.source === event.source && route.id === message.id) {
          routes.delete(id);
          if (ready) sendToHost({ kind: "abort", id });
          else {
            const at = waiting.findIndex((queued) => queued.id === id);
            if (at !== -1) waiting.splice(at, 1);
          }
        }
      }
    }
  };

  const fromHost = (event, message) => {
    if (!host || event.source !== host.contentWindow || event.origin !== backend.origin) return;
    if (message.kind === "ready") {
      ready = true;
      for (const queued of waiting.splice(0)) sendToHost(queued);
      return;
    }
    const route = routes.get(message.id);
    if (!route) return;
    if (message.kind === "end" || message.kind === "fail") routes.delete(message.id);
    const transfer = message.bytes ? [message.bytes.buffer] : [];
    route.source.postMessage({ ...message, id: route.id }, win.location.origin, transfer);
  };

  const onMessage = (event) => {
    const message = event.data;
    if (!message || message.ns !== NAMESPACE) return;
    if (host && event.source === host.contentWindow) fromHost(event, message);
    else fromUi(event, message);
  };
  win.addEventListener("message", onMessage);
  return () => {
    win.removeEventListener("message", onMessage);
    host?.remove();
  };
};
