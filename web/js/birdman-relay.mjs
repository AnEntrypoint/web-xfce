// The Thebird window is an iframe of this page, and Birdman's extension answers only the
// top window, so a frame's {channel: "birdman"} messages are carried up here and the
// replies down. Contract: docs/birdman-embedded.md; machinery: docs/channels.md.

import { TAGS, frames, listen, trusting, post, createRelay } from "./channel.mjs";

export const installBirdmanRelay = ({ backend, win = window } = {}) => {
  const relay = createRelay({ path: ["message", "id"], alive: () => new Set(frames(win)) });
  const toBridge = (message) => post(win, TAGS.birdman, { direction: "down", ...message }, win.location.origin);

  return listen(win, TAGS.birdman, [
    { is: (source) => source === win, on: { up: (event, data) => (data.kind === "message" && data.message?.id !== undefined ? relay.reply(data) : relay.broadcast(data)) } },
    {
      is: (source) => frames(win).includes(source),
      origin: trusting(win, backend),
      on: {
        down: (event, data) => {
          relay.speak(event);
          if (data.kind === "hello") post(event.source, TAGS.birdmanRelay, { kind: "ready" }, event.origin);
          if (data.kind !== "message" || !data.message) toBridge({ kind: data.kind });
          else toBridge({ kind: "message", message: relay.route(event, data).message });
        },
      },
    },
  ], "direction");
};
