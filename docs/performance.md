# Opening the Freddie window

What the desktop spends between a double click on the Freddie icon and a usable window, how it is measured and what was changed. Measured on the built site (`npm run build`), not on the unbundled source loop.

## Metrics

All times are milliseconds from the double click, with the desktop already loaded and idle.

| Metric | Meaning |
|---|---|
| `fcp` | first contentful paint of the Freddie UI frame |
| `composer` | the message box exists, is enabled and is visible |
| `hostReady` | the thebird page posted `ready` on the tunnel (negative: before the click) |
| `sessions` | the end of the first `session.list` answer: the host is running and the UI shows its data. This is the "usable" time |
| `requests`, `wire KB` | requests the servers saw and body bytes they sent between the click and `composer` |
| `depth` | longest chain of requests where each was started by the previous one's script |

Scenarios: cold (new profile, nothing cached), warm (second visit inside the Pages `max-age=600`, everything from the HTTP cache) and stale (second visit after the 10 minutes: every file revalidated, 304). Throttled means 10 Mbps, 40 ms RTT and 4x CPU slowdown.

## Method

`scripts/perf/` holds the harness; it needs `openssl` and a Chromium (`CHROME_BIN`).

    npm run build -- --no-compress --out .scratch/dist
    npm run perf:record-backend -- --out .scratch/backend-mirror        # once: records the deployed thebird page
    npm run perf:serve -- --mounts=4801:.scratch/dist,4802:.scratch/backend-mirror
    curl 'localhost:4899/shape?mbps=10&rtt=40'                          # server-side network throttle, 0 turns it off
    npm run perf:freddie-open -- --base https://127.0.0.1:4801 --backend https://127.0.0.1:4802 --throttle 1 --mode cold --runs 3

