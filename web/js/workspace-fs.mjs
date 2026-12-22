export const WORKSPACE = "/workspace";
const CLOSED = ["node_modules", ".git", ".thebird"];
const RESCAN_MS = 300;

const toBase64 = (bytes) => {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
};

export const owns = (path) => path === WORKSPACE || path.startsWith(WORKSPACE + "/");

export class WorkspaceFs extends EventTarget {
  constructor({ thebird }) {
    super();
    this.thebird = thebird;
    this.entries = new Map([[WORKSPACE, { type: "dir" }]]);
    this.signature = "";
    this.timer = null;
    thebird.addEventListener("files", () => this.rescan());
    thebird.addEventListener("change", () => this.signature === "" && this.rescan());
  }

  rescan() {
    this.timer ??= setTimeout(() => {
      this.timer = null;
      this.scan().catch(() => {});
    }, RESCAN_MS);
  }

  async scan() {
    const { files, dirs, stats } = await this.thebird.fs({ op: "walk", path: WORKSPACE, includeIgnored: true, includeDirs: true, includeStats: true, closed: CLOSED });
    const found = new Map([[WORKSPACE, { type: "dir" }]]);
    for (const dir of dirs) found.set(WORKSPACE + "/" + dir, { type: "dir" });
    files.forEach((file, at) => found.set(WORKSPACE + "/" + file, { type: "file", size: stats[at][0], mtime: stats[at][1] }));
    const signature = JSON.stringify([...found].map(([path, entry]) => [path, entry.size ?? -1, entry.mtime ?? 0]));
    if (signature !== this.signature) {
      this.signature = signature;
      this.entries = found;
      this.dispatchEvent(new Event("change"));
    }
    return found;
  }

  list(dir) {
    const prefix = dir + "/";
    return [...this.entries]
      .filter(([path]) => path.startsWith(prefix) && !path.slice(prefix.length).includes("/"))
      .map(([path, entry]) => ({ path, name: path.slice(prefix.length), type: entry.type, size: entry.size }));
  }

  async readBytes(path) {
    const { base64 } = await this.thebird.fs({ op: "readBase64", path });
    return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
  }

  async change(request) {
    const result = await this.thebird.fs(request);
    await this.scan();
    return result;
  }

  writeBytes(path, bytes) {
    this.entries.set(path, { type: "file", size: bytes.length, mtime: Date.now() });
    return this.change({ op: "write", path, base64: toBase64(bytes) });
  }

  writeText(path, text) {
    return this.writeBytes(path, new TextEncoder().encode(String(text ?? "")));
  }

  mkdir(path) {
    this.entries.set(path, { type: "dir" });
    return this.change({ op: "mkdir", path, recursive: true });
  }

  remove(path) {
    for (const key of [...this.entries.keys()]) if (key === path || key.startsWith(path + "/")) this.entries.delete(key);
    return this.change({ op: "remove", path, recursive: true, force: true });
  }

  move(from, to) {
    return this.change({ op: "rename", from, to });
  }

  copy(from, to) {
    return this.change({ op: "copy", from, to, recursive: true });
  }
}
