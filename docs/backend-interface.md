# Backend interface (thebird-almostnode)

web-xfce is a static page. The backend is thebird-almostnode, served from `backend.url` in web/config/apps.json (`{backend}` placeholders are resolved by the `backend` row of web/js/hosts.mjs, see [hosts.md](hosts.md)).

## Terminals and windows
- Thebird terminal: `{backend}/` opened in an iframe window; `options.run` opens it with a command.
- Typing and reading go through the desktop itself (MCP desktop_type / desktop_read_window frameText), no backend hook needed.

## Craft loader
`THEBIRD_CRAFT_LOADER` on the hidden backend frame; see docs/craft-loader-contract.md. web/js/craft-loader.mjs follows the backend page's isolation reload.

## Desktop bridge (postMessage, `thebirdDesktop: 1`)
From thebird to the desktop (web/js/thebird-host.mjs):
- `interface.registered|updated|removed` with `{interface:{id,kind,title,html?,url?}}`: kinds panel (srcdoc window, hot reload on updated), webserver (Web Browser window at url), terminal (focus the Thebird window), craft.
- `window.opened|focused|closed` with `{id}`: opens, focuses or closes the desktop window for that interface.
- `notify` with `{notification:{title,body}}`: shown as a desktop notification.
From the desktop to thebird, each answered with `{type:"reply",replyTo,ok,result}`: `list`, `notify`, `close` (sent when the user closes an interface window), `open`.

## Desktop session
Windows, geometry, workspace, folder, address and interface windows are saved to localStorage `web-xfce:session:v1` and restored on load. Interface windows return once thebird registers the interface again.

## Witnesses
test/stage4-hosted.test.mjs (interfaces and session), test/e2e-hosted.mjs (stage 6, MCP only, screenshots in docs/e2e).
