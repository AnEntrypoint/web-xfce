const SIGN = "thebirdDesktop";
const BUILTIN = new Set(["panel:observability", "panel:craft"]);

export class ThebirdHost extends EventTarget {
  constructor({ backend, manager, launcher, shell, craft = null, autoOpen = true }) {
    super();
    this.backend = backend;
    this.manager = manager;
    this.launcher = launcher;
    this.shell = shell;
    this.craft = craft;
    this.autoOpen = autoOpen;
    this.interfaces = new Map();
    this.windows = new Map();
    this.wanted = new Set();
    this.restoredRects = new Map();
    this.replies = new Map();
    this.counter = 0;
    window.addEventListener("message", (event) => this.onMessage(event));
  }

  trusted(event) {
    return event.origin === location.origin || (this.backend.origin !== null && event.origin === this.backend.origin);
  }

  fromBackendFrame(event) {
    return Boolean(this.craft?.frame && event.source === this.craft.frame.contentWindow);
  }

  onMessage(event) {
    const message = event.data;
    if (!message || message[SIGN] !== 1 || !this.trusted(event)) return;
    if (message.type === "reply") {
      const waiting = this.replies.get(message.replyTo);
      if (waiting) {
        this.replies.delete(message.replyTo);
        waiting(message);
      }
      return;
    }
    if (this.fromBackendFrame(event)) return;
    if (message.type === "notify" && message.notification) {
      const { title, body } = message.notification;
      this.shell.notify(body ? title + ": " + body : title, null, 4000, "thebird-almostnode");
      return;
    }
    if (message.type === "interface.registered" || message.type === "interface.updated") {
      const entry = { ...message.interface, source: event.source };
      this.interfaces.set(entry.id, entry);
      this.dispatchEvent(new CustomEvent("change", { detail: { type: message.type, id: entry.id } }));
      const open = this.windows.get(entry.id);
      if (open && open.el.isConnected) this.refresh(entry, open);
      else if (this.wanted.delete(entry.id) || (this.autoOpen && this.shouldAutoOpen(entry) && message.type === "interface.registered")) this.openInterface(entry.id, { raise: false });
      return;
    }
    if (message.type === "interface.removed") {
      this.interfaces.delete(message.id);
      this.windows.get(message.id)?.close();
      this.dispatchEvent(new CustomEvent("change", { detail: { type: message.type, id: message.id } }));
      return;
    }
    if (message.type === "window.opened") {
      if (this.interfaces.has(message.id)) this.openInterface(message.id);
    } else if (message.type === "window.focused") {
      const open = this.windows.get(message.id);
      if (open?.el.isConnected) this.manager.focus(open);
      else if (this.interfaces.has(message.id)) this.openInterface(message.id);
    } else if (message.type === "window.closed") {
      this.windows.get(message.id)?.close({ quiet: true });
    }
  }

  shouldAutoOpen(entry) {
    return (entry.kind === "panel" || entry.kind === "webserver") && !BUILTIN.has(entry.id);
  }

  refresh(entry, win) {
    if (entry.kind === "panel" && win.panelFrame && !entry.url && typeof entry.html === "string") win.panelFrame.srcdoc = entry.html;
    if (entry.title) win.setTitle(entry.title);
  }

  attach(id, win) {
    if (!win) return null;
    this.windows.set(id, win);
    win.session = { appId: "interface", options: { id } };
    const previous = win.onClose;
    win.onClose = (closing, options = {}) => {
      previous?.(closing);
      if (this.windows.get(id) === win) this.windows.delete(id);
      if (!options.quiet) this.command(id, "close").catch(() => {});
    };
    return win;
  }

  openInterface(id, { raise = true } = {}) {
    const entry = this.interfaces.get(id);
    if (!entry) {
      this.wanted.add(id);
      return null;
    }
    const open = this.windows.get(id);
    if (open?.el.isConnected) {
      if (raise) this.manager.focus(open);
      return open;
    }
    let win = null;
    if (entry.kind === "panel") win = this.launcher.openPanel(entry);
    else if (entry.kind === "webserver") win = this.launcher.open("browser", { url: entry.url, title: entry.title ?? id });
    else if (entry.kind === "terminal") return this.focusTerminal(entry);
    else if (entry.kind === "craft") {
      this.launcher.open(String(id).slice("craft:".length));
      return null;
    }
    this.attach(id, win);
    const saved = this.restoredRects.get(id);
    if (saved && win) {
      this.restoredRects.delete(id);
      win.rect = { ...saved.rect };
      win.applyRect();
      if (saved.minimized) win.minimize();
    }
    return win;
  }

  focusTerminal(entry) {
    const host = this.manager.windows.find((candidate) => candidate.body.querySelector("iframe")?.contentWindow === entry.source);
    if (host) this.manager.focus(host);
    else this.launcher.open("thebird");
    this.command(entry.id, "open").catch(() => {});
    return host ?? null;
  }

  command(id, op, extra = {}) {
    const entry = this.interfaces.get(id);
    return this.send(entry?.source ?? this.anySource(), op, { id, ...extra });
  }

  anySource() {
    return [...this.interfaces.values()].map((entry) => entry.source).find(Boolean) ?? null;
  }

  send(target, op, extra = {}, timeoutMs = 5000) {
    if (!target) return Promise.reject(new Error("no thebird page is connected"));
    const replyTo = "d" + ++this.counter;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.replies.delete(replyTo); reject(new Error("thebird did not answer " + op)); }, timeoutMs);
      this.replies.set(replyTo, (reply) => {
        clearTimeout(timer);
        reply.ok ? resolve(reply.result) : reject(new Error(reply.error));
      });
      target.postMessage({ [SIGN]: 1, replyTo, op, ...extra }, "*");
    });
  }

  fs(request) {
    const target = this.anySource() ?? this.craft?.frame?.contentWindow ?? null;
    return this.send(target, "fs", { request }, 15000);
  }

  async list() {
    const source = this.anySource();
    return (await this.send(source, "list")).interfaces;
  }

  async notifyEcho(title, body = "") {
    return this.send(this.anySource(), "notify", { title, body });
  }

  menuItems() {
    const terminal = [...this.interfaces.values()].find((entry) => entry.kind === "terminal" && entry.url);
    const extra = terminal ? [{ label: "⌨  New terminal window", action: () => this.launcher.openTerminalWindow(terminal) }] : [];
    const items = [...this.interfaces.values()].map((entry) => ({
      label: ({ panel: "▣", webserver: "🌐", terminal: "⌨", craft: "◆" }[entry.kind] ?? "□") + "  " + (entry.title ?? entry.id),
      action: () => this.openInterface(entry.id),
    }));
    return [...extra, ...items];
  }

  summary() {
    return [...this.interfaces.values()].map(({ source, html, ...rest }) => ({ ...rest, htmlBytes: typeof html === "string" ? html.length : null, window: Boolean(this.windows.get(rest.id)?.el.isConnected) }));
  }
}
