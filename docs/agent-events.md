# Agent events: desktop sources (stage 3)

The desktop emits typed events, each `{ type, value }` (web/js/agent-events.mjs). That is the shape gm-lib's event trigger takes (gm-lib's scheduler `emit({ type, value })`, with `match` a substring of `value`), so the sink can be the agent's bus once gm-lib's bus lands.

| Source | Emitted when | Value |
|---|---|---|
| window.opened | a desktop window opens | its title |
| window.focused | the active window changes | its title |
| window.closed | a window closes | its title |
| workspace.switched | the current workspace changes | index, 0-based |
| notification | a desktop notification is shown | its text |
| clipboard.changed | the user copies or cuts text on the desktop | the text, at most 240 characters |
| shortcut.pressed | a bound keyboard shortcut runs | chord, e.g. Control+Alt+Right |
| file.created | a file or folder appears in the desktop file system (including /workspace) | its path |
| file.removed | one disappears | its path |
| icon.launched | a desktop icon is double-clicked | the app id |
| mcp.call | an MCP tool is called on the desktop | the tool name |

Desktop API: `events.catalog()`, `events.recent(n)`. MCP: `desktop_events_catalog`, `desktop_events_recent`; each MCP tool call also emits `mcp.call`.

## Witness

test/agent-events-hosted.test.mjs (docs/agent-events.json): every source fires with its value; the catalogue lists every source with an example trigger; events read over MCP.

## Not yet

- gm-lib's bus (on/off/list, run-code and notify actions, firing log, rate limits) is not in the gm-lib version thebird-almostnode pins (9655f27). gm-lib's scheduler with event jobs is in newer commits (ce8f8aa), but thebird does not yet emit into it.
- So the two examples in specs/agent-events.md are not wired end to end: "when a file appears in Documents, open it in WordCraft" and "when a window closes, notify me" need the bus and thebird's emit path. The sources and their values are witnessed; the actions they would run (open a file in its app, notify) are the desktop's existing openFile and notify paths.
