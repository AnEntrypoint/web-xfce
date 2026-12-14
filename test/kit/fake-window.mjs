export const fakeWindow = (origin = "https://desk.test", { document, transfer = false } = {}) => {
  const win = {
    location: { origin },
    sent: [],
    listeners: [],
    frames: [],
    addEventListener(type, fn) { if (type === "message") win.listeners.push(fn); },
    removeEventListener(type, fn) { win.listeners = win.listeners.filter((item) => item !== fn); },
    postMessage(data, targetOrigin, moved) { win.sent.push(transfer || moved !== undefined ? { data, targetOrigin, transfer: moved } : { data, targetOrigin }); },
    receive(data, source, sourceOrigin) { for (const fn of [...win.listeners]) fn({ data, source, origin: sourceOrigin }); },
  };
  win.document = document?.(win) ?? { querySelectorAll: () => win.frames.map((contentWindow) => ({ contentWindow })) };
  return win;
};
