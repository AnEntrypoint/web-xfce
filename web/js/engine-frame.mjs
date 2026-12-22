// One frame per backend page: the craft loader, the Freddie host and the Terminal window all live in the
// page that `rootUrl` and `terminalUrl` name, so a role asks for the frame by address and a second role
// gets the frame that is already running instead of booting the engine again. The frame is hidden until a
// window seats it (engine-seat.mjs); its address and document never change when it is seated or parked.
// Its viewport is a real 720 by 440 even while it is invisible: a 1 by 1 viewport made the page's tile area
// zero wide (every tile reported width -8) and fitted its terminal to xterm's minimum of 2 columns by 1 row.
// It lives in the window surface, so its stacking order is compared with the windows' own.
const frames = new WeakMap();
const seats = new WeakMap();
export const THEBIRD_ALLOW = "clipboard-read; clipboard-write; fullscreen; microphone; camera; serial; usb; bluetooth";
export const HIDDEN = { position: "fixed", width: "720px", height: "440px", border: "0", opacity: "0", pointerEvents: "none", left: "-10px", top: "-10px", visibility: "visible", zIndex: "", clipPath: "" };
export const peekEngineFrame = (url, win = window) => frames.get(win)?.get(url);
export const seatOf = (frame) => seats.get(frame) ?? null;
export const setSeat = (frame, seat) => (seat ? seats.set(frame, seat) : seats.delete(frame));
export const engineFrame = (url, win = window) => {
  if (!frames.has(win)) frames.set(win, new Map());
  const known = peekEngineFrame(url, win);
  if (known) return known;
  const frame = win.document.createElement("iframe");
  frame.id = "backend-frame";
  frame.title = "Backend";
  frame.src = url;
  frame.setAttribute("allow", THEBIRD_ALLOW);
  frame.setAttribute("aria-hidden", "true");
  Object.assign(frame.style, HIDDEN);
  (win.document.getElementById?.("surface") ?? win.document.body).append(frame);
  frames.get(win).set(url, frame);
  return frame;
};
