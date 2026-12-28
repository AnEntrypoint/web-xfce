import { test } from "node:test";
import assert from "node:assert/strict";
import { installFreddieTunnel } from "../web/js/freddie-tunnel.mjs";
import { engineFrame } from "../web/js/engine-frame.mjs";
import { createTunnelFetch, installTunnelTransport } from "../web/js/freddie-ui-transport.mjs";
import { fakeWindow as plainWindow } from "./kit/fake-window.mjs";

const fakeWindow = (origin) => plainWindow(origin, { document: (win) => ({
  querySelectorAll: () => win.frames.filter((frame) => frame.ui).map((frame) => ({ contentWindow: frame })),
  createElement: () => ({ dataset: {}, style: {}, setAttribute() {}, remove() {}, contentWindow: fakeWindow("about:blank") }),
  body: { append: (node) => { win.host = node; } },
}) });

const backend = { origin: "https://thebird.test", terminalUrl: () => "https://thebird.test/?sandbox=default" };

const setup = () => {
  const desktop = fakeWindow("https://desk.test");
  const ui = Object.assign(fakeWindow("https://desk.test"), { ui: true });
  const other = Object.assign(fakeWindow("https://desk.test"), { ui: true });
  desktop.frames.push(ui, other);
  const tunnel = installFreddieTunnel({ backend, win: desktop });
  return { desktop, ui, other, tunnel };
};

const request = (id) => ({ ns: "freddie-tunnel", kind: "request", id, method: "POST", path: "/api/host.describe", headers: [], body: "{}" });

test("requests wait for the host's ready, carry relay ids and answer the frame that asked with its own id", () => {
  const { desktop, ui, other } = setup();
  desktop.receive(request("a"), ui, "https://desk.test");
  desktop.receive(request("a"), other, "https://desk.test");
  assert.ok(desktop.host, "the hidden host frame is created on the first request");
  const host = desktop.host.contentWindow;
  assert.deepEqual(host.sent, []);
  desktop.receive({ ns: "freddie-tunnel", kind: "ready" }, host, "https://thebird.test");
  const ids = host.sent.map((item) => item.data.id);
  assert.equal(host.sent.length, 2);
  assert.notEqual(ids[0], ids[1]);
  assert.ok(host.sent.every((item) => item.targetOrigin === "https://thebird.test" && item.data.kind === "request"));
  desktop.receive({ ns: "freddie-tunnel", kind: "head", id: ids[1], status: 200, headers: [] }, host, "https://thebird.test");
  const bytes = new Uint8Array([1, 2, 3]);
  desktop.receive({ ns: "freddie-tunnel", kind: "chunk", id: ids[1], bytes }, host, "https://thebird.test");
  desktop.receive({ ns: "freddie-tunnel", kind: "end", id: ids[1] }, host, "https://thebird.test");
  assert.deepEqual(ui.sent, []);
  assert.deepEqual(other.sent.map((item) => [item.data.kind, item.data.id, item.targetOrigin]), [["head", "a", "https://desk.test"], ["chunk", "a", "https://desk.test"], ["end", "a", "https://desk.test"]]);
  desktop.receive({ ns: "freddie-tunnel", kind: "chunk", id: ids[1], bytes }, host, "https://thebird.test");
  assert.equal(other.sent.length, 3, "an ended route is forgotten");
});

test("messages from frames that are not Freddie UI frames or not at the desktop's origin are ignored", () => {
  const { desktop, ui } = setup();
  const stranger = fakeWindow("https://desk.test");
  desktop.receive(request("x"), stranger, "https://desk.test");
  desktop.receive(request("y"), ui, "https://evil.test");
  assert.equal(desktop.host, undefined);
});

test("an abort from the UI reaches the host under the relay id, and a queued request is dropped", () => {
  const { desktop, ui } = setup();
  desktop.receive(request("q"), ui, "https://desk.test");
  desktop.receive({ ns: "freddie-tunnel", kind: "abort", id: "q" }, ui, "https://desk.test");
  const host = desktop.host.contentWindow;
  desktop.receive({ ns: "freddie-tunnel", kind: "ready" }, host, "https://thebird.test");
  assert.deepEqual(host.sent, []);
  desktop.receive(request("r"), ui, "https://desk.test");
  desktop.receive({ ns: "freddie-tunnel", kind: "abort", id: "r" }, ui, "https://desk.test");
  assert.deepEqual(host.sent.map((item) => item.data.kind), ["request", "abort"]);
});

