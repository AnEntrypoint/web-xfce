import { el } from "./dom.mjs";
import { baseName, parentOf } from "./vfs.mjs";
import { WORKSPACE } from "./workspace-fs.mjs";
import { chooseFile } from "./file-chooser.mjs";

export const DRAG_TYPE = "application/x-webxfce-path";

const bytesOf = async (value) => {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (value && typeof value.arrayBuffer === "function") return new Uint8Array(await value.arrayBuffer());
  if (typeof value === "string") return new TextEncoder().encode(value);
  return new Uint8Array(0);
};

const acceptOfTypes = (types = []) => types.flatMap((type) => Object.values(type.accept ?? {}).flat()).join(",");

export const attachCraftFiles = ({ app, win, stage, vfs, notify = () => {}, handoff = () => {} }) => {
  const state = { path: null, ready: false, hostBridge: false, pending: null, dirty: false, frame: null, saves: 0, opened: 0 };
  const prefix = app.id + ":";
  const view = () => state.frame?.contentWindow ?? null;

  const title = () => {
    if (win.session && state.path) win.session.options.path = state.path;
    win.setTitle(app.name + (state.path ? " — " + baseName(state.path) : "") + (state.dirty ? " *" : ""));
  };

  const store = async (target, bytes) => {
    await vfs.write(target, bytes);
    state.saves += 1;
    notify("Saved " + target);
  };

  const save = async ({ name, bytes, id, saveAs }) => {
    const data = await bytesOf(bytes);
    let target = !saveAs && state.path && name === baseName(state.path) ? state.path : null;
    if (!target) {
      target = await chooseFile({ vfs, mode: "save", name: name || "Untitled", dir: state.path ? parentOf(state.path) : WORKSPACE, app: app.name });
      if (!target) return false;
    }
    await store(target, data);
    const keeps = saveAs === true || !state.path || target === state.path || name === baseName(state.path);
    if (keeps && !/\.(pdf|png|jpe?g|svg|txt|md)$/i.test(target)) state.path = target;
    if (id !== undefined) view()?.postMessage({ type: prefix + "saved", id }, "*");
    title();
    return true;
  };

  const send = async (path, bytesGiven = null) => {
    const bytes = bytesGiven ?? (await vfs.readBytes(path));
    const copy = bytes.slice();
    view().postMessage({ type: prefix + "open", name: baseName(path), bytes: copy.buffer }, "*", [copy.buffer]);
    state.path = path;
    state.opened += 1;
    title();
  };

  const syntheticDrop = async (path) => {
    const w = view();
    const bytes = await vfs.readBytes(path);
    const transfer = new w.DataTransfer();
    transfer.items.add(new w.File([bytes], baseName(path)));
    const target = w.document.querySelector("canvas") ?? w.document.body;
    const box = target.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, dataTransfer: transfer, clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 };
    for (const type of ["dragenter", "dragover", "drop"]) target.dispatchEvent(new w.DragEvent(type, at));
    state.path = path;
    state.opened += 1;
    title();
  };

  const open = async (path, bytes = null) => {
    if (state.ready && view()) return send(path, bytes);
    if (state.frame && !state.hostBridge && state.loadedAt && Date.now() - state.loadedAt > 20000) return syntheticDrop(path);
    state.pending = { path, bytes };
    return null;
  };

  const pick = async (accept, w) => {
    const path = await chooseFile({ vfs, mode: "open", accept, dir: state.path ? parentOf(state.path) : WORKSPACE, app: app.name });
    if (!path) return null;
    const bytes = await vfs.readBytes(path);
    state.path = path;
    title();
    return new w.File([bytes], baseName(path));
  };

  const install = () => {
    const w = view();
    if (!w || w.__webxfceFiles) return;
    try {
      w.__webxfceFiles = true;
    } catch {
      return;
    }
    const inputClick = w.HTMLInputElement.prototype.click;
    const choose = function () {
      if (this.type !== "file") return inputClick.call(this);
      const input = this;
      pick(input.accept, w).then((chosen) => {
        if (!chosen) {
          input.dispatchEvent(new w.Event("cancel", { bubbles: true }));
          return;
        }
        const transfer = new w.DataTransfer();
        transfer.items.add(chosen);
        input.files = transfer.files;
        input.dispatchEvent(new w.Event("input", { bubbles: true }));
        input.dispatchEvent(new w.Event("change", { bubbles: true }));
      });
    };
    w.HTMLInputElement.prototype.click = choose;
    w.HTMLInputElement.prototype.showPicker = choose;
    w.showOpenFilePicker = async (options = {}) => {
      const chosen = await pick(acceptOfTypes(options.types), w);
      if (!chosen) throw new w.DOMException("The user aborted a request.", "AbortError");
      return [{ kind: "file", name: chosen.name, getFile: async () => chosen, queryPermission: async () => "granted", requestPermission: async () => "granted" }];
    };
    w.showSaveFilePicker = async (options = {}) => {
      const target = await chooseFile({ vfs, mode: "save", name: options.suggestedName ?? "Untitled", dir: state.path ? parentOf(state.path) : WORKSPACE, app: app.name });
      if (!target) throw new w.DOMException("The user aborted a request.", "AbortError");
      return {
        kind: "file",
        name: baseName(target),
        queryPermission: async () => "granted",
        requestPermission: async () => "granted",
        createWritable: async () => {
          const chunks = [];
          return {
            write: async (chunk) => chunks.push(await bytesOf(chunk?.data ?? chunk)),
            close: async () => {
              const total = new Uint8Array(chunks.reduce((sum, part) => sum + part.length, 0));
              let at = 0;
              for (const part of chunks) {
                total.set(part, at);
                at += part.length;
              }
              await store(target, total);
              state.path = target;
              title();
            },
            abort: async () => {},
          };
        },
      };
    };
    const anchorClick = w.HTMLAnchorElement.prototype.click;
    w.HTMLAnchorElement.prototype.click = function () {
      const href = String(this.href ?? "");
      if (!this.hasAttribute("download") || !/^(blob:|data:)/.test(href)) return anchorClick.call(this);
      const name = this.getAttribute("download") || "download";
      w.fetch(href).then((response) => response.arrayBuffer()).then((buffer) => save({ name, bytes: buffer, saveAs: false }));
    };
  };

  const onMessage = (event) => {
    if (!state.frame || event.source !== view() || typeof event.data?.type !== "string" || !event.data.type.startsWith(prefix)) return;
    const kind = event.data.type.slice(prefix.length);
    if (kind === "ready") {
      state.ready = true;
      state.hostBridge = true;
      view().postMessage({ type: prefix + "host", version: "1", handoff: true }, "*");
      if (state.pending) {
        const { path, bytes } = state.pending;
        state.pending = null;
        send(path, bytes);
      }
    } else if (kind === "save") save(event.data);
    else if (kind === "dirty") {
      state.dirty = Boolean(event.data.dirty);
      title();
    } else if (kind === "handoff") {
      bytesOf(event.data.bytes ?? event.data.file).then((bytes) => handoff(event.data.name, bytes));
    } else if (kind === "failed") notify(app.name + ": " + (event.data.error ?? "failed"));
  };
  window.addEventListener("message", onMessage);

  const overlay = el("div", { class: "craft-drop-overlay", text: "Drop to open in " + app.name });
  overlay.addEventListener("dragover", (event) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  });
  overlay.addEventListener("drop", (event) => {
    event.preventDefault();
    document.body.classList.remove("desktop-file-drag");
    const path = event.dataTransfer.getData(DRAG_TYPE) || event.dataTransfer.getData("text/plain");
    if (!path || !vfs.exists(path) || vfs.isDir(path)) return;
    if (state.hostBridge) send(path);
    else syntheticDrop(path).catch((error) => notify(app.name + ": " + error.message));
  });

  const adopt = (frame) => {
    if (state.frame === frame) return;
    state.frame = frame;
    state.ready = false;
    frame.addEventListener("load", () => {
      state.ready = false;
      state.loadedAt = Date.now();
      install();
      clearTimeout(state.fallback);
      state.fallback = setTimeout(() => {
        if (state.hostBridge || !state.pending) return;
        const { path } = state.pending;
        state.pending = null;
        syntheticDrop(path).catch((error) => notify(app.name + ": " + error.message));
      }, 20000);
    });
    install();
    if (!overlay.isConnected) (win.body ?? stage).append(overlay);
  };

  const close = () => window.removeEventListener("message", onMessage);
  return { adopt, open, close, state, overlay, install };
};

export const installFileDrag = (node, path) => {
  node.draggable = true;
  node.addEventListener("dragstart", (event) => {
    event.dataTransfer.setData(DRAG_TYPE, path);
    event.dataTransfer.setData("text/plain", path);
    event.dataTransfer.effectAllowed = "copy";
    document.body.classList.add("desktop-file-drag");
  });
  node.addEventListener("dragend", () => document.body.classList.remove("desktop-file-drag"));
};
