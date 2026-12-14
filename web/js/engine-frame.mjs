// One hidden frame per backend page: the craft loader and the Freddie host both live in the page
// that `rootUrl` and `terminalUrl` name, so a role asks for the frame by address and a second role
// gets the frame that is already running instead of booting the engine again.

const frames = new WeakMap();

export const peekEngineFrame = (url, win = window) => frames.get(win)?.get(url);

export const engineFrame = (url, win = window) => {
  if (!frames.has(win)) frames.set(win, new Map());
  const known = peekEngineFrame(url, win);
  if (known) return known;
  const frame = win.document.createElement("iframe");
  frame.id = "backend-frame";
  frame.title = "Backend";
  frame.src = url;
  frame.setAttribute("aria-hidden", "true");
  Object.assign(frame.style, { position: "fixed", width: "1px", height: "1px", border: "0", opacity: "0", pointerEvents: "none", left: "-10px", top: "-10px" });
  win.document.body.append(frame);
  frames.get(win).set(url, frame);
  return frame;
};
