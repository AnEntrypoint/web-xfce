import { test } from "node:test";
import assert from "node:assert/strict";
import { TAGS, listen, trusting, frames, post, createRelay, createGate, createCalls } from "../web/js/channel.mjs";

const fakeWindow = (origin = "https://desk.test") => {
  const win = {
    location: { origin },
    sent: [],
    listeners: [],
    frames: [],
    document: { querySelectorAll: (selector) => win.frames.filter((frame) => !selector.includes("[") || frame.marked).map((contentWindow) => ({ contentWindow })).concat([{ contentWindow: null }]) },
    addEventListener(type, fn) { if (type === "message") win.listeners.push(fn); },
    removeEventListener(type, fn) { win.listeners = win.listeners.filter((item) => item !== fn); },
    postMessage(data, targetOrigin, transfer) { win.sent.push({ data, targetOrigin, transfer }); },
    receive(data, source, origin) { for (const fn of [...win.listeners]) fn({ data, source, origin }); },
  };
  return win;
};

test("listen matches the tag, picks the first peer that claims the source and applies its origin rule", () => {
  const win = fakeWindow();
  const calls = [];
  const known = {};
  const stop = listen(win, { ns: "x", v: 1 }, [
    { is: (source) => source === known.a, origin: (origin) => origin === "https://a.test", on: (event, data) => calls.push(["a", data.kind]) },
    { is: (source) => source === known.b, on: (event, data) => calls.push(["b", data.kind]) },
  ]);
  Object.assign(known, { a: {}, b: {} });
  win.receive({ ns: "x", v: 1, kind: "k" }, known.a, "https://a.test");
  win.receive({ ns: "x", v: 1, kind: "k" }, known.a, "https://evil.test");
  win.receive({ ns: "x", v: 1, kind: "k2" }, known.b, "https://anywhere.test");
  win.receive({ ns: "x", v: 2, kind: "k" }, known.b, "https://anywhere.test");
  win.receive({ ns: "x", v: 1, kind: "k" }, {}, "https://a.test");
  win.receive(null, known.b, "https://a.test");
  assert.deepEqual(calls, [["a", "k"], ["b", "k2"]]);
  stop();
  win.receive({ ns: "x", v: 1, kind: "k" }, known.b, "https://a.test");
  assert.equal(calls.length, 2);
});

test("a peer's handler table is keyed by kind, falls back to *, and ignores inherited names", () => {
  const win = fakeWindow();
  const seen = [];
  listen(win, (data) => typeof data.type === "string", [{ on: { one: () => seen.push("one"), "*": (event, data) => seen.push("rest:" + data.type) } }], "type");
  for (const type of ["one", "two", "constructor"]) win.receive({ type }, {}, "https://desk.test");
  assert.deepEqual(seen, ["one", "rest:two", "rest:constructor"]);
  const byFunction = [];
  listen(win, { z: 1 }, [{ on: { go: (event, data) => byFunction.push(data.verb) } }], (data) => data.verb);
  win.receive({ z: 1, verb: "go" }, {}, "https://desk.test");
  win.receive({ z: 1, verb: "stay" }, {}, "https://desk.test");
  assert.deepEqual(byFunction, ["go"]);
});

test("trusting accepts the page origin and the backend origin and nothing else", () => {
  const win = fakeWindow();
  const trust = trusting(win, { origin: "https://thebird.test" });
  assert.deepEqual(["https://desk.test", "https://thebird.test", "https://evil.test"].map(trust), [true, true, false]);
  assert.equal(trusting(win, { origin: null })("https://thebird.test"), false);
  assert.equal(trusting(win, undefined)("https://desk.test"), true);
});

test("frames lists the contentWindows of the matching iframes and skips detached ones", () => {
  const win = fakeWindow();
  const plain = fakeWindow();
  const marked = Object.assign(fakeWindow(), { marked: true });
  win.frames.push(plain, marked);
  assert.deepEqual(frames(win), [plain, marked]);
  assert.deepEqual(frames(win, "iframe[data-x]"), [marked]);
});

test("post stamps the tag, the origin and the transfer list", () => {
  const target = fakeWindow();
  post(target, TAGS.bridge, { id: 1 }, "https://x.test", [1]);
  assert.deepEqual(target.sent, [{ data: { ns: "webxfce", v: 1, id: 1 }, targetOrigin: "https://x.test", transfer: [1] }]);
});

