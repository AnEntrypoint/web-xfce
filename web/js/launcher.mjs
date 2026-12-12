import { el } from "./dom.mjs";
import { openPopup } from "./popup.mjs";
import { craftStatusText, progressOf, progressText } from "./craft-loader.mjs";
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

  openFinder(app) {
    const input = el("input", { class: "finder-search", type: "search", placeholder: "Search applications", "aria-label": "Search applications" });
    const list = el("div", { class: "finder-list" });
    const launchable = () => this.apps.filter((candidate) => candidate.kind !== "finder" && !candidate.hidden);
    const paint = () => {
      const query = input.value.trim().toLowerCase();
      const matches = launchable().filter((candidate) => query === "" || candidate.name.toLowerCase().includes(query) || (candidate.categories ?? []).some((category) => category.toLowerCase().includes(query)));
      list.replaceChildren(
        ...matches.map((candidate) =>
          el("button", {
            class: "finder-item",
            "data-app": candidate.id,
            on: {
              click: () => {
                this.open(candidate.id);
                finder.close();
              },
            },
          }, el("span", { class: "finder-glyph", text: candidate.icon }), el("span", { class: "finder-name", text: candidate.name }), el("span", { class: "finder-cats", text: (candidate.categories ?? []).join(", ") })),
        ),
      );
    };
    input.addEventListener("input", paint);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") list.querySelector(".finder-item")?.click();
    });
    const finder = this.manager.open({
      title: app.name,
      icon: app.icon,
      width: app.width,
      height: app.height,
      render: (body) => body.append(input, list),
    });
    paint();
    input.focus();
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
    const stage = el("div", { class: "craft-stage" });
    const footer = el("div", { class: "craft-status" });
    const servable = (status) => Boolean(status.state === "ready" && status.version);
    const paint = () => {
      const status = this.craft ? this.craft.status(app.id) : { id: app.id, state: "idle" };
      footer.textContent = this.craft ? craftStatusText(app.name, status) : app.name + ": loader not connected";
      if (stage.dataset.mounted === "frame") return;
      if (status.state === "downloading" || status.state === "verifying") {
        const percent = progressOf(status);
        stage.replaceChildren(
          el("div", { class: "app-unavailable craft-progress" },
            el("h3", { text: "Loading " + app.name }),
            el("div", { class: "craft-bar" }, el("div", { class: "craft-bar-fill", style: { width: (percent ?? 0) + "%" } })),
            el("p", { class: "craft-progress-text", text: status.state === "verifying" ? "Verifying " + app.name + " " + (status.available ?? "") + "..." : progressText(app.name, status) }),
            el("p", { class: "app-unavailable-detail", text: "The web build is about 127 MB; the first load is cached, later opens load from the cache." }),
          ),
        );
        return;
      }
      if (servable(status)) {
        stage.dataset.mounted = "frame";
        stage.replaceChildren(el("iframe", { class: "web-frame craft-frame", src: this.backend.appUrl(app, query), title: app.name, allow: "clipboard-read; clipboard-write; fullscreen" }));
        return;
      }
      stage.replaceChildren(
        el("div", { class: "app-unavailable" },
          el("h3", { text: app.name + " is not available yet" }),
          el("p", { text: "Its web build is served by the craft loader of " + this.backend.kind + ", which has not published it. Nothing is fetched until the loader can serve it." }),
          el("p", { class: "app-unavailable-detail", text: this.craft?.error ? "Loader: " + this.craft.error : "Loader: " + (this.craft?.reachable === false ? "unreachable" : "waiting") }),
        ),
      );
    };
    this.manager.open({
      title: app.name,
      icon: app.icon,
      width: app.width,
      height: app.height,
      render: (body) => body.append(stage, footer),
    });
    paint();
    if (this.craft) {
      const listener = (event) => {
        if (!footer.isConnected) {
          this.craft.removeEventListener("change", listener);
          return;
        }
        if (event.detail.app === app.id || event.detail.type === "unreachable" || event.detail.type === "refresh") paint();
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
    else if (app.kind === "finder") this.openFinder(app);
    else if (app.kind === "unavailable") this.announce(app.name + " is not in the web build yet (stage 3 apps)");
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

  showMenu(anchor) {
    const group = (kind) => this.apps.filter((app) => (app.kind ?? "web") === kind).map((app) => ({ label: app.icon + "  " + app.name, action: () => this.open(app.id) }));
    openPopup({
      anchor,
      items: [
        { header: "Web and Thebird" },
        ...group("web"),
        { separator: true },
        { header: "Artcraft" },
        ...group("craft"),
        { separator: true },
        { header: "System" },
        ...group("finder"),
      ],
    });
  }
}