const KEY = "web-xfce:vfs:v1";
export const HOME = "/home/user";
export const TRASH = "/.trash";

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

export class Vfs {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    this.entries = this.load();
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
  }

  exists(path) {
    return path in this.entries;
  }

  isDir(path) {
    return this.entries[path]?.type === "dir";
  }

  list(path) {
    const prefix = path === "/" ? "/" : path + "/";
    return Object.keys(this.entries)
      .filter((key) => key !== path && key.startsWith(prefix) && !key.slice(prefix.length).includes("/"))
      .map((key) => ({ path: key, name: baseName(key), type: this.entries[key].type }))
      .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === "dir" ? -1 : 1));
  }

  read(path) {
    const entry = this.entries[path];
    return entry?.type === "file" ? entry.content ?? "" : null;
  }

  write(path, content) {
    if (!this.isDir(parentOf(path))) throw new Error("no folder " + parentOf(path));
    this.entries[path] = { type: "file", content };
    this.save();
  }

  mkdir(path) {
    if (this.exists(path)) throw new Error(baseName(path) + " already exists");
    if (!this.isDir(parentOf(path))) throw new Error("no folder " + parentOf(path));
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

  remove(path) {
    if (!this.exists(path) || path === "/") return false;
    for (const key of Object.keys(this.entries)) if (key === path || key.startsWith(path + "/")) delete this.entries[key];
    this.save();
    return true;
  }

  copy(path, targetDir) {
    if (!this.exists(path)) return null;
    const name = this.uniqueName(targetDir, baseName(path));
    const target = joinPath(targetDir, name);
    for (const key of Object.keys(this.entries)) {
      if (key === path || key.startsWith(path + "/")) this.entries[target + key.slice(path.length)] = { ...this.entries[key] };
    }
    this.save();
    return target;
  }

  rename(path, name) {
    const target = joinPath(parentOf(path), name);
    if (this.exists(target)) throw new Error(name + " already exists");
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
    if (!this.exists(path) || path === "/" || targetDir === path || targetDir.startsWith(path + "/")) return null;
    const name = this.uniqueName(targetDir, baseName(path));
    const target = joinPath(targetDir, name);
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

  restore(path) {
    const origin = this.entries[path]?.trashedFrom ?? HOME;
    const target = this.move(path, this.isDir(parentOf(origin)) ? parentOf(origin) : HOME);
    if (target) delete this.entries[target].trashedFrom;
    this.save();
    return target;
  }

  emptyTrash() {
    for (const entry of this.list(TRASH)) this.remove(entry.path);
    return true;
  }

  trash(path) {
    if (!this.exists(path) || path === "/" || path === TRASH) return false;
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
