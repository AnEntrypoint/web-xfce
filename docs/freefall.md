# Freefall

The desktop is a [Freefall](https://github.com/walidboulanouar/freefall) client: agents see its windows and drive them with a pointer and keyboard of their own. Freefall's brain is the upstream program translated to JavaScript, run by the thebird page in the Terminal engine; the desktop plays the part the native client plays on a computer. Nothing is installed.

## Use

- **Applications → Freefall** shows the state, sets what agents may do and takes a task. The panel shows a Freefall button while the brain runs; while it works the button reads “Working · Stop” and stops it.
- gm, Freddie and the `desktop` command in the Terminal use the same desktop (`observe`, `act`, `run_task`, `tasks`, `stop`).
- Esc twice stops everything.

| Mode | What it does |
|---|---|
| Dry run | nothing is pressed or typed |
| Act (default) | the agent acts with its own pointer; yours stays yours |
| Drive | asked for before it starts; your input interrupts it |

Freefall's safety check asks on the desktop before it sends, deletes or pays, before Return runs a line in a terminal, and when it cannot tell what a line would do. A question nobody answers in time is refused.

## What an agent may read but not operate

The terminal agent's "gm asks" box, the Terminal's settings panel, and in Freddie the message box (which holds messages, approvals, questions and the permission mode), settings and pop-ups. An agent cannot answer for the person or change what it is allowed to do. The list is `THE_PERSONS` in `web/js/freefall/input.mjs`.

Freefall's own window is left out of the agent's screenshot and element list, and its pointer passes through it. Freefall's questions refuse both its pointer and its keyboard, and their buttons answer only to real input.

## Reach and limits

- Agents reach the desktop's own page and every frame on its origin. On the hosted site that includes the Terminal, Freddie and the craft apps; a development server with thebird on another origin shows their windows blank.
- The screenshot is a rendering of the DOM, one frame at a time, by `modern-screenshot` (vendored by `scripts/vendor-screenshot.mjs`). A craft app paints on a WebGL canvas that cannot be read back, so its own `screenshot` call is drawn over it. Frames from other origins, cross-origin images and other canvases that do not keep their picture come out blank. "Use the real screen" in the Freefall window switches to the browser's screen capture, which asks you first.
- Password fields are blacked out in screenshots and take text only after you allow it.

## How it connects

`postMessage` with the tag `freefall-seat`, heard only from frames the desktop made for the backend page, at that frame's origin (`web/js/freefall/seats.mjs`). The engine sends `ready`, `wanted`, `status`, `open`, `message`, `closed` and `look`; the desktop sends `connect`, `send`, `disconnect` and `looked`. `send` and `message` carry Freefall's client protocol v1. `look` asks for a fresh screenshot before the brain answers `observe`, `act` or `run_task`.

| File in `web/js/freefall/` | Holds |
|---|---|
| `host.mjs` | the connection, modes, stop keys and the hooks into the desktop |
| `client.mjs` | the client side of the protocol |
| `screen.mjs` | the screenshot, the element list, hit tests and focus |
| `input.mjs` | pointer and keyboard |
| `ui.mjs` | the Freefall window, the consent dialog, the agent's pointer and drawings |
