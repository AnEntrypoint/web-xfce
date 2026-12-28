import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.location = new URL("http://127.0.0.1:4300/?sandbox=work");
const { HOSTS, createHost, createHosts } = await import("../web/js/hosts.mjs");

const config = {
  backend: { kind: "thebird-almostnode", url: "https://thebird.test/base/", terminal: "/term" },
  freddie: { mode: "page", ui: "vendor/freddie-ui/index.html", url: "http://127.0.0.1:3080", start: "run freddie" },
};
const options = { sandbox: "work", base: "http://127.0.0.1:4300/index.html" };

test("every row derives url, origin, placeholder resolution and app urls", () => {
  const hosts = createHosts(config, { search: "", hostname: "127.0.0.1", ...options });
  assert.deepEqual(Object.keys(hosts), Object.keys(HOSTS));
  assert.equal(hosts.backend.url, "https://thebird.test/base");
  assert.equal(hosts.backend.origin, "https://thebird.test");
  assert.equal(hosts.backend.resolve("{backend}/sites/x/"), "https://thebird.test/base/sites/x/");
  assert.equal(hosts.freddie.resolve("{freddie}/x"), "http://127.0.0.1:3080/x");
  assert.equal(hosts.freddie.resolve("{backend}/x"), "{backend}/x");
  assert.equal(hosts.freddie.appUrl({}), "http://127.0.0.1:3080/");
  assert.equal(hosts.freddie.appUrl({ url: "{freddie}/chat" }), "http://127.0.0.1:3080/chat");
});

test("the backend scopes its own origin with the sandbox and leaves other origins alone", () => {
  const { backend, freddie } = createHosts(config, { search: "", hostname: "127.0.0.1", ...options });
  assert.equal(backend.appUrl({ url: "{backend}/sites/x/" }, "?a=1"), "https://thebird.test/base/sites/x/?a=1&sandbox=work");
  assert.equal(backend.rootUrl(), "https://thebird.test/base/?sandbox=work");
  assert.equal(backend.scope("https://other.test/p"), "https://other.test/p");
  assert.equal(backend.scope(""), "");
  assert.equal(backend.scope("/local?x=1"), "/local?x=1");
  assert.equal(backend.terminalUrl(), "https://thebird.test/base/term?sandbox=work");
  assert.equal(backend.terminalUrl("ls -l"), "https://thebird.test/base/term?run=ls+-l&sandbox=work");
  assert.equal(freddie.scope("http://127.0.0.1:3080/x"), "http://127.0.0.1:3080/x");
});

test("a backend of none scopes the page's own origin", () => {
  const backend = createHost("backend", {}, { sandbox: "work" });
  assert.equal(backend.origin, null);
  assert.equal(backend.kind, "none");
  assert.equal(backend.scope("/sites/x/"), "/sites/x/?sandbox=work");
  assert.equal(backend.scope("http://127.0.0.1:4300/y"), "http://127.0.0.1:4300/y?sandbox=work");
});

test("freddie derives its mode, ui address and start command", () => {
  const { freddie } = createHosts(config, { search: "", hostname: "127.0.0.1", ...options });
  assert.equal(freddie.inPage, true);
  assert.equal(freddie.uiUrl, "http://127.0.0.1:4300/vendor/freddie-ui/index.html");
  assert.equal(freddie.start, "run freddie");
  assert.equal(createHost("freddie", { mode: "server" }, options).inPage, false);
  assert.equal(createHost("freddie", {}, options).start, "");
  assert.equal(freddie.prewarm, "open");
  assert.equal(createHost("freddie", { prewarm: "idle" }, options).prewarm, "idle");
  assert.throws(() => createHost("freddie", { prewarm: "eager" }, options), /freddie\.prewarm must be one of open, idle/);
});

test("a query override applies only on a loopback page to a loopback address, and freddie's switches to server mode", () => {
  const search = "?backend=http://127.0.0.1:4180&freddie=http://localhost:3999";
  const on = createHosts(config, { search, hostname: "localhost", ...options });
  assert.equal(on.backend.url, "http://127.0.0.1:4180");
  assert.equal(on.backend.kind, "thebird-almostnode");
  assert.equal(on.freddie.url, "http://localhost:3999");
  assert.equal(on.freddie.inPage, false);
  const remotePage = createHosts(config, { search, hostname: "desk.example", ...options });
  assert.equal(remotePage.backend.url, "https://thebird.test/base");
  assert.equal(remotePage.freddie.inPage, true);
  const remoteTarget = createHosts(config, { search: "?backend=https://evil.test", hostname: "127.0.0.1", ...options });
  assert.equal(remoteTarget.backend.url, "https://thebird.test/base");
});

test("only a row with a probe can be probed, and the probe is false without an address or an answer", async () => {
  const { backend, freddie } = createHosts(config, { search: "", hostname: "127.0.0.1", ...options });
  assert.equal(backend.reachable, undefined);
  const requests = [];
  assert.equal(await freddie.reachable(async (...args) => requests.push(args)), true);
  assert.equal(requests[0][0], "http://127.0.0.1:3080/");
  assert.equal(requests[0][1].mode, "no-cors");
  assert.equal(await freddie.reachable(async () => { throw new Error("down"); }), false);
  assert.equal(await createHost("freddie", {}, options).reachable(async () => true), false);
});