test("a relay rewrites ids at a path, routes the reply back with its own id and forgets one-shot routes", () => {
  const relay = createRelay({ path: ["message", "id"] });
  const a = fakeWindow();
  const b = fakeWindow();
  const first = relay.route({ source: a, origin: "https://a.test" }, { kind: "message", message: { id: 1, method: "m" } });
  const second = relay.route({ source: b, origin: "https://b.test" }, { kind: "message", message: { id: 1 } });
  assert.notEqual(first.message.id, second.message.id);
  assert.equal(first.message.method, "m");
  relay.reply({ kind: "message", message: { id: second.message.id, result: 7 } });
  assert.deepEqual(b.sent, [{ data: { kind: "message", message: { id: 1, result: 7 } }, targetOrigin: "https://b.test", transfer: undefined }]);
  assert.deepEqual(a.sent, []);
  relay.reply({ kind: "message", message: { id: second.message.id } });
  assert.equal(b.sent.length, 1);
  relay.reply({ kind: "message", message: { id: "never-issued" } });
});

test("a kept route answers again, carries the transfer list and drops by source and own id", () => {
  const relay = createRelay();
  const win = fakeWindow();
  const { id } = relay.route({ source: win, origin: "https://a.test" }, { kind: "request", id: "q" });
  relay.reply({ kind: "chunk", id }, { keep: true, transfer: ["buf"] });
  relay.reply({ kind: "chunk", id }, { keep: true });
  assert.deepEqual(win.sent.map((item) => [item.data.id, item.transfer]), [["q", ["buf"]], ["q", undefined]]);
  assert.deepEqual(relay.drop(fakeWindow(), "q"), []);
  assert.deepEqual(relay.drop(win, "q"), [id]);
  relay.reply({ kind: "chunk", id }, { keep: true });
  assert.equal(win.sent.length, 2);
});

test("a relay broadcasts to the sources that spoke and prunes the ones that are gone", () => {
  const live = new Set();
  const relay = createRelay({ alive: () => live });
  const here = fakeWindow();
  const gone = fakeWindow();
  live.add(here).add(gone);
  relay.speak({ source: here, origin: "https://a.test" });
  relay.speak({ source: gone, origin: "https://b.test" });
  const { id } = relay.route({ source: gone, origin: "https://b.test" }, { id: 1 });
  relay.broadcast({ kind: "ready" });
  assert.equal(here.sent.length, 1);
  assert.equal(gone.sent.length, 1);
  live.delete(gone);
  relay.broadcast({ kind: "idle" });
  relay.reply({ id });
  assert.deepEqual(here.sent.map((item) => item.data.kind), ["ready", "idle"]);
  assert.equal(gone.sent.length, 1);
});

test("a gate queues until opened, then runs at once, and cancels a queued item by key", () => {
  const gate = createGate();
  const ran = [];
  gate.run("a", () => ran.push("a"));
  gate.run("b", () => ran.push("b"));
  assert.equal(gate.cancel("a"), true);
  assert.equal(gate.cancel("a"), false);
  assert.deepEqual(ran, []);
  gate.open();
  gate.run("c", () => ran.push("c"));
  assert.deepEqual(ran, ["b", "c"]);
  assert.equal(gate.cancel("c"), false);
});

test("calls settle a request by its reply key, reject on timeout and forget", async () => {
  const calls = createCalls({ key: "replyTo", prefix: "d" });
  const sentIds = [];
  const answered = calls.request((id) => sentIds.push(id), { timeout: 1000, error: "no answer" });
  assert.deepEqual(sentIds, ["d1"]);
  calls.settle({ replyTo: "d1", ok: true });
  assert.deepEqual(await answered, { replyTo: "d1", ok: true });
  calls.settle({ replyTo: "d1", ok: false });
  await assert.rejects(calls.request(() => {}, { timeout: 5, error: "no answer" }), /no answer/);
  const seen = [];
  calls.expect("x", (message) => seen.push(message.kind));
  calls.settle({ replyTo: "x", kind: "head" });
  calls.settle({ replyTo: "x", kind: "chunk" });
  calls.forget("x");
  calls.settle({ replyTo: "x", kind: "end" });
  assert.deepEqual(seen, ["head", "chunk"]);
  assert.equal(createCalls({ nextId: () => "fixed" }).nextId(), "fixed");
});
