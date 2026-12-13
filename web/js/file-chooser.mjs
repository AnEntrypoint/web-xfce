import { el } from "./dom.mjs";
import { HOME, joinPath, parentOf, baseName } from "./vfs.mjs";
import { WORKSPACE } from "./workspace-fs.mjs";

const PLACES = [["Workspace", WORKSPACE], ["Home", HOME], ["Documents", HOME + "/Documents"], ["Desktop", HOME + "/Desktop"], ["Downloads", HOME + "/Downloads"], ["Pictures", HOME + "/Pictures"], ["File System", "/"]];

export const acceptList = (accept) =>
  String(accept ?? "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.startsWith(".") && item !== ".*");

const matches = (name, extensions) => !extensions.length || extensions.some((extension) => name.toLowerCase().endsWith(extension));

export const chooseFile = ({ vfs, mode = "open", title, accept = "", name = "", dir = null, app = "" }) =>
  new Promise((resolve) => {
    document.getElementById("file-chooser")?.remove();
    const extensions = acceptList(accept);
    let cwd = dir && vfs.isDir(dir) ? dir : vfs.mounted?.(WORKSPACE) ? WORKSPACE : HOME;
    let selected = null;
    let showAll = false;
    const path = el("div", { class: "chooser-path" });
    const list = el("div", { class: "chooser-list", role: "listbox" });
    const nameInput = el("input", { class: "chooser-name", type: "text", "aria-label": "File name", value: name });
    const filter = el("label", { class: "chooser-filter" }, el("input", { type: "checkbox", class: "chooser-all", on: { change: (event) => { showAll = event.target.checked; paint(); } } }), " All files");
    const finish = (value) => {
      overlay.remove();
      window.removeEventListener("keydown", keys, true);
      resolve(value);
    };
    const confirm = () => {
      if (mode === "save") {
        const typed = nameInput.value.trim();
        if (!typed) return;
        const target = typed.startsWith("/") ? typed : joinPath(cwd, typed);
        if (vfs.isDir(target)) return go(target);
        if (!vfs.isDir(parentOf(target))) return;
        return finish(target);
      }
      if (!selected) return;
      if (vfs.isDir(selected)) return go(selected);
      finish(selected);
    };
    const keys = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        finish(null);
      } else if (event.key === "Enter" && overlay.contains(event.target)) {
        event.preventDefault();
        confirm();
      }
    };
    const go = (target) => {
      cwd = target;
      selected = null;
      paint();
    };
    const paint = () => {
      path.textContent = cwd;
      const entries = vfs.list(cwd).filter((entry) => entry.type === "dir" || showAll || matches(entry.name, extensions));
      list.replaceChildren(
        ...(cwd === "/" ? [] : [el("button", { class: "chooser-item chooser-up", "data-name": "..", text: "↑  ..", on: { click: () => go(parentOf(cwd)) } })]),
        ...entries.map((entry) =>
          el("button", {
            class: "chooser-item" + (entry.type === "dir" ? " chooser-dir" : "") + (entry.path === selected ? " selected" : ""),
            "data-name": entry.name,
            "data-path": entry.path,
            role: "option",
            text: (entry.type === "dir" ? "📁  " : "📄  ") + entry.name,
            on: {
              click: () => {
                selected = entry.path;
                if (mode === "save" && entry.type === "file") nameInput.value = entry.name;
                list.querySelectorAll(".chooser-item").forEach((node) => node.classList.toggle("selected", node.dataset.path === entry.path));
              },
              dblclick: () => {
                selected = entry.path;
                if (entry.type === "dir") go(entry.path);
                else if (mode === "save") {
                  nameInput.value = entry.name;
                  confirm();
                } else confirm();
              },
            },
          }),
        ),
      );
    };
    const overlay = el("div", { id: "file-chooser", class: "chooser-overlay", "data-mode": mode, "data-app": app },
      el("div", { class: "chooser", role: "dialog", "aria-label": title ?? (mode === "save" ? "Save As" : "Open") },
        el("h3", { class: "chooser-title", text: title ?? (mode === "save" ? "Save As" : "Open") + (app ? " — " + app : "") }),
        el("div", { class: "chooser-body" },
          el("div", { class: "chooser-places" }, ...PLACES.filter(([, target]) => vfs.isDir(target)).map(([label, target]) => el("button", { class: "chooser-place", "data-path": target, text: label, on: { click: () => go(target) } }))),
          el("div", { class: "chooser-main" }, path, list),
        ),
        el("div", { class: "chooser-footer" },
          mode === "save" ? nameInput : filter,
          el("button", { class: "chooser-cancel", text: "Cancel", on: { click: () => finish(null) } }),
          el("button", { class: "chooser-ok", text: mode === "save" ? "Save" : "Open", on: { click: confirm } }),
        ),
      ),
    );
    const refresh = () => {
      if (!overlay.isConnected) {
        vfs.removeEventListener("change", refresh);
        return;
      }
      paint();
    };
    vfs.addEventListener("change", refresh);
    window.addEventListener("keydown", keys, true);
    document.body.append(overlay);
    paint();
    if (mode === "save") {
      nameInput.focus();
      const dot = nameInput.value.lastIndexOf(".");
      nameInput.setSelectionRange(0, dot > 0 ? dot : nameInput.value.length);
    }
  });

export { baseName };
