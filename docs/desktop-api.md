# Desktop API and MCP tools

Generated from the operation table in web/js/ops.mjs by `node scripts/gen-desktop-api.mjs`; test/ops.test.mjs fails when this file drifts. Edit the table, never this file.

Each row is one operation. `window.webxfce.<name>` is the in-page API (desk-api.mjs builds it from the table); the MCP tool is the same operation served by mcp/desktop-mcp.mjs, which lists tools, schemas and annotations (`readOnlyHint`) from the table and calls the page through the API. A read-only operation changes nothing. Operations marked MCP only have no API member: the MCP server drives the browser page for them.

| Operation | MCP tool | Read-only | Arguments | Description |
| --- | --- | --- | --- | --- |
| `windows()` | `desktop_list_windows` | yes |  | List open desktop windows with id, title, position, size and state. |
| `apps()` | `desktop_list_apps` | yes |  | List the applications from the desktop's launcher registry. |
| `notifications()` |  | yes |  | The notifications shown on the desktop, including craft loader events. |
| `craft()` |  | yes |  | Artcraft apps: version in use, version offered, download state. |
| `thebird.interfaces()` |  | yes |  | Interfaces thebird-almostnode has registered (panels, webservers, terminals) and whether each has a desktop window. |
| `settings.overridden()` |  | yes |  | Settings changed from the sampled desktop values, by channel. |
| `workspaces()` |  | yes |  | The current workspace index and the workspace names. |
| `switchWorkspace(index)` |  | no | `index: integer` | Switch to a workspace by index. |
| `launch(app)` | `desktop_launch` | no | `app: string` | Launch an application from the registry by id and return its window. |
| `focus(id)` | `desktop_focus` | no | `id: integer` | Focus a window. |
| `close(id)` | `desktop_close` | no | `id: integer` | Close a window. |
| `minimize(id)` | `desktop_minimize` | no | `id: integer` | Minimize a window. |
| `maximize(id)` | `desktop_maximize` | no | `id: integer` | Maximize a window. |
| `restore(id)` | `desktop_restore` | no | `id: integer` | Restore a maximized window and focus it. |
| `shade(id)` |  | no | `id: integer` | Roll a window up to its title bar, or back down. |
| `fullscreen(id)` |  | no | `id: integer` | Toggle a window's fullscreen state. |
| `move(id, x, y)` | `desktop_move` | no | `id: integer`, `x: integer`, `y: integer` | Move a window to x, y (desktop coordinates). |
| `resize(id, width, height)` | `desktop_resize` | no | `id: integer`, `width: integer`, `height: integer` | Resize a window. |
| `read(id)` |  | yes | `id: integer` | A window's content: the frame source of a framed app, otherwise its text. |
| `tree(id)` | `desktop_read_window` | yes | `id: integer` | A window's UI tree: roles, names, text, text field values and frame sources. |
| `box(id)` |  | yes | `id: integer` | A window's rectangle in desktop coordinates. |
| `frameBox(id)` |  | yes | `id: integer` | The rectangle of a window's app frame in desktop coordinates. |
| `editorText(id)` |  | yes | `id: integer` | The text of a window's text area. |
| `craftDocument(id)` |  | yes | `id: integer` | A craft window's document state: path, ready, hostBridge, saves, opened, dirty. |
| `icons()` | `desktop_list_icons` | yes |  | Desktop icons with the app each launches and its centre in desktop coordinates (double-click to launch). |
| `openFile(path, content?)` | `desktop_open_file` | no | `path: string`, `content?: string` | Open a file in the desktop app for its type: craft apps for their document types, the text editor for source and text files. A path that exists in the desktop file system (including /workspace, the thebird backend's files) is opened from there; content, when given, is used instead as the file's text. |
| `openUrl(spec)` |  | no | `spec: object` | Open a URL in a browser window and return its window id. |
| `openUri(uri)` |  | no | `uri: string` | Open a URI with the handler registered for its scheme; false when none is. |
| `handlerFor(mime)` |  | yes | `mime: string` | The name of the desktop entry that handles a MIME type, or null. |
| `runExec(exec)` |  | no | `exec: string` | Run a desktop entry's Exec line. |
| `showDesktop()` |  | no |  | Minimize every window. |
| `notify(text, app?)` |  | no | `text: string`, `app?: string` | Show a desktop notification; false when the shell is missing. |
| `brightness(percent?)` |  | no | `percent?: number` | The screen brightness in percent, or set it when percent is given. |
| `screenReader()` |  | yes |  | Whether the screen reader element is present. |
| `mailLaunches()` |  | yes |  | How many times the mail client was launched. |
| `migrations()` |  | yes |  | The storage migrations the desktop applied at boot. |
| `sandbox.current()` | `desktop_sandbox_current` | yes |  | The sandbox this desktop session runs in: id, name, created, lastOpened. A sandbox is a named, independent desktop with its own windows, settings, files, bookmarks, wallpaper and thebird workspace folder. |
| `sandbox.list()` | `desktop_sandbox_list` | yes |  | Every sandbox in this browser profile (the default one first). |
| `sandbox.create(name)` | `desktop_sandbox_create` | no | `name: string` | Create a sandbox with a unique name. It is not opened; use desktop_sandbox_switch. |
| `sandbox.rename(id, name)` | `desktop_sandbox_rename` | no | `id: string`, `name: string` | Rename a sandbox (names are unique, case-insensitive). |
| `sandbox.remove(id)` | `desktop_sandbox_delete` | no | `id: string` | Delete a sandbox, its stored data and its workspace folder. The default sandbox and the open one are refused. |
| `sandbox.reset(id)` | `desktop_sandbox_reset` | no | `id: string` | Erase a sandbox's stored data and workspace folder but keep it listed. The open sandbox is refused. |
| `sandbox.url(id)` |  | yes | `id: string` | The URL that opens a sandbox. |
| `sandbox.switch(id)` | `desktop_sandbox_switch` | no | `id: string` | Reload the desktop into another sandbox and return it once it is up. Open windows of the current sandbox are saved by its session and restored when it is opened again. |
| `sandbox.picker()` |  | no |  | Reload the desktop into the sandbox picker. |
| `thebird.list()` |  | yes |  | The thebird interfaces. |
| `thebird.open(id)` |  | no | `id: string` | Open a thebird interface's desktop window. |
| `thebird.close(id)` |  | no | `id: string` | Close a thebird interface's desktop window. |
| `thebird.notifyEcho(title, body)` |  | no | `title: string`, `body: string` | Ask thebird to echo a notification. |
| `craftUrls()` |  | yes |  | The craft build URL per app. |
| `craftSwitch(id)` |  | no | `id: string` | Switch the craft apps to a version. |
| `craftAttach(loader)` |  | no | `loader: object` | Attach a craft loader. |
| `craftOpen(id)` |  | no | `id: string` | Open a craft app and return its build URL. |
| `craftTool(action, app?)` | `thebird_craft` | no | `action: list/status/load/open/switch/native-tools`, `app?: string` | The thebird-almostnode agent tool thebird_craft: action list, status, load, open, switch or native-tools for a craft app. |
| `craftCall(id, method, ...args?)` |  | no | `id: string`, `method: string`, `...args?: array` | Call a craft app's control API (commands, execute, docInspect, uiInspect, screenshot, request), opening and waiting for the app when needed. |
| `craftWindow(id, open?)` |  | no | `id: string`, `open?: boolean` | A craft app's desktop window for an agent running in this page: its frame, focus, and capture of the files the app saves. Opens the window unless open is false. |
| MCP only | `<app>_commands` | yes |  | List the commands of <app> (opens its desktop window and loads the app when needed). |
| MCP only | `<app>_execute` | no | `id: string`, `params?: object` | Run a <app> command by id with params; ids come from <app>_commands. |
| MCP only | `<app>_inspect` | yes | `ui?: boolean` | Inspect the open <app> document, or its user interface when ui is true. |
| `vfs.list(path)`, `fs.list(path)` |  | yes | `path: string` | List a directory of the desktop file system. |
| `vfs.exists(path)`, `fs.exists(path)` |  | yes | `path: string` | Whether a path exists in the desktop file system. |
| `vfs.read(path)` |  | yes | `path: string` | Read a file from the desktop file system. |
| `vfs.write(path, content)` |  | no | `path: string`, `content: string` | Write a file in the desktop file system. |
| `vfs.remove(path)` |  | no | `path: string` | Remove a path from the desktop file system. |
| `fs.scan()` |  | yes |  | Scan the workspace and list its paths. |
| `fs.size(path)` |  | yes | `path: string` | The size of a file in the desktop file system. |
| `fs.readText(path)` |  | yes | `path: string` | Read a file as text. |
| `fs.writeText(path, text)` |  | no | `path: string`, `text: string` | Write a file from text; resolves true. |
| `fs.openPath(path)` |  | no | `path: string` | Open a path in the app for its type; true when one opened. |
| `settings.get(channel, path)` |  | yes | `channel: string`, `path: string` | A setting's value by channel and path. |
| `settings.set(channel, path, value)` |  | no | `channel: string`, `path: string`, `value: undefined` | Set a setting by channel and path. |
| `settings.reset()` |  | no |  | Reset every setting to its sampled value. |
| `settings.channels()` |  | yes |  | The settings channel names. |
| `settings.rows(channel)` |  | yes | `channel: string` | A settings channel's rows. |
| `events.catalog()` | `desktop_events_catalog` | yes |  | The desktop event sources an agent can subscribe to, with each source's value and an example trigger ({ type, match }). |
| `events.recent(limit?)` | `desktop_events_recent` | yes | `limit?: integer` | The most recent desktop events ({ seq, type, value, at }), newest last. |
| `events.when(trigger, action)` | `desktop_events_when` | no | `trigger: object`, `action: object` | When a desktop event arrives ({ type, match }: match is a substring of the event value), run an action: { do: "open" } opens the event value as a path in its app, { do: "notify", text } shows a notification ("{value}" in text is replaced by the event value). Returns the rule id. |
| `events.rules()` | `desktop_events_rules` | yes |  | The active event rules ({ id, trigger, action }). |
| `events.off(id)` | `desktop_events_off` | no | `id: integer` | Remove an event rule by id. |
| `eventEmit(type, value?)` |  | no | `type: string`, `value?: string` | Emit an mcp.call event with a value; any other type is refused. |
| MCP only | `desktop_open` | no |  | Open the desktop in a browser session (done automatically by other tools). |
| MCP only | `desktop_screenshot` | yes |  | Screenshot of the whole desktop as PNG. |
| MCP only | `desktop_window_screenshot` | yes | `id: integer` | Screenshot of one window as PNG. |
| MCP only | `desktop_click` | no | `x: integer`, `y: integer`, `window?: integer`, `count?: integer`, `inFrame?: boolean` | Click at desktop coordinates, or at coordinates inside a window when window is given; count 2 double-clicks. |
| MCP only | `desktop_type` | no | `text: string`, `window?: integer` | Type text into the focused element, or into a window when window is given (the window is focused first). |
| MCP only | `desktop_key` | no | `key: string`, `window?: integer` | Press a key or chord, e.g. Enter, Control+Alt+t; sent to a window when window is given. |

`<app>` is one of cadcraft, deckcraft, designcraft, effectcraft, figcraft, filmcraft, gridcraft, lightcraft, pdfcraft, photocraft, soundcraft, vectorcraft, wordcraft.

## MCP resources

| URI | Read through | Description |
| --- | --- | --- |
| `desktop://windows` | `windows` | Open windows |
| `desktop://apps` | `apps` | Launcher registry |
| `desktop://notifications` | `notifications` | Notifications shown on the desktop, including craft loader events |
| `desktop://craft` | `craft` | Artcraft apps: version in use, version offered, download state |
| `desktop://interfaces` | `thebird.interfaces` | Interfaces thebird-almostnode has registered (panels, webservers, terminals) and whether each has a desktop window |
| `desktop://settings` | `settings.overridden` | Settings changed from the sampled desktop values, by channel |
