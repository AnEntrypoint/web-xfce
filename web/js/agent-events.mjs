// Desktop event sources for the agent. Each source emits { type, value }, the
// shape gm-lib's event trigger takes (scheduler.emit). The sink is whatever the
// agent core registers; until gm-lib's bus lands, events are kept in a ring the
// desktop API and the MCP server read.

import { defineSources, matchesTrigger } from "../vendor/gm-events/event-sources.js";
import { inTrash } from "./vfs.mjs";

const TYPES = {
  "window.opened": ["string", "window title", "title, appId", "Document"],
  "window.focused": ["string", "window title", "title, appId", "Terminal"],
  "window.closed": ["string", "window title", "title, appId", "Text Editor"],
  "workspace.switched": ["string", "workspace index (0-based) as text", "index, name", "2"],
  notification: ["string", "notification text", "text, app", "Screenshot"],
  "clipboard.changed": ["string", "copied text, at most 240 characters", "text", "todo"],
  "shortcut.pressed": ["string", "chord, for example Control+Alt+Right", "chord", "Control+Alt+Right"],
  "file.created": ["string", "path of the new file or folder", "path", "/home/user/Documents/"],
  "file.removed": ["string", "path that disappeared", "path", "/workspace/"],
  "icon.launched": ["string", "launcher app id", "app", "wordcraft"],
  "mcp.call": ["string", "MCP tool name", "tool", "desktop_screenshot"],
};

const RING = 200;
const CLIP = 240;

export const createAgentEvents = ({ now = () => Date.now() } = {}) => {
  const listeners = new Set();
  const ring = [];
  let sink = null;
  let sequence = 0;

  const sources = defineSources({ desktop: { types: TYPES } }, {
    emit(_, { type, value }) {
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
    },
  });

  const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };

  return {
    catalog: () => Object.entries(TYPES).map(([type, [, value, fields, match]]) => ({ type, value, fields, example: { type, match } })),
    emit: (type, value = "") => sources.fire("desktop", type, value),
    subscribe,
    when(trigger, handler) {
      sources.check("desktop", trigger.type);
      return subscribe((event) => {
        if (matchesTrigger(trigger, event)) handler(event);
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
  for (const path of paths) if (inTrash(path)) paths.delete(path);
  return paths;
};

export const watchFiles = (vfs, events) => {
  let known = snapshotFiles(vfs);
  const diff = () => {
    const next = snapshotFiles(vfs);
    for (const path of next) if (!known.has(path)) events.emit("file.created", path);
    for (const path of known) if (!next.has(path)) events.emit("file.removed", path);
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
