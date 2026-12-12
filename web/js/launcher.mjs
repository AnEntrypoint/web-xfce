import { XView } from "./xview.mjs";
import { el } from "./dom.mjs";
import { api } from "./api.mjs";
import { openPopup } from "./popup.mjs";
import { craftStatusText } from "./craft-loader.mjs";
import { appForFile } from "./associations.mjs";

export class Launcher {
  constructor({ manager, apps, live, backend, craft = null }) {
    this.manager = manager;
    this.apps = apps;
    this.live = live;
    this.backend = backend;
    this.craft = craft;
  }

  openFile(name, content = "") {
    const app = appForFile(name, this.apps);
    if (!app) return null;
    this.open(app.id, { file: name, content });
    return app;
  }

  openUrl({ title = "Window", url, width = 800, height = 560, icon = "🪟" }) {
    return this.manager.open({
      title,
      icon,
      width,
      height,
      render: (body) => body.append(el("iframe", { class: "web-frame", src: url, title, allow: "clipboard-read; clipboard-write; fullscreen" })),
    });
  }

  openEditor(app, { file = "", content = "" } = {}) {
    this.manager.open({
      title: file || app.name,
      icon: app.icon,
      width: app.width,
      height: app.height,
      render: (body) => {
        const area = el("textarea", { class: "editor", "aria-label": "Editor", spellcheck: "false" });
        area.value = content;
        body.append(area);
        area.focus();
      },
    });
  }

  openCraft(app, { file } = {}) {
    const query = file ? "?file=" + encodeURIComponent(file) : "";
    const src = this.backend.appUrl(app, query);
    const footer = el("div", { class: "craft-status" });
    const paint = (status) => {
      footer.textContent = this.craft ? craftStatusText(app.name, status) : app.name + ": loader not connected";
    };
    this.manager.open({
      title: app.name,
      icon: app.icon,
      width: app.width,
      height: app.height,
      render: (body) => {
        body.append(el("iframe", { class: "web-frame craft-frame", src, title: app.name, allow: "clipboard-read; clipboard-write; fullscreen" }), footer);
      },
    });
    paint(this.craft ? this.craft.status(app.id) : {});
    if (this.craft) {
      const listener = (event) => {
        if (!footer.isConnected) {
          this.craft.removeEventListener("change", listener);
          return;
        }
        if (event.detail.app === app.id || event.detail.type === "unreachable" || event.detail.type === "refresh") paint(this.craft.status(app.id));
      };
      this.craft.addEventListener("change", listener);
    }
  }

  announce(text) {
    if (this.notify) {
      this.notify(text);
      return;
    }
    const toasts = document.getElementById("toasts");
    if (!toasts) return;
    const toast = el("div", { class: "toast", text });
    toasts.append(toast);
    setTimeout(() => toast.remove(), 4000);
  }

  find(id) {
    return this.apps.find((app) => app.id === id);
  }

  open(id, options = {}) {
    const app = this.find(id);
    if (!app) return;
    if (app.kind === "craft") this.openCraft(app, options);
    else if (app.kind === "editor") this.openEditor(app, options);
    else if (app.kind === "unavailable") this.announce(app.name + " is not in the web build yet (stage 3 apps)");
    else if (app.kind === "x") this.openX(app);
    else if (app.kind === "edge") this.openEdge(app);
    else this.openWeb(app);
  }

  openWeb(app) {
    this.manager.open({
      title: app.name,
      icon: app.icon,
      width: app.width,
      height: app.height,
      render: (body) =>
        body.append(
          el("iframe", {
            class: "web-frame",
            src: this.backend.appUrl(app),
            title: app.name,
            allow: "clipboard-read; clipboard-write; fullscreen",
          }),
        ),
    });
  }

  notice(app) {
    this.manager.open({
      title: app.name,
      icon: app.icon,
      width: 440,
      height: 170,
      render: (body) =>
        body.append(
          el("div", {
            class: "x-status",
            text: app.name + " needs the desktop server. Run \"npm start\" in web-xfce, then reload.",
          }),
        ),
    });
  }

