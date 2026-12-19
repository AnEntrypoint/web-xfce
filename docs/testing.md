# Testing

Every test is one `scenario` over the shared kit in `test/kit/`; a test file is only its checks.

```js
import { scenario } from "./kit/kit.mjs";

await scenario("name", { query: "sandbox=default", verdict: { opened: true } }, async ({ page, check, results, wins }) => {
  check("opened", (await wins()).length === 1, "detail");
  results.extra = "ungraded data";
});
```

A check passes only when its value is `=== true`; the run prints the results object as JSON, then `ALL n CHECKS PASSED` or `FAILED: ids`, and exits 0 or 1. `check(["a","b"], ok)` grades a parity row under several ids. Plain `results.x = ...` assignments and `note(key, value)` are ungraded data.

## Scenario options

`serve` (`"desktop"` local server, `"static"` local `web/`, or `null`; `BASE_URL` / `DESKTOP_URL` point at an existing site), `browser`, `boot`, `clear`, `query`, `settle`, `viewport`, `profile`, `before`, `need` (skip reason), `pageErrors`, `ignoreErrors`, `close`, `workspace`, `errorLimit`, `verdict` (key to expected value or predicate, graded as `ok`), `fail`, `finish`. The `parity(file)` preset covers the behaviour and parity tests and writes `web/parity/<file>.json`. The body also gets `mcp`, `relay`, `xdisplay`, `proc`, `run`, `defer` and the desktop driver helpers (`api`, `wins`, `titles`, `press`, `closeAll`, `opfs`, ...); see `test/kit/kit.mjs`.

## Running

- `npm run test:all-local` runs every locally runnable test (`test/kit/all.mjs`, `--skip a,b` to drop some, names to select); `npm run test:all` adds the hosted tests; `npm run test:dry` is the dry run below. The old per-test scripts still work.
- Needs Node 22 or later (the local suite gives the same results on 22 and 24; CI builds on 24 and only a Freddie checkout needs it), the repository's `playwright-core` (`npm install`; `PLAYWRIGHT_CORE` names another) and a Chromium (`CHROME_BIN`, default `/data/cache/bin/chromium` then `/usr/bin/chromium`). Servers pick the first free port in 4500-4599 (`PORT` for the first).
- Hosted tests target the deployed site; `KIT_SERVE=static` serves local `web/` instead.

| Variable | Effect |
| --- | --- |
| `KIT_DRY=1` | no browser, server, process or network: the body runs against stand-ins until it first fails on a non-reference error; only `ReferenceError` or `SyntaxError` fails. Catches typos and drift, proves nothing about behaviour |
| `KIT_ARTIFACTS=0` | do not write `web/parity/*.json` or `docs/*.json` artifacts |
| `KIT_SERVE=static` | serve local `web/` for hosted tests |
| `BASE_URL`, `DESKTOP_URL` | use an existing site instead of starting one |
| `PROFILE`, `DESKTOP_PROFILE` | persistent browser profile directory |
| `THEBIRD_DIR`, `THEBIRD_URL` | thebird checkout and live host for the thebird tests |
| `CHROME_BIN`, `PORT` | browser binary, first port |

A page opened without `?sandbox=` shows the sandbox picker and `window.webxfce` never appears, so the kit boots on `?sandbox=default`. A framed app (for example WordCraft) grabs keyboard focus about a second after it launches, and a grab after the test blurs it again; a test that sends keys after launching one calls `park()` first.
