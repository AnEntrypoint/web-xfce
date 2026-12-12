# Backend interface (web-xfce)

web-xfce talks to its backend only through web/js/backend.mjs, configured by the `backend` block of web/config/apps.json (the server may override `url` with BACKEND_URL, or THEBIRD_URL for older runs). Switching backends is a configuration change: change `kind`, `url`, `terminal`, the `craft` endpoints and `hooks`.

The current configuration names `thebird-almostnode` (AnEntrypoint/thebird-almostnode). Its endpoints are not confirmed yet; the paths below are the ones web-xfce consumes, and each one that thebird-almostnode does not serve is a hook it must provide.

## Hooks web-xfce needs from thebird-almostnode

| # | Hook | web-xfce consumer | Status |
| --- | --- | --- | --- |
| 1 | Terminal page at `{backend}/` that accepts `?run=<command>`, with tabs and per-tab sessions | Terminal Emulator launcher (`backend.terminalUrl`) | exists in the thebird code; no live witness yet |
| 2 | Craft manifest at `{backend}/__thebird/craft-web/manifest.json` with `apps.<id>.{version, file, url}` | craft loader (available versions) | served by the thebird local host; not confirmed on thebird-almostnode |
| 3 | Craft events as named SSE on `{backend}/__thebird/events`: `progress`, `verified`, `loaded`, `available`, `update-ready`, `switched`, `error`, each with `app` | craft loader, panel indicator, notifications | the loader does not post progress yet |
| 4 | Craft switch endpoint `POST {backend}/__thebird/craft-web/<id>/switch` answering `{version}` | "switch now" in the footer, panel and toast | the switch is in-page only (`thebirdCraft.switch`) |
| 5 | Pages mirror of the 13 web builds: `{backend}/craft/manifest.json` and `{backend}/sites/<id>/` | craft loader and app windows when the local host is absent | Pages returned 404 on 2026-12-12 |
| 6 | Window and notification requests over postMessage from the backend's frames: `{ns:"webxfce", v:1, id, op, args}`, ops `window.open` (an app id, or `{title, url}` to register a generated interface), `window.focus`, `window.close`, `window.list`, `notify` | web/js/backend-bridge.mjs | implemented on web-xfce; thebird-almostnode must send the requests from its frames to the desktop origin |
| 7 | Session resume per terminal tab (feature 7 of its spec), so the desktop can reopen a terminal with its session | terminal window | not started on thebird-almostnode |

## What web-xfce tests

- `test/backend-bridge.test.mjs` checks the postMessage protocol: open, focus, list, close, notify, refusal of unknown ops and of foreign origins.
- `test/craft-desktop.test.mjs` checks the loader against fixtures of hooks 2 to 4. The fixtures stand in for thebird-almostnode; they are not evidence that it serves them.
