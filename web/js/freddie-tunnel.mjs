// Carries the Freddie UI frame's API calls to the hidden Freddie host frame and the host's
// responses (event streams included) back. Contract: docs/freddie-host.md; machinery: docs/channels.md.

import { TAGS, frames, listen, post, createRelay, createGate } from "./channel.mjs";

const UI = "iframe[data-freddie-ui]";

export const installFreddieTunnel = ({ backend, win = window } = {}) => {
  const relay = createRelay({ alive: () => new Set(frames(win, UI)) });
  const gate = createGate();
  let host = null;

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

  const sendToHost = (message) => post(hostFrame().contentWindow, TAGS.tunnel, message, backend.origin);
  const answer = (event, message) => relay.reply(message, { keep: message.kind !== "end" && message.kind !== "fail", transfer: message.bytes ? [message.bytes.buffer] : [] });

  const stop = listen(win, TAGS.tunnel, [
    { is: (source) => host !== null && source === host.contentWindow, origin: (origin) => origin === backend.origin, on: { ready: () => gate.open(), "*": answer } },
    {
      is: (source) => frames(win, UI).includes(source),
      origin: (origin) => origin === win.location.origin,
      on: {
        request: (event, message) => {
          const forwarded = relay.route(event, message);
          hostFrame();
          gate.run(forwarded.id, () => sendToHost(forwarded));
        },
        abort: (event, message) => {
          for (const id of relay.drop(event.source, message.id)) if (!gate.cancel(id)) sendToHost({ kind: "abort", id });
        },
      },
    },
  ]);
  return () => {
    stop();
    host?.remove();
  };
};
