// A sandbox is a named, independent desktop. This module is the one place that
// knows how its data is namespaced: the registry, the localStorage keys, the
// OPFS folders of its thebird machine and the URL parameter that selects it.
// docs/sandboxes.md is the contract.

export const DEFAULT_ID = "default";
export const PARAM = "sandbox";
export const REGISTRY_KEY = "web-xfce:sandboxes:v1";
export const VIEW_KEY = "web-xfce:sandbox-view:v1";
export const NAME_LIMIT = 40;

const KEY_PREFIX = "web-xfce:sb:";
const OPFS_BASES = ["thebird-workspace", "thebird-freddie"];
const ID_PATTERN = /^[A-Za-z0-9-]{1,40}$/;
const COLORS = ["#4f8fd6", "#d6704f", "#5aa469", "#a05fc4", "#d1a33a", "#3fa7b5", "#c4567f", "#7b8794"];
const ICONS = ["◈", "◆", "▣", "◉", "✦", "❖", "⬢", "▲"];

export const KEYS = {
  session: "web-xfce:session:v1",
  settings: "web-xfce:settings:v1",
  vfs: "web-xfce:vfs:v1",
  trashOrigins: "web-xfce:workspace-trash:v1",
  bookmarks: "web-xfce:bookmarks",
  brightness: "web-xfce:brightness",
  wallpaper: "wallpaper",
};

export const isValidId = (id) => typeof id === "string" && ID_PATTERN.test(id);
export const keyFor = (id, name) => (id === DEFAULT_ID ? name : KEY_PREFIX + id + ":" + name);
export const opfsPaths = (id) => [...OPFS_BASES.map((base) => [id === DEFAULT_ID ? base : base + "--" + id]), ["kwdisk", "thebird-" + id + "-v1"]];
export const thebirdKeys = (id) => ["thebird.tailscale." + id];

const DEFAULT_ENTRY = { id: DEFAULT_ID, name: "Default", created: null, lastOpened: null, color: COLORS[0], icon: "⌂" };
const store = () => globalThis.localStorage;
const wellFormed = (entry) => entry && typeof entry === "object" && isValidId(entry.id) && typeof entry.name === "string" && entry.name.trim() !== "";

const readStored = () => {
  let stored = [];
  try {
    stored = JSON.parse(store().getItem(REGISTRY_KEY) ?? "[]");
  } catch {
    stored = [];
  }
  return Array.isArray(stored) ? stored.filter(wellFormed) : [];
};

export const list = () => {
  const stored = readStored();
  const seen = new Set();
  const unique = stored.filter((entry) => !seen.has(entry.id) && seen.add(entry.id));
  const fallback = unique.find((entry) => entry.id === DEFAULT_ID) ?? DEFAULT_ENTRY;
  return [fallback, ...unique.filter((entry) => entry.id !== DEFAULT_ID)].map((entry) => ({ ...entry }));
};

const write = (entries) => store().setItem(REGISTRY_KEY, JSON.stringify(entries));
const mutate = (change) => {
  const entries = list();
  const result = change(entries);
  write(entries);
  return result;
};

export const get = (id) => list().find((entry) => entry.id === id) ?? null;

const squash = (name) => String(name ?? "").trim().replace(/\s+/g, " ");

export const nameError = (name, exceptId = null) => {
  const clean = squash(name);
  if (!clean) return "Enter a name.";
  if (clean.length > NAME_LIMIT) return "Use at most " + NAME_LIMIT + " characters.";
  if (list().some((entry) => entry.id !== exceptId && entry.name.toLowerCase() === clean.toLowerCase())) return "A sandbox named \"" + clean + "\" already exists.";
  return null;
};

export const suggestName = () => {
  const taken = new Set(list().map((entry) => entry.name.toLowerCase()));
  for (let at = 1; ; at += 1) if (!taken.has("sandbox " + at)) return "Sandbox " + at;
};

const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);

const freshId = (name, entries) => {
  const used = new Set(entries.map((entry) => entry.id));
  for (;;) {
    const id = (slug(name) || "sandbox") + "-" + Math.random().toString(36).slice(2, 6);
    if (!used.has(id) && id !== DEFAULT_ID) return id;
  }
};

const checked = (name, exceptId = null) => {
  const error = nameError(name, exceptId);
  if (error) throw new Error(error);
  return squash(name);
};

