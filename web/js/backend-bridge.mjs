// The backend reaches the desktop with {ns: "webxfce", v: 1, id, op, args} requests over postMessage
// and gets {ok, result | error} back (docs/backend-interface.md), from trusted origins only.

import { TAGS, listen, post, trusting } from "./channel.mjs";

const OPS = {
  "window.open": (api, args) => (args.url ? { id: api.openUrl({ title: args.title, url: args.url, width: args.width, height: args.height }) } : { ok: api.launch(args.app) }),
  "window.focus": (api, args) => ({ ok: api.focus(args.id) }),
  "window.close": (api, args) => ({ ok: api.close(args.id) }),
  "window.list": (api) => api.windows(),
  notify: (api, args) => ({ ok: api.notify(args.text, args.app) }),
};

export const installBackendBridge = ({ backend, api = window.webxfce, target = window }) =>
  listen(target, TAGS.bridge, [
    {
      origin: trusting(target, backend),
      on: (event, message) => {
        const reply = (body) => event.source && post(event.source, TAGS.bridge, { id: message.id, ...body }, event.origin);
        try {
          if (!Object.hasOwn(OPS, message.op)) throw new Error("unknown op " + message.op);
          reply({ ok: true, result: OPS[message.op](api, message.args ?? {}) });
        } catch (error) {
          reply({ ok: false, error: error.message });
        }
      },
    },
  ]);
