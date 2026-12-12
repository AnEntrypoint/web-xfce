# Craft loader contract (web-xfce side)

web-xfce's desktop consumes thebird's craft loader through these endpoints, all relative to the thebird base URL (`thebirdUrl` in web/config/apps.json, `{thebird}` in the templates under `craft`).

| Endpoint | Purpose | Status |
| --- | --- | --- |
| `GET {thebird}/__thebird/craft/web` | the 13 craft apps and their state: `{version, apps: [{id, version, available, state, source, verified, updateReady}]}` | hook needed from thebird |
| `GET {thebird}/__thebird/craft/web/events` | Server-Sent Events, one JSON object per event: `progress` (received, total, speed, version of the download), `verified`, `loaded` (version, source cache or network), `available`, `update-ready`, `switched`, `error` (message); each carries `app` | hook needed from thebird |
| `POST {thebird}/__thebird/craft/web/{id}/switch` | switch to the downloaded build; answers `{version}` | hook needed from thebird |
| `{thebird}/sites/{id}/` | the app's web build, served from the loader's cache | exists for gridcraft, wordcraft, pdfcraft locally; the 13 need the Pages mirror (`https://anentrypoint.github.io/thebird/sites/<id>/` returned 404 on 2026-12-12) |

Rules web-xfce relies on, from the owner's spec: the running build keeps serving while a newer one downloads; the switch is offered only after the new build is downloaded, verified and stored; nothing is removed before the switch.

thebird's current craft-web-loader (`web/craft-web-loader.js`, `ensureCraftWeb`) returns once per call and removes the old build when it stores the new one, so it does not yet meet these rules and emits no events.

web-xfce's client is web/js/craft-loader.mjs. test/craft-desktop.test.mjs checks the desktop side against fixtures of these endpoints; the fixtures stand in for thebird and are not evidence that thebird serves them.
