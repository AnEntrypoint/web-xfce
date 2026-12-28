const MODS = ["Primary", "Alt", "Shift", "Super"];

export const parseChord = (chord) => {
  const mods = new Set();
  let rest = chord;
  for (const match of chord.matchAll(/<(\w+)>/g)) {
    if (MODS.includes(match[1])) mods.add(match[1]);
  }
  rest = chord.replace(/<\w+>/g, "");
  return { mods, key: rest };
};

const EVENT_KEYS = {
  " ": "space",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  ArrowUp: "Up",
  ArrowDown: "Down",
  PageUp: "Page_Up",
  PageDown: "Page_Down",
  Escape: "Escape",
  Tab: "Tab",
  Enter: "Return",
  Delete: "Delete",
  Insert: "Insert",
  Home: "Home",
  End: "End",
  PrintScreen: "Print",
  ContextMenu: "Menu",
  BrowserRefresh: "Reload",
  BrowserHome: "HomePage",
  LaunchWebBrowser: "XF86WWW",
  LaunchMail: "XF86Mail",
  Display: "XF86Display",
};

export const keyName = (event) => {
  if (EVENT_KEYS[event.key]) return EVENT_KEYS[event.key];
  if (/^F\d{1,2}$/.test(event.key)) return event.key;
  if (event.key.length === 1) return event.key.toLowerCase();
  return null;
};

const NUMPAD_ALIAS = { 1: "KP_End", 2: "KP_Down", 3: "KP_Next", 4: "KP_Left", 6: "KP_Right", 7: "KP_Home", 8: "KP_Up", 9: "KP_Page_Up" };

export const keyNames = (event) => {
  if (event.code === "NumpadEnter") return ["KP_Enter", "ISO_Enter"];
  if (event.key === " " && event.location === 3) return ["KP_Space", "space"];
  if (event.key === "Enter") return ["Return", "ISO_Enter"];
  if (event.code === "NumpadDecimal") return ["KP_Delete"];
  const digit = /^Numpad(\d)$/.exec(event.code ?? "");
  if (digit) return ["KP_" + digit[1], ...(NUMPAD_ALIAS[digit[1]] ? [NUMPAD_ALIAS[digit[1]]] : [])];
  const name = keyName(event);
  return name ? [name] : [];
};

export const sameMods = (chord, event) => {
  const pressed = new Set();
  if (event.ctrlKey) pressed.add("Primary");
  if (event.altKey) pressed.add("Alt");
  if (event.shiftKey) pressed.add("Shift");
  if (event.metaKey) pressed.add("Super");
  return chord.mods.size === pressed.size && [...chord.mods].every((mod) => pressed.has(mod));
};

const DEFAULT_XFWM4 = { "<Alt>F5": "fullscreen_key" };

const DEFAULT_COMMANDS = { "<Primary><Alt>b": "exo-open --launch WebBrowser" };

export const bindingsFrom = (settings) => {
  const channel = settings.channels["xfce4-keyboard-shortcuts"] ?? {};
  const providers = String(channel.providers ?? "xfwm4, commands").split(",").map((provider) => provider.trim());
  const out = [];
  for (const [path, value] of Object.entries(channel)) {
    const parts = path.split("/");
    if (parts.length !== 3) continue;
    const [group, kind, chord] = parts;
    if (!providers.includes(group)) continue;
    if (!(group === "xfwm4" && kind === "custom") && !(group === "commands" && kind === "custom")) continue;
    if (value === "true" || value === "false") continue;
    if (!chord.includes("<") && chord.length > 1 && !/^F\d{1,2}$|^Page_|^Left$|^Right$|^Up$|^Down$|^Escape$|^Tab$|^Print$|^XF86|^HomePage$|^KP_|^Delete$|^Insert$|^Home$|^End$|^space$/.test(chord)) continue;
    out.push({ row: "xfconf/xfce4-keyboard-shortcuts:" + path, group, chord, parsed: parseChord(chord), value });
  }
  if (String(channel["xfwm4/custom/override"] ?? "true") !== "true") {
    for (const [chord, value] of Object.entries(DEFAULT_XFWM4)) {
      if (!out.some((binding) => binding.group === "xfwm4" && binding.chord === chord)) out.push({ row: null, group: "xfwm4", chord, parsed: parseChord(chord), value });
    }
  }
  if (String(channel["commands/custom/override"] ?? "true") !== "true") {
    for (const [chord, value] of Object.entries(DEFAULT_COMMANDS)) {
      if (!out.some((binding) => binding.group === "commands" && binding.chord === chord)) out.push({ row: null, group: "commands", chord, parsed: parseChord(chord), value });
    }
  }
  return out;
};

