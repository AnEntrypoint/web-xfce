import { el } from "./dom.mjs";

export const PANES = [
  ["Appearance", ["xsettings"]],
  ["Desktop", ["xfce4-desktop", "desktop-icons"]],
  ["Display", ["displays"]],
  ["File Manager", ["thunar"]],
  ["Keyboard", ["xfce4-keyboard-shortcuts", "accels"]],
  ["Notifications", ["xfce4-notifyd"]],
  ["Panel", ["xfce4-panel", "launcher-fields"]],
  ["Power Manager", ["xfce4-power-manager"]],
  ["Screensaver", ["xfce4-screensaver"]],
  ["Settings Manager", ["xfce4-settings-manager"]],
  ["Window Manager", ["xfwm4"]],
];

export const rowId = (channel, path) => {
  if (channel === "accels") return "desktop/accels.scm:" + path;
  if (channel === "launcher-fields") return "panel/" + path;
  if (channel === "desktop-icons") return "desktop/icons.screen0.yaml:" + path;
  return "xfconf/" + channel + ":" + path;
};

export const kindOf = (value) => {
  if (value === "true" || value === "false") return "bool";
  if (/^-?\d+$/.test(value)) return "int";
  if (/^-?\d*\.\d+$/.test(value)) return "number";
  return "text";
};

export const openSettingsManager = ({ manager, settings, app, pane = "Appearance" }) => {
  const width = Number(settings.get("xfce4-settings-manager", "last/window-width") ?? 640);
  const height = Number(settings.get("xfce4-settings-manager", "last/window-height") ?? 500);
  const search = el("input", { class: "sm-search", type: "search", placeholder: "Search", "aria-label": "Search settings" });
  const rows = el("div", { class: "sm-rows" });
  const nav = el("div", { class: "sm-nav" });
  let current = pane;

  const control = (channel, path, value) => {
    const kind = kindOf(value);
    const id = rowId(channel, path);
    const input = el("input", { "data-row": id, "data-kind": kind, "aria-label": path, type: kind === "bool" ? "checkbox" : kind === "text" ? "text" : "number", step: "any" });
    if (kind === "bool") input.checked = value === "true";
    else input.value = value;
    input.addEventListener("change", () => settings.set(channel, path, kind === "bool" ? String(input.checked) : input.value));
    return input;
  };

  const paint = () => {
    const query = search.value.trim().toLowerCase();
    const channels = PANES.find(([label]) => label === current)?.[1] ?? [];
    const items = [];
    for (const channel of channels) {
      for (const [path, value] of Object.entries(settings.channels[channel] ?? {})) {
        if (query && !path.toLowerCase().includes(query)) continue;
        items.push(el("label", { class: "sm-row" }, el("span", { class: "sm-path", text: path }), control(channel, path, String(value))));
      }
    }
    rows.replaceChildren(...items);
    nav.querySelectorAll(".sm-pane").forEach((button) => button.classList.toggle("selected", button.dataset.pane === current));
  };

  for (const [label] of PANES) {
    nav.append(el("button", { class: "sm-pane", "data-pane": label, text: label, on: { click: () => { current = label; if (win?.session) win.session.options.pane = label; paint(); } } }));
  }
  search.addEventListener("input", paint);

  const win = manager.open({
    appId: app.id,
    title: app.name,
    icon: app.icon,
    width,
    height,
    onClose: () => {
      settings.set("xfce4-settings-manager", "last/window-width", Math.round(win.rect.width));
      settings.set("xfce4-settings-manager", "last/window-height", Math.round(win.rect.height));
    },
    render: (body) => body.append(el("div", { class: "sm-layout" }, nav, el("div", { class: "sm-main" }, search, rows))),
  });
  paint();
  return win;
};