`serve-pages.mjs` imitates GitHub Pages: HTTP/2 over a throw-away certificate (Chromium is told to trust that key's SPKI, so responses are cached normally), gzip on the fly and never brotli, `cache-control: max-age=600` with an `etag`, one shared bandwidth budget and a round-trip delay applied by the server, so service-worker and iframe traffic is throttled like page traffic. `/shape?maxage=0` makes a second visit stale. `freddie-open.mjs` drives Chromium through Playwright, slows the CPU through CDP, and prints per-run values and medians. `--idle <ms>` is the pause before the click (default 3000) and `--query` adds parameters to the desktop URL.

## What the click waits for

The built Freddie document is already one esbuild graph: 89 requests and about 650 KB gzip (2.2 MB decoded) to be usable, depth 6, nothing from `shiki`, `mermaid` or other heavy features until used. Network round trips are not what is slow. With the HTTP cache warm and no network at all the throttled window still needs 1.6 s to show the composer, because the main thread is busy: a CPU profile of the click window (4x) found the thread idle only 5% of the time.

- The UI boot: parsing and running 2.2 MB of modules, 51 cordis plugins (the `Proxy` getters in cordis alone are 4% of the window) and the render. About 1.3 s throttled.
- The engine: `terminal.bundle.js` (858 KB decoded) and then `vendor/freddie/host.js` (1.2 MB decoded), about 1.2 s of script work throttled. The thebird page posts `ready` after the bundle and imports the host only when the first tunnelled request arrives, and the UI's first request comes about a second into its own boot. Frames of one site share a main thread, so the two boots add up.
- Cold only: the service worker of the thebird page downloads a 1.7 MB package in the background and `shell-worker.js` is 1.8 MB, competing with the UI for the 10 Mbps.

Cold throttled, the host answered its first request 5.8 s after the click.

## What changed

The window's cost was moved off the click, not made smaller: the desktop now creates the engine frame and starts the host while it is idle.

- `freddie.prewarm: "idle"` (web/config/apps.json): `requestIdleCallback` creates the engine frame and `warm()` in `web/js/freddie-tunnel.mjs` sends one aborted request after `ready` so the page imports and starts the host ([docs/freddie-host.md](freddie-host.md#warm-start-freddieprewarm)). `"open"` warms when the window opens instead.
- `web/js/main.mjs` fetches `config/apps.json` and `config/xfconf.json` together, and the built `index.html` preloads both: the desktop's first icons come 87 ms earlier throttled (median of 8 cold loads, 470 to 383 ms).
- `server/static.mjs` marked `chunks/<hash>.js` and `.woff2` files `no-cache` because its pattern needed a dash; they are `immutable` now (only matters on hosts that let us set headers: GitHub Pages sends `max-age=600` for everything).
- `build-dist.mjs --metafile <file>` for inspecting the chunk graph.

## Results

Medians of 3 runs, throttled (10 Mbps, 40 ms RTT, 4x CPU). "Before" is origin/main's build; "after" clicks 3 s and 10 s after the desktop loaded.

| Scenario | Metric | Before | After, 3 s | After, 10 s |
|---|---|---|---|---|
| cold | composer | 2397 | 2013 | 1813 |
| cold | host ready | 4384 | before the click | before the click |
| cold | sessions (usable) | 5820 | 2218 | 1934 |
| warm | composer | 1644 | 2003 | 1542 |
| warm | sessions (usable) | 2593 | 2257 | 1741 |
| stale | composer | 2034 | 1392 | |
| stale | sessions (usable) | 3036 | 1455 | |

Not throttled (same machine, localhost): usable cold 1130 to 437 (307 after 10 s), warm 754 to 452 (326), stale 593 to 327.

Requests and bytes: before, cold usable needed 93 requests and 891 KB to the composer, and 106 requests and 2770 KB until everything settled; after, the click window sees 88 requests and 626 KB (the UI only), and the engine's share (about 2.1 MB, 1.7 MB of it the thebird service worker's package) moves to the idle time after the desktop loads. A visitor who never opens Freddie, the Terminal or a craft app pays that download; `"prewarm": "open"` avoids it. The request chain depth is 6 in both builds.

The 3 s warm composer is slower than before because the engine's script work from the idle warm-up can still be running at 4x CPU when the click arrives; it is faster once the user waits 10 s. The harness's own spread between repeats is 10 to 20% throttled.

For scale, the unbundled source loop (`npm start`) needs 850 requests with a depth of 17 for the same window: 4.5 s to the composer cold throttled (one run). It is not what is deployed.

## Service worker

GitHub Pages sends `max-age=600` for every file, so the first visit after ten minutes revalidated each of the 135 to 180 files the window needs. `scripts/build-dist.mjs` now emits `sw.js` (from `scripts/lib/sw-template.js`) and the built `index.html` registers it on `load`.

- Content-hashed files (`HASHED` in `server/static.mjs`: chunks, `-HASH` js/css/woff2) are cache-first: a name never changes its bytes, so a cached one is never revalidated. After the page is idle it asks the worker to fetch the hashed files it does not hold yet, four at a time.
- The unhashed files (`index.html`, `config/*.json`, the Freddie UI frame page, its manifest and icon) are stale-while-revalidate: served from the cache at once, refreshed in the background with a conditional request, so a deploy shows from the second load.
- `sw.js` carries the build's file list and a version hash, so a new deploy is a new worker. It takes over at once. The hashed files of the new build and of the one before stay cached, so a page still holding the previous `index.html` finds its chunks after Pages has removed them; older ones are deleted.
- The thebird page keeps its own worker and package cache under its own scope.

Medians of 3 runs on the built site with the Pages imitation (`maxage=0` for stale, 600 for cold; baseline is the same build without the registration). Unthrottled stale: requests to usable 135 to 2, usable 551 to 396 ms, composer 432 to 345 ms. Throttled (10 Mbps, 40 ms RTT, 4x CPU):

| Scenario | Metric | Without | With |
|---|---|---|---|
| stale | requests to usable | 181 | 7 |
| stale | composer / usable (ms) | 2525 / 2898 | 2419 / 3212 |
| cold | composer / usable (ms) | 4286 / 4848 | 3933 / 4756 |
| cold | requests / KB in the click window | 89 / 630 | 4 / 0 |

The cold click window is empty because the worker's idle precache fetches the Freddie UI's files in the 3 s before the click, as the engine warm-up already did for the engine. The throttled stale usable time moved within the 10 to 20% spread of the harness; what changed is that a visit performs 7 requests where it performed 181.

## Tried and not kept

Each was built and run against the same harness. The last row is the reason the shipped warm start sends a request.

| Change | Result |
|---|---|
| `modulepreload` for all 51 Freddie boot entries and their chunks (depth 6 to 3) | first paint cold 117 to 299 ms, composer cold 449 to 591 ms (unthrottled); throttled composer 2397 to 2320 and usable 5820 to 6986. Compiling 84 modules at once costs more than the saved round trips |
| warm the engine when the window opens (`prewarm: "open"`, kept as an option) | cold throttled usable 5820 to 4102 and unthrottled 1130 to 980, but first paint 117 to 164 ms and composer 449 to 567; the two boots fight for the thread |
| service worker (precache of the desktop, cache-first for hashed assets, `sw.js` generated by the build) | cold throttled usable 5820 to 6526, warm 2593 to 2898; stale unthrottled usable 593 to 1000, and against the final build 327 to 505 (throttled 1455 to 1540) although it removed the 90 revalidations. Chromium's own cache is already enough |
| warm the frame only, without the aborted request | the host is still imported on the first request. With a 10 s pause: cold throttled usable 2864 against 1934 with the request, warm 2153 against 1741, cold unthrottled 661 against 307. The request is kept |

## What remains, and for whom

- thebird: start the host when the page posts `ready` instead of on the first tunnelled request, and add `<link rel="modulepreload">` for `vendor/freddie/host.js` to its page; `warm()` then reduces to creating the frame. Hold the 1.7 MB package download back until the host has started.
- Freddie: KaTeX (267 KB decoded, about half of a 564 KB chunk the boot loads) is imported statically by the markdown renderer and its call is synchronous; making `renderTexToVNodes` lazy would take it off the boot. The 51-plugin boot waits for every plugin before it mounts; mounting after the core tier would show the composer sooner.
- A frame on another site would run the engine on its own process and thread; both pages are on one Pages origin today.
