export const NAMESPACE = "freddie-tunnel";

export const createTunnelFetch = ({ target = window.parent, win = window } = {}) => {
  const pending = new Map();
  win.addEventListener("message", (event) => {
    const message = event.data;
    if (event.source !== target || event.origin !== win.location.origin || !message || message.ns !== NAMESPACE) return;
    pending.get(message.id)?.(message);
  });
  const post = (message) => target.postMessage({ ns: NAMESPACE, ...message }, win.location.origin);
  return async (input, init) => {
    const request = new Request(input, init);
    if (request.signal.aborted) throw request.signal.reason ?? new DOMException("aborted", "AbortError");
    const url = new URL(request.url);
    const id = crypto.randomUUID();
    const body = request.method === "GET" || request.method === "HEAD" ? null : await request.text();
    return new Promise((resolve, reject) => {
      let controller;
      const stream = new ReadableStream({
        start: (next) => {
          controller = next;
        },
        cancel: () => {
          pending.delete(id);
          post({ kind: "abort", id });
        },
      });
      const finish = () => pending.delete(id);
      request.signal.addEventListener("abort", () => {
        post({ kind: "abort", id });
        finish();
        const reason = request.signal.reason ?? new DOMException("aborted", "AbortError");
        controller?.error(reason);
        reject(reason);
      }, { once: true });
      pending.set(id, (message) => {
        if (message.kind === "head") resolve(new Response(stream, { status: message.status, headers: message.headers }));
        else if (message.kind === "chunk") controller.enqueue(message.bytes);
        else if (message.kind === "end") {
          finish();
          controller.close();
        } else if (message.kind === "fail") {
          finish();
          const failure = new Error(message.message);
          controller.error(failure);
          reject(failure);
        }
      });
      post({ kind: "request", id, method: request.method, path: url.pathname + url.search, headers: [...request.headers], body });
    });
  };
};

export const installTunnelTransport = (AbstractApiClient, options) => {
  const tunnelFetch = createTunnelFetch(options);
  class TunnelApiClient extends AbstractApiClient {
    doFetch(input, init) {
      return tunnelFetch(input, init);
    }
  }
  globalThis.__FREDDIE_TRANSPORT__ = { createApiClient: () => new TunnelApiClient(), fetch: tunnelFetch };
  return globalThis.__FREDDIE_TRANSPORT__;
};
