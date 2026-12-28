import { WORKSPACE, owns } from "./workspace-fs.mjs";
import { KEYS, storage as sandboxStorage } from "./sandbox.mjs";

const KEY = KEYS.vfs;
const TRASH_ORIGINS = KEYS.trashOrigins;
const WORKSPACE_TRASH = WORKSPACE + "/.trash";
const HIDDEN_IN_WORKSPACE = new Set([".trash", ".thebird"]);
export const HOME = "/home/user";
export const TRASH = "/.trash";
const FIXED = new Set(["/", TRASH, WORKSPACE, WORKSPACE_TRASH]);
export const inTrash = (path) => [TRASH, WORKSPACE_TRASH].some((dir) => path === dir || path.startsWith(dir + "/"));

const SEED = {
  "/": { type: "dir" },
  "/home": { type: "dir" },
  [HOME]: { type: "dir" },
  [HOME + "/Documents"]: { type: "dir" },
  [HOME + "/Music"]: { type: "dir" },
  [HOME + "/Pictures"]: { type: "dir" },
  [HOME + "/Videos"]: { type: "dir" },
  [HOME + "/Downloads"]: { type: "dir" },
  [TRASH]: { type: "dir" },
  [HOME + "/Desktop"]: { type: "dir" },
};

export const joinPath = (dir, name) => (dir === "/" ? "/" + name : dir + "/" + name);
export const parentOf = (path) => (path === "/" ? "/" : path.slice(0, path.lastIndexOf("/")) || "/");
export const baseName = (path) => path.slice(path.lastIndexOf("/") + 1);

const encoder = new TextEncoder();
const fromDataUrl = (text) => {
  const match = /^data:[^;,]*;base64,(.*)$/s.exec(text);
  return match ? Uint8Array.from(atob(match[1]), (c) => c.charCodeAt(0)) : null;
};
const toDataUrl = (bytes) => {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return "data:application/octet-stream;base64," + btoa(binary);
};
const sorted = (entries) => entries.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1));

export class Vfs extends EventTarget {
  constructor(storage = sandboxStorage, mount = null) {
    super();
    this.storage = storage;
    this.entries = this.load();
    this.mount = null;
    if (mount) this.setMount(mount);
  }

  setMount(mount) {
    this.mount = mount;
    mount.addEventListener("change", () => this.dispatchEvent(new Event("change")));
  }

  mounted(path) {
    return Boolean(this.mount) && owns(path);
  }

  load() {
    try {
      const stored = JSON.parse(this.storage.getItem(KEY) ?? "null");
      if (stored && typeof stored === "object") return { ...SEED, ...stored };
    } catch {
      return { ...SEED };
    }
    return { ...SEED };
  }

  save() {
    this.storage.setItem(KEY, JSON.stringify(this.entries));
    this.dispatchEvent(new Event("change"));
  }

  exists(path) {
    return this.mounted(path) ? this.mount.entries.has(path) : path in this.entries;
  }

  isDir(path) {
    return this.mounted(path) ? this.mount.entries.get(path)?.type === "dir" : this.entries[path]?.type === "dir";
  }

  size(path) {
    if (this.mounted(path)) return this.mount.entries.get(path)?.size ?? 0;
    return (this.entries[path]?.content ?? "").length;
  }

  list(path) {
    if (this.mounted(path)) {
      const items = this.mount.list(path);
      return sorted(path === WORKSPACE ? items.filter((entry) => !HIDDEN_IN_WORKSPACE.has(entry.name)) : items);
    }
    const prefix = path === "/" ? "/" : path + "/";
    const local = Object.keys(this.entries)
      .filter((key) => key !== path && key.startsWith(prefix) && !key.slice(prefix.length).includes("/"))
      .map((key) => ({ path: key, name: baseName(key), type: this.entries[key].type }));
    if (this.mount && path === "/") local.push({ path: WORKSPACE, name: "workspace", type: "dir" });
    if (this.mount && path === HOME) local.push({ path: WORKSPACE, name: "workspace", type: "dir", link: true });
    if (this.mount && path === TRASH) local.push(...this.mount.list(WORKSPACE_TRASH));
    return sorted(local);
  }

  read(path) {
    if (this.mounted(path)) return null;
    const entry = this.entries[path];
    return entry?.type === "file" ? entry.content ?? "" : null;
  }

  async readBytes(path) {
    if (this.mounted(path)) return this.mount.readBytes(path);
    const text = this.read(path);
    if (text === null) throw new Error("no file " + path);
    return fromDataUrl(text) ?? encoder.encode(text);
  }

  async readText(path) {
    return new TextDecoder().decode(await this.readBytes(path));
  }

  write(path, content) {
    if (this.mounted(path)) {
      const done = content instanceof Uint8Array ? this.mount.writeBytes(path, content) : this.mount.writeText(path, content);
      this.dispatchEvent(new Event("change"));
      return done;
    }
    if (!this.isDir(parentOf(path))) throw new Error("no folder " + parentOf(path));
    this.entries[path] = { type: "file", content: content instanceof Uint8Array ? toDataUrl(content) : content };
    this.save();
    return Promise.resolve();
  }

  mkdir(path) {
    if (this.exists(path)) throw new Error(baseName(path) + " already exists");
    if (!this.isDir(parentOf(path))) throw new Error("no folder " + parentOf(path));
    if (this.mounted(path)) {
      this.mount.mkdir(path);
      this.dispatchEvent(new Event("change"));
      return;
    }
    this.entries[path] = { type: "dir" };
    this.save();
  }

