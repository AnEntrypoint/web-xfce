import RFB from "../vendor/novnc/core/rfb.js";
import { el } from "./dom.mjs";
import { api } from "./api.mjs";
import { openPopup } from "./popup.mjs";

export class Launcher {
  constructor({ manager, apps, live }) {
    this.manager = manager;
    this.apps = apps;
    this.live = live;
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

  openX(app) {
    if (!this.live) {
      this.manager.open({
        title: app.name,
        icon: app.icon,
        width: 440,
        height: 170,
        render: (body) =>
          body.append(
            el("div", {
              class: "x-status",
              text: `${app.name} needs the desktop server. Run "npm start" in web-xfce, then reload.`,
            }),
          ),
      });
      return;
    }
    let session = null;
    let closed = false;
    const win = this.manager.open({
      title: app.name,
      icon: app.icon,
      width: app.width,
      height: app.height,
      onClose: () => {
        closed = true;
        if (session) api.closeDisplay(session.id).catch(() => {});
      },
      render: (body) => body.append(el("div", { class: "x-status", text: `Starting ${app.name}…` })),
    });
    const { width, height } = win.body.getBoundingClientRect();
    api
      .openDisplay(app.id, Math.round(width), Math.round(height))
      .then((info) => {
        if (closed) return api.closeDisplay(info.id);
        session = info;
        this.attach(win, info);
      })
      .catch((error) => {
        win.body.replaceChildren(el("div", { class: "x-status error", text: error.message }));
      });
  }

  socketUrl(id) {
    const url = new URL(`x/${id}`, location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    return url.href;
  }

  attach(win, info) {
    win.body.replaceChildren();
    const rfb = new RFB(win.body, this.socketUrl(info.id), {
      shared: true,
      scaleViewport: true,
      resizeSession: false,
    });
    const fit = new ResizeObserver(() => {
      rfb.scaleViewport = true;
    });
    fit.observe(win.body);
    rfb.addEventListener("disconnect", () => {
      fit.disconnect();
      win.body.append(el("div", { class: "x-status", text: "Session ended" }));
    });
    rfb.addEventListener("credentialsrequired", () => rfb.disconnect());
  }

  showMenu(anchor) {
    const item = (app) => ({ label: `${app.icon}  ${app.name}`, action: () => this.open(app.id) });
    openPopup({
      anchor,
      items: [
        { header: "Web and Thebird" },
        ...this.apps.filter((app) => app.kind !== "x").map(item),
        { separator: true },
        { header: "Native apps over X" },
        ...this.apps.filter((app) => app.kind === "x").map(item),
      ],
    });
  }
}
