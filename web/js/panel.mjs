import { el } from "./dom.mjs";

export class Panel {
  constructor({ element, manager, launcher }) {
    this.manager = manager;
    this.launcher = launcher;
    this.tasks = el("div", { class: "tasks" });
    this.clock = el("time", { class: "clock" });
    const menuButton = el("button", {
      class: "app-menu-button",
      text: "Applications",
      on: { click: (event) => this.launcher.showMenu(event.currentTarget) },
    });
    element.replaceChildren(
      el("div", { class: "panel-left" }, menuButton),
      this.tasks,
      el("div", { class: "panel-right" }, this.clock),
    );
    manager.addEventListener("change", () => this.render());
    setInterval(() => this.tick(), 1000);
    this.tick();
    this.render();
  }

  tick() {
    this.clock.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  render() {
    this.tasks.replaceChildren(
      ...this.manager.windows.map((win) => {
        const classes = ["task"];
        if (win === this.manager.active && !win.minimized) classes.push("task-active");
        if (win.minimized) classes.push("task-minimized");
        return el("button", {
          class: classes.join(" "),
          title: win.title,
          text: `${win.icon} ${win.title}`,
          on: { click: () => this.toggle(win) },
        });
      }),
    );
  }

  toggle(win) {
    if (win.minimized || this.manager.active !== win) win.restore();
    else win.minimize();
  }
}
