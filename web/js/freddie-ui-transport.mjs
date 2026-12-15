import { TAGS, listen, post, createCalls } from "./channel.mjs";

export const createTunnelFetch = ({ target = window.parent, win = window } = {}) => {
  const calls = createCalls({ nextId: () => crypto.randomUUID() });
  listen(win, TAGS.tunnel, [{ is: (source) => source === target, origin: (origin) => origin === win.location.origin, on: (event, message) => calls.settle(message) }]);
  const send = (message) => post(target, TAGS.tunnel, message, win.location.origin);
  return async (input, init) => {
    const request = new Request(input, init);
    if (request.signal.aborted) throw request.signal.reason ?? new DOMException("aborted", "AbortError");
    const url = new URL(request.url);
    const id = calls.nextId();
    const body = request.method === "GET" || request.method === "HEAD" ? null : await request.text();
    return new Promise((resolve, reject) => {
      let controller;
      const stream = new ReadableStream({
        start: (next) => {
          controller = next;
        },
        cancel: () => abort(),
      });
      const finish = () => calls.forget(id);
      const abort = () => {
        send({ kind: "abort", id });
        finish();
      };
      request.signal.addEventListener("abort", () => {
        abort();
        const reason = request.signal.reason ?? new DOMException("aborted", "AbortError");
        controller?.error(reason);
        reject(reason);
      }, { once: true });
      const handlers = {
        head: (message) => resolve(new Response(stream, { status: message.status, headers: message.headers })),
        chunk: (message) => controller.enqueue(message.bytes),
        end: () => {
          finish();
          controller.close();
        },
        fail: (message) => {
          finish();
          const failure = new Error(message.message);
          controller.error(failure);
          reject(failure);
        },
      };
      calls.expect(id, (message) => handlers[message.kind]?.(message));
      send({ kind: "request", id, method: request.method, path: url.pathname + url.search, headers: [...request.headers], body });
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
  globalThis.__FREDDIE_TRANSPORT__ = { createApiClient: () => new TunnelApiClient(), fetch: tunnelFetch, isLoopback: true };
  return globalThis.__FREDDIE_TRANSPORT__;
};
