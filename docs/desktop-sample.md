# Desktop sample

Generated from the owner's live desktop by `tools/desktop-sample.mjs` (accessibility snapshots through agent-desktop) and read alongside the xfconf export in `web/config/xfconf.json`. Regenerate with the session environment set and the dialogs open. The raw JSON is in `docs/desktop-sample.json`. Screen captures stay local and are not committed.

## Accessibility bridge

agent-desktop needs an accessibility bus whose dbus-daemon does not query AppArmor, since the sandbox's securityfs is read-only. `tools/a11y-bridge/start.sh` starts one with `<apparmor mode="disabled"/>`, stops the default at-spi launcher, and serves `org.a11y.Bus` and `org.a11y.Status` (IsEnabled true) from `org_a11y_bus.py` (needs `dbus-next`). Apps must be launched after this, since they bind to the bus at startup. Two further sandbox limits remain: `click` and `launch` need `/run/user/<uid>`, which is read-only here, so the sampler only reads, and it sets `XDG_RUNTIME_DIR` to the session runtime dir.

## Observed surfaces

| Surface | Accessible items (role: name) |
| --- | --- |
| Top panel (xfce4-panel, 1536 x 27 at y 0) | switch: Applications; the window list of the current workspace (one switch per window); systray buttons (two unnamed); switch: the date (2026-12-12); switch: the user name (dev) |
| Dock (xfce4-panel, 49 px at bottom centre) | switch: Show Desktop; button: Terminal Emulator; button: File Manager; button: Web Browser; button: Application Finder; each launcher has an "Open launcher menu" switch; switch: Directory Menu |
| Settings (xfce4-settings-manager, 640 x 500) | textfield: Search; Help, All Settings (disabled), Close buttons; grid of named panes, shown in the capture under Personal (About Me, Appearance, Clipboard Manager Settings, Desktop, Notifications, Panel, Panel Profiles, Thunar Preferences, Window Manager, Window Manager Tweaks, Workspaces, Xfce Screensaver) and Hardware (Color Profiles, Display, Keyboard, Mouse and Touchpad, Power Manager, Removable Drives and Media, more below) |
| Application Finder (xfce4-appfinder, 580 x 422) | textfield: search; table of categories: All Applications, Bookmarks, Commands History, Accessories, Games, Graphics, Internet, Multimedia, Office, Other, Settings, System; right pane entries: About Me ("Configure your profile image and contact details"), About Xfce ("Information about the Xfce Desktop Environment") |
| File manager (Thunar, 640 x 480) | menus File, Edit, View, Go, Bookmarks, Help; toolbar Back, Forward, Open Parent, Home, New Tab, New Window, Split View, Undo, Redo, Zoom Out, Zoom In, Normal Size, view modes (Icon, List, Compact), Reload, Search for Files, Open Terminal Here, Empty Trash, Restore Selected Items, Search with Catfish; sidebar Places, Devices, Network |

## Discrepancies with the exported config (stage 2 to resolve)

- **Top panel right side.** The real panel shows the user name `dev` beside the clock. The export has an `actions` plugin (plugin-10), which my panel renders as a power glyph. Check what plugin-10 shows on this owner's setup before matching it.
- **Pager.** No pager cells appear in the accessibility tree. The capture shows a single cell near the top centre. The xfwm4 workspace count must be checked against this before claiming four workspaces.
- **Systray.** The tray exposes two unnamed items, so the glyphs in the implementation (B and a dot) are not verified.
- **Dock order.** The real dock matches the export: Show Desktop, separator, four launchers, separator, Directory Menu.
- **Application Finder list.** The sample captured the finder before its list loaded (18 nodes). The earlier full snapshot had 376 nodes, with the categories above. Resample with the list populated before using it as a witness.

## Not sampled

- The Applications menu. Opening it needs `click`, which is blocked by the read-only `/run/user`. Its contents can be read from the XDG menu files instead.
- Notifications. The test notification expired before a snapshot. Notifications are not window-based, so they need a capture taken within their display time.
- Window decorations. Read from the capture only: title bar, buttons in the order Shade, Minimize, Maximize, Close, and title text.