export const create = (name) => {
  const clean = checked(name);
  return mutate((entries) => {
    const slot = entries.length % COLORS.length;
    const entry = { id: freshId(clean, entries), name: clean, created: Date.now(), lastOpened: null, color: COLORS[slot], icon: ICONS[slot] };
    entries.push(entry);
    return { ...entry };
  });
};

const entryFor = (entries, id) => {
  const entry = entries.find((candidate) => candidate.id === id);
  if (!entry) throw new Error("no sandbox " + id);
  return entry;
};

const update = (id, patch) => mutate((entries) => ({ ...Object.assign(entryFor(entries, id), patch) }));

export const rename = (id, name) => update(id, { name: checked(name, id) });

export const touch = (id) => update(id, { lastOpened: Date.now() });

let currentId = DEFAULT_ID;
let activated = false;

export const currentSandbox = () => get(currentId) ?? { ...DEFAULT_ENTRY };

export const activate = (id) => {
  if (!get(id)) throw new Error("no sandbox " + id);
  currentId = id;
  activated = true;
  touch(id);
  document.title = "Web XFCE - " + currentSandbox().name;
  return currentSandbox();
};

export const storage = {
  getItem: (name) => store()?.getItem(keyFor(currentId, name)) ?? null,
  setItem: (name, value) => store()?.setItem(keyFor(currentId, name), value),
  removeItem: (name) => store()?.removeItem(keyFor(currentId, name)),
};

const TAB_LOCK = "web-xfce:open:";
const heldIds = async (locks) => (await locks.query()).held.map((lock) => lock.name).filter((name) => name?.startsWith(TAB_LOCK)).map((name) => name.slice(TAB_LOCK.length));

export const holdTab = async (id = currentId, locks = globalThis.navigator?.locks) => {
  if (!locks) return 0;
  await new Promise((resolve) => locks.request(TAB_LOCK + id, { mode: "shared" }, () => {
    resolve();
    return new Promise(() => {});
  }));
  return (await heldIds(locks)).filter((held) => held === id).length - 1;
};

export const openElsewhere = async (locks = globalThis.navigator?.locks) => new Set(locks ? await heldIds(locks) : []);

const dataKeys = (id) => {
  if (id === DEFAULT_ID) return Object.values(KEYS);
  const prefix = KEY_PREFIX + id + ":";
  return Array.from({ length: store().length }, (_, at) => store().key(at)).filter((key) => key.startsWith(prefix));
};

const removeWorkspace = async (id) => {
  if (!navigator.storage?.getDirectory) return;
  const root = await navigator.storage.getDirectory();
  for (const path of opfsPaths(id)) {
    try {
      let folder = root;
      for (const part of path.slice(0, -1)) folder = await folder.getDirectoryHandle(part);
      await folder.removeEntry(path.at(-1), { recursive: true });
    } catch (error) {
      if (error?.name !== "NotFoundError") throw error;
    }
  }
};

const eraseData = async (id) => {
  entryFor(list(), id);
  if (id === currentId && activated) throw new Error("sandbox " + id + " is open in this tab; switch to another sandbox first");
  for (const key of [...dataKeys(id), ...thebirdKeys(id)]) store().removeItem(key);
  await removeWorkspace(id);
};

export const reset = async (id) => {
  await eraseData(id);
  return get(id);
};

export const remove = async (id) => {
  if (id === DEFAULT_ID) throw new Error("the default sandbox cannot be deleted; reset it instead");
  await eraseData(id);
  mutate((entries) => entries.splice(0, entries.length, ...entries.filter((entry) => entry.id !== id)));
};

export const sandboxUrl = (id, href = globalThis.location.href) => {
  const url = new URL(href);
  if (id === null) url.searchParams.delete(PARAM);
  else url.searchParams.set(PARAM, id);
  return url.href;
};

export const pickerUrl = (href = globalThis.location.href) => sandboxUrl(null, href);

export const openPicker = () => globalThis.location.assign(pickerUrl());

export const requestedId = (search = globalThis.location.search) => new URLSearchParams(search).get(PARAM);

const viewOf = (view) => (view === "list" ? "list" : "grid");
export const readView = () => viewOf(store()?.getItem(VIEW_KEY));
export const writeView = (view) => store()?.setItem(VIEW_KEY, viewOf(view));
