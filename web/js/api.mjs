const json = async (response) => {
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? response.statusText);
  return body;
};

export const api = {
  config: () => fetch("api/config").then(json),
  openDisplay: (app, width, height) =>
    fetch("api/displays", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ app, width, height }),
    }).then(json),
  closeDisplay: (id) => fetch(`api/displays/${id}`, { method: "DELETE" }).then(json),
};

export const loadConfig = async () => {
  try {
    return { ...(await api.config()), live: true };
  } catch {
    const file = await fetch("config/apps.json").then(json);
    return {
      live: false,
      thebirdUrl: file.thebirdUrl,
      apps: file.apps
        .filter((app) => !app.local)
        .map((app) => ({ ...app, url: app.url?.replaceAll("{thebird}", file.thebirdUrl) })),
    };
  }
};
