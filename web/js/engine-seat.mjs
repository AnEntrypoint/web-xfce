// A window seats the engine frame: the one hidden frame the craft loader and the Freddie host share is
// laid over the window's body rectangle, so the Terminal window is a view of the running engine instead of
// a second page. An iframe cannot move in the DOM without reloading, so the frame stays where it is and
// follows the window: its rectangle and stacking order are the window's (the frame sits in the window
// surface, after its window, so the same z-index puts it over its window and under every window raised
// above it), minimizing, shading, a hidden
// workspace park it, and a drag, a resize or a window that is not the active one take its pointer away
// (the click lands on the window, which raises and focuses it, and from then on reaches the terminal), and releasing parks it without a reload.

import { HIDDEN, seatOf, setSeat } from "./engine-frame.mjs";

const GRIP = 14;
const OBSERVED = { attributes: true, attributeFilter: ["style", "class", "hidden"] };
const SEATED_STYLE = { visibility: "visible", pointerEvents: "none" };

export const seatEngineFrame = (frame, appWindow, win = frame.ownerDocument.defaultView) => {
  if (seatOf(frame)) throw new Error("the engine frame is already seated in window " + seatOf(frame).window.id);
  const { el, body, grip, manager } = appWindow;
  const doc = frame.ownerDocument;
  let seated = true;
  let wasActive = false;
  const seat = { frame, window: appWindow };

  const park = () => {
    const { width, height } = frame.style;
    Object.assign(frame.style, { visibility: "hidden", pointerEvents: "none", left: "-20000px", top: "-20000px", width: width === HIDDEN.width ? "720px" : width, height: height === HIDDEN.height ? "440px" : height });
  };

  const sync = () => {
    if (!seated) return;
    const rect = body.getBoundingClientRect();
    const shown = el.isConnected && !el.hidden && rect.width > 0 && rect.height > 0;
    if (!shown) {
      park();
      wasActive = false;
      return;
    }
    const active = el.classList.contains("active");
    const busy = el.classList.contains("moving") || el.classList.contains("resizing");
    const cornerFree = win.getComputedStyle(grip).display !== "none";
    Object.assign(frame.style, SEATED_STYLE, {
      left: rect.left + "px",
      top: rect.top + "px",
      width: rect.width + "px",
      height: rect.height + "px",
      zIndex: el.style.zIndex || "auto",
      opacity: win.getComputedStyle(el).opacity,
      pointerEvents: busy || !active ? "none" : "auto",
      clipPath: cornerFree ? "polygon(0 0, 100% 0, 100% calc(100% - " + GRIP + "px), calc(100% - " + GRIP + "px) calc(100% - " + GRIP + "px), calc(100% - " + GRIP + "px) 100%, 0 100%)" : "",
    });
    if (active && !wasActive && doc.activeElement !== frame) frame.focus({ preventScroll: true });
    wasActive = active;
  };

  const onBlur = () => {
    if (seated && doc.activeElement === frame && !el.hidden && !el.classList.contains("active")) manager.focus(appWindow);
  };

  const mutations = new win.MutationObserver(sync);
  const resizes = new win.ResizeObserver(sync);
  mutations.observe(el, OBSERVED);
  resizes.observe(body);
  manager.addEventListener("change", sync);
  win.addEventListener("resize", sync);
  win.addEventListener("blur", onBlur);
  frame.removeAttribute("aria-hidden");
  frame.title = appWindow.title;
  frame.dataset.seated = String(appWindow.id);
  if (el.parentNode === frame.parentNode && frame.compareDocumentPosition(el) & 4) frame.parentNode.insertBefore(el, frame);
  setSeat(frame, seat);
  sync();

  seat.sync = sync;
  seat.release = () => {
    if (!seated) return;
    seated = false;
    mutations.disconnect();
    resizes.disconnect();
    manager.removeEventListener("change", sync);
    win.removeEventListener("resize", sync);
    win.removeEventListener("blur", onBlur);
    setSeat(frame, null);
    park();
    frame.setAttribute("aria-hidden", "true");
    frame.title = "Backend";
    delete frame.dataset.seated;
  };
  return seat;
};
