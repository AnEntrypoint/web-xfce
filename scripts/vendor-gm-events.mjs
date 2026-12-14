import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "web", "vendor", "gm-events");
const manifestPath = join(out, "manifest.json");
const repo = process.env.GM_LIB_REPO ?? join(root, "..", "gm-lib");
const FILE = "src/core/event-sources.js";
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8", maxBuffer: 1 << 24 });
const recorded = () => JSON.parse(readFileSync(manifestPath, "utf8"));

if (process.argv.includes("--verify")) {
  const { commit, sha256: pinned } = recorded();
  const vendored = sha256(readFileSync(join(out, "event-sources.js"), "utf8"));
  const upstream = sha256(git("show", `${commit}:${FILE}`));
  if (vendored !== pinned || upstream !== pinned) throw new Error(`gm-events: vendored ${vendored}, upstream ${upstream}, manifest ${pinned}`);
  console.log(`gm-events verified at gm-lib ${commit.slice(0, 12)}: ${pinned.slice(0, 12)}`);
} else {
  let known = null;
  try {
    known = recorded().commit;
  } catch {
    // no manifest yet: the first run pins the checkout's HEAD
  }
  const commit = git("rev-parse", process.env.GM_LIB_COMMIT ?? known ?? "HEAD").trim();
  const text = git("show", `${commit}:${FILE}`);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "event-sources.js"), text);
  writeFileSync(manifestPath, `${JSON.stringify({ generator: "scripts/vendor-gm-events.mjs", source: `gm-lib ${FILE}`, commit, sha256: sha256(text) }, null, 2)}\n`);
  console.log(`gm-events vendored from gm-lib ${commit.slice(0, 12)} to ${out}`);
}
