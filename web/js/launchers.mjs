export const ICON_GLYPH = {
  "org.xfce.terminalemulator": "⌨",
  "org.xfce.filemanager": "\u{1F5C0}",
  "org.xfce.webbrowser": "\u{1F310}",
  "org.xfce.appfinder": "\u{1F50D}",
};

export const launcherEntries = (settings) => {
  const entries = new Map();
  for (const [key, value] of Object.entries(settings.channels["launcher-fields"] ?? {})) {
    const at = key.lastIndexOf(":");
    const id = key.slice(0, at);
    if (!entries.has(id)) entries.set(id, { id });
    entries.get(id)[key.slice(at + 1)] = value;
  }
  return [...entries.values()];
};

export const handlerFor = (settings, mime) => launcherEntries(settings).find((entry) => String(entry["X-XFCE-MimeType"] ?? "").split(";").map((item) => item.trim()).includes(mime)) ?? null;

export const showsInXfce = (entry) => {
  if (entry.Type !== undefined && entry.Type !== "Application") return false;
  const only = String(entry.OnlyShowIn ?? "").split(";").map((item) => item.trim()).filter(Boolean);
  return only.length === 0 || only.includes("XFCE");
};
