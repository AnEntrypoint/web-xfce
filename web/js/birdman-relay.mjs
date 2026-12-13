// The Thebird window is an iframe of this page. Birdman's extension answers only
// the top window of the tab it is granted on, so a Birdman message from an
// embedded frame is carried up here and its replies are carried back down.
// Only frames whose origin is the backend's (the same origin as this page, or
// the configured backend) are relayed; nothing else is.

export const CHANNEL = "birdman";

export const installBirdmanRelay = ({ backend, win = window } = {}) => {
  const trusted = (origin) => origin === win.location.origin || (backend?.origin && origin === backend.origin);
  const frames = () => [...win.document.querySelectorAll("iframe")].map((node) => node.contentWindow).filter(Boolean);
  const childOf = (source) => frames().includes(source);
  const up = (data) => {
    win.postMessage(data, win.location.origin);
  };

  const onMessage = (event) => {
    const data = event.data;
    if (!data || data.channel !== CHANNEL) return;
    if (event.source === win) {
      if (data.direction !== "up") return;
      for (const child of frames()) {
        child.postMessage(data, "*");
      }
      return;
    }
    if (!childOf(event.source) || !trusted(event.origin)) return;
    if (data.direction !== "down") return;
    up(data);
  };
  win.addEventListener("message", onMessage);
  return () => win.removeEventListener("message", onMessage);
};
