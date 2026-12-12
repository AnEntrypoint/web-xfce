const json = async (response) => {
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? response.statusText);
  return body;
};

const guarded = { "x-web-xfce": "1" };

export const api = {
  config: () => fetch("api/config").then(json),
  openDisplay: (app, width, height) =>
    fetch("api/displays", {
      method: "POST",
      headers: { ...guarded, "content-type": "application/json" },
      body: JSON.stringify({ app, width, height }),
    }).then(json),
  closeDisplay: (id, token) =>
    fetch("api/displays/" + id, {
      method: "DELETE",
      headers: { ...guarded, authorization: "Bearer " + token },
    }).then(json),
};

export const loadConfig = async () => {
  try {
    return { ...(await api.config()), live: true };
  } catch {
    const file = await fetch("config/apps.json").then(json);
    return {
      live: false,
      thebirdUrl: file.thebirdUrl,
      craft: file.craft,
      apps: file.apps
        .filter((app) => !app.local)
        .map((app) => ({ ...app, url: app.url?.replaceAll("{thebird}", file.thebirdUrl) })),
    };
  }
};
