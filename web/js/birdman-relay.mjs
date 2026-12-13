// The Thebird window is an iframe of this page. Birdman's extension answers only
// the top window of the tab it is active on, so a Birdman message from an
// embedded frame is carried up here and its replies are carried back down.
//
// Frame to desktop: {channel: "birdman", direction: "down"} messages from a
// frame of this page whose origin is this page's or the backend's. A request's
// id is rewritten to a relay id, because every frame's client numbers its own
// requests from 1.
// Desktop to frame: {channel: "birdman", direction: "up"} messages from the
// extension's bridge (this window itself). A reply goes to the frame that asked,
// with its own id back; an event or a connection state goes to every frame that
// has spoken. Each frame is addressed at the origin it spoke from.
// A frame that says hello is also told {channel: "birdman-relay", kind: "ready"},
// so it can tell "this desktop relays Birdman" from "nothing answered".

export const CHANNEL = "birdman";
export const RELAY_CHANNEL = "birdman-relay";

export const installBirdmanRelay = ({ backend, win = window } = {}) => {
  const trusted = (origin) => origin === win.location.origin || (backend?.origin != null && origin === backend.origin);
  const frames = () => [...win.document.querySelectorAll("iframe")].map((node) => node.contentWindow).filter(Boolean);
  const speakers = new Map();
  const routes = new Map();
  let sequence = 0;

  const live = () => {
    const present = new Set(frames());
    for (const source of speakers.keys()) if (!present.has(source)) speakers.delete(source);
    for (const [key, route] of routes) if (!present.has(route.source)) routes.delete(key);
    return speakers;
  };
  const tell = (source, data) => source.postMessage(data, speakers.get(source));

  const fromFrame = (event, data) => {
    if (data.direction !== "down" || !frames().includes(event.source) || !trusted(event.origin)) return;
    speakers.set(event.source, event.origin);
    if (data.kind === "hello") event.source.postMessage({ channel: RELAY_CHANNEL, kind: "ready" }, event.origin);
    if (data.kind !== "message" || !data.message) {
      win.postMessage({ channel: CHANNEL, direction: "down", kind: data.kind }, win.location.origin);
      return;
    }
    const id = "relay-" + ++sequence;
    routes.set(id, { source: event.source, id: data.message.id });
    win.postMessage({ channel: CHANNEL, direction: "down", kind: "message", message: { ...data.message, id } }, win.location.origin);
  };

  const fromBridge = (data) => {
    if (data.direction !== "up") return;
    if (data.kind === "message" && data.message?.id !== undefined) {
      const reply = routes.get(data.message.id);
      routes.delete(data.message.id);
      if (reply && live().has(reply.source)) tell(reply.source, { ...data, message: { ...data.message, id: reply.id } });
      return;
    }
    for (const source of live().keys()) tell(source, data);
  };

  const onMessage = (event) => {
    const data = event.data;
    if (!data || data.channel !== CHANNEL) return;
    if (event.source === win) fromBridge(data);
    else fromFrame(event, data);
  };
  win.addEventListener("message", onMessage);
  return () => win.removeEventListener("message", onMessage);
};
