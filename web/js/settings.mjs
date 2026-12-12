const DATA = "config/xfconf.json";

let cache = null;

export const loadSettings = async () => {
  if (cache) return cache;
  const response = await fetch(DATA);
  if (!response.ok) throw new Error("settings not available: " + response.status);
  cache = await response.json();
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