const WORKSPACE = /^workspace_(\d+)_key$/;

const CHORD_NAMES = { Primary: "Control", Alt: "Alt", Shift: "Shift", Super: "Super" };
const chordText = (parsed) => [...Object.keys(CHORD_NAMES).filter((mod) => parsed.mods.has(mod)).map((mod) => CHORD_NAMES[mod])].concat(parsed.key).join("+");

export const installKeyboard = ({ settings, manager, shell, events = null }) => {
  let modal = null;
  const endModal = (cancel) => {
    if (!modal) return;
    if (cancel) {
      modal.win.rect = { ...modal.start };
      modal.win.applyRect();
    }
    modal.win.el.classList.remove("moving", "resizing");
    modal = null;
  };
  const beginModal = (type) => {
    const win = manager.active;
    if (!win || win.maximized) return;
    modal = { type, win, start: { ...win.rect } };
    win.el.classList.add(type === "move" ? "moving" : "resizing");
  };
  const step = (dx, dy) => {
    if (!modal) return;
    if (modal.type === "move") modal.win.moveTo(modal.win.rect.x + dx, modal.win.rect.y + dy);
    else {
      modal.win.rect.width = Math.max(260, modal.win.rect.width + dx);
      modal.win.rect.height = Math.max(160, modal.win.rect.height + dy);
      modal.win.applyRect();
    }
  };
  const hideTabwin = () => {
    document.getElementById("tabwin")?.remove();
    document.querySelectorAll(".window.cycle-target").forEach((node) => node.classList.remove("cycle-target"));
    manager.endCycle();
  };
  const cycleWindows = (reverse) => {
    manager.beginCycle();
    if (!manager.cycle(reverse)) return false;
    document.getElementById("tabwin")?.remove();
    document.querySelectorAll(".window.cycle-target").forEach((node) => node.classList.remove("cycle-target"));
    if (manager.cycleDrawFrame) manager.cycleTarget.el.classList.add("cycle-target");
    const overlay = document.createElement("div");
    overlay.id = "tabwin";
    overlay.className = "tabwin" + (manager.cycleTabwinMode === 1 ? " tabwin-grid" : "");
    for (const win of manager.cycleList) {
      const item = document.createElement("div");
      item.className = "tabwin-item" + (win === manager.cycleTarget ? " tabwin-selected" : "");
      if (manager.cyclePreview) {
        const preview = document.createElement("div");
        preview.className = "tabwin-preview";
        preview.textContent = win.icon;
        item.append(preview);
      }
      const label = document.createElement("span");
      label.textContent = win.title;
      item.append(label);
      overlay.append(item);
    }
    document.body.append(overlay);
    return true;
  };
  window.addEventListener("keyup", (event) => { if (event.key === "Alt" || event.key === "Meta") hideTabwin(); }, true);
  const channelValue = (path) => (settings.channels["xfce4-keyboard-shortcuts"] ?? {})[path];
  const xfwmActions = {
    cycle_windows_key: () => cycleWindows(false),
    cycle_reverse_windows_key: () => cycleWindows(true),
    close_window_key: () => manager.active?.close(),
    maximize_window_key: () => manager.active?.toggleMaximize(),
    hide_window_key: () => manager.active?.minimize(),
    show_desktop_key: () => manager.showDesktop(),
    left_workspace_key: () => manager.switchRelative(-1),
    right_workspace_key: () => manager.switchRelative(1),
    popup_menu_key: () => manager.active?.openMenu(manager.active.head),
    add_workspace_key: () => manager.addWorkspace(),
    del_workspace_key: () => manager.removeWorkspace(),
    fullscreen_key: () => manager.active?.toggleFullscreen(),
    above_key: () => manager.active?.toggleAbove(),
    stick_window_key: () => manager.active?.toggleSticky(),
    raise_window_key: () => manager.active && manager.raise(manager.active),
    lower_window_key: () => manager.active && manager.lower(manager.active),
    move_window_next_workspace_key: () => manager.active?.moveToWorkspace(manager.active.workspace + 1),
    move_window_prev_workspace_key: () => manager.active?.moveToWorkspace(manager.active.workspace - 1),
    switch_window_key: () => cycleWindows(false),
    move_window_key: () => beginModal("move"),
    resize_window_key: () => beginModal("resize"),
    left_key: () => step(-10, 0),
    right_key: () => step(10, 0),
    up_key: () => step(0, -10),
    down_key: () => step(0, 10),
    cancel_key: () => endModal(true),
    up_workspace_key: () => manager.switchVertical(-1),
    down_workspace_key: () => manager.switchVertical(1),
    move_window_left_key: () => manager.active?.moveToWorkspace(manager.active.workspace - 1),
    move_window_right_key: () => manager.active?.moveToWorkspace(manager.active.workspace + 1),
    move_window_up_key: () => false,
  };
  const MODAL_KEYS = new Set(["left_key", "right_key", "up_key", "down_key", "cancel_key"]);
  const dynamicAction = (value) => {
    const moveTo = /^move_window_workspace_(\d+)_key$/.exec(value);
    if (moveTo) return () => manager.active?.moveToWorkspace(Number(moveTo[1]) - 1);
    const tile = /^tile_(.+)_key$/.exec(value);
    if (tile) return () => manager.active?.tile(tile[1]);
    return null;
  };
  const commandAction = (value) => {
    const command = String(value);
    if (command === "xfce4-popup-applicationsmenu" || command === "exo-open --launch TerminalEmulator" || command === "xfce4-appfinder" || command === "xfce4-appfinder --collapsed" || command === "xfce4-appfinder -c" || command === "thunar" || command === "xflock4" || command === "xfce4-session-logout" || command === "xfce4-taskmanager" || command === "xfce4-screenshooter" || command === "xfce4-screenshooter -w" || command === "xfce4-screenshooter -r" || command === "xfce4-display-settings --minimal" || command === "xkill" || command === "xfdesktop --menu" || command === "exo-open --launch WebBrowser" || command === "orca" || command === "exo-open --launch MailReader") {
      return () => shell.runExec(command);
    }
    return null;
  };
  const handle = (event) => {
    if (event.target.closest?.(".window-body iframe")) return false;
    if (modal && event.key === "Enter") {
      event.preventDefault();
      endModal(false);
      return true;
    }
    const bindings = bindingsFrom(settings);
    const names = keyNames(event).map((candidate) => candidate.toLowerCase());
    if (!names.length) return false;
    for (const binding of bindings) {
      if (!names.includes(binding.parsed.key.toLowerCase())) continue;
      if (!sameMods(binding.parsed, event)) continue;
      if (binding.group === "xfwm4" && MODAL_KEYS.has(binding.value) && !modal) continue;
      const workspace = WORKSPACE.exec(binding.value);
      let run = null;
      if (binding.group === "xfwm4") {
        if (workspace) run = () => manager.switchWorkspace(Number(workspace[1]) - 1);
        else run = xfwmActions[binding.value] ?? dynamicAction(binding.value);
      } else {
        const action = commandAction(binding.value);
        run = action && (() => {
          if (String(channelValue("commands/custom/" + binding.chord + "/startup-notify")) === "true") shell.startupNotice();
          return action();
        });
      }
      if (!run) return false;
      event.preventDefault();
      events?.emit("shortcut.pressed", chordText(binding.parsed));
      run();
      return true;
    }
    return false;
  };
  window.addEventListener("keydown", (event) => { handle(event); }, true);
  return { bindings: () => bindingsFrom(settings), handle };
};
