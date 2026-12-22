import { TAGS, listen, trusting, createCalls } from "./channel.mjs";
import { peekEngineFrame, seatOf } from "./engine-frame.mjs";

const BUILTIN = new Set(["panel:observability", "panel:craft", "panel:windows"]);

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
    this.calls = createCalls({ key: "replyTo", prefix: "d" });
    const registered = (event, message) => this.register(event.source, message);
    const focused = (event, message) => {
      const open = this.windows.get(message.id);
      if (open?.el.isConnected) this.manager.focus(open);
      else if (this.interfaces.has(message.id)) this.openInterface(message.id);
    };
    const fromPage = {
      notify: (event, message) => {
        if (!message.notification) return;
        const { title, body } = message.notification;
        this.shell.notify(body ? title + ": " + body : title, null, 4000, "thebird-almostnode");
      },
      "interface.registered": registered,
      "interface.updated": registered,
      "interface.removed": (event, message) => {
        this.interfaces.delete(message.id);
        this.windows.get(message.id)?.close();
        this.dispatchEvent(new CustomEvent("change", { detail: { type: message.type, id: message.id } }));
      },
      "window.opened": (event, message) => this.interfaces.has(message.id) && this.openInterface(message.id),
      "window.focused": focused,
      "window.closed": (event, message) => this.windows.get(message.id)?.close({ quiet: true }),
    };
    const fromHiddenEngine = (event) => [backend.rootUrl(), backend.terminalUrl()].some((url) => {
      const engine = peekEngineFrame(url);
      return engine && event.source === engine.contentWindow && !seatOf(engine);
    });
    const guarded = Object.entries(fromPage).map(([type, run]) => [type, (event, message) => !fromHiddenEngine(event) && run(event, message)]);
    listen(window, TAGS.thebird, [{ origin: trusting(window, backend), on: { reply: (event, message) => this.calls.settle(message), "files.changed": () => this.dispatchEvent(new Event("files")), ...Object.fromEntries(guarded) } }], "type");
  }

  register(source, message) {
    const entry = { ...message.interface, source };
    this.interfaces.set(entry.id, entry);
    this.dispatchEvent(new CustomEvent("change", { detail: { type: message.type, id: entry.id } }));
    const open = this.windows.get(entry.id);
    if (open && open.el.isConnected) this.refresh(entry, open);
    else if (this.wanted.delete(entry.id) || (this.autoOpen && this.shouldAutoOpen(entry) && message.type === "interface.registered")) this.openInterface(entry.id, { raise: false });
  }

  adopt(frame) {
    const sync = async () => {
      const listed = await this.send(frame.contentWindow, "list").catch(() => null);
      if (!listed || !seatOf(frame)) return;
      const source = frame.contentWindow;
      const ids = new Set(listed.interfaces.map((entry) => entry.id));
      for (const [id, entry] of this.interfaces) if (entry.source === source && !ids.has(id)) this.interfaces.delete(id);
      for (const entry of listed.interfaces) this.register(source, { type: "interface.registered", interface: entry });
    };
    frame.addEventListener("load", sync);
    sync();
    return () => frame.removeEventListener("load", sync);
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
    if (id === "panel:windows") {
      this.launcher.open("linux");
      return null;
    }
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
    const host = this.manager.windows.find((candidate) => (candidate.engineView?.frame ?? candidate.body.querySelector("iframe"))?.contentWindow === entry.source);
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

  async send(target, op, extra = {}, timeoutMs = 5000) {
    if (!target) throw new Error("no thebird page is connected");
    const reply = await this.calls.request((replyTo) => target.postMessage({ ...TAGS.thebird, replyTo, op, ...extra }, "*"), { timeout: timeoutMs, error: "thebird did not answer " + op });
    if (!reply.ok) throw new Error(reply.error);
    return reply.result;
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
