# Named hosts

web/js/hosts.mjs is the one place web-xfce learns where a named host lives. A host is a row of `HOSTS`; `createHosts(config)` (called once in web/js/main.mjs with the result of `loadConfig()`) returns `{backend, freddie}`, each derived from its row and its block of web/config/apps.json.

| Row field | Meaning | backend | freddie |
|---|---|---|---|
| (key) | the config block and the host name | `backend` | `freddie` |
| `placeholder` | replaced by the host's `url` in app URLs | `{backend}` | `{freddie}` |
| `query` | loopback-only override: `?<query>=<url>` on a loopback page, to a loopback address | `?backend=` | `?freddie=` |
| `override` | config merged in when the override applies | none | `{mode: "server"}` |
| `scoped` | URLs on the host's origin carry `sandbox=<id>` (`scope`) | yes | no |
| `home` | the URL of an app that names none | none | `{freddie}/` |
| `probeMs` | gives the host `reachable()`, a `no-cors` fetch of its root that times out | none | 2500 |
| `extend` | the fields only this host has | `kind`, `terminalUrl(command)` | `inPage`, `uiUrl`, `start`, `prewarm` (`open` or `idle`, [freddie-host.md](freddie-host.md#warm-start-freddieprewarm)) |

Every host has `url` (no trailing slash), `origin` (`null` without a url), `resolve(text)`, `scope(href)` (identity unless `scoped`), `appUrl(app, query)` (`scope(resolve(app.url ?? home) + query)`) and `rootUrl()`. A new host is a new row: no new module.

`createHost(name, config, {sandbox, base})` builds one host without the override rules; `test/hosts.test.mjs` covers the rows.
