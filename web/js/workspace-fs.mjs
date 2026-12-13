const OPFS_ROOT = "thebird-workspace";
export const WORKSPACE = "/workspace";
const SKIP = new Set(["node_modules", ".git", ".thebird"]);

const toBase64 = (bytes) => {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(binary);
};

export const owns = (path) => path === WORKSPACE || path.startsWith(WORKSPACE + "/");

export class WorkspaceFs extends EventTarget {
  constructor({ thebird = null, intervalMs = 2000 } = {}) {
    super();
    this.thebird = thebird;
    this.entries = new Map([[WORKSPACE, { type: "dir" }]]);
    this.signature = "";
    this.available = typeof navigator !== "undefined" && Boolean(navigator.storage?.getDirectory);
    if (this.available) {
      this.scan().catch(() => {});
      this.timer = setInterval(() => this.scan().catch(() => {}), intervalMs);
    }
  }

  async root() {
    const opfs = await navigator.storage.getDirectory();
    return opfs.getDirectoryHandle(OPFS_ROOT, { create: true });
  }

  async handleFor(path, { create = false, dir = false } = {}) {
    let handle = await this.root();
    const parts = path.split("/").filter(Boolean);
    const last = parts.pop();
    for (const part of parts) handle = await handle.getDirectoryHandle(part, { create });
    if (last === undefined) return handle;
    return dir ? handle.getDirectoryHandle(last, { create }) : handle.getFileHandle(last, { create });
  }

  async scan() {
    const found = new Map([[WORKSPACE, { type: "dir" }]]);
    const walk = async (handle, prefix, depth) => {
      for await (const [name, entry] of handle.entries()) {
        const path = prefix + "/" + name;
        if (entry.kind === "directory") {
          found.set(path, { type: "dir" });
          if (!SKIP.has(name) && depth < 8) await walk(entry, path, depth + 1);
        } else {
          const file = await entry.getFile();
          found.set(path, { type: "file", size: file.size, mtime: file.lastModified });
        }
      }
    };
    try {
      await walk(await this.handleFor(WORKSPACE, { create: true, dir: true }), WORKSPACE, 0);
    } catch {
      return this.entries;
    }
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
    const file = await (await this.handleFor(path)).getFile();
    return new Uint8Array(await file.arrayBuffer());
  }

  async request(request) {
    const answer = this.thebird ? await this.thebird.fs(request).catch(() => undefined) : undefined;
    if (answer !== undefined) return answer;
    return this.direct(request);
  }

  async direct(request) {
    const { op, path, from, to } = request;
    if (op === "write") {
      const bytes = request.base64 !== undefined ? Uint8Array.from(atob(request.base64), (c) => c.charCodeAt(0)) : new TextEncoder().encode(String(request.content ?? ""));
      const writable = await (await this.handleFor(path, { create: true })).createWritable();
      await writable.write(bytes);
      await writable.close();
    } else if (op === "mkdir") {
      await this.handleFor(path, { create: true, dir: true });
    } else if (op === "remove") {
      const parent = await this.handleFor(path.slice(0, path.lastIndexOf("/")) || "/", { dir: true });
      await parent.removeEntry(path.slice(path.lastIndexOf("/") + 1), { recursive: true });
    } else if (op === "rename" || op === "copy") {
      await this.copyDirect(from, to);
      if (op === "rename") await this.direct({ op: "remove", path: from });
    }
    return { path: path ?? to, direct: true };
  }

  async copyDirect(from, to) {
    const entry = this.entries.get(from);
    if (entry?.type === "dir") {
      await this.direct({ op: "mkdir", path: to });
      for (const child of this.list(from)) await this.copyDirect(child.path, to + "/" + child.name);
      return;
    }
    await this.direct({ op: "write", path: to, base64: toBase64(await this.readBytes(from)) });
  }

  async settle(work) {
    const result = await work;
    await this.scan();
    return result;
  }

  writeBytes(path, bytes) {
    this.entries.set(path, { type: "file", size: bytes.length, mtime: Date.now() });
    return this.settle(this.request({ op: "write", path, base64: toBase64(bytes) }));
  }

  writeText(path, text) {
    return this.writeBytes(path, new TextEncoder().encode(String(text ?? "")));
  }

  mkdir(path) {
    this.entries.set(path, { type: "dir" });
    return this.settle(this.request({ op: "mkdir", path, recursive: true }));
  }

  remove(path) {
    for (const key of [...this.entries.keys()]) if (key === path || key.startsWith(path + "/")) this.entries.delete(key);
    return this.settle(this.request({ op: "remove", path, recursive: true, force: true }));
  }

  move(from, to) {
    return this.settle(this.request({ op: "rename", from, to }));
  }

  copy(from, to) {
    return this.settle(this.request({ op: "copy", from, to, recursive: true }));
  }
}
