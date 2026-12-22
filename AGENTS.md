# web-xfce

A static page that forwards to the desktop of thebird-almostnode. [README.md](README.md) says what each file does.

- What the desktop shows or does changes in thebird-almostnode, never here.
- There is no build: `web/` is deployed as it is.
- Keep `web/sw.js` at its path. A browser that had the old desktop asks for it at its next visit, however late, and shows the old desktop until it gets it.
- Never delete data of the old desktop: only its caches, `xfce-*`, go. The origin is shared with thebird-almostnode.
- Run `npm test` after a change to `web/`.
