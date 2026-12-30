import { el } from "./dom.mjs";

const FIELDS = [
  ["provider", "Provider name", "text"],
  ["baseUrl", "Base URL", "text"],
  ["model", "Model", "text"],
  ["fallbackModels", "Fallback models", "text"],
  ["apiKey", "API key", "password"],
];

const settingsOf = (frame) => {
  try {
    return frame.contentWindow?.THEBIRD_SETTINGS ?? null;
  } catch {
    throw new Error("the backend page is on another origin; its settings cannot be reached from here");
  }
};

const originOf = (url) => {
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
};

const providerChooser = (api, inputs) => {
  const other = el("option", { value: "" });
  const select = el("select", { name: "preset", "aria-label": "Provider" }, ...api.providers().map(({ id, name }) => el("option", { value: id, text: name })), other);
  select.addEventListener("change", () => {
    const preset = api.providers().find(({ id }) => id === select.value);
    if (!preset) return;
    inputs.provider.value = preset.name;
    inputs.baseUrl.value = preset.baseUrl;
    inputs.model.value = preset.model;
    inputs.apiKey.value = "";
  });
  const follow = ({ baseUrl }) => {
    other.textContent = baseUrl ? "Other" : "Choose a provider";
    if (select !== select.ownerDocument.activeElement) select.value = api.providers().find((preset) => originOf(preset.baseUrl) === originOf(baseUrl))?.id ?? "";
  };
  return { row: el("label", { class: "sm-row" }, el("span", { class: "sm-path", text: "Provider" }), select), follow };
};

export const agentSettingsForm = ({ frame, timeoutMs = 30000 }) => {
  const status = el("div", { class: "sm-agent-status", text: "Starting the engine…" });
  const form = el("form", { class: "sm-agent", hidden: true });
  const inputs = {};
  for (const [name, label, type] of FIELDS) {
    inputs[name] = el("input", { name, type, autocomplete: "off", "aria-label": label });
    form.append(el("label", { class: "sm-row" }, el("span", { class: "sm-path", text: label }), inputs[name]));
  }
  const save = el("button", { type: "submit", text: "Save" });
  form.append(save);
  const started = Date.now();
  const wait = () => {
    let api;
    try {
      api = settingsOf(frame());
    } catch (error) {
      status.textContent = error.message;
      return;
    }
    if (!api) {
      if (Date.now() - started > timeoutMs) status.textContent = "The engine did not publish its settings.";
      else setTimeout(wait, 250);
      return;
    }
    const chooser = api.providers ? providerChooser(api, inputs) : null;
    if (chooser) form.prepend(chooser.row);
    const show = () => {
      const current = api.get();
      chooser?.follow(current);
      for (const [name] of FIELDS) if (name !== "apiKey" && inputs[name] !== inputs[name].ownerDocument.activeElement) inputs[name].value = current[name] ?? "";
      inputs.apiKey.placeholder = current.apiKey ?? "not set";
    };
    show();
    const off = api.subscribe?.(() => (form.isConnected ? show() : off()));
    status.textContent = "Set once for every agent on this desktop: gm, Freddie, opencode and Freefall.";
    form.hidden = false;
    form.onsubmit = (event) => {
      event.preventDefault();
      const patch = Object.fromEntries(FIELDS.filter(([name]) => name !== "apiKey" || inputs.apiKey.value).map(([name]) => [name, inputs[name].value.trim()]));
      api.save(patch);
      inputs.apiKey.value = "";
      inputs.apiKey.placeholder = api.get().apiKey ?? "not set";
      status.textContent = "Saved. The next agent turn uses it. ";
    };
  };
  wait();
  return el("div", { class: "sm-agent-wrap" }, status, form);
};
