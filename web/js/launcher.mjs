import { XView } from "./xview.mjs";
import { el } from "./dom.mjs";
import { api } from "./api.mjs";
import { openPopup } from "./popup.mjs";

export class Launcher {
  constructor({ manager, apps, live, thebirdUrl }) {
    this.manager = manager;
    this.apps = apps;
    this.live = live;
    this.thebirdUrl = thebirdUrl;
  }

  find(id) {
    return this.apps.find((app) => app.id === id);
  }

  open(id) {
    const app = this.find(id);
    if (!app) return;
    if (app.kind === "x") this.openX(app);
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
            src: app.url,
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
      ],
    });
  }
}
