import { valueOf, bool } from "./settings.mjs";

const WALLPAPERS = ["wallpaper-xfce", "wallpaper-dusk", "wallpaper-slate"];

export const wmOptions = (settings) => {
  const wm = (path, fallback) => valueOf(settings, "xfwm4", "general/" + path, fallback);
  const flag = (path, fallback) => bool(wm(path, fallback));
  return {
    layout: wm("button_layout", "O|SHMC"),
    snapWidth: flag("snap_to_border", "false") ? Number(wm("snap_width", 10)) : 0,
    focusNew: flag("focus_new", "true"),
    centerPlacement: wm("placement_mode", "center") === "center",
    easyClick: wm("easy_click", "Alt") === "Alt",
    showAppIcon: flag("show_app_icon", "false"),
    titleAlignment: wm("title_alignment", "left"),
    wrapCycle: flag("wrap_cycle", "true"),
    doubleClickTime: Number(wm("double_click_time", 250)),
    doubleClickDistance: Number(wm("double_click_distance", 5)),
    doubleClickAction: wm("double_click_action", "maximize"),
    mousewheelRollup: flag("mousewheel_rollup", "true"),
    scrollWorkspaces: flag("scroll_workspaces", "true"),
    toggleWorkspaces: flag("toggle_workspaces", "false"),
    wrapWorkspaces: flag("wrap_workspaces", "false"),
    snapToWindows: flag("snap_to_windows", "false"),
    tileOnMove: flag("tile_on_move", "true"),
    clickToFocus: flag("click_to_focus", "true"),
    focusDelay: Number(wm("focus_delay", 250)),
    raiseDelay: Number(wm("raise_delay", 250)),
    raiseOnFocus: flag("raise_on_focus", "false"),
    raiseWithAnyButton: flag("raise_with_any_button", "true"),
    cycleMinimized: flag("cycle_minimized", "false"),
    cycleWorkspaces: flag("cycle_workspaces", "false"),
    maximizedOffset: Number(wm("maximized_offset", 0)),
    boxMove: flag("box_move", "false"),
    boxResize: flag("box_resize", "false"),
    cycleRaise: flag("cycle_raise", "false"),
    cycleAppsOnly: flag("cycle_apps_only", "false"),
    cycleDrawFrame: flag("cycle_draw_frame", "true"),
    cyclePreview: flag("cycle_preview", "true"),
    cycleTabwinMode: Number(wm("cycle_tabwin_mode", 0)),
    preventFocusStealing: flag("prevent_focus_stealing", "false"),
    focusHint: flag("focus_hint", "true"),
    urgentBlink: flag("urgent_blink", "false"),
    repeatUrgentBlink: flag("repeat_urgent_blink", "false"),
    activateAction: wm("activate_action", "bring"),
    snapResist: flag("snap_resist", "false"),
    cycleHidden: flag("cycle_hidden", "false"),
    cycleMinimum: flag("cycle_minimum", "true"),
    horizScrollOpacity: flag("horiz_scroll_opacity", "false"),
    placementRatio: Number(wm("placement_ratio", 20)),
    unredirectOverlays: flag("unredirect_overlays", "true"),
    vblankMode: wm("vblank_mode", "auto"),
    wrapLayout: flag("wrap_layout", "true"),
    workspaceRows: Number(wm("workspace_rows", 1)),
    wrapResistance: Number(wm("wrap_resistance", 10)),
    wrapWindows: flag("wrap_windows", "true"),
    zoomPointer: flag("zoom_pointer", "true"),
  };
};

