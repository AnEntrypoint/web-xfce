# Agent events: desktop sources (stage 3)

The desktop emits typed events, each `{ type, value }` (web/js/agent-events.mjs). The source table is walked by gm-lib's `defineSources` and the rule matcher is its `matchesTrigger`, vendored as web/vendor/gm-events/event-sources.js by `node scripts/vendor-gm-events.mjs` (the pin is in its manifest.json; `--verify` checks the file against the pinned gm-lib commit). That is the shape gm-lib's event trigger takes (gm-lib's scheduler `emit({ type, value })`, with `match` a substring of `value`), so the sink can be the agent's bus once gm-lib's bus lands.

| Source | Emitted when | Value |
|---|---|---|
| window.opened | a desktop window opens | its title |
| window.focused | the active window changes | its title |
| window.closed | a window closes | its title |
| workspace.switched | the current workspace changes | index, 0-based |
| notification | a desktop notification is shown | its text |
| clipboard.changed | the user copies or cuts text on the desktop | the text, at most 240 characters |
| shortcut.pressed | a bound keyboard shortcut runs | chord, e.g. Control+Alt+Right |
| file.created | a file or folder appears in the desktop file system (including /workspace), restores from the trash included | its path |
| file.removed | one disappears, moves to the trash included | its path |
| icon.launched | a desktop icon is double-clicked | the app id |
| mcp.call | an MCP tool is called on the desktop | the tool name |

Paths inside the trash (`/.trash`, `/workspace/.trash`) emit neither file event, so emptying the trash is silent.

Desktop API: `events.catalog()`, `events.recent(n)`. MCP: `desktop_events_catalog`, `desktop_events_recent`; each MCP tool call also emits `mcp.call`.

## Rules: the desktop's own subscription

`events.when(trigger, action)` subscribes to the ring's emit path (`createAgentEvents().when`): `trigger` is `{ type, match }` with `match` a substring of the event value (gm-lib's trigger shape), `action` is a function or one of two declarative actions, which is what MCP can send:

| Action | Does |
|---|---|
| `{ do: "open" }` | opens the event value as a path in its app (`launcher.openPath`), so a `.docx` goes to WordCraft |
| `{ do: "notify", text }` | shows a desktop notification, `{value}` in `text` replaced by the event value |

`events.when` returns the rule id; `events.rules()` lists `{ id, trigger, action }`; `events.off(id)` removes one. MCP: `desktop_events_when`, `desktop_events_rules`, `desktop_events_off`. A notification the rule shows is itself a `notification` event.

## Witness

test/agent-events-hosted.test.mjs (docs/agent-events.json): every source fires with its value; the catalogue lists every source with an example trigger; events read over MCP.

### The two examples, run on the real desktop page (2026-12-13)

Run on a local desktop: `node server/main.mjs` served the desktop, and the same page was also loaded at `http://127.0.0.1:8791/xfce/?backend=http://127.0.0.1:8791/` from a local thebird web host (its built site with the desktop's `web/` copied to `/xfce/`) so the page and its craft loader share an origin as on the hosted site. Driven by Playwright through `window.webxfce` and the MCP client, `BASE_URL` set to that page, `CHROME_BIN=/usr/bin/chromium`. All 28 checks in docs/agent-events.json were true.

**File appears in Documents, open in WordCraft.** Rule `events.when({ type: "file.created", match: "/home/user/Documents/" }, { do: "open" })`.

- A `.docx` written to `/home/user/Pictures/` opened no WordCraft window (`openRuleIgnoresOtherFolders`).
- `vfs.write("/home/user/Documents/report.docx", ...)` produced, in order: `file.created /home/user/Documents/report.docx`, `window.opened Document`, `window.focused Document`. The window's title became `WordCraft — report.docx` and `craftDocument` read `{ path: "/home/user/Documents/report.docx", ready: true, hostBridge: true, opened: 1 }`: the app was loaded, said ready, and received the file.
- After `events.off(rule)`, a second `.docx` in Documents opened nothing.

**Window closes, notify me.** Rule `events.when({ type: "window.closed", match: "Text Editor" }, { do: "notify", text: "{value} was closed" })`.

- Closing Task Manager added no notification.
- Closing Text Editor produced `window.closed Text Editor` then `notification Text Editor was closed`; the text is in `notifications()` and in the on-screen toasts.

MCP: `desktop_events_when` returned a rule id, `desktop_events_rules` listed it, `desktop_events_off` removed it and the list was empty.

**What was not run.** gm-lib's event bus is not wired in-page: the two rules above are the desktop's own subscription (`events.when`), not an agent's gm trigger, and no gm session registered or received them. The WordCraft in this run was a stand-in build mirrored by the local thebird host (it speaks the same ready and open messages and shows the file's bytes), not the 13-app mirror's real WordCraft, which this offline run did not download. Both examples were not run against the deployed site.

## Not yet

- gm-lib's bus (on/off/list, run-code and notify actions, firing log, rate limits) is not in the gm-lib version thebird-almostnode pins (9655f27). gm-lib's scheduler with event jobs is in newer commits (ce8f8aa), but thebird does not yet emit into it. The sink (`setSink`) is where it would attach.
- The two examples in specs/agent-events.md run on the desktop's own `events.when` rules, not through the bus.
