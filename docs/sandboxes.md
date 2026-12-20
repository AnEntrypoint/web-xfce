# Sandboxes

A sandbox is a named, independent desktop. When web-xfce starts it shows a start screen where you pick one, create more, and browse them as a grid or a list. Each sandbox has its own windows and session, settings, virtual file system, bookmarks, wallpaper, brightness, trash origins and thebird workspace (an OPFS folder). Opening a sandbox boots the desktop on that data; nothing is shared between sandboxes except what is listed under Limits.

![Sandbox picker, grid view](sandboxes-grid.png)

![Sandbox picker, list view](sandboxes-list.png)

## Picker

- Shown before the desktop boots on every start, unless the URL carries `?sandbox=<id>`.
- Grid and list views share one toggle. The choice is remembered for the browser, not per sandbox (`web-xfce:sandbox-view:v1`).
- New sandbox: a name field with a suggested name (`Sandbox 1`, `Sandbox 2`, ...). Names are unique, case-insensitive, 1 to 40 characters. Creating does not open it.
- Rename: unique names only; the id never changes.
- Delete: asks first, then removes the sandbox's localStorage keys and its OPFS folders (workspace and Freddie) and drops it from the registry.
- `Default` cannot be deleted. It offers Reset instead, which asks first and erases its data and workspace folder but keeps it listed.
- Keyboard: arrows move between sandboxes (up and down follow the grid columns), Home and End jump, Enter opens, F2 renames, Delete deletes or resets, Escape closes a dialog. Dialogs trap Tab and return focus. The list is a `ul` of buttons with accessible names such as "Open sandbox Alpha"; notices are in an `aria-live` region.
- Opening a sandbox records `lastOpened`, adds `?sandbox=<id>` to the URL with `history.replaceState` and continues booting in the same page. `main.mjs` awaits the picker at the top, so every module reads storage only after the sandbox is chosen and no state leaks between sandboxes.
- Switching sandboxes reloads the page without `?sandbox=` (Applications menu, session menu, and the sandbox button in the top panel). A reload with the parameter present stays in that sandbox.

## URL parameter

| URL | Result |
| --- | --- |
| `/` | picker |
| `/?sandbox=<id>` for a known id (including `default`) | that sandbox, no picker |
| `/?sandbox=<id>` for an id that does not exist in this browser | picker with a notice, nothing is created |
| `/?sandbox=` or an id that is not 1 to 40 letters, digits or dashes | picker with a notice, nothing is created |

Other parameters (`?backend=`, `?freddie=`) pass through. Tests and shareable links use `?sandbox=default` to skip the picker.

## Storage

The registry is `web-xfce:sandboxes:v1`, a JSON array of `{ id, name, created, lastOpened, color, icon }`. `Default` is always present; its `created` is `null` because it predates the registry. Ids are a slug of the name plus four random characters, matching `[A-Za-z0-9-]{1,40}`.

`default` keeps today's unprefixed keys so existing users find their desktop under the name Default and nothing migrates. Every other sandbox uses `web-xfce:sb:<id>:<key>`.

| Data | Key for `default` | Key for sandbox `<id>` |
| --- | --- | --- |
| Windows and session | `web-xfce:session:v1` | `web-xfce:sb:<id>:web-xfce:session:v1` |
| Settings overrides | `web-xfce:settings:v1` | `web-xfce:sb:<id>:web-xfce:settings:v1` |
| Virtual file system | `web-xfce:vfs:v1` | `web-xfce:sb:<id>:web-xfce:vfs:v1` |
| Workspace trash origins | `web-xfce:workspace-trash:v1` | `web-xfce:sb:<id>:web-xfce:workspace-trash:v1` |
| Browser bookmarks | `web-xfce:bookmarks` | `web-xfce:sb:<id>:web-xfce:bookmarks` |
| Brightness | `web-xfce:brightness` | `web-xfce:sb:<id>:web-xfce:brightness` |
| Wallpaper | `wallpaper` | `web-xfce:sb:<id>:wallpaper` |
| Workspace folder (OPFS) | `thebird-workspace` | `thebird-workspace--<id>` |
| Freddie sessions, workspaces, settings (OPFS) | `thebird-freddie` | `thebird-freddie--<id>` |

