# postMessage channels

web/js/channel.mjs is the one library under every postMessage seam of the desktop. Each seam is a short declaration over it; `test/channel.test.mjs` covers the library and the older relay tests (`test/birdman-relay.test.mjs`, `test/freddie-tunnel.test.mjs`) cover two declarations.

| Piece | What it does |
|---|---|
| `TAGS` | the fields that mark a channel's messages, matched on receipt and stamped on send |
| `listen(win, tag, peers, kind)` | one `message` listener. A message passes when it matches `tag` (an object of fields, or a predicate); the first peer whose `is(source)` claims it handles it, after that peer's `origin(origin)` rule; `on` is a function or a table keyed by `kind` (a field name or a function; `"*"` catches the rest). Returns the disposer |
| `trusting(win, backend)` | origin rule: the page's own origin or the backend's |
| `frames(win, selector)` | the contentWindows of the page's iframes |
| `post(target, tag, message, origin, transfer)` | send a tagged message |
| `createRelay({path, alive})` | rewrites the id at `path` to a relay id (`route`), sends a reply back to the source that asked with its own id (`reply`, one-shot unless `keep`), broadcasts to sources that have spoken (`speak`, `broadcast`), drops by source and own id (`drop`), and prunes sources `alive()` no longer lists |
| `createGate()` | queue until `open()`; `cancel(key)` removes a queued item |
| `createCalls({key, prefix, nextId})` | ids for requests awaiting replies: `request(send, {timeout, error})` resolves with the reply or rejects on timeout; `expect`, `settle`, `forget` for streamed replies |

## The declarations

| Module | Tag | Peers | Uses |
|---|---|---|---|
| birdman-relay.mjs | `birdman` (and `birdmanRelay` for the hello answer) | the page's own window (`up`), its frames at a trusted origin (`down`), keyed by `direction` | relay at `message.id`, speakers |
| freddie-tunnel.mjs | `tunnel` | the hidden host frame at the backend's origin, the `data-freddie-ui` frames at the page's origin | relay, gate, kept routes for streams |
| backend-bridge.mjs | `bridge` | any source at a trusted origin | an op table, reply to the sender |
| thebird-host.mjs | `thebird` | any source at a trusted origin, keyed by `type` | calls (`replyTo`) for requests to Thebird pages |
| freddie-ui-transport.mjs | `tunnel` | the parent window at the page's origin | calls for the fetch stream |
| freefall/host.mjs | `freefallSeat` | frames made for the backend page, at their origin (freefall/seats.mjs) | a handler per `kind`; [docs/freefall.md](freefall.md) |
| craft-files.mjs | a `type` prefix per app | the craft frame, keyed by the type after the prefix | none |

The wire formats are unchanged by the library; the per-seam contracts stay in docs/birdman-embedded.md, docs/freddie-host.md, docs/backend-interface.md and docs/workspace-files.md.
