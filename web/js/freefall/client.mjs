import { capture, focusOf, hitTest, readElements } from "./screen.mjs";
import { InputError, elementPoint } from "./input.mjs";

const DISPLAY = 1;
const APP_ID = "web-xfce";
const SETTLE_MS = 250;
const INPUT_GAP_MS = 100;
const BUSY_GAP_MS = 500;
const KEPT = 32;
const KEPT_FRAMES = 20000;
const FOCUS_WAIT_MS = 1500;
const LONGEST_WAIT_MS = 10000;
const BUSY = new Set(["Thinking", "Working"]);
const SHAPES = new Set(["point_at", "circle", "highlight", "arrow", "clear"]);
const POSTS = new Set(["move", "click", "double", "drag", "scroll", "type", "press", "hold", "release", "open", "el_press", "el_type", "el_focus"]);
const CAPABILITIES = ["ax.elements", "ax.query", "ax.focus", "ax.hit", "drive.ask"];
const BUTTONS = { left: 0, middle: 1, right: 2 };
const HIT_ROLES = { button: "AXButton", field: "AXTextField", link: "AXLink", checkbox: "AXCheckBox", radio: "AXRadioButton", menuitem: "AXMenuItem", combobox: "AXComboBox", tab: "AXTab", cell: "AXCell", row: "AXRow", image: "AXImage", text: "AXStaticText" };
const INERT = [["#desktop, #icons, #surface, body", "Empty desktop"], ["#panel-top, #panel-dock", "Empty panel area"], [".window-head, .window-title", "Window title bar"]];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const media = (kind, ts, seq, payload) => {
  const bytes = new Uint8Array(13 + payload.length);
  const header = new DataView(bytes.buffer);
  header.setUint8(0, kind);
  header.setFloat64(1, ts);
  header.setUint32(9, seq);
  bytes.set(payload, 13);
  return bytes;
};

const remember = (map, key, value, kept = KEPT) => {
  map.set(key, value);
  if (map.size > kept) map.delete(map.keys().next().value);
};

