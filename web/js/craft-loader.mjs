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
  file: null,
  unit: "files",
  error: null,
  steps: [],
});

export const formatBytes = (bytes) => {
  if (!Number.isFinite(bytes)) return "?";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
};

export const progressOf = (status) => (status.total ? Math.min(100, Math.floor((100 * status.received) / status.total)) : null);

export const progressText = (name, status) => {
  const percent = progressOf(status);
  const what = status.unit === "files" ? "file " + (status.received + 1 > status.total ? status.total : status.received + 1) + " of " + status.total : formatBytes(status.received) + " of " + formatBytes(status.total);
  return "Downloading " + name + " " + (status.available ?? "") + ": " + (percent === null ? "starting" : what + " (" + percent + "%)") + (status.file ? "  " + status.file : "");
};

export const craftStatusText = (name, status) => {
  if (status.state === "error") return name + ": " + (status.error ?? "load failed");
  if (status.state === "downloading") return progressText(name, status);
  if (status.updateReady) return name + " " + (status.version ?? "") + " running; " + status.available + " downloaded, switch now";
  if (status.state === "ready") return name + " " + (status.version ?? "") + " from " + (status.source ?? "cache") + (status.verified ? ", verified" : "");
  if (status.state === "loading") return name + ": resolving the latest build";
  return name + ": not loaded yet";
};

const phaseState = (phase, progress, active) => {
  if (phase === "failed") return "error";
  if (phase === "loading") return progress ? "downloading" : "loading";
  return active ? "ready" : "idle";
};

export const fromLoaderStatus = (app, loaderStatus) => {
  const steps = loaderStatus.steps ?? [];
  const names = steps.map((entry) => entry.step);
  const lastResolve = names.lastIndexOf("resolve");
  const recent = names.slice(Math.max(0, lastResolve));
  return {
    ...emptyStatus(app),
    state: phaseState(loaderStatus.phase, loaderStatus.progress, loaderStatus.active),
    version: loaderStatus.active ?? null,
    available: loaderStatus.pending ?? (loaderStatus.latest && loaderStatus.latest !== loaderStatus.active ? loaderStatus.latest : null),
    updateReady: Boolean(loaderStatus.pending),
    source: recent.includes("download") ? "network" : recent.includes("cache-hit") ? "cache" : loaderStatus.active ? "cache" : null,
    verified: recent.includes("verify") || recent.includes("cache-hit"),
    received: loaderStatus.progress?.done ?? null,
    total: loaderStatus.progress?.total ?? null,
    file: loaderStatus.progress?.file ?? null,
    error: loaderStatus.error ?? null,
    steps,
  };
};

const defaultHostFrame = (url) => {
  const frame = document.createElement("iframe");
  frame.id = "backend-frame";
  frame.title = "Backend";
  frame.src = url;
  frame.setAttribute("aria-hidden", "true");
  Object.assign(frame.style, { position: "fixed", width: "1px", height: "1px", border: "0", opacity: "0", pointerEvents: "none", left: "-10px", top: "-10px" });
  document.body.append(frame);
  return frame;
};

export class CraftLoader extends EventTarget {
  constructor({ backend, hostFrame = defaultHostFrame, timeoutMs = 90000 }) {
    super();
    this.backend = backend;
    this.hostFrame = hostFrame;
    this.timeoutMs = timeoutMs;
    this.statuses = new Map();
    this.urls = new Map();
    this.loader = null;
    this.reachable = null;
    this.error = null;
    this.connecting = null;
    this.unsubscribe = null;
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

  attach(loader) {
    this.unsubscribe?.();
    this.loader = loader;
    this.reachable = true;
    this.error = null;
    this.unsubscribe = loader.subscribe(() => this.sync());
    this.emit("refresh");
    return loader;
  }

  connect() {
    if (this.loader) return Promise.resolve(this.loader);
    this.connecting ??= new Promise((resolve, reject) => {
      let frame;
      try {
        frame = this.hostFrame(this.backend.url + "/");
      } catch (error) {
        reject(error);
        return;
      }
      this.frame = frame;
      const started = Date.now();
      const poll = () => {
        try {
          const loader = frame.contentWindow?.THEBIRD_CRAFT_LOADER;
          if (loader) {
            const ready = frame.contentWindow.navigator?.serviceWorker?.ready;
            Promise.race([ready ?? Promise.resolve(), new Promise((done) => setTimeout(done, 20000))]).then(() => resolve(this.attach(loader)), () => resolve(this.attach(loader)));
            this.watchFrame();
            return;
          }
        } catch (error) {
          reject(new Error("the backend page is on another origin; its craft loader cannot be reached from here"));
          return;
        }
        if (Date.now() - started > this.timeoutMs) {
          reject(new Error("the backend page did not publish its craft loader"));
          return;
        }
        setTimeout(poll, 250);
      };
      poll();
    }).catch((error) => {
      this.reachable = false;
      this.error = error.message;
      this.connecting = null;
      this.emit("unreachable", { message: error.message });
      throw error;
    });
    return this.connecting;
  }

  watchFrame() {
    clearInterval(this.watcher);
    this.watcher = setInterval(() => {
      try {
        const current = this.frame?.contentWindow?.THEBIRD_CRAFT_LOADER;
        if (current && current !== this.loader) {
          this.attach(current);
          this.dispatchEvent(new Event("loader-replaced"));
        }
      } catch {
        clearInterval(this.watcher);
      }
    }, 500);
  }

  sync() {
    if (!this.loader) return;
    for (const app of new Set([...this.statuses.keys(), ...this.watching ?? []])) this.update(app);
  }

  update(app) {
    const before = this.status(app);
    const next = fromLoaderStatus(app, this.loader.status(app));
    this.statuses.set(app, next);
    if (next.state === "downloading" && (before.received !== next.received || before.state !== "downloading")) this.emit("progress", { app, status: next });
    if (next.state === "ready" && ["loading", "downloading", "idle"].includes(before.state)) this.emit("loaded", { app, status: next });
    if (next.updateReady && !before.updateReady) this.emit("update-ready", { app, status: next });
    if (next.state === "error" && before.state !== "error") this.emit("error", { app, status: next, event: { message: next.error } });
    if (before.version && next.version && before.version !== next.version && !next.updateReady) this.emit("switched", { app, status: next });
    this.emit("status", { app, status: next });
    return next;
  }

  async open(app) {
    this.watching ??= new Set();
    this.watching.add(app);
    await this.connect();
    this.statuses.set(app, fromLoaderStatus(app, this.loader.status(app)));
    this.emit("status", { app, status: this.status(app) });
    for (;;) {
      const loader = this.loader;
      const replaced = new Promise((resolve) => this.addEventListener("loader-replaced", resolve, { once: true }));
      const outcome = await Promise.race([loader.open(app).then((info) => ({ info }), (error) => ({ error })), replaced.then(() => ({ replaced: true }))]);
      if (outcome.replaced) continue;
      this.update(app);
      if (outcome.error) throw outcome.error;
      this.urls.set(app, outcome.info.url);
      return outcome.info;
    }
  }

  async switch(app) {
    if (!this.loader) throw new Error("the craft loader is not connected");
    await this.loader.switch(app);
    const info = await this.loader.open(app);
    this.urls.set(app, info.url);
    this.update(app);
    return info;
  }
}
