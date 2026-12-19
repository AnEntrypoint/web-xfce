import { KEYS, storage } from "./sandbox.mjs";

const DATA = "config/xfconf.json";
const KEY = KEYS.settings;
const SEP = "\t";

let cache = null;

const readOverrides = () => {
  try {
    const stored = JSON.parse(storage.getItem(KEY) ?? "{}");
    return stored && typeof stored === "object" ? stored : {};
  } catch {
    return {};
  }
};

export const loadSettings = async () => {
  if (cache) return cache;
  const response = await fetch(DATA);
  if (!response.ok) throw new Error("settings not available: " + response.status);
  const settings = await response.json();
  const defaults = structuredClone(settings.channels);
  let overrides = readOverrides();
  const listeners = new Set();
  for (const [key, value] of Object.entries(overrides)) {
    const [channel, path] = key.split(SEP);
    if (channel in settings.channels) settings.channels[channel][path] = value;
  }
  const persist = () => storage.setItem(KEY, JSON.stringify(overrides));
  const emit = (detail) => listeners.forEach((listener) => listener(detail));
  settings.defaults = defaults;
  settings.set = (channel, path, value) => {
    settings.channels[channel] ??= {};
    settings.channels[channel][path] = String(value);
    overrides[channel + SEP + path] = String(value);
    persist();
    emit({ channel, path, value: String(value) });
  };
  settings.get = (channel, path) => settings.channels[channel]?.[path];
  settings.overridden = () => {
    const out = {};
    for (const [key, value] of Object.entries(overrides)) {
      const [channel, path] = key.split(SEP);
      (out[channel] ??= {})[path] = value;
    }
    return out;
  };
  settings.isOverridden = (channel, path) => channel + SEP + path in overrides;
  settings.reset = () => {
    for (const key of Object.keys(overrides)) {
      const [channel, path] = key.split(SEP);
      if (path in (defaults[channel] ?? {})) settings.channels[channel][path] = defaults[channel][path];
      else delete settings.channels[channel]?.[path];
    }
    overrides = {};
    persist();
    emit({ reset: true });
  };
  settings.onChange = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  cache = settings;
  return cache;
};

export const valueOf = (settings, channel, path, fallback) => {
  const channelValues = settings.channels[channel] ?? {};
  return path in channelValues ? channelValues[path] : fallback;
};

export const bool = (value) => value === "true";

export const plugins = (settings, panel) => {
  const ids = String(valueOf(settings, "xfce4-panel", "panels/" + panel + "/plugin-ids", "")).split(",").map((id) => id.trim()).filter(Boolean);
  return ids.map((id) => {
    const name = valueOf(settings, "xfce4-panel", "plugins/plugin-" + id, "");
    const items = valueOf(settings, "xfce4-panel", "plugins/plugin-" + id + "/items", "");
    return { id, name, items: items ? items.split(",").map((item) => item.trim()) : [] };
  });
};
