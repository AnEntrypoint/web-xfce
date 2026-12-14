# The 13 craft apps as agent tools

The desktop MCP server (mcp/desktop-mcp.mjs) exposes, for each of cadcraft, deckcraft, designcraft, effectcraft, figcraft, filmcraft, gridcraft, lightcraft, pdfcraft, photocraft, soundcraft, vectorcraft and wordcraft, `<app>_commands`, `<app>_execute` and `<app>_inspect`, plus `thebird_craft` (the thebird-almostnode agent tool of that name, called through the loader on the backend page). They come from the operation table in web/js/ops.mjs, which also builds `window.webxfce`; every operation, argument and description is in [desktop-api.md](desktop-api.md).

Each desktop icon opens its app's window (desktop_list_icons, then desktop_click with count 2). Craft windows load the build with `?control`, which makes every craft-web-api app publish `window.<app>` (request, execute, commands, docInspect, uiInspect, screenshot). The tools call that object, falling back to its `request` channel (`ui.commands`, `ui.command`, `ui.state`, `ui.inspect`). While a call is pending the desktop sends pointer moves to the app's canvas, because apps that render only on input (pdfcraft) answer only after a frame.

## Witness (test/craft-tools-hosted.mjs, result docs/craft-tools.json)

Hosted page, headed Chromium on the host's GPU (Vulkan, WebGPU; Radeon 680M, or the RTX 3060 with VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/nvidia_icd.json), persistent profile so the craft cache is reused. Every app is launched from its desktop icon.

| App | Control | Witnessed |
|---|---|---|
| cadcraft, deckcraft, effectcraft, figcraft, filmcraft, gridcraft, soundcraft, vectorcraft, wordcraft | window.<app> | commands, document and UI inspect; file.new where enabled |
| lightcraft | window.lightcraft.command(id, paramsJson) only | execute; inspect is library.info and develop.controls; commands lists the read-only list and info ids that answer |
| pdfcraft | window.pdfcraft | commands, document inspect, an enabled view command executed; ui.inspect never answers in 0.23.2 (no accessibility tree is built) |
| designcraft 0.22.0, photocraft 0.24.6 | none published (wasm exports only default and initSync) | the tools say so and point to the desktop input tools; the witness opens each File menu by clicking in the window (docs/craft-designcraft-menu.png, docs/craft-photocraft-menu.png) |

Headless Chromium does not capture WebGPU canvases in screenshots, so the witness runs headed (DESKTOP_HEADED=1, the default in the witness) on the host display. The hosted desktop itself needs no display.

## Fixed in thebird-almostnode for this

- scripts/mirror-craft.mjs: a brotli copy no longer takes the name of a file the release ships (lightcraft 404).
- web/package-sw.js: craft-live serves a build file whatever its query (`?control`), and serves wasm-bindgen snippets asked for below the build root from the root (photocraft).
- web/thebird-base.js, web/terminal.js: the service worker registers with updateViaCache none, so an update never installs a stale cached package-sw.js.

## Upstream gaps (storytold apps)

- designcraft 0.22.0 and photocraft 0.24.6 web builds publish no control API.
- pdfcraft 0.23.2: ui.inspect answers "no accessibility tree yet" forever.
- lightcraft 0.22.0: no command listing; only command(id, params).