  openX(app) {
    if (!this.live) return this.notice(app);
    let session = null;
    let closed = false;
    const win = this.manager.open({
      title: app.name,
      icon: app.icon,
      width: app.width,
      height: app.height,
      onClose: () => {
        closed = true;
        if (session) api.closeDisplay(session.id, session.token).catch(() => {});
      },
      render: (body) => body.append(el("div", { class: "x-status", text: "Starting " + app.name + "..." })),
    });
    const { width, height } = win.body.getBoundingClientRect();
    api
      .openDisplay(app.id, Math.round(width), Math.round(height))
      .then((info) => {
        if (closed) return api.closeDisplay(info.id, info.token);
        session = info;
        this.attach(win, info);
      })
      .catch((error) => {
        win.body.replaceChildren(el("div", { class: "x-status error", text: error.message }));
      });
  }

  openEdge(app) {
    if (!this.live) return this.notice(app);
    let info = null;
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      if (info) api.closeDisplay(info.id, info.token).catch(() => {});
      [process, view].forEach((win) => win.el.isConnected && win.close());
    };
    const process = this.manager.open({
      title: app.name + " process",
      icon: app.icon,
      width: 560,
      height: 300,
      onClose: close,
      render: (body) => body.append(el("div", { class: "x-status", text: "Starting the edge process..." })),
    });
    const view = this.manager.open({
      title: app.name + " display",
      icon: app.icon,
      width: app.width,
      height: app.height,
      onClose: close,
      render: (body) => body.append(el("div", { class: "x-status", text: "Starting the display..." })),
    });
    view.rect.x = process.rect.x + process.rect.width + 12;
    view.rect.y = process.rect.y;
    view.applyRect();
    api
      .openDisplay(app.id, app.width, app.height)
      .then(async (created) => {
        info = created;
        if (closed) return api.closeDisplay(info.id, info.token);
        this.attach(view, info);
        const terminal = await this.terminalUrl(app, info);
        process.body.replaceChildren(
          el("div", { style: { padding: "16px" } },
            el("p", { text: "The edge process runs in its own Thebird tab: an embedded frame cannot start the edge engine, because its storage is partitioned." }),
            el("button", { class: "app-menu-button", text: "Start the process in Thebird", on: { click: () => window.open(terminal, "_blank") } }),
          ),
        );
      })
      .catch((error) => {
        process.body.replaceChildren(el("div", { class: "x-status error", text: error.message }));
      });
  }


  async gzipBase64(text) {
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
    const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  }

  async terminalUrl(app, info) {
    const script = await fetch("xclient/xclient.cjs").then((response) => response.text());
    const encoded = await this.gzipBase64(script);
    const command = `node -e "require('fs').writeFileSync('/workspace/xclient.cjs', require('zlib').gunzipSync(Buffer.from('${encoded}', 'base64')))"; DISPLAY='${info.xDisplay}' XCOOKIE='${info.cookie}' HOLD_MS=${app.holdMs ?? 600000} node /workspace/xclient.cjs`;
    return this.backend.terminalUrl(command);
  }

  socketUrl(id, token) {
    const url = new URL(`x/${id}`, location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("token", token);
    return url.href;
  }

  attach(win, info) {
    win.body.replaceChildren();
    const canvas = document.createElement("canvas");
    canvas.className = "x-canvas";
    win.body.append(canvas);
    const view = new XView({
      canvas,
      url: this.socketUrl(info.id, info.token),
      cookie: info.cookie,
      status: (message) => {
        if (message) win.body.append(el("div", { class: "x-status error", text: message }));
      },
    });
    win.xview = view;
    view.start().catch((error) => {
      win.body.replaceChildren(el("div", { class: "x-status error", text: error.message }));
    });
  }

  showMenu(anchor) {
    const group = (kind) => this.apps.filter((app) => (app.kind ?? "web") === kind).map((app) => ({ label: app.icon + "  " + app.name, action: () => this.open(app.id) }));
    openPopup({
      anchor,
      items: [
        { header: "Web and Thebird" },
        ...group("web"),
        { separator: true },
        { header: "Native apps over X" },
        ...group("x"),
        { separator: true },
        { header: "Edge processes on X" },
        ...group("edge"),
        { separator: true },
        { header: "Artcraft" },
        ...group("craft"),
      ],
    });
  }
}