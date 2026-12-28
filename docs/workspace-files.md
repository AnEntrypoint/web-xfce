# One desktop file system

The desktop and thebird-almostnode share one file tree. thebird keeps `/workspace` in OPFS (`thebird-workspace/workspace` at the origin), and web-xfce and thebird are on the same origin. So the desktop mounts it:

- web/js/workspace-fs.mjs reads the OPFS tree and rescans it every 2 s, so files the agent or the terminal save appear live. Writes, mkdir, remove, rename and copy go through thebird's desktop bridge `fs` command (thebird-almostnode docs/web-xfce-hooks.md), which flushes them to OPFS before replying, so the shell and the agent see them at once. With no thebird page open, the desktop writes OPFS directly.
- web/js/vfs.mjs routes every path under `/workspace` to that mount. The File Manager shows it as the Workspace place, as a `workspace` link in Home and as `/workspace` in File System, with trash and restore through `/workspace/.trash`.
- Craft windows load with `?control&host=parent`. web/js/craft-files.mjs answers the craft-web-host messages:
  - **Open:** a file opened from the File Manager, the MCP `desktop_open_file` tool or a drop is sent as `<app>:open` with its bytes.
  - **Save:** `<app>:save` writes back to the open file. Save As and exports, or a save with no file yet, ask with the desktop file chooser (web/js/file-chooser.mjs), which opens in `/workspace`.
  - **Browse:** inside each app frame, a file input's click and showPicker, `showOpenFilePicker`, `showSaveFilePicker` and download links are routed to the same chooser and file system.
  - **Apps without the host bridge:** a file is opened by a drop on the app's canvas.
- File Manager files can be dragged onto any craft window.

## Witness (hosted page)

test/workspace-files-hosted.mjs: docs/workspace-files.json and docs/workspace-files.png, 21 checks.
- **Save and Save As:** WordCraft saves a new document through the desktop chooser into /workspace/tigers.docx, and the terminal sees its size.
- **File Manager:** it shows /workspace (Workspace place, Home link, File System), and a file the backend writes appears live.
- **Opening:** a double-click opens the docx in WordCraft with its text. WordCraft's own Open (Browse) lists /workspace/tigers.docx and opens it. Save writes back without asking, and the backend sees the new bytes.
- **Drag and drop and CSV:** dragging the docx from the File Manager onto WordCraft opens it. GridCraft opens a CSV from the File Manager.

test/craft-open-sweep-hosted.mjs: docs/craft-open-sweep.json. Each of the 13 apps runs its own Open (its open command, or Ctrl+O in the window), and the desktop chooser comes up at /workspace in 12 of them. LightCraft is the exception: it imports into its library rather than opening a file, and Ctrl+O does not reach a picker.

## Open

- LightCraft: import from the desktop file system is not wired (no file picker on Ctrl+O; the import path was not found).
- designcraft, effectcraft, photocraft, soundcraft and vectorcraft do not speak the host bridge in their current releases. Open and Browse go through the patched picker, a file from the File Manager arrives by a synthetic drop (not witnessed per app), and Save goes through the download interception (not witnessed per app).
- Save and Save As are witnessed for WordCraft only.