export const installAppearance = ({ settings, manager, root = document.documentElement }) => {
  const wm = (path, fallback) => valueOf(settings, "xfwm4", "general/" + path, fallback);
  const set = (name, value) => root.style.setProperty(name, String(value));
  const px = (value) => Number(value) + "px";

  const backdrop = () => {
    const monitor = new URLSearchParams(location.search).get("monitor") ?? "default";
    const prefix = "backdrop/screen0/monitor" + monitor + "/workspace" + manager.currentWorkspace + "/";
    const desktop = document.getElementById("desktop");
    const rgba = valueOf(settings, "xfce4-desktop", prefix + "rgba1", null);
    const colorStyle = Number(valueOf(settings, "xfce4-desktop", prefix + "color-style", 0));
    const imageStyle = Number(valueOf(settings, "xfce4-desktop", prefix + "image-style", 0));
    if (!desktop || rgba === null || colorStyle !== 0 || imageStyle !== 0) return;
    const [red, green, blue, alpha] = String(rgba).split(",").map((part) => Number(part));
    desktop.classList.remove(...WALLPAPERS);
    desktop.style.background = "rgba(" + Math.round(red * 255) + ", " + Math.round(green * 255) + ", " + Math.round(blue * 255) + ", " + alpha + ")";
  };

  const apply = () => {
    const compositing = bool(wm("use_compositing", "false"));
    const opacity = (key) => (compositing ? Number(wm(key, 100)) / 100 : 1);
    set("--frame-opacity", opacity("frame_opacity"));
    set("--inactive-opacity", opacity("inactive_opacity"));
    set("--popup-opacity", opacity("popup_opacity"));
    set("--move-opacity", opacity("move_opacity"));
    set("--resize-opacity", opacity("resize_opacity"));
    const shadowOpacity = Number(wm("shadow_opacity", 50)) / 100;
    const shadow = (show, value) => (compositing && bool(show) ? value : "none");
    set("--win-shadow", shadow(wm("show_frame_shadow", "true"), px(wm("shadow_delta_x", 0)) + " " + px(8 + Number(wm("shadow_delta_y", 0))) + " " + px(24 + Number(wm("shadow_delta_width", 0)) + Number(wm("shadow_delta_height", 0))) + " rgba(0, 0, 0, " + shadowOpacity + ")"));
    set("--popup-shadow", shadow(wm("show_popup_shadow", "false"), "0 10px 30px rgba(0, 0, 0, " + shadowOpacity + ")"));
    set("--dock-shadow", shadow(wm("show_dock_shadow", "true"), "0 -4px 16px rgba(0, 0, 0, " + shadowOpacity + ")"));
    set("--title-shadow-active", bool(wm("title_shadow_active", "false")) ? "0 1px 1px rgba(0, 0, 0, 0.5)" : "none");
    set("--title-shadow-inactive", bool(wm("title_shadow_inactive", "false")) ? "0 1px 1px rgba(0, 0, 0, 0.5)" : "none");
    set("--title-hoffset", px(wm("title_horizontal_offset", 0)));
    set("--title-voffset-active", px(wm("title_vertical_offset_active", 0)));
    set("--title-voffset-inactive", px(wm("title_vertical_offset_inactive", 0)));
    set("--button-offset", px(wm("button_offset", 0)));
    set("--button-spacing", px(wm("button_spacing", 0)));
    set("--frame-border-top", px(wm("frame_border_top", 0)));
    root.classList.toggle("borderless-maximize", bool(wm("borderless_maximize", "true")));
    root.classList.toggle("titleless-maximize", bool(wm("titleless_maximize", "false")));
    root.classList.toggle("full-width-title", bool(wm("full_width_title", "true")));
    root.dataset.wmTheme = wm("theme", "Default");
    set("--panel-icon-size", px(valueOf(settings, "xfce4-panel", "panels/panel-1/icon-size", 16)));
    manager.configure(wmOptions(settings));
    manager.changed();
    backdrop();
  };

  let zoom = 1;
  window.addEventListener("wheel", (event) => {
    if (!event.altKey || !bool(wm("use_compositing", "false")) || !bool(wm("zoom_desktop", "true"))) return;
    event.preventDefault();
    zoom = Math.min(8, Math.max(1, zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1)));
    root.style.zoom = String(zoom);
    paintZoomPointer();
  }, { capture: true, passive: false });
  const pointer = document.createElement("div");
  pointer.id = "zoom-pointer";
  pointer.hidden = true;
  document.body.append(pointer);
  const paintZoomPointer = () => {
    const shown = zoom > 1 && bool(wm("zoom_pointer", "true"));
    pointer.hidden = !shown;
    pointer.style.transform = "scale(" + zoom + ")";
  };
  window.addEventListener("pointermove", (event) => {
    pointer.style.left = event.clientX / zoom + "px";
    pointer.style.top = event.clientY / zoom + "px";
  }, true);
  const unredirect = () => {
    const enabled = bool(wm("unredirect_overlays", "true"));
    for (const win of manager.windows) win.el.classList.toggle("unredirected", enabled && Boolean(win.fullscreenActive));
  };
  manager.addEventListener("change", unredirect);
  settings.onChange(apply);
  manager.addEventListener("change", backdrop);
  apply();
  return { apply, backdrop };
};
