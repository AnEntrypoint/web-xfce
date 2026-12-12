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
};

export const keyName = (event) => {
  if (EVENT_KEYS[event.key]) return EVENT_KEYS[event.key];
  if (/^F\d{1,2}$/.test(event.key)) return event.key;
  if (event.key.length === 1) return event.key.toLowerCase();
  return null;
};

const NUMPAD_ALIAS = { 1: "KP_End", 2: "KP_Down", 3: "KP_Next", 4: "KP_Left", 6: "KP_Right", 7: "KP_Home", 8: "KP_Up", 9: "KP_Page_Up" };

export const keyNames = (event) => {
  const digit = /^Numpad(\d)$/.exec(event.code ?? "");
  if (digit) return ["KP_" + digit[1], ...(NUMPAD_ALIAS[digit[1]] ? [NUMPAD_ALIAS[digit[1]]] : [])];
  const name = keyName(event);
  return name ? [name] : [];
};

const sameMods = (chord, event) => {
  const pressed = new Set();
  if (event.ctrlKey) pressed.add("Primary");
  if (event.altKey) pressed.add("Alt");
  if (event.shiftKey) pressed.add("Shift");
  if (event.metaKey) pressed.add("Super");
  return chord.mods.size === pressed.size && [...chord.mods].every((mod) => pressed.has(mod));
};

export const bindingsFrom = (settings) => {
  const channel = settings.channels["xfce4-keyboard-shortcuts"] ?? {};
  const out = [];
  for (const [path, value] of Object.entries(channel)) {
    const parts = path.split("/");
    if (parts.length !== 3) continue;
    const [group, kind, chord] = parts;
    if (!(group === "xfwm4" && kind === "custom") && !(group === "commands" && kind === "custom")) continue;
    if (value === "true" || value === "false") continue;
    if (!chord.includes("<") && chord.length > 1 && !/^F\d{1,2}$|^Page_|^Left$|^Right$|^Up$|^Down$|^Escape$|^Tab$|^Print$|^XF86|^HomePage$|^KP_|^Delete$|^Insert$|^Home$|^End$|^space$/.test(chord)) continue;
    out.push({ row: "xfconf/xfce4-keyboard-shortcuts:" + path, group, chord, parsed: parseChord(chord), value });
  }
  return out;
};

const WORKSPACE = /^workspace_(\d+)_key$/;

export const installKeyboard = ({ settings, manager, shell }) => {
  const bindings = bindingsFrom(settings);
  const xfwmActions = {
    cycle_windows_key: () => manager.cycle(false),
    cycle_reverse_windows_key: () => manager.cycle(true),
    close_window_key: () => manager.active?.close(),
    maximize_window_key: () => manager.active?.toggleMaximize(),
    hide_window_key: () => manager.active?.minimize(),
    show_desktop_key: () => manager.showDesktop(),
    left_workspace_key: () => manager.switchWorkspace(manager.currentWorkspace - 1),
    right_workspace_key: () => manager.switchWorkspace(manager.currentWorkspace + 1),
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
    switch_window_key: () => manager.cycle(false),
  };
  const dynamicAction = (value) => {
    const moveTo = /^move_window_workspace_(\d+)_key$/.exec(value);
    if (moveTo) return () => manager.active?.moveToWorkspace(Number(moveTo[1]) - 1);
    const tile = /^tile_(.+)_key$/.exec(value);
    if (tile) return () => manager.active?.tile(tile[1]);
    return null;
  };
  const commandAction = (value) => {
    const command = String(value);
    if (command === "xfce4-popup-applicationsmenu" || command === "exo-open --launch TerminalEmulator" || command === "xfce4-appfinder" || command === "xfce4-appfinder --collapsed" || command === "xfce4-appfinder -c" || command === "thunar" || command === "xflock4" || command === "xfce4-session-logout" || command === "xfce4-taskmanager" || command === "xfce4-screenshooter" || command === "xfce4-screenshooter -w" || command === "xfce4-screenshooter -r" || command === "xfce4-display-settings --minimal" || command === "xfce4-display-settings --minimal") {
      return () => shell.runExec(command);
    }
    return null;
  };
  const handle = (event) => {
    if (event.target.closest?.(".window-body iframe")) return false;
    const names = keyNames(event).map((candidate) => candidate.toLowerCase());
    if (!names.length) return false;
    for (const binding of bindings) {
      if (!names.includes(binding.parsed.key.toLowerCase())) continue;
      if (!sameMods(binding.parsed, event)) continue;
      const workspace = WORKSPACE.exec(binding.value);
      let run = null;
      if (binding.group === "xfwm4") {
        if (workspace) run = () => manager.switchWorkspace(Number(workspace[1]) - 1);
        else run = xfwmActions[binding.value] ?? dynamicAction(binding.value);
      } else {
        run = commandAction(binding.value);
      }
      if (!run) return false;
      event.preventDefault();
      run();
      return true;
    }
    return false;
  };
  window.addEventListener("keydown", (event) => { handle(event); }, true);
  return { bindings, handle };
};
