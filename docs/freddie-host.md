# Freddie as the front end for thebird

Goal: the Freddie web UI is the front end of thebird inside web-xfce, and the Freddie host runs in the page (thebird's in-page engine), so the hosted desktop needs no server.

Status: stages 1 to 3 below are done and witnessed live in Chromium against a local desktop and a local build of thebird. The hosted Pages desktop gets the same behaviour once the thebird Pages site is rebuilt with thebird commit 2696d79 (the desktop frames the published thebird, which does not carry the host yet).

## The server mode (earlier stage, still available)

The `freddie` row of web/js/hosts.mjs and the `freddie` app (kind `freddie`) can frame a running Freddie from `freddie.url` in web/config/apps.json: `"mode": "server"`, or `?freddie=` on a loopback page. The desktop probes the host first and shows the start command when nothing answers.

## Stage 1: the Freddie harness runs in the Thebird page (done, witnessed)

Design and bundle: thebird docs/freddie-page-host.md (`scripts/vendor-freddie.mjs`, pinned to Freddie d5b64bc). Freddie itself needed two portability fixes (an Agent Note: `.agents/notes/implemented/architecture/2026-12-14-freddie-host-runs-in-the-browser-page.md`): `freddie-llm` reads its version through a JSON import, and agent-gm defaults missing provider token counts to 0.

Witness (Playwright, Chromium, thebird built to `_site` and served with COOP/COEP; key redacted):

    engine ready; crossOriginIsolated = true
    { "tools": ["write"], "shell": "FREDDIEhello.txt\npackage.json\n", "booted": 59,
      "answer": "Creating hello.txt with FREDDIE.done", "reason": {"kind":"completed"},
      "file": "FREDDIE", "list": ["hello.txt","package.json"] }

One real agent turn on `meta/muse-ember-1.1:free` through OpenRouter wrote `/workspace/hello.txt` through Freddie's fs seam; the file was read back through thebird's `fsOp` and `bash`. A headless Freddie run with `DEEPSEEK_BASE_URL=https://openrouter.ai/api/v1`, `DEEPSEEK_MODEL=meta/muse-ember-1.1:free` and the key in `DEEPSEEK_API_KEY` (the agent-gm route reads those names) also printed `done`.

Running Freddie from a checkout needs Node 24, not 22 (`using` declarations). `pnpm install` also fetches `github:AnEntrypoint/libsql-plugkit-client` (only `session-query-sqlite` uses it); without access, link the package's workspace dependencies by hand and install with `--filter '!@freddie/freddie-session-query-sqlite'`.

## Stage 2: the Freddie web UI in the desktop window (done, witnessed)

Pieces:

- **The UI is a snapshot of `freddie web`'s client.** `scripts/vendor-freddie-ui.mjs` crawls a running `freddie web` (`FREDDIE_WEB_URL`, default `http://127.0.0.1:3080`) from its index (import map, boot graph, `/src/main.js`, CSS), follows module and CSS references, and writes `web/vendor/freddie-ui/` (983 files, 7.8 MB, pinned Freddie commit in `manifest.json`). It rewrites absolute paths to relative ones, drops the HMR client, its import map entries, its preload links and its files (nothing to hot-reload, and the client opens a reconnecting WebSocket to the page's own origin), follows `url()` references in CSS written without `./` so the KaTeX `woff2` fonts are vendored (the `woff` and `ttf` fallbacks are not), and replaces the entry script with a boot module that installs the tunnel transport before `./src/main.js`. It reads a module's imports with es-module-lexer, so a specifier inside a comment or a string (a JSDoc `@import`, a type written in a string) is not crawled, and records any path that fails in the manifest's `failures`.
- **The transport is Freddie's own seam.** The client already reads `globalThis.__FREDDIE_TRANSPORT__` (`createApiClient`, `fetch`, `isLoopback`). `web/js/freddie-ui-transport.mjs` supplies the first two over `postMessage` and sets `isLoopback: true`: the channel is private to this browser and the host it reaches is the user's own page, while the UI itself may be served from a public origin such as github.io, where Freddie's location rule would call it remote and turn the settings, general-settings and deliverables features off (Settings > Models then fails with "settings are unavailable in this browser").  the API client is an `AbstractApiClient` whose `doFetch` tunnels the request; the event streams use the client's SSE path (`readSse`), not WebSockets.
- **Freddie's settings are the gm settings.** The page host maps the Models page onto `THEBIRD_GM` (provider, base URL, model, fallback models, API key) in both directions, so the Agent pane of Settings and Freddie's Models page edit one configuration and follow each other without a reload. The Agent pane refreshes its fields (the focused one excepted) when `THEBIRD_SETTINGS.subscribe` reports a change. The mapping is thebird's `docs/freddie-page-host.md`.
- **The host side serves Freddie's wire.** thebird's page host returns `toFetchHandler(apiProxy).fetch`; the same handler Freddie's web server uses (unary `/api/<method>`, `/api/events.mux`, `/api/events.host`).
- **The relay is `web/js/freddie-tunnel.mjs`, a declaration over web/js/channel.mjs ([channels.md](channels.md)).** The UI frame (an iframe marked `data-freddie-ui`, at the desktop's origin) and the host cannot see each other, so the desktop carries `freddie-tunnel` messages between them: relay ids replace each frame's own ids, responses return to the frame that asked, origins are checked on both sides, requests queue until the host says `ready`. The host is a hidden iframe of the backend's page (`backend.terminalUrl()`, so it carries the desktop's sandbox), created on the first request; it is the primary Thebird page, so its `/workspace` is the same file system the Thebird window shows. `test/freddie-tunnel.test.mjs` covers the relay and the UI transport.
- **The window.** `freddie` app `mode` defaults to `page` (`freddie.ui` names the snapshot's index). `launcher.openFreddie` frames it directly.

Witness (Playwright, Chromium; `node server/main.mjs` on port 4200 with `?sandbox=default&backend=http://127.0.0.1:4180`, thebird's `_site` on 4180; the key was seeded into thebird's `thebird.gm` localStorage and is redacted everywhere):

1. `window.webxfce.launch('freddie')` opened the window: the real Freddie UI ("New Session", "Workspaces", "Choose workspace") rendered with no server.
2. "Choose workspace" opened the directory picker over `host.listDirectory` (Home, "New folder"), "Open" created a `workspace` workspace over `/workspace`, and the composer showed the model `meta/muse-ember-1.1:free`.
3. Typing "Create a file named freddie-ui.txt in the current directory containing exactly the word FROMUI, then reply with the single word done." and pressing Enter produced, in the UI: the user message, "Creating freddie-ui.txt with FROMUI.", a `Write freddie-ui.txt` tool card, `done`, "Produced freddie-ui.txt" and "Ran for 2s · TTFT 1.9s".
4. In the thebird frame, `THEBIRD_GM_HOST.fsOp read /workspace/freddie-ui.txt` returned `FROMUI`, and `bash 'ls /workspace && cat /workspace/freddie-ui.txt'` returned `freddie-ui.txt\npackage.json\nFROMUI`.

Limits:

- Every Freddie session is also a gm session record in the sandbox's `/workspace/.gm/sessions/<id>.json` under the same id, and every gm session record there is listed and openable in Freddie (thebird docs/freddie-page-host.md, "Sessions shared with the terminal's gm"), so the Terminal window's `gm sessions` and `gm --resume <id>` and the Freddie window show one set of conversations. A Freddie session already open in the hidden host picks up gm turns written meanwhile only after the host page reloads.
- Sessions, workspaces, attachments and settings persist across a reload in thebird's OPFS folder `thebird-freddie--<id>` (thebird docs/freddie-page-host.md), per sandbox; deleting a sandbox erases it with the workspace folder.
- The page answers the typert routes of Files, Artifacts, commands and the plugin list (`workspaceFiles`, `sessionArtifacts`, `commands`, `dynamicCordisRunner`, `pluginInventory`) with Freddie's own gateway and services (thebird docs/freddie-page-host.md); terminal, job, plugin-manager, goals, file references, message feedback and session references still answer 404 and their views report an error. Chat, workspaces, sessions, settings (Settings, Plugins, Agent loop is saved and survives a reload), the directory picker, the model list, Files and Artifacts work.
- The hidden host is the primary Thebird page of the sandbox; a second primary page (another browser tab of the same thebird) would be a second host with its own sessions.
- The snapshot is 7.6 MB, loaded on first open (about 270 module files); it is not yet precompressed or bundled.
- Regenerate it with a running `freddie web` (Node 24): `npm run vendor:freddie-ui`.

## Stage 3: the agent has thebird's tools (done, witnessed)

- **Shell.** Freddie's `bash` tool runs over `ctx.shell`, provided by thebird's `ThebirdShell` (the page's `bash`).
- **File system.** `read`, `write`, `edit` run over `ctx.fs`, provided by `ThebirdFileSystem` (`fsOp`).
- **Desktop.** `thebird_desktop` (`list`, `open`, `focus`, `close`, `notify`) is a Freddie tool plugin over thebird's `thebirdDesktop` bridge (thebird docs/web-xfce-hooks.md), so the agent can open a window the same way thebird's own agent does.

Witness (same setup as Stage 2): the prompt "Use the bash tool to run: echo BASHOK > bash3.txt && cat bash3.txt . Then use the thebird_desktop tool with action list. Then reply with the single word finished." produced in the Freddie UI "Bash: Run bash echo and cat", "Bash succeeded — now listing desktop interfaces.", "Tool call thebird_desktop · list", "finished", "Ran for 3s · 3 steps"; `bash 'ls /workspace && cat /workspace/bash3.txt'` in the thebird frame returned `bash3.txt\npackage.json\nBASHOK`.

Not done: a background shell command (the page has no process model; the call is refused), and an agent-visible view of the other Thebird windows' terminals.

## One tab per sandbox

thebird hosts Freddie in one tab per sandbox (a Web Lock on its store); a second tab's Freddie window shows "Connection: Reconnecting" and connects once the first tab lets go. The thebird page posts `{ns: "freddie-tunnel", kind: "owner", state, sandbox, message?}` to the desktop once after `ready` and on every change (states and meanings: thebird `docs/web-xfce-hooks.md`), and the tunnel passes `{state, wanted}` to its `onOwner` callback; `wanted` turns true at the first request a Freddie UI frame sends, because a prewarm alone sends none. `main.mjs` turns that into a notification that stays until dismissed:

- `moved`: another tab took Freddie from this one. "Use Freddie here" takes it back.
- `busy` while `wanted`, still busy 2.5 s later: another tab that has used Freddie holds it. "Use Freddie here" and "Switch sandbox…". The delay covers a holder that only prewarmed, which hands Freddie to the tab that opens it within about two seconds, so that case shows nothing.

A later state removes the notification. "Use Freddie here" calls `takeover()` on the tunnel: it posts `{ns: "freddie-tunnel", kind: "takeover"}` to the engine frame once the frame is ready, and the thebird page asks the holding tab to finish its writes and let go (thebird `docs/freddie-page-host.md`). A thebird page that posts no `owner` message also has no takeover, so the desktop offers none there. The thebird page's own "Use Freddie here" bar shows in the Terminal window, which seats the same frame.

## One engine frame per desktop

`web/js/engine-frame.mjs` keeps one hidden frame per backend page address. The craft loader (`rootUrl`) and the Freddie tunnel (`terminalUrl`) name the same page, so whichever role starts first boots the thebird engine and the other reuses that frame; the tunnel recognises the frame's `ready` whichever role created it. Witness: with a Freddie window and a craft app open the desktop holds one backend page (it held two before); the Freddie UI lists its sessions and workspaces through the shared frame. The Terminal window is a view of that same frame: it no longer boots a page of its own.

### The Terminal window seats the engine frame

An iframe cannot be moved in the DOM without reloading, so the engine frame itself is what the Terminal window shows. `web/js/engine-seat.mjs` (`seatEngineFrame`) lays the frame over the window's body rectangle and keeps it there; `Launcher.openEngineWindow` calls it when the `thebird` app opens (an app whose address is `backend.rootUrl()`, opened without `options.run`).

- The frame lives in `#surface` with the windows, so the window's z-index is the frame's: every window raised above the Terminal covers it, every window below is covered by it (the window element is moved before the frame in the surface so the equal z-index puts the frame over its own window).
- A MutationObserver on the window element (style, class, hidden), a ResizeObserver on its body, the window manager's `change` event and the page's `resize` keep the rectangle, z-index, opacity and visibility in step with drags, resizes, maximize, tiling, shading, minimize and workspace switches. The bottom-right corner (the resize grip) is clipped out of the frame so the grip stays reachable.
- The frame takes the pointer only while its window is the active one and is not being moved or resized; a click on an inactive Terminal lands on the window, which raises and focuses it (`frame.focus()`), and later clicks reach the terminal. Parent `blur` with the frame as `activeElement` also raises the window.
- Minimizing, shading or leaving the workspace parks the frame (`visibility: hidden`, off screen, same size, no pointer). Closing the window releases the seat the same way: the frame keeps its size so the terminal is not reflowed, its document is never reloaded, and Freddie and the craft loader keep using it. Reopening the Terminal seats the same page, with the same tabs and scrollback.
- While seated the frame is the visible thebird page, so its `interface.*` and `window.*` messages are accepted (`ThebirdHost`); an unseated engine frame's are dropped as before. Seating asks the page for its `list` and registers the answer (`ThebirdHost.adopt`), so interfaces registered while it was hidden appear, and `focusTerminal` finds the window by the seated frame.
- `peekEngineFrame(...).contentWindow` is unchanged, so the Freddie tunnel and the craft loader keep working while the frame is seated.

What still boots a page of its own: a second Terminal window (the engine frame has one seat), a Terminal opened with a command (`options.run`, the page runs it at load, `?run=` is another address), and "New terminal window" (`?embed=term`, the page's own extra terminal session). Each is a separate thebird page and engine, as before.

Witness (2026-12-14, Chromium, thebird built from `scripts/build-pages.mjs` served on 127.0.0.1): Freddie, WordCraft's figcraft and the Terminal open together hold one backend frame (two before this change); typing `echo seated-ok` in the window prints it; dragging, resizing, maximizing, minimizing and closing the window keep the frame on the window body without a reload. `npm run test:engine-seat` (a fake backend page, no thebird needed) and `THEBIRD_URL=... npm run test:engine-seat-thebird` (the real pair) grade it.

## Warm start (`freddie.prewarm`)

Without a warm start the window opens in a chain: the UI frame boots (51 plugin modules, about 650 KB gzip), its first API request creates the engine frame, the thebird page loads and posts `ready`, and only the first tunnelled request makes the page import and start the host (`vendor/freddie/host.js`, 328 KB gzip, 1.2 MB decoded). Same-site frames share one main thread, so the engine's script work and the UI's boot add up instead of overlapping ([measurements](performance.md)).

`installFreddieTunnel({ backend, win, onOwner })` returns `{ stop, warm, takeover }` (`onOwner` and `takeover`: [One tab per sandbox](#one-tab-per-sandbox)). `warm()` only creates the engine frame (the one the craft loader and the Terminal share): the thebird page imports and starts the host in an idle callback once it posts `ready`, before any request. It used to also send a `GET /api/events.host` request and its `abort`, but thebird counts a tunnel request as someone opening Freddie, so that request made every newly loaded desktop tab take a prewarmed Freddie from an older tab, and that tab's host shut down and restarted for nothing. Calling `warm()` again only ensures the frame.

`freddie.prewarm` in `web/config/apps.json` chooses when:

| Value | When `warm()` runs |
|---|---|
| `"idle"` | in a `requestIdleCallback` (3 s timeout) after the desktop is up, so the click finds the host running. The shipped setting |
| `"open"` | when the Freddie window opens. The default when the field is absent; it overlaps the engine with the UI boot but saves little on a fast link |

Any other value fails at load (`createHost`). The warm start is only for `mode: "page"`. `idle` makes every desktop visit download and start the thebird page (and its service worker's package download); set `"open"` where that cost is unwelcome.