export const createSession = ({ send, hooks, pointer, keyboard }) => {
  const started = performance.now();
  const now = () => (performance.now() - started) / 1000;
  const frames = new Map();
  const tables = new Map();
  let session = null;
  let frameSeq = 0;
  let tableSeq = 0;
  let lastTable = null;
  let lastRan = null;
  let label = "";
  let closed = false;
  let halted = 0;
  let pending = [];
  let running = null;
  let looking = Promise.resolve();
  let working = Promise.resolve();
  let busyLoop = null;
  let opened = null;
  const established = new Promise((resolve) => (opened = resolve));
  let consented = hooks.mode() === "drive";

  const emit = (type, data) => {
    if (!closed) send(JSON.stringify({ type, id: crypto.randomUUID(), session, ts: now(), data }));
  };

  const state = () => {
    const focus = focusOf();
    const app = hooks.frontmost();
    emit("client.state", {
      held: keyboard.held(),
      pointer: pointer.position(),
      frontmost_app: app,
      drive_consent: consented,
      ...(focus && { ax_focus: { ...focus, ...(lastRan && { after_cmd: lastRan }) } }),
    });
  };

  const sendFrame = async () => {
    if (closed) return;
    hooks.watch();
    const captured = now();
    const shot = await capture({ video: hooks.video() });
    if (closed) return;
    frameSeq += 1;
    const seq = frameSeq;
    remember(frames, seq, { width: shot.width, height: shot.height, cssWidth: window.innerWidth, cssHeight: window.innerHeight }, KEPT_FRAMES);
    send(media(1, now(), seq, shot.jpeg));
    emit("media.frame.meta", { seq, width: shot.width, height: shot.height, display: DISPLAY, scale: shot.width / window.innerWidth, captured });
    const read = readElements(shot);
    const listed = JSON.stringify(read.elements);
    const frame = [shot.width, shot.height];
    if (lastTable?.listed === listed) {
      tables.get(lastTable.id).nodes = read.nodes;
      emit("ax.elements", { table: lastTable.id, frame_seq: seq, frame, unchanged: true });
    } else {
      tableSeq += 1;
      const id = "web-" + tableSeq;
      lastTable = { id, listed };
      remember(tables, id, { rows: read.elements, nodes: read.nodes });
      emit("ax.elements", { table: id, frame_seq: seq, frame, app: hooks.frontmost() ?? "Desktop", elements: read.elements, truncated: read.truncated });
    }
    state();
  };

  const look = () => {
    looking = looking.catch(() => {}).then(sendFrame).catch((error) => hooks.failed("the screen could not be read: " + error.message));
    return looking;
  };

  const whileBusy = async () => {
    while (!closed && BUSY.has(label)) {
      await look();
      await sleep(BUSY_GAP_MS);
    }
    busyLoop = null;
  };

  const release = () => [...pointer.release(), ...keyboard.releaseAll()];

  const halt = (scope) => {
    halted += 1;
    const cmd_ids = [running, ...pending].filter(Boolean).map((command) => command.cmd_id);
    pending = [];
    emit("computer.input.nack", { scope, cmd_ids, released: release() });
  };

  const effective = (asked) => {
    const chosen = hooks.mode();
    return chosen === "dry-run" || !asked ? chosen : asked;
  };

  const driveAllowed = async () => {
    if (consented || hooks.mode() === "drive") return true;
    consented = await hooks.ask({ title: "Let the agent drive this desktop?", summary: "Drive mode lets Freefall work through a task on its own until it is done or you press Esc twice.", seconds: 30 });
    return consented;
  };

  const mapping = (command) => {
    const found = frames.get(command.frame_seq ?? command.seq);
    if (!found) throw new InputError("no_frame_mapping");
    return found;
  };

  const point = (map, x, y) => ({ x: ((x + 0.5) * map.cssWidth) / map.width, y: ((y + 0.5) * map.cssHeight) / map.height });

  const shape = (command) => {
    const { verb, args } = command;
    if (verb === "clear") return hooks.ink("clear", {});
    const map = mapping(command);
    const sx = map.cssWidth / map.width;
    const sy = map.cssHeight / map.height;
    const scaled = { label: args.label };
    for (const [key, value] of Object.entries(args)) {
      if (["x", "x1", "x2", "w", "r"].includes(key)) scaled[key] = value * sx;
      if (["y", "y1", "y2", "h"].includes(key)) scaled[key] = value * sy;
    }
    return hooks.ink(verb, scaled);
  };

  const element = (command) => {
    const table = tables.get(command.element?.table ?? command.args.table);
    const at = (command.element?.n ?? command.args.el) - 1;
    if (!table?.nodes[at]) throw new InputError("stale_target: that element table is gone");
    return elementPoint({ node: table.nodes[at] }, table.rows[at]);
  };

  const post = async (command) => {
    const { verb, args } = command;
    if (verb === "open") {
      if (!hooks.open(args.text)) throw new InputError("bad_command: no app called " + args.text + " on this desktop");
      return "desktop";
    }
    if (verb === "release") {
      if (args.key === "all") release();
      else if (args.key === "mouse") pointer.release();
      else keyboard.release(args.key);
      return "hid-events";
    }
    if (verb === "hold") {
      if (args.key !== "mouse") keyboard.hold(args.key);
      else pointer.down(pointer.position().x, pointer.position().y, BUTTONS[args.button] ?? 0);
      return "hid-events";
    }
    if (verb === "press") {
      await keyboard.press(args.keys);
      return "hid-events";
    }
    if (verb === "type") {
      await keyboard.type(args.text, { confirmed: command.confirmed === true });
      return "hid-events";
    }
    if (verb.startsWith("el_")) {
      const { x, y, node } = element(command);
      if (verb === "el_press") {
        pointer.click(x, y);
        return "ax-press";
      }
      pointer.move(x, y);
      pointer.focus(node);
      if (verb === "el_focus") return "ax-focus";
      if (typeof node.setSelectionRange === "function" && node.type !== "password") node.setSelectionRange(node.value.length, node.value.length);
      await keyboard.type(args.text, { confirmed: command.confirmed === true });
      return "ax-insert";
    }
    const map = mapping(command);
    if (verb === "drag") {
      const from = point(map, args.x1, args.y1);
      const to = point(map, args.x2, args.y2);
      pointer.drag(from.x, from.y, to.x, to.y);
      return "hid-events";
    }
    const { x, y } = point(map, args.x, args.y);
    if (verb === "move") pointer.move(x, y);
    else if (verb === "double") pointer.click(x, y, 0, 2);
    else if (verb === "click") pointer.click(x, y, BUTTONS[args.button] ?? 0, args.count ?? 1);
    else pointer.scroll(x, y, (args.dx * map.cssWidth) / map.width, (args.dy * map.cssHeight) / map.height);
    return "hid-events";
  };

  const run = async (command) => {
    const { verb, args, rejected } = command;
    if (rejected || !verb) throw new InputError("bad_command: " + (rejected ?? "unreadable line"));
    if (verb === "say" || verb === "done") {
      hooks.say(args.text);
      return { via: "overlay" };
    }
    if (verb === "note") return { via: "noop" };
    if (verb === "wait") {
      await sleep(Math.min(args.ms, LONGEST_WAIT_MS));
      return { via: "noop" };
    }
    if (SHAPES.has(verb)) {
      shape(command);
      return { via: "overlay" };
    }
    if (!POSTS.has(verb)) throw new InputError("bad_command: this desktop cannot run " + verb);
    const mode = effective(command.mode);
    if (mode === "dry-run") return { via: "dry-run", planned: [command.line] };
    if (mode === "guide") throw new InputError("bad_command: guide mode posts no input");
    if (mode === "drive" && !(await driveAllowed())) throw new InputError("bad_command: drive needs consent");
    return { via: await post(command) };
  };

  const execute = async (generation) => {
    let ran = false;
    hooks.acting(true);
    while (pending.length && generation === halted && !closed) {
      const command = pending.shift();
      const { cmd_id } = command;
      running = command;
      let result;
      try {
        result = { cmd_id, ok: true, observed: await run(command) };
      } catch (error) {
        result = { cmd_id, ok: false, error: error instanceof InputError ? error.message : "bad_command: " + error.message };
      }
      if (POSTS.has(command.verb)) await sleep(INPUT_GAP_MS);
      running = null;
      lastRan = cmd_id;
      ran = true;
      if (generation === halted) emit("computer.command.results", { results: [{ ...result, at: now() }] });
    }
    if (ran) {
      await sleep(SETTLE_MS);
      await look();
    }
    hooks.acting(false);
  };

  const table = () => {
    const shot = frames.get(frameSeq);
    if (!shot) return { elements: [], windows: [] };
    const scale = shot.width / shot.cssWidth;
    return {
      app: hooks.frontmost() ?? "Desktop",
      frame: [shot.width, shot.height],
      elements: readElements({ scale }).elements,
      windows: hooks.windows().map(({ left, top, width, height }) => [left, top, width, height].map((value) => Math.round(value * scale))),
    };
  };

  const inertAt = (node, shot) => {
    const found = INERT.find(([selector]) => node?.matches?.(selector));
    if (!found) return undefined;
    const rect = node.getBoundingClientRect();
    const scale = shot.width / shot.cssWidth;
    const [x, y, w, h] = [rect.left, rect.top, rect.width, rect.height].map((value) => Math.round(value * scale));
    return { role: "text", title: found[1], x, y, w, h };
  };

  const answer = async ({ query_id, point: at, focus, after_cmd, windows_only }) => {
    if (focus) {
      for (let waited = 0; after_cmd && lastRan !== after_cmd && waited < FOCUS_WAIT_MS; waited += 50) await sleep(50);
      if (after_cmd && lastRan !== after_cmd) return;
      const read = focusOf();
      emit("ax.result", { query_id, elements: [], focus: { role: read?.role ?? "element", title: read?.title ?? "", bundle: APP_ID, keys_bundle: APP_ID, ...(after_cmd && { after_cmd }), ...(read?.role === "password" && { secure: true }) } });
      return;
    }
    const full = table();
    if (at) {
      const shot = frames.get(frameSeq);
      const node = shot && hitTest((at[0] * shot.cssWidth) / shot.width, (at[1] * shot.cssHeight) / shot.height).node;
      const read = shot && readElements({ scale: shot.width / shot.cssWidth });
      let holder = node;
      while (holder && !read?.nodes.includes(holder)) holder = holder.parentElement;
      const found = holder ? read.elements[read.nodes.indexOf(holder)] : shot && inertAt(node, shot);
      emit("ax.result", { query_id, app: full.app, frame: full.frame, elements: [], ...(found && { hit: { ...found, role: HIT_ROLES[found.role] ?? found.role } }) });
      return;
    }
    emit("ax.result", { query_id, ...full, ...(windows_only && { elements: [] }) });
  };

  const confirm = async ({ confirm_id, summary, countdown_s }) => {
    const approved = await hooks.ask({ title: "Freefall asks before it does this", summary, seconds: countdown_s });
    emit("confirm.reply", { confirm_id, approved });
  };

  const drive = async ({ request_id, summary, reason, countdown_s }) => {
    consented = await hooks.ask({ title: "Let the agent drive this desktop?", summary: summary || reason, seconds: countdown_s });
    emit("drive.reply", { request_id, approved: consented });
    state();
  };

  const events = {
    "session.created": (data) => {
      hooks.created(data);
      look();
      opened();
    },
    "computer.label.updated": ({ label: next, detail }) => {
      label = next;
      hooks.label(next, detail);
      if (next === "Paused" || next === "Listening") {
        pending = [];
        release();
      }
      if (BUSY.has(next)) busyLoop ??= whileBusy();
    },
    "computer.commands": ({ cmds }) => {
      pending.push(...cmds);
      const generation = halted;
      working = working.catch(() => {}).then(() => execute(generation)).catch((error) => hooks.failed(error.message));
    },
    "confirm.request": confirm,
    "drive.request": drive,
    "ax.query": answer,
    say: ({ text }) => hooks.say(text),
    "task.updated": (data) => hooks.task(data),
    "ink.draw": ({ shape: kind, params }) => hooks.ink(kind, params ?? {}),
    error: ({ message }) => hooks.failed(message),
  };

  return {
    start() {
      emit("session.create", {
        client: "web-xfce",
        platform: "linux",
        mode: hooks.mode(),
        modes: [...new Set(["dry-run", "background", "drive", hooks.mode()])],
        displays: [{ id: DISPLAY, width_pt: window.innerWidth, height_pt: window.innerHeight, scale: 1, origin: [0, 0] }],
        input_backend: "dom",
        capabilities: CAPABILITIES,
        capture: "screen",
        confirmations: true,
        ...(consented && { drive_consent: true }),
      });
    },
    message(text) {
      const event = JSON.parse(text);
      if (event.type === "session.created") session = event.data.session;
      if (Object.hasOwn(events, event.type)) events[event.type](event.data);
    },
    look,
    async ask(text) {
      const generation = halted;
      await established;
      await look();
      if (generation === halted) emit("input.text.append", { text });
    },
    stop: () => halt("escape"),
    interrupted() {
      if (pending.length || BUSY.has(label)) {
        if (hooks.mode() === "drive") halt("user-input");
      }
    },
    busy: () => BUSY.has(label) || pending.length > 0,
    close() {
      release();
      closed = true;
      pending = [];
    },
  };
};
