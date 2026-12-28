# Birdman in the embedded Thebird window

Thebird runs in an iframe of the desktop (the one engine frame, which the Thebird app window shows when it is open and which is hidden otherwise; a second Terminal window or a command window adds an iframe of its own). Birdman's extension answers only the top window of the tab it is active on, so the agent in an embedded window reaches the browser through the desktop page.

## How a message travels

- The frame (thebird web/birdman-frame.js) forwards its own `{channel: "birdman", direction: "down"}` messages to its parent at the parent's origin (`location.ancestorOrigins`, else the referrer) and re-dispatches replies from the parent with itself as the source, because Birdman's client accepts only its own window's messages.
- The desktop (web/js/birdman-relay.mjs, a declaration over web/js/channel.mjs, installed in web/js/main.mjs) accepts `down` messages only from an iframe of its document whose origin is its own or the backend's. It rewrites each request id to `relay-<n>` (every frame's client counts from 1), posts the request to its own window, where the extension's bridge answers, and sends each reply to the frame that asked with its own id back, at the origin that frame spoke from. Events and connection states (`ready`, `idle`, `closed`, `reset`) go to every frame that has spoken. A frame cannot post `up`, and a reply for an id the relay did not issue is dropped.
- A frame that says hello is also told `{channel: "birdman-relay", kind: "ready"}`, so Thebird can tell a desktop that relays from a page that does not.

## What the agent is told

| Situation | Thebird answers |
|---|---|
| desktop tab granted | the action runs |
| Birdman installed, desktop tab not active | `birdman-inactive`: click the toolbar button on the desktop tab, or list the desktop site in Birdman's options |
| embedded in a page that does not relay | `birdman-embedded`: open Thebird in its own tab, or embed it in a desktop that relays |
| relayed, no answer | `birdman-embedded`: install or enable Birdman, activate it on the desktop tab, reload the desktop page |

## Witness

`npm run test:birdman-embedded` starts the desktop, Thebird's canonical site (`THEBIRD_DIR`, default `../thebird-almostnode`) and a fixture page; loads the Birdman extension built in `BIRDMAN_DIR` (default `../birdman`, `npm run build` there) into Chromium with the desktop origin listed in Birdman's options, so the desktop tab activates by itself; opens a Thebird window in the desktop; and, from inside that window, lists the fixture tab, reads its `#secret`, runs an agent turn on a scripted provider and, when `OPENROUTER_KEY` is set, on `LIVE_MODEL` (default `meta/muse-ember-1.1:free`, listed on OpenRouter with tool support). A second desktop tab (not active) and a plain page embedding Thebird (no relay) give the two refusals. The key is read from the environment, passed to the page at run time and redacted from the output; the browser profile is deleted afterwards. `npm run test:birdman-relay` runs the relay's unit tests on fake windows.

2026-12-13, Chromium 158 (Chrome for Testing), Birdman 0.3.2 built from the birdman repo, run with the key set:

```json
{
 "originsDiffer": true,
 "frameReachesBirdmanThroughDesktop": true,
 "frameListsAnotherTab": true,
 "frameReadsAnotherTab": true,
 "readOutput": {
  "title": "Birdman fixture tab",
  "url": "http://127.0.0.1:37107/witness",
  "readyState": "complete",
  "truncated": false,
  "length": 27,
  "text": "birdman-witness-marker-7f3a"
 },
 "secondDesktopTabIsInactiveWithTheFix": true,
 "inactiveOutput": {
  "error": "birdman-inactive",
  "state": "inactive",
  "next": "Birdman is installed but not active on the desktop tab that embeds this window: click its toolbar button on the desktop tab (not inside this window), or list the desktop site under Birdman options so it activates by itself."
 },
 "firstFrameStillWorks": true,
 "unrelayedEmbedSaysEmbedded": true,
 "embeddedOutput": {
  "error": "birdman-embedded",
  "state": "embedded",
  "next": "This thebird window is embedded in another page and that page does not carry Birdman messages for it, so the extension cannot see this window. Open thebird in its own tab, or embed it in a desktop that relays Birdman (web-xfce does)."
 },
 "scriptedAgentToolSawTheOtherTab": true,
 "scriptedAgentAnswered": true,
 "liveAgentReadsAnotherTab": true,
 "liveScreenTail": "thebird /workspace> gm -p \"Use thebird_br\nowser to read the element #secret of the \ntab whose url is http://127.0.0.1:37107/w\nitness and reply with exactly what it say\ns.\"\nbirdman-witness-marker-7f3a\nthebird /workspace>  "
}
```

`scriptedAgentToolSawTheOtherTab` is the tool result the scripted provider received in its second request; `liveAgentReadsAnotherTab` is the terminal of the embedded window after `gm -p` on the live model (its tail is `liveScreenTail`).
