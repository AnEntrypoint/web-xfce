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

const formatBytes = (bytes) => {
  if (!Number.isFinite(bytes)) return "?";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
};

export class CraftLoader extends EventTarget {
  constructor({ thebirdUrl, templates, fetchImpl = (...args) => fetch(...args), EventSourceImpl = globalThis.EventSource }) {
    super();
    this.thebirdUrl = thebirdUrl;
    this.templates = templates ?? {};
    this.fetchImpl = fetchImpl;
    this.EventSourceImpl = EventSourceImpl;
    this.statuses = new Map();
    this.reachable = null;
    this.error = null;
    this.stream = null;
  }

  url(template, vars = {}) {
    return String(template).replaceAll("{thebird}", this.thebirdUrl).replace(/\{(\w+)\}/g, (match, key) => vars[key] ?? match);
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
      for (const entry of body.apps ?? []) {
        this.statuses.set(entry.id, { ...emptyStatus(entry.id), ...entry, state: entry.state ?? (entry.version ? "ready" : "idle") });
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
    this.stream.onmessage = (message) => {
      let event;
      try {
        event = JSON.parse(message.data);
      } catch {
        return;
      }
      this.apply(event);
    };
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
