# The 13 craft apps as agent tools

The desktop MCP server (mcp/desktop-mcp.mjs) exposes, for each of cadcraft, deckcraft, designcraft, effectcraft, figcraft, filmcraft, gridcraft, lightcraft, pdfcraft, photocraft, soundcraft, vectorcraft and wordcraft:

- `<app>_commands`: the app's command list;
- `<app>_execute {id, params}`: run one command;
- `<app>_inspect {ui?}`: the open document, or the user interface.

`thebird_craft {action, app}` is the thebird-almostnode agent tool of that name, called through the loader on the backend page.

Each per-app tool opens the app's desktop window when it is not open (loaded by thebird's craft loader) and calls the `window.<app>` object the app publishes (`commands`, `execute`, `docInspect`, `uiInspect`, `screenshot`, `request`). The desktop icons and the Applications menu open the same windows. The witness is test/craft-tools-hosted.mjs; its result is docs/craft-tools.json.

## Witnessed state (hosted page, headless Chromium with software GL)

docs/craft-tools.json. cadcraft, deckcraft, gridcraft, soundcraft and wordcraft answer commands and inspect calls and run file.new. vectorcraft and effectcraft list commands but their document calls do not complete without a GPU. designcraft, figcraft, filmcraft, pdfcraft and photocraft publish no command API in this environment. lightcraft fails to load: thebird's mirror returns HTTP 404 for lightcraft_web_bg.wasm.

Hook wanted from thebird-almostnode: register the same per-app tools in its own agent (thebird_craft today lists, loads, opens and switches; native-tools needs a Node host). The desktop-side implementation is desk-api craftCall in web/js/desk-api.mjs.
