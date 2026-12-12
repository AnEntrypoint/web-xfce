export const extensionMap = (apps) => {
  const map = new Map();
  for (const app of apps) {
    if (app.kind !== "craft" && app.kind !== "editor") continue;
    for (const extension of app.extensions ?? []) {
      if (!map.has(extension)) map.set(extension, app.id);
    }
  }
  return map;
};

export const appForFile = (name, apps) => {
  const dot = String(name ?? "").lastIndexOf(".");
  if (dot <= 0) return null;
  const id = extensionMap(apps).get(String(name).slice(dot).toLowerCase());
  return id ? apps.find((app) => app.id === id) : null;
};
