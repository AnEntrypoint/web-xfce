# web-xfce

https://anentrypoint.github.io/web-xfce/ forwards to the desktop at https://anentrypoint.github.io/thebird-almostnode/, which [thebird-almostnode](https://github.com/AnEntrypoint/thebird-almostnode) builds. There is no desktop in this repository any more.

- `web/index.html` forwards a visitor. `?sandbox=<name>` goes along, every other parameter is dropped.
- `web/sw.js` takes the place of the service worker that the old desktop installed. It deletes the caches of that desktop (`xfce-*`), unregisters itself and sends the open tabs to the new page.
- `web/forward.js` holds the address for both.

What the old desktop kept in the browser (localStorage and the origin private file system) stays there. [Where it is](https://github.com/AnEntrypoint/web-xfce/blob/2f8d158/docs/sandboxes.md#storage).

## Test

    npm ci
    npm test

The test installs the old worker in Chromium (`/usr/bin/chromium`, or `CHROME_BIN`), then visits the new files. It reads the old worker from the git history, so it needs a clone that is not shallow.

A push to `main` deploys `web/` as it is.
