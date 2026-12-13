// Desktop event sources for the agent. Each source emits { type, value }, the
// shape gm-lib's event trigger takes (scheduler.emit). The sink is whatever the
// agent core registers; until gm-lib's bus lands, events are kept in a ring the
// desktop API and the MCP server read.

export const SOURCES = [
  { type: "window.opened", value: "window title", fields: "title, appId", example: { type: "window.opened", match: "WordCraft" } },
  { type: "window.focused", value: "window title", fields: "title, appId", example: { type: "window.focused", match: "Thebird" } },
  { type: "window.closed", value: "window title", fields: "title, appId", example: { type: "window.closed", match: "Text Editor" } },
  { type: "workspace.switched", value: "workspace index (0-based) as text", fields: "index, name", example: { type: "workspace.switched", match: "2" } },
  { type: "notification", value: "notification text", fields: "text, app", example: { type: "notification", match: "Screenshot" } },
  { type: "clipboard.changed", value: "copied text, at most 240 characters", fields: "text", example: { type: "clipboard.changed", match: "todo" } },
  { type: "shortcut.pressed", value: "chord, for example Control+Alt+Right", fields: "chord", example: { type: "shortcut.pressed", match: "Control+Alt+Right" } },
  { type: "file.created", value: "path of the new file or folder", fields: "path", example: { type: "file.created", match: "/home/user/Documents/" } },
  { type: "file.removed", value: "path that disappeared", fields: "path", example: { type: "file.removed", match: "/workspace/" } },
  { type: "icon.launched", value: "launcher app id", fields: "app", example: { type: "icon.launched", match: "wordcraft" } },
  { type: "mcp.call", value: "MCP tool name", fields: "tool", example: { type: "mcp.call", match: "desktop_screenshot" } },
];

const KNOWN = new Set(SOURCES.map((source) => source.type));
const RING = 200;
const CLIP = 240;

export const createAgentEvents = ({ now = () => Date.now() } = {}) => {
  const listeners = new Set();
  const ring = [];
  let sink = null;
  let sequence = 0;

  const emit = (type, value = "") => {
    if (!KNOWN.has(type)) throw new Error("unknown event source " + type);
    const event = { seq: ++sequence, type, value: String(value).slice(0, CLIP), at: now() };
    ring.push(event);
    if (ring.length > RING) ring.shift();
    for (const listener of listeners) {
      try {
        listener(event);
      } catch {
        // one listener's failure must not stop the others or the desktop
      }
    }
    if (sink) sink({ type, value: event.value });
    return event;
  };

  const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  return {
    catalog: () => SOURCES.map((source) => ({ ...source })),
    emit,
    subscribe,
    when(trigger, handler) {
      if (!KNOWN.has(trigger.type)) throw new Error("unknown event source " + trigger.type);
      const match = trigger.match ?? "";
      return subscribe((event) => {
        if (event.type === trigger.type && event.value.includes(match)) handler(event);
      });
    },
    setSink(next) {
      sink = typeof next?.emit === "function" ? next : null;
    },
    recent: (limit = 50) => ring.slice(-limit),
  };
};

const snapshotFiles = (vfs) => {
  const paths = new Set(Object.keys(vfs.entries ?? {}));
  for (const path of vfs.mount?.entries?.keys?.() ?? []) paths.add(path);
  return paths;
};

export const watchFiles = (vfs, events) => {
  let known = snapshotFiles(vfs);
  const diff = () => {
    const next = snapshotFiles(vfs);
    for (const path of next) if (!known.has(path)) events.emit("file.created", path);
    for (const path of known) if (!next.has(path) && !path.startsWith("/.trash")) events.emit("file.removed", path);
    known = next;
  };
  vfs.addEventListener("change", diff);
  return diff;
};

export const watchWindows = (manager, events) => {
  let open = new Map();
  let focused = null;
  let workspace = manager.currentWorkspace;
  const describe = (win) => ({ title: win.title, appId: win.appId ?? "" });
  manager.addEventListener("change", () => {
    const next = new Map(manager.windows.map((win) => [win.id, win]));
    for (const [id, win] of next) if (!open.has(id)) events.emit("window.opened", describe(win).title);
    for (const [id, win] of open) if (!next.has(id)) events.emit("window.closed", describe(win).title);
    const active = manager.active ?? null;
    if (active && active.id !== focused && next.has(active.id)) events.emit("window.focused", active.title);
    focused = active ? active.id : null;
    if (manager.currentWorkspace !== workspace) {
      workspace = manager.currentWorkspace;
      events.emit("workspace.switched", String(workspace));
    }
    open = next;
  });
};
