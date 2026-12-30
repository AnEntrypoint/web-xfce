// The one postMessage library under every seam between the desktop and its frames
// (Birdman relay, Freddie tunnel, backend bridge, Thebird host, Freddie UI transport,
// craft file host): each is a short declaration over these pieces. docs/channels.md.

export const TAGS = {
  birdman: { channel: "birdman" },
  birdmanRelay: { channel: "birdman-relay" },
  tunnel: { ns: "freddie-tunnel" },
  bridge: { ns: "webxfce", v: 1 },
  thebird: { thebirdDesktop: 1 },
  freefallSeat: { ns: "freefall-seat" },
};

const matches = (tag, data) => (typeof tag === "function" ? tag(data) : Object.entries(tag).every(([key, value]) => data[key] === value));

export const listen = (win, tag, peers, kind = "kind") => {
  const kindOf = typeof kind === "function" ? kind : (data) => data[kind];
  const onMessage = (event) => {
    const data = event.data;
    if (!data || !matches(tag, data)) return;
    const peer = peers.find((candidate) => !candidate.is || candidate.is(event.source, event));
    if (!peer || (peer.origin && !peer.origin(event.origin))) return;
    const { on } = peer;
    const kind = typeof on === "function" ? null : kindOf(data);
    (typeof on === "function" ? on : Object.hasOwn(on, kind) ? on[kind] : on["*"])?.(event, data);
  };
  win.addEventListener("message", onMessage);
  return () => win.removeEventListener("message", onMessage);
};

export const trusting = (win, backend) => (origin) => origin === win.location.origin || (backend?.origin != null && origin === backend.origin);

export const frames = (win, selector = "iframe") => [...win.document.querySelectorAll(selector)].map((node) => node.contentWindow).filter(Boolean);

export const post = (target, tag, message, origin, transfer) => target.postMessage({ ...tag, ...message }, origin, transfer);

const read = (path, from) => path.reduce((value, key) => value?.[key], from);
const write = (path, from, value) => (path.length ? { ...from, [path[0]]: write(path.slice(1), from?.[path[0]], value) } : value);

export const createRelay = ({ path = ["id"], alive = () => null } = {}) => {
  const routes = new Map();
  const speakers = new Map();
  let sequence = 0;
  const prune = () => {
    const present = alive();
    if (present) {
      for (const source of speakers.keys()) if (!present.has(source)) speakers.delete(source);
      for (const [id, route] of routes) if (!present.has(route.source)) routes.delete(id);
    }
    return present;
  };
  return {
    speak: (event) => speakers.set(event.source, event.origin),
    route(event, message) {
      const id = "relay-" + ++sequence;
      routes.set(id, { source: event.source, origin: event.origin, id: read(path, message) });
      return write(path, message, id);
    },
    reply(message, { keep = false, transfer } = {}) {
      const id = read(path, message);
      const route = routes.get(id);
      if (!route) return;
      if (!keep) routes.delete(id);
      const present = prune();
      if (!present || present.has(route.source)) route.source.postMessage(write(path, message, route.id), route.origin, transfer);
    },
    broadcast(message) {
      prune();
      for (const [source, origin] of speakers) source.postMessage(message, origin);
    },
    drop(source, id) {
      const dropped = [...routes].filter(([, route]) => route.source === source && route.id === id).map(([relayed]) => relayed);
      for (const relayed of dropped) routes.delete(relayed);
      return dropped;
    },
  };
};

export const createGate = () => {
  let queue = [];
  let open = false;
  return {
    run(key, task) {
      if (open) task();
      else queue.push({ key, task });
    },
    cancel(key) {
      const before = queue.length;
      queue = queue.filter((item) => item.key !== key);
      return queue.length !== before;
    },
    open() {
      open = true;
      for (const { task } of queue.splice(0)) task();
    },
  };
};

export const createCalls = ({ key = "id", prefix = "", nextId = null } = {}) => {
  const table = new Map();
  let count = 0;
  const calls = {
    nextId: nextId ?? (() => prefix + ++count),
    expect: (id, handler) => table.set(id, handler),
    forget: (id) => table.delete(id),
    settle: (message) => table.get(message[key])?.(message),
    request: (send, { timeout, error }) =>
      new Promise((resolve, reject) => {
        const id = calls.nextId();
        const timer = setTimeout(() => {
          table.delete(id);
          reject(new Error(error));
        }, timeout);
        table.set(id, (reply) => {
          clearTimeout(timer);
          table.delete(id);
          resolve(reply);
        });
        send(id);
      }),
  };
  return calls;
};
