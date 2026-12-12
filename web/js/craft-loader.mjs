export const emptyStatus = (id) => ({
  id,
  state: "idle",
  version: null,
  available: null,
  updateReady: false,
  source: null,
  verified: false,
  received: null,
  total: null,
  speed: null,
  error: null,
});

export const reduce = (status, event) => {
  switch (event.type) {
    case "progress":
      return { ...status, state: "downloading", source: status.source ?? "network", available: event.version ?? status.available, received: event.received, total: event.total, speed: event.speed ?? null, error: null };
    case "verified":
      return { ...status, state: "verifying", verified: true };
    case "loaded":
      return { ...status, state: "ready", version: event.version, source: event.source, verified: true, received: null, total: null, speed: null, error: null };
    case "available":
      return { ...status, available: event.version, updateReady: false };
    case "update-ready":
      return { ...status, available: event.version, updateReady: true, state: "ready" };
    case "switched":
      return { ...status, version: event.version, available: null, updateReady: false, source: "cache", state: "ready" };
    case "error":
      return { ...status, state: "error", error: event.message };
    default:
      return status;
  }
};

export const craftStatusText = (name, status) => {
  if (status.state === "error") return name + ": " + (status.error ?? "load failed");
  if (status.state === "downloading") {
    const percent = status.total ? Math.floor((100 * status.received) / status.total) + "%" : formatBytes(status.received);
    return name + ": downloading " + (status.available ?? "") + " " + percent + (status.speed ? " at " + formatBytes(status.speed) + "/s" : "");
  }
  if (status.updateReady) return name + " " + (status.version ?? "") + " running; " + status.available + " downloaded, switch now";
  if (status.state === "ready") return name + " " + (status.version ?? "") + " from " + (status.source ?? "cache") + (status.verified ? ", verified" : "");
  return name + ": not loaded yet";
};

export const formatBytes = (bytes) => {
  if (!Number.isFinite(bytes)) return "?";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
};

export const progressOf = (status) => (status.total ? Math.min(100, Math.floor((100 * status.received) / status.total)) : null);

export const progressText = (name, status) => {
  const done = status.received ? formatBytes(status.received) : "0 B";
  const total = status.total ? " of " + formatBytes(status.total) : "";
  const speed = status.speed ? " at " + formatBytes(status.speed) + "/s" : "";
  const percent = progressOf(status);
  return "Downloading " + name + " " + (status.available ?? "") + ": " + (percent === null ? done : percent + "%  (" + done + total + ")" + speed);
};

export class CraftLoader extends EventTarget {
  constructor({ backend, fetchImpl = (...args) => fetch(...args), EventSourceImpl = globalThis.EventSource }) {
    super();
    this.backend = backend;
    this.templates = backend?.craft ?? {};
    this.fetchImpl = fetchImpl;
    this.EventSourceImpl = EventSourceImpl;
    this.statuses = new Map();
    this.reachable = null;
    this.error = null;
    this.stream = null;
  }

  url(template, vars = {}) {
    return this.backend.resolve(template).replace(/\{(\w+)\}/g, (match, key) => vars[key] ?? match);
  }

  status(id) {
    return this.statuses.get(id) ?? emptyStatus(id);
  }

  all() {
    return [...this.statuses.values()];
  }

  emit(type, detail = {}) {
    this.dispatchEvent(new CustomEvent("change", { detail: { type, ...detail } }));
  }

  async refresh() {
    try {
      const response = await this.fetchImpl(this.url(this.templates.status));
      if (!response.ok) throw new Error("craft loader answered HTTP " + response.status);
      const body = await response.json();
      this.reachable = true;
      this.error = null;
      const entries = Array.isArray(body.apps) ? body.apps : Object.entries(body.apps ?? {}).map(([id, app]) => ({ id, available: app.version, title: app.title, file: app.file, size: app.size }));
      for (const entry of entries) {
        const current = this.status(entry.id);
        const available = entry.available ?? entry.version ?? null;
        this.statuses.set(entry.id, { ...current, ...entry, id: entry.id, available: current.version && available !== current.version ? available : current.available ?? available, state: current.state === "idle" && current.version ? "ready" : current.state });
      }
      this.emit("refresh");
      return true;
    } catch (error) {
      this.reachable = false;
      this.error = error.message;
      this.emit("unreachable", { message: error.message });
      return false;
    }
  }

  connect() {
    if (!this.EventSourceImpl || this.stream) return;
    this.stream = new this.EventSourceImpl(this.url(this.templates.events));
    const handle = (message) => {
      let event;
      try {
        event = JSON.parse(message.data);
      } catch {
        return;
      }
      if (event.type && event.app) this.apply(event);
    };
    this.stream.onmessage = handle;
    for (const type of ["progress", "verified", "loaded", "available", "update-ready", "switched", "error"]) this.stream.addEventListener(type, handle);
    this.stream.onerror = () => this.emit("unreachable", { message: "craft event stream closed" });
  }

  apply(event) {
    const next = reduce(this.status(event.app), event);
    this.statuses.set(event.app, next);
    this.emit(event.type, { app: event.app, status: next, event });
    return next;
  }

  async switch(id) {
    const response = await this.fetchImpl(this.url(this.templates.switch, { id }), { method: "POST" });
    if (!response.ok) throw new Error("switch failed: HTTP " + response.status);
    const body = await response.json();
    return this.apply({ type: "switched", app: id, version: body.version ?? this.status(id).available });
  }
}