All of it goes through `web/js/sandbox.mjs`: `KEYS` names the scoped keys, `storage` is a `getItem`/`setItem`/`removeItem` object bound to the open sandbox, `opfsRoot()` returns the workspace folder, and `keyFor`, `opfsName` and `list`/`create`/`rename`/`remove`/`reset` implement the naming and the registry. Call sites (session, settings, vfs, desktop, shell, launcher, workspace-fs) use those and never build a prefix themselves. Add a new per-sandbox key by adding it to `KEYS`; Reset of `default` erases exactly the keys in `KEYS`, and deleting another sandbox erases every key with its prefix.

## Thebird coupling

thebird's file system mounts the OPFS folder `thebird-workspace`. The thebird page now reads `?sandbox=<id>`:

- no parameter or `default`: `thebird-workspace`, unchanged;
- another id: `thebird-workspace--<id>`;
- an id that is not 1 to 40 letters, digits or dashes fails the page loudly instead of falling back, so a bad id can neither escape the folder nor silently land in the default workspace.

The parameter is carried to everything that mounts the file system: the shell worker URL (the worker has its own location), the embedded terminal and panel pages (`?embed=term`, `?embed=panel:<name>`). web-xfce adds `sandbox=<id>` to every URL it opens on the backend's origin through `backend.scope()` (the `scoped` row of `web/js/hosts.mjs`, [hosts.md](hosts.md)): app and terminal windows (`appUrl`, `terminalUrl`), the hidden craft loader frame (`rootUrl`), and interface URLs reported by thebird (terminal windows and panels). It passes `sandbox=default` for the default sandbox, which older thebird builds ignore.

web-xfce's own `WorkspaceFs` reads the same folder when thebird and the desktop share an origin (the Pages deployment); when they do not, the desktop's view of `/workspace` is its own origin's folder of the same name, separate from thebird's.

## Scripting

`window.webxfce.sandbox` has `current()`, `list()`, `create(name)`, `rename(id, name)`, `remove(id)`, `reset(id)`, `url(id)`, `switch(id)` (reloads into that sandbox, returns `{ switching, url }`) and `picker()` (reloads to the picker). `remove` and `reset` refuse the sandbox that is open in this tab and `remove` refuses `default`. The MCP server exposes `desktop_sandbox_current`, `_list`, `_create`, `_rename`, `_delete`, `_reset` and `_switch`; its browser opens `DESKTOP_URL` with `?sandbox=` taken from the URL or `DESKTOP_SANDBOX` (default `default`).

## Tests

`npm run test:sandbox` drives the real page: the picker on `/`, creating and rejecting names, grid/list toggle and its persistence, keyboard, isolation of VFS, wallpaper, bookmarks, brightness, settings, session and workspace folder between `Default`, `Alpha` and `Beta`, rename, delete and reset, `?sandbox=` handling and invalid ids. `SANDBOX_SHOTS=1` regenerates the two screenshots above (device scale factor 2).

`THEBIRD_URL=http://127.0.0.1:4173 npm run test:sandbox-thebird` embeds a served thebird build and checks, inside the thebird frame, that its file system uses `thebird-workspace--<id>`, that the original folder is untouched, and that the terminal, craft loader and window URLs carry the parameter. Serve thebird's built site with its `scripts/serve-web-host.mjs`.

## Limits

- Provider settings and other thebird state outside the workspace folder (for example the model provider and key in the thebird page's own storage) are shared by all sandboxes. Only the workspace and Freddie folders are split.
- The sandboxes are not a security boundary: they share one origin, so a page in one sandbox can read the others' localStorage and OPFS.
- Deleting or resetting a sandbox that another tab has open removes its data under that tab; that tab keeps writing until reloaded. Only the tab that shows the picker is protected from deleting itself.
- Freddie runs in one tab per sandbox (thebird holds its store under a Web Lock). Each desktop tab holds a shared Web Lock `web-xfce:open:<id>`, so the picker marks sandboxes "Open in another tab", and a desktop opened on a sandbox another tab already shows says so in a notification that stays until dismissed, with "Switch sandbox…". When that tab's Freddie window waits because the other tab holds Freddie, or Freddie moves to another tab, a second notification offers "Use Freddie here" ([freddie-host.md](freddie-host.md#one-tab-per-sandbox)).
- The registry lives in localStorage, so clearing site data removes the list and the sandboxes' data together; an OPFS folder whose registry entry is lost is not found again.
- Hosted tests (`*-hosted.test.mjs`) open `?sandbox=default`; they target the deployed site and were not run when this was written.
