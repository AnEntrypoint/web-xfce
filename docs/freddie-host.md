# Freddie as the front end for thebird

Goal: the Freddie web UI is the front end of thebird inside web-xfce, and the Freddie host runs in the page (thebird's in-page engine), so the hosted desktop needs no server.

## Stage 1: Freddie window (done, witnessed)

web/js/freddie.mjs and the `freddie` app (kind `freddie`) frame a Freddie host from `freddie.url` in web/config/apps.json (`?freddie=` overrides it on a loopback page). The desktop probes the host first and shows the start command when nothing answers.

Witnessed on the local desktop (`node server/main.mjs`) with `freddie web --port 3081` running: the window's frame loads the Freddie UI ("New Session", "Workspaces", "Choose workspace") with no page errors; with the host address pointing at a dead port the window shows "Freddie is not running" and the command.

A real turn also ran: `freddie --profile headless "Create a file named hello.txt ... containing exactly the word FREDDIE, then reply with the single word done."` with `DEEPSEEK_BASE_URL=https://openrouter.ai/api/v1`, `DEEPSEEK_MODEL=meta/muse-ember-1.1:free` and the key in `DEEPSEEK_API_KEY` (the agent-gm route reads those three names; no repo change). It printed `done` and the file held `FREDDIE`. Other OpenAI-compatible endpoints take the same three variables.

Running Freddie from a checkout needs Node 24, not 22: its source uses `using` declarations. `pnpm install` also fetches `github:AnEntrypoint/libsql-plugkit-client` (only `session-query-sqlite` uses it, and it is imported lazily on the first full-text search). Without access to that repo, link the package's workspace dependencies by hand (`packages/session-query/session-query-sqlite/node_modules/@freddie/*` pointing at the sibling workspaces) and install with `--filter '!@freddie/freddie-session-query-sqlite'`; the host then boots and serves everything except full-text search.

## Stage 2: what an in-page host needs (found by reading, not yet run)

- **One runtime object.** Freddie agent code reaches Node only through `@freddie/freddie-runtime/*`. A host installs one runtime object once at the composition root (`installRuntime`, packages/util/runtime/src/runtime.js), shaped like packages/util/runtime-node/src/node.js: 25 modules (fs, fsPromises, path, crypto, stream, buffer, url, util, utilTypes, module, childProcess, os, workerThreads, asyncHooks, vm, http, https, zlib, inspector, stringDecoder, perfHooks, timersPromises, net, dnsPromises, process). `install-browser.js` provides only buffer, module and process. thebird's web/engine/shims already cover most of these names; a `runtime-thebird` package would assemble the object from them (fs over the shell worker's file system and OPFS, childProcess over thebird's bash). `aliases.json` lists the named gaps per module (G3 http server, G7 child_process, G8 process, G9 net, G10 zlib, G11 worker_threads, G12 async_hooks, G13 vm, G14 inspector).
- **Client transport.** The web client already honours `globalThis.__FREDDIE_TRANSPORT__` (`createApiClient`, `fetch`, optionally `loadBundle`); the connection package also has an in-process carrier satisfying the same two-stream abstraction. The desktop page owns the tunnel: a postMessage carrier between the Freddie window and the host.
- **Plugin loading.** The loader imports plugins by name. Outside Node, names resolve through a generated import map (`importmap.json`, `plugins.manifest.json`, generated for the base and headless bundles).
- **Plugins to drop or replace in a page:** `subprocess-local` (node-pty), the landlock sandbox, `attachment-local` (sharp), `tool-fs-search` (ripgrep binary), `session-telemetry-otel`, `session-query-sqlite` (libsql), file watching (`chokidar`) for settings, credentials and skills.
- **Tools backed by thebird.** The agent's fs, shell and desktop tools become plugins over thebird's page host (`fsOp`, `bash`, the `thebirdDesktop` bridge), through freddie's fs and shell seams rather than changes to the agent loop.

## Open

The runtime package, the postMessage transport, the plugin roster for a page and the tool providers are not written. Each belongs to a Freddie change (Agent Note, live SDK run) and a thebird change, so they are staged after the gm-lib event work lands.
