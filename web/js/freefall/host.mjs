import { TAGS, listen, post } from "../channel.mjs";
import { engineFrame } from "../engine-frame.mjs";
import { KEYS, storage } from "../sandbox.mjs";
import { createSession } from "./client.mjs";
import { createKeyboard, createPointer } from "./input.mjs";
import { OWN_UI, documents } from "./screen.mjs";
import { seatFor } from "./seats.mjs";
import { MODES, createDialogs, createOverlay, freefallWindow } from "./ui.mjs";

const DOUBLE_ESCAPE_MS = 600;
const KEPT_TASKS = 6;
const DEFAULT_MODE = "background";

export const installFreefall = ({ backend, manager, launcher, shell }) => {
  const dialogs = createDialogs();
  const overlay = createOverlay();
  const pointer = createPointer({ onMove: overlay.cursor, onClick: overlay.click });
  const keyboard = createKeyboard();
  const links = new Map();
  const listeners = new Set();
  const tasks = new Map();
  const watched = new WeakSet();
  const wanting = new Set();
  let mode = MODES.some(([value]) => value === storage.getItem(KEYS.freefallMode)) ? storage.getItem(KEYS.freefallMode) : DEFAULT_MODE;
  let loading = "";
  let label = "";
  let info = null;
  let problem = "";
  let video = null;
  let acting = 0;
  let escaped = 0;

  const sessions = () => [...links.values()].map((link) => link.session).filter(Boolean);
  const working = () => acting > 0 || sessions().some((session) => session.busy());

  const state = () => {
    const ready = sessions().length > 0;
    const busy = working();
    return {
      mode,
      ready,
      working: busy,
      screen: Boolean(video),
      tasks: [...tasks.values()].slice(-KEPT_TASKS).reverse(),
      problem,
      summary: !ready ? loading || "Not running yet" : busy ? (label && label !== "Listening" ? label : "Working") + "…" : "Ready",
      hint: info?.missing_key_env ? "No model key yet: run a task only after adding one in the Terminal’s model settings." : info?.provider ? "Model: " + info.provider : "",
    };
  };

  const changed = () => {
    for (const listener of listeners) listener(state());
  };

  const send = (link, message) => post(link.frame.contentWindow, TAGS.freefallSeat, message, link.origin);

  const drop = (link) => {
    link.session?.close();
    link.session = null;
    link.connecting = false;
    dialogs.dismiss();
    changed();
  };

  const connect = (link) => {
    if (link.session || link.connecting) return;
    link.connecting = true;
    loading = "Starting Freefall…";
    send(link, { kind: "connect" });
    changed();
  };

  const stop = () => {
    for (const session of sessions()) session.stop();
    dialogs.dismiss();
    changed();
  };

  const onKey = (event) => {
    if (!event.isTrusted) return;
    if (!event.target.closest?.(OWN_UI)) for (const session of sessions()) session.interrupted();
    if (event.key !== "Escape") return;
    if (event.timeStamp - escaped < DOUBLE_ESCAPE_MS && working()) stop();
    escaped = event.timeStamp;
  };

  const onPointer = (event) => {
    if (event.isTrusted && !event.target.closest?.(OWN_UI)) for (const session of sessions()) session.interrupted();
  };

  const watch = () => {
    for (const { doc } of documents()) {
      if (watched.has(doc)) continue;
      watched.add(doc);
      doc.defaultView.addEventListener("keydown", onKey, true);
      doc.defaultView.addEventListener("pointerdown", onPointer, true);
    }
  };

  const open = (name) => {
    const wanted = String(name).trim().toLowerCase();
    const app = launcher.apps.find((candidate) => !candidate.hidden && [candidate.id, candidate.name].some((text) => text.toLowerCase() === wanted));
    if (app) launcher.open(app.id);
    return Boolean(app);
  };

  const hooks = {
    mode: () => mode,
    video: () => video,
    frontmost: () => manager.active?.title ?? null,
    windows: () => manager.visibleWindows().map((win) => win.el.getBoundingClientRect()),
    open,
    ask: (request) => dialogs.ask(request),
    ink: (kind, args) => overlay.draw(kind, args),
    say: (text) => shell.notify(text, null, 8000),
    failed: (message) => {
      problem = message;
      shell.notify("Freefall: " + message, null, 8000);
      changed();
    },
    watch,
    acting: (on) => {
      acting += on ? 1 : -1;
      changed();
    },
    label: (next) => {
      label = next;
      changed();
    },
    created: (data) => {
      info = data;
      loading = "";
      changed();
    },
    task: (entry) => {
      tasks.set(entry.task_id, { ...tasks.get(entry.task_id), ...entry });
      changed();
    },
  };

  const receive = {
    ready: (link) => {
      drop(link);
      if (wanting.has(link.frame)) connect(link);
    },
    wanted: (link) => connect(link),
    status: (link, { text }) => {
      loading = text + "…";
      changed();
    },
    open: (link) => {
      link.connecting = false;
      link.session?.close();
      watch();
      link.session = createSession({ send: (data) => send(link, { kind: "send", data }), hooks, pointer, keyboard });
      link.session.start();
      changed();
    },
    message: (link, { data }) => link.session?.message(data),
    look: async (link) => {
      watch();
      await link.session?.look();
      send(link, { kind: "looked" });
    },
    closed: (link, { reason }) => {
      drop(link);
      loading = reason ? "Stopped: " + reason : "";
      if (reason) shell.notify("Freefall stopped: " + reason, null, 8000);
      changed();
    },
  };

  const linkOf = (frame, origin) => {
    if (!links.has(frame)) links.set(frame, { frame, origin, session: null, connecting: false });
    return links.get(frame);
  };

  listen(window, TAGS.freefallSeat, [{
    on: {
      "*": (event, message) => {
        const frame = seatFor(event.source, event.origin);
        if (!frame || !Object.hasOwn(receive, message.kind)) return;
        for (const [known, link] of links) if (!known.isConnected) {
          drop(link);
          links.delete(known);
        }
        receive[message.kind](linkOf(frame, event.origin), message);
      },
    },
  }]);

  const want = () => {
    const frame = engineFrame(backend.rootUrl());
    wanting.add(frame);
    const link = links.get(frame);
    if (link) connect(link);
    else {
      loading = "Waiting for the Terminal engine…";
      changed();
    }
  };

  const restart = () => {
    for (const link of links.values()) {
      if (!link.session) continue;
      send(link, { kind: "disconnect" });
      drop(link);
      connect(link);
    }
  };

  const toggleScreen = async () => {
    if (video) {
      video.srcObject.getTracks().forEach((track) => track.stop());
      video = null;
      return changed();
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: "browser" }, preferCurrentTab: true, audio: false });
      const player = document.createElement("video");
      player.muted = true;
      player.srcObject = stream;
      await player.play();
      stream.getVideoTracks()[0].addEventListener("ended", () => {
        video = null;
        changed();
      });
      video = player;
    } catch (error) {
      shell.notify("The screen was not shared: " + error.message);
    }
    changed();
  };

  let window_ = null;
  const host = {
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setMode(next) {
      if (next === mode) return;
      mode = next;
      problem = "";
      storage.setItem(KEYS.freefallMode, mode);
      restart();
      changed();
    },
    ask(text) {
      problem = "";
      sessions()[0]?.ask(text);
      changed();
    },
    stop,
    toggleScreen,
    open(app) {
      want();
      if (window_) return manager.focus(window_);
      let leave = null;
      window_ = manager.open({
        appId: app.id,
        title: app.name,
        icon: app.icon,
        width: app.width,
        height: app.height,
        render: (body, win) => {
          win.el.setAttribute("data-freefall-ui", "");
          leave = freefallWindow(body, host);
        },
        onClose: () => {
          leave?.();
          window_ = null;
        },
      });
      return window_;
    },
  };
  return host;
};
