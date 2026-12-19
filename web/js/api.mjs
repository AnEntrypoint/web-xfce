const json = async (response) => {
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? response.statusText);
  return body;
};

export const loadConfig = async () => {
  const file = await fetch("config/apps.json").then(json);
  return { backend: file.backend, freddie: file.freddie, apps: file.apps };
};
