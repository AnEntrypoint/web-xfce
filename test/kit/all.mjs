import { spawnSync } from "node:child_process";
import path from "node:path";
import { root } from "./util.mjs";

const TESTS = [
  ["backend-bridge", "backend-bridge.test.mjs"],
  ["birdman-relay", "birdman-relay.test.mjs", "test"],
  ["birdman-embedded", "birdman-embedded.test.mjs"],
  ["channel", "channel.test.mjs", "test"],
  ["craft-desktop", "craft-desktop.test.mjs"],
  ["desktop-icons", "desktop-icons.test.mjs"],
  ["engine-seat", "engine-seat.test.mjs"],
  ["engine-seat-thebird", "engine-seat-thebird.test.mjs"],
  ["freddie-tunnel", "freddie-tunnel.test.mjs", "test"],
  ["hosts", "hosts.test.mjs", "test"],
  ["mcp-client-witness", "mcp-client-witness.mjs"],
  ["mcp-desktop", "mcp-desktop.test.mjs"],
  ["ops", "ops.test.mjs"],
  ["sandbox", "sandbox.test.mjs"],
  ["sandbox-thebird", "sandbox-thebird.test.mjs"],
  ["servers", "servers.test.mjs"],
  ["agent-settings", "agent-settings.test.mjs"],
  ["shell-parity", "shell-parity.mjs"],
  ["x-direct", "local-x/x-direct.mjs"],
  ["edge-x", "local-x/edge-x.mjs"],
  ["edge-app", "local-x/edge-app.mjs"],
  ["x-scope", "local-x/x-scope.mjs"],
  ["x-view", "local-x/x-view.mjs"],
  ["agent-events", "agent-events-hosted.test.mjs", "hosted"],
  ["behaviour", "behaviour-hosted.test.mjs", "hosted"],
  ["behaviour2", "behaviour2-hosted.test.mjs", "hosted"],
  ["behaviour3", "behaviour3-hosted.test.mjs", "hosted"],
  ["behaviour4", "behaviour4-hosted.test.mjs", "hosted"],
  ["behaviour5", "behaviour5-hosted.test.mjs", "hosted"],
  ["craft-live", "craft-live-hosted.test.mjs", "hosted"],
  ["craft-open-sweep", "craft-open-sweep-hosted.mjs", "hosted"],
  ["craft-tools", "craft-tools-hosted.mjs", "hosted"],
  ["e2e", "e2e-hosted.mjs", "hosted"],
  ["hosted-witness", "hosted-witness.test.mjs", "hosted"],
  ["parity", "parity-hosted.test.mjs", "hosted"],
  ["settings", "settings-hosted.test.mjs", "hosted"],
  ["shortcuts", "shortcuts-hosted.test.mjs", "hosted"],
  ["stage3", "stage3-hosted.test.mjs", "hosted"],
  ["stage3b", "stage3b-hosted.test.mjs", "hosted"],
  ["stage4", "stage4-hosted.test.mjs", "hosted"],
  ["workspace-files", "workspace-files-hosted.mjs", "hosted"],
];

const args = process.argv.slice(2);
const flag = (name) => args.includes("--" + name);
const skip = args.includes("--skip") ? args[args.indexOf("--skip") + 1].split(",") : [];
const named = args.filter((arg, i) => !arg.startsWith("--") && args[i - 1] !== "--skip");
const picked = TESTS.filter(([name, , kind]) => (named.length ? named.includes(name) : flag("all") || kind !== "hosted") && !skip.includes(name));

const summary = picked.map(([name, file, kind]) => {
  const started = Date.now();
  const run = spawnSync(process.execPath, [...(kind === "test" ? ["--test"] : []), path.join(root, "test", file)], { cwd: root, encoding: "utf8", timeout: 900000 });
  const skipped = /^SKIPPED/m.test(run.stdout);
  const status = skipped ? "SKIPPED" : run.status === 0 ? "PASS" : "FAIL";
  const failed = run.status === 0 ? [] : [...run.stdout.matchAll(/^FAILED: (.*)$/gm)].flatMap((m) => m[1].split(", ")).concat([...run.stdout.matchAll(/"(\w+)": false/g)].map((m) => m[1]));
  console.log(`${status.padEnd(8)}${name} (${Math.round((Date.now() - started) / 1000)}s)${failed.length ? " failed: " + [...new Set(failed)].join(", ") : ""}`);
  if (status === "FAIL" && !failed.length) console.log((run.stdout + run.stderr).split("\n").slice(-12).join("\n"));
  return status;
});
console.log(`${summary.filter((s) => s === "PASS").length}/${summary.length} passed, ${summary.filter((s) => s === "SKIPPED").length} skipped`);
process.exit(summary.includes("FAIL") ? 1 : 0);