test("the UI's tunnelled fetch turns head, chunk and end messages into a streaming Response", async () => {
  const win = fakeWindow("https://desk.test");
  const target = fakeWindow("https://desk.test");
  const tunnelFetch = createTunnelFetch({ target, win });
  const pending = tunnelFetch("https://desk.test/api/events.mux");
  const [{ data }] = target.sent;
  assert.equal(data.kind, "request");
  assert.equal(data.method, "GET");
  assert.equal(data.path, "/api/events.mux");
  assert.equal(data.body, null);
  const answer = (message) => win.receive({ ns: "freddie-tunnel", id: data.id, ...message }, target, "https://desk.test");
  answer({ kind: "head", status: 200, headers: [["content-type", "text/event-stream"]] });
  const response = await pending;
  assert.equal(response.headers.get("content-type"), "text/event-stream");
  answer({ kind: "chunk", bytes: new TextEncoder().encode("data: 1\n\n") });
  answer({ kind: "end" });
  assert.equal(await response.text(), "data: 1\n\n");
});

test("a failure from the host rejects the fetch that is waiting for its head", async () => {
  const win = fakeWindow("https://desk.test");
  const target = fakeWindow("https://desk.test");
  const tunnelFetch = createTunnelFetch({ target, win });
  const pending = tunnelFetch("https://desk.test/api/session.list", { method: "POST", body: "{}" });
  await new Promise((resolve) => setImmediate(resolve));
  const [{ data }] = target.sent;
  assert.equal(data.body, "{}");
  win.receive({ ns: "freddie-tunnel", id: data.id, kind: "fail", message: "host down" }, target, "https://desk.test");
  await assert.rejects(pending, /host down/);
});

test("a frame the craft loader already started is the Freddie host, so the engine boots once", () => {
  const { desktop, ui } = setup();
  const crafted = engineFrame(backend.terminalUrl(), desktop);
  assert.equal(desktop.host, crafted);
  desktop.host = null;
  desktop.receive(request("s"), ui, "https://desk.test");
  assert.equal(desktop.host, null, "the tunnel appended no second frame");
  desktop.receive({ ns: "freddie-tunnel", kind: "ready" }, crafted.contentWindow, "https://thebird.test");
  assert.equal(crafted.contentWindow.sent.length, 1);
  assert.equal(engineFrame(backend.terminalUrl(), desktop), crafted);
});

test("warm only boots the host frame, which starts the host on its own, and sends the host nothing", () => {
  const { desktop, ui, tunnel } = setup();
  tunnel.warm();
  tunnel.warm();
  assert.ok(desktop.host, "warm creates the hidden host frame before any UI request");
  const host = desktop.host.contentWindow;
  desktop.receive({ ns: "freddie-tunnel", kind: "ready" }, host, "https://thebird.test");
  assert.deepEqual(host.sent, [], "a request from warm would count as this tab opening Freddie");
  desktop.receive(request("a"), ui, "https://desk.test");
  assert.equal(host.sent.length, 1, "a UI request after warm goes straight to the open host");
});

test("owner messages reach onOwner with whether a Freddie window has asked the host for anything", () => {
  const desktop = fakeWindow("https://desk.test");
  const ui = Object.assign(fakeWindow("https://desk.test"), { ui: true });
  desktop.frames.push(ui);
  const seen = [];
  const tunnel = installFreddieTunnel({ backend, win: desktop, onOwner: (owner) => seen.push(owner) });
  tunnel.warm();
  const host = desktop.host.contentWindow;
  desktop.receive({ ns: "freddie-tunnel", kind: "ready" }, host, "https://thebird.test");
  desktop.receive({ ns: "freddie-tunnel", kind: "owner", state: "busy", sandbox: "default", message: "held elsewhere" }, host, "https://thebird.test");
  desktop.receive(request("a"), ui, "https://desk.test");
  desktop.receive(request("b"), ui, "https://desk.test");
  desktop.receive({ ns: "freddie-tunnel", kind: "owner", state: "here", sandbox: "default" }, host, "https://thebird.test");
  desktop.receive({ ns: "freddie-tunnel", kind: "owner", state: "moved", sandbox: "default" }, fakeWindow("https://thebird.test"), "https://thebird.test");
  assert.deepEqual(seen, [{ state: "busy", wanted: false }, { state: "busy", wanted: true }, { state: "here", wanted: true }], "only the engine frame speaks for the owner, and the first request reports once");
  assert.deepEqual(ui.sent, [], "owner messages are not relayed to the UI");
});

test("the installed transport asserts the host is local, because the tunnel ends at this browser's own backend frame whatever host served the UI", () => {
  const win = fakeWindow("https://anentrypoint.github.io");
  const target = fakeWindow("https://anentrypoint.github.io");
  class ApiClient {}
  try {
    const transport = installTunnelTransport(ApiClient, { target, win });
    assert.equal(globalThis.__FREDDIE_TRANSPORT__, transport);
    assert.equal(transport.isLoopback, true);
    assert.ok(transport.createApiClient() instanceof ApiClient);
    assert.equal(typeof transport.fetch, "function");
  } finally {
    delete globalThis.__FREDDIE_TRANSPORT__;
  }
});
