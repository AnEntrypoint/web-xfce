import { el } from "./dom.mjs";
import { bool } from "./settings.mjs";

export const installScreensaver = ({ settings, shell }) => {
  let lastActivity = Date.now();
  let shown = null;
  const value = (path, fallback) => settings.get("xfce4-screensaver", path) ?? fallback;
  const dismiss = () => {
    shown?.remove();
    shown = null;
    lastActivity = Date.now();
  };
  const activate = () => {
    const locks = bool(value("lock/enabled", "false")) && bool(value("lock/saver-activation/enabled", "false"));
    if (locks) {
      shell.lock();
      return;
    }
    shown = el("div", { id: "screensaver", class: "lock-screen", text: "" });
    shown.addEventListener("pointerdown", dismiss);
    window.addEventListener("keydown", dismiss, { once: true, capture: true });
    document.body.append(shown);
  };
  for (const type of ["pointermove", "pointerdown", "keydown", "wheel"]) {
    window.addEventListener(type, () => {
      if (!shown) lastActivity = Date.now();
    }, true);
  }
  setInterval(() => {
    if (shown || document.getElementById("lock-screen")) return;
    if (!bool(value("saver/enabled", "false")) || !bool(value("saver/idle-activation/enabled", "false"))) return;
    const delayMinutes = Number(value("saver/idle-activation/delay", 10));
    if ((Date.now() - lastActivity) / 60000 >= delayMinutes) activate();
  }, 500);
  return { activate, dismiss };
};
