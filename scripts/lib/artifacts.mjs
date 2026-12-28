import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { walk } from "./precompress.mjs";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const LOCK = join(root, "artifacts.lock.json");
const CACHE = join(root, ".artifacts");

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const readLock = () => JSON.parse(readFileSync(LOCK, "utf8"));
export const writeLock = (lock) => writeFileSync(LOCK, JSON.stringify(lock, null, 2) + "\n");

export const releaseUrl = (repo, tag, asset) => `${process.env.ARTIFACTS_MIRROR ?? "https://github.com"}/${repo}/releases/download/${tag}/${asset}`;

const download = async (url) => {
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
};

export const verifyTree = (dir, manifest) => {
  const listed = new Map(manifest.files.map((file) => [file.path, file]));
  const found = walk(dir).map((file) => file.slice(dir.length + 1).split("\\").join("/"));
  for (const path of found) if (!listed.has(path)) throw new Error(`${manifest.name}: unlisted file ${path}`);
  for (const [path, file] of listed) {
    const bytes = readFileSync(join(dir, path));
    if (bytes.length !== file.size || sha256(bytes) !== file.sha256) throw new Error(`${manifest.name}: ${path} does not match its manifest entry`);
  }
  return found.length;
};

const entryOf = (lock, name) => {
  const entry = lock.artifacts[name];
  if (!entry) throw new Error(`artifacts.lock.json has no entry for ${name} (it has ${Object.keys(lock.artifacts).join(", ")})`);
  return entry;
};

export const materialize = async (name) => {
  const entry = entryOf(readLock(), name);
  if (!entry.tag) return { name, dir: join(root, entry.fallback), source: `vendored ${entry.fallback} (no release pinned)` };
  const dir = join(CACHE, name, entry.sha256.slice(0, 16));
  const marker = join(dir, ".verified");
  if (!existsSync(marker)) {
    const archive = await download(releaseUrl(entry.repo, entry.tag, entry.asset));
    if (sha256(archive) !== entry.sha256) throw new Error(`${name}: ${entry.asset} at ${entry.tag} hashes to ${sha256(archive)}, the lock pins ${entry.sha256}`);
    const manifest = JSON.parse((await download(releaseUrl(entry.repo, entry.tag, "manifest.json"))).toString("utf8"));
    if (manifest.archive.gz.sha256 !== entry.sha256) throw new Error(`${name}: manifest.json at ${entry.tag} names a different archive`);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const tarball = join(dir, "..", `${entry.sha256.slice(0, 16)}.tar.gz`);
    writeFileSync(tarball, archive);
    execFileSync("tar", ["-xzf", tarball, "-C", dir]);
    rmSync(tarball);
    verifyTree(dir, manifest);
    writeFileSync(marker, entry.sha256);
  }
  return { name, dir: join(dir, entry.subdir ?? "."), source: `${entry.repo}@${entry.tag} sha256 ${entry.sha256.slice(0, 12)}` };
};

export const pin = async (name, tag) => {
  const lock = readLock();
  const entry = entryOf(lock, name);
  const manifest = JSON.parse((await download(releaseUrl(entry.repo, tag, "manifest.json"))).toString("utf8"));
  if (manifest.name !== name) throw new Error(`${entry.repo}@${tag} publishes ${manifest.name}, not ${name}`);
  const archive = await download(releaseUrl(entry.repo, tag, entry.asset));
  if (sha256(archive) !== manifest.archive.gz.sha256) throw new Error(`${entry.asset} does not match the manifest.json of ${tag}`);
  lock.artifacts[name] = { ...entry, tag, commit: manifest.commit, sha256: manifest.archive.gz.sha256, size: archive.length };
  writeLock(lock);
  return lock.artifacts[name];
};
