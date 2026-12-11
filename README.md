# web-xfce

A buildless web desktop in the XFCE layout (bottom panel with an Applications menu, task list and clock, window manager with drag, resize, maximize, minimize and close, desktop icons, and a context menu), plus an X protocol bridge that streams native X11 apps into windows in the browser.

Structure and interaction patterns follow HeyPuter/puter's GUI (src/gui/src/UI: window chrome, desktop icons and context menus). The code here is new and does not copy Puter's files. Puter is AGPL-3.0, so any code copied from it later would carry that license.

## Run

    npm install
    npm run x:fetch      # apt-get download + dpkg -x of Xvfb, x11vnc, libvncserver and noVNC into .xroot/ and web/vendor/novnc/
    npm start            # http://127.0.0.1:8800

Environment: PORT (8800), HOST (127.0.0.1), THEBIRD_URL (http://127.0.0.1:4173, the thebird web host's DEFAULT_PORT).

Browser test: start the server, then npm run test:e2e. CHROME_BIN selects the Chromium (default /data/cache/bin/chromium, the open-source Chromium; Google Chrome is not allowed here); PLAYWRIGHT_CORE selects a playwright-core entry point.

## Layout

- server/main.mjs: static files, JSON API, and the WebSocket-to-VNC bridge on /x/<id>.
- server/displays.mjs: starts and stops an X display per native app: Xvfb on :100 to :199, x11vnc on 127.0.0.1:25900+N, and the app itself with DISPLAY set.
- config/apps.json: the app registry. kind "web" opens an iframe (thebird's /sites/<id>/ apps); kind "x" launches a whitelisted command over X. Clients never pass a command.
- web/js: ES modules, no bundler. main.mjs boots; wm.mjs and window.mjs are the window manager; panel.mjs, desktop.mjs, popup.mjs, launcher.mjs and api.mjs do the rest.
- web/vendor/novnc: noVNC 1.6.0 core ESM (MPL-2.0), copied from Ubuntu's novnc package.

## X protocol path

Each native X app gets its own X server sized to its window. x11vnc exports that server's framebuffer using XDAMAGE, so only changed rectangles are sent, and the browser client (noVNC) draws them and scales to fit the window. The session ends when the app exits, the window closes, or no client has been attached for 30 s.

Why this design: it needs no root (the X server and VNC packages are unpacked from apt into the project), and it uses the existing damage-tracking encoder rather than per-frame capture. The cost is that each app is shown as its whole screen, not window by window. Per-window forwarding (xpra, or GTK Broadway) would send less data when several windows share a display; that is the upgrade path if it matters.

Web apps are cheaper still: an iframe of thebird's /sites/<id>/ costs no pixel stream. gridcraft, wordcraft and pdfcraft are registered that way. The craft CLIs in /data/workspace/ac do not link libX11, libxcb, libGL, GTK or Qt, so none of them needs the X path today. Use kind "x" for any native app that does.

## Edge processes (real X11 over Wisp)

Processes inside edgejs reach an X display over the thebird Wisp proxy. The display is a real Xvfb listening on TCP port 6000+N with MIT-MAGIC-COOKIE-1 authentication; the cookie comes back from POST /api/displays.

The edge sandbox cannot reach its own loopback, so the client uses the host's LAN address (the xDisplay field, e.g. 192.168.1.5:100). thebird must allow exactly those ports for the host's own addresses:

    THEBIRD_WISP_ALLOW_LOCAL_PORTS=6100-6199 (set where thebird runs)

Without it the connection is refused with write EIO. Run the checks:

    npm run test:x        # X client against Xvfb directly
    npm run test:edge-x   # the same client inside edgejs, through Wisp (needs ../thebird and Chromium)

The client is xclient/xclient.cjs: connection setup, CreateWindow, MapWindow, CreateGC, PolyFillRectangle, GetImage, with a watchdog. It runs under host Node and under the edge runtime unchanged.

## Verified

- Xvfb plus x11vnc on a display answers the RFB 003.008 greeting, and the WebSocket bridge carries it as binary frames.
- POST /api/displays creates a display, DELETE tears it down and removes the X socket, and the session list empties.
- test/e2e.mjs in headless Chromium: six icons render, a double-click on Clock (X) opens a window whose canvas is scaled to the body, the window closes, no displays remain, and the page logs no errors.
- xfce4-terminal runs on a display from the registry (it logs "caught signal: 15" when the session ends).

## Not verified

- Embedding thebird in the iframe: the thebird host was not running during the tests, so the Thebird window showed a connection error. Check X-Frame-Options and frame-ancestors on the thebird responses.
- agent-desktop on this machine: its accessibility bus fails with "Failed to query AppArmor policy: Read-only file system", so it could not observe the XFCE session. The layout is based on Puter and XFCE conventions, not on an observation of this session.

## Limits

- The server has no authentication. It listens on 127.0.0.1; keep it there unless a proxy in front adds auth.
- X apps run only from config/apps.json. To add one, put its command in the registry. A runtime registration endpoint would let thebird add apps, but it would need the same allowlist rule.
