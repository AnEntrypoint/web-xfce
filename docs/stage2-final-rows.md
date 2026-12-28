# Stage 2: the last 40 parity rows

Each row below changes behaviour of the desktop and is witnessed by test/behaviour5-hosted.test.mjs on the hosted page. Where XFCE's own meaning is not documented in the sampled files, the meaning used is stated.

| Row | Behaviour |
|---|---|
| xfwm4 snap_resist | window edges snap while the window is being dragged, not only on release |
| xfwm4 vblank_mode | off applies each pointer move at once; any other mode batches moves to the next animation frame |
| xfwm4 placement_ratio | a new window covering at least this percent of the screen is centred even when placement is not centred |
| xfwm4 wrap_layout | with more than one workspace row, Up and Down wrap to the opposite row and Left and Right flow into the next row; workspace rows come from xfwm4 workspace_rows (default 1) |
| xfwm4 wrap_windows, wrap_resistance | dragging a window against the screen edge for wrap_resistance pointer events moves it to the next workspace |
| xfwm4 cycle_hidden | windows hidden by Show Desktop are included in Alt+Tab |
| xfwm4 cycle_minimum | rolled-up (shaded) windows are included in Alt+Tab |
| xfwm4 horiz_scroll_opacity | horizontal scrolling over a title bar changes the window's opacity |
| xfwm4 unredirect_overlays | a full-screen window is drawn without shadow or transparency |
| xfwm4 zoom_pointer | the pointer is drawn scaled while the desktop is zoomed |
| accels ISO_Enter, KP_Space | the alternate Enter and the keypad space trigger the same icon actions |
| keyboard commands orca | Alt+Super+S toggles screen-reader announcements of the focused window |
| keyboard commands XF86Mail | the mail key opens the browser's mail handler |
| keyboard commands/xfwm4 override | true: only the sampled custom shortcuts apply; false: built-in defaults (Alt+F5 full screen, Ctrl+Alt+B web browser) apply too |
| power brightness-switch | 0 lets the desktop dim its own brightness; any other value refuses |
| power brightness-switch-restore-on-exit | brightness returns to 100 at log out; otherwise it is kept across reloads |
| icons monitor geometry | icons placed for a taller screen flow into further columns when this screen has fewer rows |
| displays ActiveProfile | the Display pane shows the active profile |
| xfce4-panel configver, desktop last-settings-migration-version | older stamps are migrated to the current version on load |
| panels panel-2 length | the dock's width follows length, and length-adjust grows it to its content |
| xsettings Gtk/DecorationLayout | the Settings Manager's header bar uses the layout's buttons and sides |
| launcher Version, X-AppStream-Ignore, X-XFCE-Source, X-XFCE-MimeType | shown in the Application Finder entry, and the mime types choose the handler for folders and web addresses |
