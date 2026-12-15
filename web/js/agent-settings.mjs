import { el } from "./dom.mjs";

const FIELDS = [
  ["provider", "Provider", "text"],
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
    const show = () => {
      const current = api.get();
      for (const [name] of FIELDS) if (name !== "apiKey" && inputs[name] !== inputs[name].ownerDocument.activeElement) inputs[name].value = current[name] ?? "";
      inputs.apiKey.placeholder = current.apiKey ?? "not set";
    };
    show();
    const off = api.subscribe?.(() => (form.isConnected ? show() : off()));
    status.textContent = "Shared by Freddie, the Terminal and gm: every agent on this desktop uses these.";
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