  uniqueName(dir, base) {
    if (!this.exists(joinPath(dir, base))) return base;
    const dot = base.lastIndexOf(".");
    const stem = dot > 0 ? base.slice(0, dot) : base;
    const extension = dot > 0 ? base.slice(dot) : "";
    for (let n = 1; ; n++) {
      const candidate = stem + " (" + n + ")" + extension;
      if (!this.exists(joinPath(dir, candidate))) return candidate;
    }
  }

  async remove(path) {
    if (!this.exists(path) || FIXED.has(path)) return false;
    if (this.mounted(path)) {
      const done = this.mount.remove(path);
      this.dispatchEvent(new Event("change"));
      await done;
      return true;
    }
    for (const key of Object.keys(this.entries)) if (key === path || key.startsWith(path + "/")) delete this.entries[key];
    this.save();
    return true;
  }

  async transfer(path, target) {
    if (this.isDir(path)) {
      if (this.mounted(target)) await this.mount.mkdir(target);
      else this.entries[target] = { type: "dir" };
      for (const child of this.list(path)) await this.transfer(child.path, joinPath(target, child.name));
      return;
    }
    await this.write(target, await this.readBytes(path));
  }

  copy(path, targetDir) {
    if (!this.exists(path)) return null;
    const target = joinPath(targetDir, this.uniqueName(targetDir, baseName(path)));
    if (this.mounted(path) && this.mounted(targetDir)) {
      this.mount.copy(path, target);
      return target;
    }
    if (this.mounted(path) || this.mounted(targetDir)) {
      this.transfer(path, target).then(() => this.save());
      return target;
    }
    for (const key of Object.keys(this.entries)) {
      if (key === path || key.startsWith(path + "/")) this.entries[target + key.slice(path.length)] = { ...this.entries[key] };
    }
    this.save();
    return target;
  }

  rename(path, name) {
    if (name.includes("/") || name === "." || name === "..") throw new Error("\"" + name + "\" is not a valid name");
    if (FIXED.has(path)) throw new Error(path + " cannot be renamed");
    const target = joinPath(parentOf(path), name);
    if (this.exists(target)) throw new Error(name + " already exists");
    if (this.mounted(path)) {
      this.mount.move(path, target);
      return target;
    }
    for (const key of Object.keys(this.entries)) {
      if (key === path || key.startsWith(path + "/")) {
        this.entries[target + key.slice(path.length)] = this.entries[key];
        delete this.entries[key];
      }
    }
    this.save();
    return target;
  }

  move(path, targetDir) {
    if (!this.exists(path) || FIXED.has(path) || targetDir === path || targetDir.startsWith(path + "/")) return null;
    const target = joinPath(targetDir, this.uniqueName(targetDir, baseName(path)));
    if (this.mounted(path) && this.mounted(targetDir)) {
      this.mount.move(path, target);
      return target;
    }
    if (this.mounted(path) || this.mounted(targetDir)) {
      this.transfer(path, target).then(() => this.remove(path));
      return target;
    }
    const moved = {};
    for (const key of Object.keys(this.entries)) {
      if (key === path || key.startsWith(path + "/")) {
        moved[target + key.slice(path.length)] = this.entries[key];
        delete this.entries[key];
      }
    }
    Object.assign(this.entries, moved);
    this.save();
    return target;
  }

  trashOrigins() {
    try {
      return JSON.parse(this.storage.getItem(TRASH_ORIGINS) ?? "{}");
    } catch {
      return {};
    }
  }

  restore(path) {
    if (this.mounted(path)) {
      const origins = this.trashOrigins();
      const origin = origins[path] ?? joinPath(WORKSPACE, baseName(path));
      delete origins[path];
      this.storage.setItem(TRASH_ORIGINS, JSON.stringify(origins));
      const dir = this.isDir(parentOf(origin)) ? parentOf(origin) : WORKSPACE;
      const target = joinPath(dir, this.uniqueName(dir, baseName(origin)));
      this.mount.move(path, target);
      return target;
    }
    const origin = this.entries[path]?.trashedFrom ?? HOME;
    const target = this.move(path, this.isDir(parentOf(origin)) ? parentOf(origin) : HOME);
    if (target && this.entries[target]) delete this.entries[target].trashedFrom;
    this.save();
    return target;
  }

  async emptyTrash() {
    await Promise.all(this.list(TRASH).map((entry) => this.remove(entry.path)));
    return true;
  }

  async trash(path) {
    if (!this.exists(path) || FIXED.has(path)) return false;
    if (this.mounted(path)) {
      if (!this.mount.entries.has(WORKSPACE_TRASH)) this.mount.entries.set(WORKSPACE_TRASH, { type: "dir" });
      const target = joinPath(WORKSPACE_TRASH, this.uniqueName(WORKSPACE_TRASH, baseName(path)));
      const origins = this.trashOrigins();
      origins[target] = path;
      this.storage.setItem(TRASH_ORIGINS, JSON.stringify(origins));
      await this.mount.mkdir(WORKSPACE_TRASH);
      await this.mount.move(path, target);
      return true;
    }
    const origin = path;
    const target = joinPath(TRASH, this.uniqueName(TRASH, baseName(path)));
    const moved = {};
    for (const key of Object.keys(this.entries)) {
      if (key === path || key.startsWith(path + "/")) {
        moved[target + key.slice(path.length)] = this.entries[key];
        delete this.entries[key];
      }
    }
    Object.assign(this.entries, moved);
    this.entries[target].trashedFrom = origin;
    this.save();
    return true;
  }
}
