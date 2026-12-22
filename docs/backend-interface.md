# Backend interface (thebird-almostnode)

web-xfce is a static page. The backend is thebird-almostnode, served from `backend.url` in web/config/apps.json (`{backend}` placeholders are resolved by the `backend` row of web/js/hosts.mjs, see [hosts.md](hosts.md)).

## Terminals and windows
- Thebird terminal: the Terminal window is a view of the desktop's one engine frame (the frame is laid over the window body, see [freddie-host.md](freddie-host.md#the-terminal-window-seats-the-engine-frame)), so opening it does not restart the environment; `options.run` and a second Terminal window open an iframe of their own.
- Typing and reading go through the desktop itself (MCP desktop_type / desktop_read_window frameText), no backend hook needed.

## Craft loader
`THEBIRD_CRAFT_LOADER` on the hidden backend frame; see docs/craft-loader-contract.md. web/js/craft-loader.mjs follows the backend page's isolation reload.

## Desktop bridge (postMessage, `thebirdDesktop: 1`)
From thebird to the desktop (web/js/thebird-host.mjs):
- `interface.registered|updated|removed` with `{interface:{id,kind,title,html?,url?}}`: kinds panel (srcdoc window, hot reload on updated), webserver (Web Browser window at url), terminal (focus the Thebird window), craft.
- `window.opened|focused|closed` with `{id}`: opens, focuses or closes the desktop window for that interface.
- `notify` with `{notification:{title,body}}`: shown as a desktop notification.
- `files.changed`: the desktop lists `/workspace` again ([workspace-files.md](workspace-files.md)).
From the desktop to thebird, each answered with `{type:"reply",replyTo,ok,result}`: `list`, `notify`, `close` (sent when the user closes an interface window; for a `port:<n>` interface it stops the server), `open`.

## Servers app
Hosted servers are listed by a desktop app, `servers` (name Servers, icon on the desktop and entry in the Applications menu, `kind: "servers"` in web/config/apps.json, `openServers` in web/js/launcher.mjs). It lists the thebird interfaces of kind `webserver` with their title and url and updates on every `change` of the interface registry (web/js/thebird-host.mjs). Nothing is registered by hand: thebird announces each listening server (`port:<n>`) by itself, and the existing auto-open puts it in a Web Browser window. **Open** opens (or raises) that Web Browser window; **Stop** sends the `close` command for the interface, which thebird answers by stopping the server, and the row goes when thebird sends `interface.removed`. With no server the window shows an empty-state line. Witness: test/servers.test.mjs.

## Linux Desktop app
`linux` in web/config/apps.json shows the windows of the Linux machine's programs (`?embed=panel:windows`, thebird docs/linux.md), with a button that starts the real XFCE. The interface `panel:windows` opens the same window. thebird's frames may use the microphone, the camera, serial ports, USB and Bluetooth (`THEBIRD_ALLOW` in web/js/engine-frame.mjs). Inside web-xfce the machine has one processor, because web-xfce is not cross-origin isolated, so XFCE takes about a minute to start; thebird in a tab of its own has up to four.

## Desktop session
Windows, geometry, workspace, folder, address and interface windows are saved to localStorage `web-xfce:session:v1` and restored on load. Interface windows return once thebird registers the interface again.

## Witnesses
test/stage4-hosted.test.mjs (interfaces and session), test/servers.test.mjs (the Servers app), test/e2e-hosted.mjs (stage 6, MCP only, screenshots in docs/e2e).
