# web-xfce

A web desktop in the XFCE layout, buildless in development and built with esbuild for Pages: a bottom panel with an Applications menu, task list and clock; a window manager with drag, resize, maximize, minimize and close; desktop icons; and a context menu. Structure and interaction patterns follow HeyPuter/puter's GUI. The code here is new and does not copy Puter's files. Puter is AGPL-3.0, so copying code from it later would carry that license.

## Run

    npm install
    npm start            # http://127.0.0.1:8800

Environment: PORT (8800), HOST (127.0.0.1), THEBIRD_URL (http://127.0.0.1:4173).

## Layout

- server/main.mjs: static files and `GET /api/config` (the registry and the backend block).
- config/ is web/config/apps.json: the app registry. kind "web" opens an iframe; "craft", "editor" and the built-in kinds open their own windows.
- web/js: ES modules, no bundler. launcher.mjs opens apps and windows; wm.mjs, window.mjs, panel.mjs, desktop.mjs, popup.mjs and api.mjs hold the rest.
- server/displays.mjs and web/xclient/xclient.cjs: the X protocol test harness (below).

## Sandboxes

The desktop starts on a picker: choose, create, rename and delete sandboxes, browsed as a grid or a list. A sandbox is a named, independent desktop with its own windows, settings, files, bookmarks, wallpaper and thebird workspace folder; `?sandbox=<id>` opens one directly and `default` keeps the unprefixed storage keys. See [docs/sandboxes.md](docs/sandboxes.md).

## Screenshots

The top panel's screenshot button (next to the clock) copies a screenshot to the clipboard: the whole screen, the active window or a dragged region. It captures the current tab with `getDisplayMedia` (the browser asks once per capture and includes iframe content such as the Freddie window) and falls back to a DOM raster, which draws iframes as blank, when capture is unavailable or declined. The `xfce4-screenshooter` shortcuts still save to `~/Pictures`.

## Freefall

Agents can see and drive the desktop's own windows through Freefall: Applications → Freefall, or gm, Freddie and the `desktop` command in the Terminal. See [docs/freefall.md](docs/freefall.md).

## X protocol harness

The desktop has no native X apps: the hosted desktop (11ebbcd) removed the X and edge apps from the registry, and the browser X view, the display API and the socket bridge that served only them are gone too. What remains is a test harness for the X client. `server/displays.mjs` starts one Xvfb on TCP 6000+N (N in 100-199) with MIT-MAGIC-COOKIE-1 auth; `npm run x:fetch` puts Xvfb in `.xroot/` (apt-get download + dpkg -x). `web/xclient/xclient.cjs` is an X client that runs under host Node (`npm run test:x`) and inside edgejs (`npm run test:edge-x`).

Inside edgejs the client reaches the display over the thebird Wisp proxy: the edge sandbox cannot use its own loopback, so it connects to the host's address (`XHOST`, default the first non-loopback IPv4). thebird must allow exactly the display ports for the host's own addresses, set where thebird runs:

    THEBIRD_WISP_ALLOW_LOCAL_PORTS=6100-6199

Without it the connection fails with write EIO.

## Freddie

Freddie is the front end for thebird: its web UI opens as the Freddie app window. The window frames a Freddie host at `freddie.url` in web/config/apps.json (default http://127.0.0.1:3080), overridable on a loopback page with `?freddie=<url>`. The desktop probes the host first and shows the command to start one when nothing answers. Freddie needs Node 24:

    npx @freddie/freddie web --port 3080 --no-open

The `freddie` row of web/js/hosts.mjs holds the host address and the probe ([docs/hosts.md](docs/hosts.md)). Running the host inside thebird's in-page engine, so the hosted page needs no server, is the next stage.

The model, base URL and API key every agent on the desktop uses (Freddie, the Terminal's gm and opencode, and Freefall) are one setting: Settings Manager, Agent pane. Pick a provider there, paste its key and save. It edits the thebird page's `THEBIRD_GM`, which the in-page Freddie host reads too. It needs the backend page on the desktop's origin, like the craft loader.

## Build and serve

Development stays buildless: `npm start` serves `web/` as is. The Pages site is built:

    npm ci --ignore-scripts
    npm run build            # dist/: minified, tree-shaken, hashed bundles plus .br and .gz next to each text file
    npm run serve:dist       # the node server over dist/, negotiating Accept-Encoding

`scripts/build-dist.mjs` runs one esbuild pass (splitting, minify, tree shaking, target es2022) over three groups of entry points: the desktop (`web/js/main.mjs`), the Freddie UI document (the tunnel transport plus Freddie's `src/main.js`) and every module Freddie's plugin loader imports by URL at runtime (the 51 boot entries and the modules they list as `external`). Those are entries because the loader reaches them through `import(url)` and the import map, so they stay separately addressable; everything else is shared chunks that the whole-program pass can shake across the repository boundary. The Freddie import map and boot list are rewritten to the hashed outputs, CSS and HTML are minified, `config/*.json` is minified, and an unmapped bare import reachable only through a never-run dynamic import (Freddie's Node module resolver) becomes a stub that throws if it is ever called. `--no-shake` turns tree shaking off, for comparing sizes. Static assets under `assets/` carry an 8-character content hash and are served `immutable`.

Inputs are `artifacts.lock.json` entries: `freddie-ui` (from Freddie's CI) and `gm-events` (from gm-lib's CI). An entry with a `tag` is downloaded from that repository's release, its tarball and every file checked against the pinned sha256 and the release's `manifest.json`; an entry without one falls back to the vendored copy under `web/vendor/`. `node scripts/artifacts.mjs status|fetch|pin <name> --tag <tag>` manages the pins. The Terminal's thebird page is not composed: it is a whole page in an iframe under its own origin path and service worker scope, deployed by thebird's own Pages workflow.

The built `index.html` also preloads `config/apps.json` and `config/xfconf.json`, which the desktop used to fetch one after the other, and the repo server marks chunks, fonts and every hashed file `immutable`. `--metafile <file>` writes esbuild's metafile for inspecting the chunk graph. The Freddie window's load time, what dominates it and what was tried and dropped are in [docs/performance.md](docs/performance.md); the desktop starts the in-page Freddie host at idle (`freddie.prewarm` in `web/config/apps.json`, [docs/freddie-host.md](docs/freddie-host.md#warm-start-freddieprewarm)). The built site registers a service worker (`sw.js`) that serves hashed files from its cache without revalidating and refreshes the unhashed ones in the background. `scripts/perf/` is the measuring harness (`npm run perf:serve`, `npm run perf:freddie-open`).

`server/main.mjs` serves `.br` before `.gz` by `Accept-Encoding` (q-values honoured, `Vary: Accept-Encoding`, the original file's `Content-Type`). GitHub Pages cannot do this: it gzips text responses on the fly, never brotli, and serves a `.br` file as an opaque body, so the Pages artifact is the plain `dist` (no variants) and the precompressed copy is uploaded as the `web-xfce-dist-precompressed` workflow artifact for hosts that can use it (this server, or nginx `brotli_static` and `gzip_static`).

## Hosted page

The GitHub Pages site serves the static desktop, which needs no local server: `server/main.mjs` adds only `/api/config` and precompressed files.

## Tests

    npm run test:e2e        # live desktop in Chromium (needs npm start)
    npm run test:sandbox    # the picker and sandbox isolation in Chromium (starts its own server)
    THEBIRD_URL=http://127.0.0.1:4173 npm run test:sandbox-thebird   # the same coupling inside an embedded thebird build
    npm run test:engine-seat                                         # the Terminal window shows the shared engine frame (fake backend)
    THEBIRD_URL=http://127.0.0.1:4173 npm run test:engine-seat-thebird   # the same with Freddie, craft and the Terminal on one real page
    npm run test:x          # X client against a display, direct (needs npm run x:fetch)
    npm run test:edge-x     # X client inside edgejs through Wisp (needs ../thebird)

Browsers default to /data/cache/bin/chromium (the open-source Chromium); CHROME_BIN overrides it. Google Chrome is not allowed here.
