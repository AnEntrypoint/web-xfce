import { test } from "node:test";
import assert from "node:assert/strict";
import { installBirdmanRelay } from "../web/js/birdman-relay.mjs";

const fakeWindow = (origin) => {
  const win = {
    location: { origin },
    sent: [],
    listeners: [],
    frames: [],
    document: { querySelectorAll: () => win.frames.map((contentWindow) => ({ contentWindow })) },
    addEventListener(type, fn) { if (type === "message") win.listeners.push(fn); },
    removeEventListener(type, fn) { win.listeners = win.listeners.filter((item) => item !== fn); },
    postMessage(data, targetOrigin) { win.sent.push({ data, targetOrigin }); },
    receive(data, source, origin) { for (const fn of [...win.listeners]) fn({ data, source, origin }); },
  };
  return win;
};

const setup = () => {
  const desktop = fakeWindow("https://desk.test");
  const first = fakeWindow("https://thebird.test");
  const second = fakeWindow("https://thebird.test");
  desktop.frames.push(first, second);
  const stop = installBirdmanRelay({ backend: { origin: "https://thebird.test" }, win: desktop });
  return { desktop, first, second, stop };
};

const request = (id, method = "Target.getTargets") => ({ channel: "birdman", direction: "down", kind: "message", message: { id, method, params: {} } });
const reply = (id, result = {}) => ({ channel: "birdman", direction: "up", kind: "message", message: { id, result } });
const toBridge = (desktop) => desktop.sent.filter((item) => item.data.channel === "birdman");
const fromBridge = (desktop, data) => desktop.receive(data, desktop, desktop.location.origin);

test("a hello from a backend frame reaches the bridge and the frame is told the desktop relays", () => {
  const { desktop, first } = setup();
  desktop.receive({ channel: "birdman", direction: "down", kind: "hello" }, first, "https://thebird.test");
  assert.deepEqual(toBridge(desktop), [{ data: { channel: "birdman", direction: "down", kind: "hello" }, targetOrigin: "https://desk.test" }]);
  assert.deepEqual(first.sent, [{ data: { channel: "birdman-relay", kind: "ready" }, targetOrigin: "https://thebird.test" }]);
});

test("each frame's request ids are rewritten, and a reply returns to the frame that asked with its own id", () => {
  const { desktop, first, second } = setup();
  desktop.receive(request("birdman-1"), first, "https://thebird.test");
  desktop.receive(request("birdman-1"), second, "https://thebird.test");
  const [a, b] = toBridge(desktop).map((item) => item.data.message.id);
  assert.notEqual(a, b);
  fromBridge(desktop, reply(b, { who: "second" }));
  assert.deepEqual(first.sent, []);
  assert.deepEqual(second.sent, [{ data: reply("birdman-1", { who: "second" }), targetOrigin: "https://thebird.test" }]);
  fromBridge(desktop, reply(a, { who: "first" }));
  assert.deepEqual(first.sent, [{ data: reply("birdman-1", { who: "first" }), targetOrigin: "https://thebird.test" }]);
  fromBridge(desktop, reply(a, { who: "again" }));
  assert.equal(first.sent.length, 1);
});

test("events and connection states go to every frame that has spoken, and only those", () => {
  const { desktop, first, second } = setup();
  desktop.receive({ channel: "birdman", direction: "down", kind: "hello" }, first, "https://thebird.test");
  first.sent.length = 0;
  fromBridge(desktop, { channel: "birdman", direction: "up", kind: "ready" });
  fromBridge(desktop, { channel: "birdman", direction: "up", kind: "message", message: { method: "Target.targetDestroyed", params: { targetId: "T1" } } });
  assert.deepEqual(first.sent.map((item) => item.data.kind), ["ready", "message"]);
  assert.deepEqual(second.sent, []);
});

test("nothing is relayed from an untrusted origin, a window that is not a frame, or a frame posting as the bridge", () => {
  const { desktop, first } = setup();
  desktop.receive(request("birdman-1"), first, "https://evil.test");
  desktop.receive(request("birdman-1"), fakeWindow("https://thebird.test"), "https://thebird.test");
  desktop.receive(reply("relay-1"), first, "https://thebird.test");
  desktop.receive({ channel: "birdman", direction: "up", kind: "ready" }, first, "https://thebird.test");
  assert.deepEqual(desktop.sent, []);
  assert.deepEqual(first.sent, []);
});

test("a frame of the desktop's own origin is trusted, and a backend of none trusts only the desktop origin", () => {
  const desktop = fakeWindow("https://desk.test");
  const same = fakeWindow("https://desk.test");
  const other = fakeWindow("https://thebird.test");
  desktop.frames.push(same, other);
  installBirdmanRelay({ backend: { origin: null }, win: desktop });
  desktop.receive(request("birdman-1"), other, "https://thebird.test");
  assert.deepEqual(desktop.sent, []);
  desktop.receive(request("birdman-1"), same, "https://desk.test");
  assert.equal(toBridge(desktop).length, 1);
});

test("a frame that was removed gets nothing and its routes are dropped", () => {
  const { desktop, first } = setup();
  desktop.receive(request("birdman-1"), first, "https://thebird.test");
  const [{ data }] = toBridge(desktop);
  desktop.frames.splice(0, 1);
  fromBridge(desktop, reply(data.message.id));
  fromBridge(desktop, { channel: "birdman", direction: "up", kind: "ready" });
  assert.deepEqual(first.sent, []);
});

test("the relay ignores its own forwarded requests and stops when asked", () => {
  const { desktop, first, stop } = setup();
  desktop.receive(request("birdman-1"), desktop, "https://desk.test");
  assert.deepEqual(desktop.sent, []);
  stop();
  desktop.receive(request("birdman-1"), first, "https://thebird.test");
  assert.deepEqual(desktop.sent, []);
});
