// Carries the Freddie UI frame's API calls to the hidden Freddie host frame and the host's
// responses (event streams included) back. Contract: docs/freddie-host.md; machinery: docs/channels.md.

import { TAGS, frames, listen, post, createRelay, createGate } from "./channel.mjs";
import { engineFrame, peekEngineFrame } from "./engine-frame.mjs";

const UI = "iframe[data-freddie-ui]";
const TAKEOVER = "takeover";

export const installFreddieTunnel = ({ backend, win = window, onOwner = () => {} } = {}) => {
  const relay = createRelay({ alive: () => new Set(frames(win, UI)) });
  const gate = createGate();
  const hostFrame = () => engineFrame(backend.terminalUrl(), win);

  const sendToHost = (message) => post(hostFrame().contentWindow, TAGS.tunnel, message, backend.origin);
  let owner = null;
  let wanted = false;
  const report = () => owner && onOwner({ state: owner.state, wanted });
  const answer = (event, message) => relay.reply(message, { keep: message.kind !== "end" && message.kind !== "fail", transfer: message.bytes ? [message.bytes.buffer] : [] });

  const stop = listen(win, TAGS.tunnel, [
    {
      is: (source) => source === peekEngineFrame(backend.terminalUrl(), win)?.contentWindow,
      origin: (origin) => origin === backend.origin,
      on: {
        ready: () => gate.open(),
        owner: (event, message) => {
          owner = message;
          report();
        },
        "*": answer,
      },
    },
    {
      is: (source) => frames(win, UI).includes(source),
      origin: (origin) => origin === win.location.origin,
      on: {
        request: (event, message) => {
          const forwarded = relay.route(event, message);
          if (!wanted) {
            wanted = true;
            report();
          }
          hostFrame();
          gate.run(forwarded.id, () => sendToHost(forwarded));
        },
        abort: (event, message) => {
          for (const id of relay.drop(event.source, message.id)) if (!gate.cancel(id)) sendToHost({ kind: "abort", id });
        },
      },
    },
  ]);
  const warm = () => hostFrame();
  let takeovers = 0;
  const takeover = () => {
    hostFrame();
    gate.run(TAKEOVER + ++takeovers, () => sendToHost({ kind: "takeover" }));
  };
  return { stop, warm, takeover };
};
