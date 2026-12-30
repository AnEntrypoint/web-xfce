import { el } from "./dom.mjs";
import { baseName, parentOf } from "./vfs.mjs";
import { WORKSPACE } from "./workspace-fs.mjs";
import { chooseFile } from "./file-chooser.mjs";
import { listen } from "./channel.mjs";

export const DRAG_TYPE = "application/x-webxfce-path";

const bytesOf = async (value) => {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (value && typeof value.arrayBuffer === "function") return new Uint8Array(await value.arrayBuffer());
  if (typeof value === "string") return new TextEncoder().encode(value);
  return new Uint8Array(0);
};

const granted = { queryPermission: async () => "granted", requestPermission: async () => "granted" };

const cancelled = (w) => new w.DOMException("The user aborted a request.", "AbortError");

const acceptOfTypes = (types = []) => types.flatMap((type) => Object.values(type.accept ?? {}).flat()).join(",");

export const attachCraftFiles = ({ app, win, stage, vfs, notify = () => {}, handoff = () => {} }) => {
  const state = { path: null, ready: false, hostBridge: false, pending: null, dirty: false, frame: null, saves: 0, opened: 0 };
  const prefix = app.id + ":";
  const view = () => state.frame?.contentWindow ?? null;

  const tell = (kind, body, transfer) => view().postMessage({ type: prefix + kind, ...body }, "*", transfer);
  const choose = (mode, extra) => chooseFile({ vfs, mode, dir: state.path ? parentOf(state.path) : WORKSPACE, app: app.name, ...extra });
  const opened = (path) => {
    state.path = path;
    state.opened += 1;
    title();
  };
  const failed = (error) => notify(app.name + ": " + error.message);

  const title = () => {
    if (win.session && state.path) win.session.options.path = state.path;
    win.setTitle(app.name + (state.path ? " — " + baseName(state.path) : "") + (state.dirty ? " *" : ""));
  };

  const store = async (target, bytes) => {
    await vfs.write(target, bytes);
    state.saves += 1;
    notify("Saved " + target);
  };

  let captured = null;
  const capture = (push) => {
    captured = push;
    return () => {
      if (captured === push) captured = null;
    };
  };

  const save = async ({ name, bytes, id, saveAs }) => {
    const data = await bytesOf(bytes);
    if (captured) {
      captured(name || "Untitled", data);
      if (id !== undefined && view()) tell("saved", { id });
      return true;
    }
    let target = !saveAs && state.path && name === baseName(state.path) ? state.path : null;
    if (!target) {
      target = await choose("save", { name: name || "Untitled" });
      if (!target) return false;
    }
    await store(target, data);
    const keeps = saveAs === true || !state.path || target === state.path || name === baseName(state.path);
    if (keeps && !/\.(pdf|png|jpe?g|svg|txt|md)$/i.test(target)) state.path = target;
    if (id !== undefined && view()) tell("saved", { id });
    title();
    return true;
  };

  const send = async (path, bytesGiven = null) => {
    const bytes = bytesGiven ?? (await vfs.readBytes(path));
    const copy = bytes.slice();
    tell("open", { name: baseName(path), bytes: copy.buffer }, [copy.buffer]);
    opened(path);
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
    opened(path);
  };

  const open = async (path, bytes = null) => {
    if (state.ready && view()) return send(path, bytes);
    if (state.frame && !state.hostBridge && state.loadedAt && Date.now() - state.loadedAt > 20000) return syntheticDrop(path);
    state.pending = { path, bytes };
    return null;
  };

  const pick = async (accept, w) => {
    const path = await choose("open", { accept });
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
      }).catch(failed);
    };
    w.HTMLInputElement.prototype.click = choose;
    w.HTMLInputElement.prototype.showPicker = choose;
    w.showOpenFilePicker = async (options = {}) => {
      const chosen = await pick(acceptOfTypes(options.types), w);
      if (!chosen) throw cancelled(w);
      return [{ kind: "file", name: chosen.name, getFile: async () => chosen, ...granted }];
    };
    w.showSaveFilePicker = async (options = {}) => {
      const target = await choose("save", { name: options.suggestedName ?? "Untitled" });
      if (!target) throw cancelled(w);
      return {
        kind: "file",
        name: baseName(target),
        ...granted,
        createWritable: async () => {
          const chunks = [];
          return {
            write: async (chunk) => chunks.push(await bytesOf(chunk?.data ?? chunk)),
            close: async () => {
              await store(target, new Uint8Array(await new Blob(chunks).arrayBuffer()));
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
      w.fetch(href).then((response) => response.arrayBuffer()).then((buffer) => save({ name, bytes: buffer, saveAs: false }))
        .catch(failed);
    };
  };

  const stop = listen(window, (data) => typeof data.type === "string" && data.type.startsWith(prefix), [
    {
      is: (source) => Boolean(state.frame) && source === view(),
      on: {
        ready: () => {
          Object.assign(state, { ready: true, hostBridge: true });
          tell("host", { version: "1", handoff: true });
          const pending = state.pending;
          state.pending = null;
          if (pending) send(pending.path, pending.bytes).catch(failed);
        },
        save: (event, data) => save(data).catch(failed),
        dirty: (event, data) => {
          state.dirty = Boolean(data.dirty);
          title();
        },
        handoff: (event, data) => bytesOf(data.bytes ?? data.file).then((bytes) => handoff(data.name, bytes)).catch(failed),
        failed: (event, data) => notify(app.name + ": " + (data.error ?? "failed")),
      },
    },
  ], (data) => data.type.slice(prefix.length));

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
    else syntheticDrop(path).catch(failed);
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
        syntheticDrop(path).catch(failed);
      }, 20000);
    });
    install();
    if (!overlay.isConnected) (win.body ?? stage).append(overlay);
  };

  return { adopt, open, capture, close: stop, state, overlay, install };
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
