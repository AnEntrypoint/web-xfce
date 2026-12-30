import { OWN_UI, deepActive, documents, hitTest, nameOf, roleOf } from "./screen.mjs";

const POINTER_ID = 9911;
const FOCUSABLE = 'a[href], button, input, textarea, select, summary, [tabindex], [contenteditable=""], [contenteditable="true"]';
const MODIFIER_FLAGS = { control: "ctrlKey", rightcontrol: "ctrlKey", shift: "shiftKey", rightshift: "shiftKey", option: "altKey", rightoption: "altKey", cmd: "metaKey", rightcmd: "metaKey" };
const MODIFIER_KEYS = { control: ["Control", 17], shift: ["Shift", 16], option: ["Alt", 18], cmd: ["Meta", 91] };
const NAMED_KEYS = { return: ["Enter", "Enter", 13], tab: ["Tab", "Tab", 9], escape: ["Escape", "Escape", 27], delete: ["Backspace", "Backspace", 8], forwarddelete: ["Delete", "Delete", 46], space: [" ", "Space", 32], left: ["ArrowLeft", "ArrowLeft", 37], up: ["ArrowUp", "ArrowUp", 38], right: ["ArrowRight", "ArrowRight", 39], down: ["ArrowDown", "ArrowDown", 40], home: ["Home", "Home", 36], end: ["End", "End", 35], pageup: ["PageUp", "PageUp", 33], pagedown: ["PageDown", "PageDown", 34] };
const EDIT_CHORDS = { a: "selectAll", c: "copy", x: "cut", z: "undo", y: "redo" };

export class InputError extends Error {}

const fail = (message) => {
  throw new InputError(message);
};

const captures = new WeakMap();
const guarded = new WeakSet();

const guardCapture = (win) => {
  if (guarded.has(win)) return;
  guarded.add(win);
  const proto = win.Element.prototype;
  const own = { set: proto.setPointerCapture, release: proto.releasePointerCapture, has: proto.hasPointerCapture };
  proto.setPointerCapture = function (id) {
    if (id === POINTER_ID) captures.set(win, this);
    else own.set.call(this, id);
  };
  proto.releasePointerCapture = function (id) {
    if (id === POINTER_ID) captures.delete(win);
    else own.release.call(this, id);
  };
  proto.hasPointerCapture = function (id) {
    return id === POINTER_ID ? captures.get(win) === this : own.has.call(this, id);
  };
};

const THE_PERSONS = [
  "#thebird-ask",
  "#settings-panel",
  '[data-ce="freddie-conversation-composer"]',
  '[data-ce="freddie-settings-root"]',
  "freddie-modal",
].join(", ");

const refuseOwnUi = (node) => {
  if (node?.closest?.(OWN_UI)) fail("system_prompt_in_front: that is Freefall's own window");
  if (node?.closest?.(THE_PERSONS)) fail("system_prompt_in_front: an agent may read this but not operate it; only the person at the desktop writes messages, answers questions and changes settings there");
};

const isEditable = (node) => Boolean(node) && (node.isContentEditable || node.tagName === "TEXTAREA" || (node.tagName === "INPUT" && !["button", "submit", "reset", "checkbox", "radio", "file", "image", "range", "color"].includes(node.type)));

const raiseWindowOf = (hit) => {
  const frame = hit.doc.defaultView.frameElement;
  if (!frame) return;
  let outer = frame;
  while (outer.ownerDocument.defaultView.frameElement) outer = outer.ownerDocument.defaultView.frameElement;
  const holder = outer.closest(".window");
  holder?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: false, button: 0, pointerId: POINTER_ID, pointerType: "mouse" }));
};

export const createPointer = ({ onMove = () => {}, onClick = () => {} } = {}) => {
  let position = { x: Math.round(window.innerWidth / 2), y: Math.round(window.innerHeight / 2) };
  let hovered = null;
  let held = null;

  const targetAt = (x, y) => {
    const hit = hitTest(x, y);
    guardCapture(hit.win);
    const captured = captures.get(hit.win);
    return captured ? { ...hit, node: captured } : hit;
  };

  const init = (hit, button, extra = {}) => ({ bubbles: true, cancelable: true, composed: true, view: hit.win, clientX: hit.x, clientY: hit.y, screenX: hit.x, screenY: hit.y, button, buttons: held === null ? 0 : [1, 4, 2][held], ...extra });
  const pointer = (hit, type, button, extra) => hit.node.dispatchEvent(new hit.win.PointerEvent(type, { ...init(hit, button, extra), pointerId: POINTER_ID, pointerType: "mouse", isPrimary: true, pressure: held === null ? 0 : 0.5 }));
  const mouse = (hit, type, button, extra) => hit.node.dispatchEvent(new hit.win.MouseEvent(type, init(hit, button, extra)));

  const move = (x, y) => {
    position = { x, y };
    onMove(position);
    const hit = targetAt(x, y);
    if (hit.node !== hovered?.node) {
      if (hovered?.node.isConnected) {
        pointer(hovered, "pointerout", 0, { relatedTarget: hit.node });
        mouse(hovered, "mouseout", 0, { relatedTarget: hit.node });
        hovered.node.dispatchEvent(new hovered.win.MouseEvent("mouseleave", { view: hovered.win }));
      }
      pointer(hit, "pointerover", 0);
      mouse(hit, "mouseover", 0);
      hit.node.dispatchEvent(new hit.win.PointerEvent("pointerenter", { view: hit.win, pointerId: POINTER_ID, pointerType: "mouse" }));
      hit.node.dispatchEvent(new hit.win.MouseEvent("mouseenter", { view: hit.win }));
      hovered = hit;
    }
    pointer(hit, "pointermove", -1);
    mouse(hit, "mousemove", 0);
    return hit;
  };

  const down = (x, y, button = 0) => {
    const hit = move(x, y);
    refuseOwnUi(hit.node);
    held = button;
    raiseWindowOf(hit);
    if (hit.win !== window) hit.win.focus();
    const press = pointer(hit, "pointerdown", button);
    const pressed = press && mouse(hit, "mousedown", button, { detail: 1 });
    if (pressed) {
      const focusable = hit.node.closest?.(FOCUSABLE);
      if (focusable) {
        hit.win.focus();
        focusable.focus({ preventScroll: true });
      } else if (deepActive()) deepActive().blur();
    }
    return hit;
  };

  const up = (x, y, button = 0) => {
    const hit = targetAt(x, y);
    pointer(hit, "pointerup", button);
    mouse(hit, "mouseup", button);
    held = null;
    captures.delete(hit.win);
    return hit;
  };

  const click = (x, y, button = 0, count = 1) => {
    for (let at = 1; at <= count; at += 1) {
      const pressed = down(x, y, button);
      const released = up(x, y, button);
      const common = released.doc === pressed.doc && (pressed.node.contains(released.node) ? pressed.node : released.node.contains(pressed.node) ? released.node : pressed.node === released.node ? pressed.node : null);
      if (!common) continue;
      const target = { ...released, node: common };
      onClick(position);
      if (button === 2) mouse(target, "contextmenu", 2);
      else if (button === 1) mouse(target, "auxclick", 1);
      else {
        mouse(target, "click", 0, { detail: at });
        if (at === 2) mouse(target, "dblclick", 0, { detail: 2 });
      }
    }
  };

  return {
    position: () => ({ ...position }),
    move,
    down,
    up,
    click,
    focus(node) {
      refuseOwnUi(node);
      node.ownerDocument.defaultView.focus();
      node.focus({ preventScroll: true });
      if (deepActive() !== node) fail("covered_by_window: the element did not take the keyboard");
    },
    drag(x1, y1, x2, y2) {
      down(x1, y1, 0);
      for (let step = 1; step <= 8; step += 1) move(x1 + ((x2 - x1) * step) / 8, y1 + ((y2 - y1) * step) / 8);
      up(x2, y2, 0);
    },
    scroll(x, y, dx, dy) {
      const hit = move(x, y);
      refuseOwnUi(hit.node);
      if (!hit.node.dispatchEvent(new hit.win.WheelEvent("wheel", { ...init(hit, 0), deltaX: dx, deltaY: dy, deltaMode: 0 }))) return;
      for (let node = hit.node; node; node = node.parentElement) {
        const style = hit.win.getComputedStyle(node);
        const vertical = dy !== 0 && node.scrollHeight > node.clientHeight && /auto|scroll/.test(style.overflowY);
        const horizontal = dx !== 0 && node.scrollWidth > node.clientWidth && /auto|scroll/.test(style.overflowX);
        if (vertical || horizontal) {
          node.scrollBy(dx, dy);
          return;
        }
      }
      hit.win.scrollBy(dx, dy);
    },
    release() {
      if (held === null) return [];
      const button = ["mouse_left", "mouse_middle", "mouse_right"][held];
      up(position.x, position.y, held);
      return [button];
    },
  };
};

const describeKey = (name) => {
  if (NAMED_KEYS[name]) {
    const [key, code, keyCode] = NAMED_KEYS[name];
    return { key, code, keyCode };
  }
  if (MODIFIER_KEYS[name]) {
    const [key, keyCode] = MODIFIER_KEYS[name];
    return { key, code: key + "Left", keyCode };
  }
  const fkey = /^f(\d{1,2})$/.exec(name);
  if (fkey) return { key: name.toUpperCase(), code: name.toUpperCase(), keyCode: 111 + Number(fkey[1]) };
  if (name.length === 1) {
    const upper = name.toUpperCase();
    return { key: name, code: /[a-z]/i.test(name) ? "Key" + upper : /\d/.test(name) ? "Digit" + name : "", keyCode: /^[A-Z0-9]$/.test(upper) ? upper.charCodeAt(0) : 0 };
  }
  return fail("bad_command: unknown key " + name);
};

export const createKeyboard = () => {
  const held = new Set();

  const flags = () => Object.fromEntries([...held].filter((name) => MODIFIER_FLAGS[name]).map((name) => [MODIFIER_FLAGS[name], true]));

  const target = () => {
    const node = deepActive() ?? document.body;
    refuseOwnUi(node);
    return node;
  };

  const send = (node, type, name, extra = {}) => {
    const win = node.ownerDocument.defaultView;
    const { key, code, keyCode } = describeKey(name);
    const shifted = held.has("shift") && key.length === 1 ? key.toUpperCase() : key;
    return node.dispatchEvent(new win.KeyboardEvent(type, { key: shifted, code, keyCode, which: keyCode, charCode: type !== "keypress" ? 0 : name === "return" ? 13 : shifted.charCodeAt(0), bubbles: true, cancelable: true, composed: true, view: win, ...flags(), ...extra }));
  };

  const insert = (node, text) => {
    const doc = node.ownerDocument;
    if (doc.execCommand("insertText", false, text)) return;
    if (typeof node.setRangeText !== "function") fail("read_only_field: nothing here takes text");
    node.setRangeText(text, node.selectionStart, node.selectionEnd, "end");
    node.dispatchEvent(new doc.defaultView.InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
  };

  const focusNext = (node, back) => {
    const all = [...node.ownerDocument.querySelectorAll(FOCUSABLE)].filter((entry) => entry.tabIndex >= 0 && !entry.disabled && !entry.closest(OWN_UI) && entry.getClientRects().length);
    if (!all.length) return;
    const at = all.indexOf(node);
    all[(at + (back ? all.length - 1 : 1)) % all.length].focus();
  };

  const defaultAction = async (node, name) => {
    if (node.closest?.(".xterm")) return;
    const doc = node.ownerDocument;
    const command = held.has("control") || held.has("cmd");
    if (command && EDIT_CHORDS[name]) {
      doc.execCommand(held.has("shift") && name === "z" ? "redo" : EDIT_CHORDS[name]);
      return;
    }
    if (command && name === "v") {
      const text = await navigator.clipboard.readText().catch(() => fail("bad_command: the browser does not let Freefall read the clipboard"));
      if (isEditable(node)) insert(node, text);
      return;
    }
    if (command || held.has("option")) return;
    if (name === "tab") return focusNext(node, held.has("shift"));
    if (name === "return") {
      if (node.tagName === "BUTTON" || node.tagName === "A" || node.tagName === "SUMMARY") node.click();
      else if (node.tagName === "TEXTAREA" || node.isContentEditable) insert(node, "\n");
      else if (node.tagName === "INPUT") node.form?.requestSubmit();
      return;
    }
    if (name === "space" && (node.tagName === "BUTTON" || node.type === "checkbox" || node.type === "radio")) return node.click();
    if (!isEditable(node)) return;
    if (name === "delete") doc.execCommand("delete");
    else if (name === "forwarddelete") doc.execCommand("forwardDelete");
    else if (name === "space") insert(node, " ");
    else if (name.length === 1) insert(node, held.has("shift") ? name.toUpperCase() : name);
    else if (typeof node.setSelectionRange === "function" && ["left", "right", "home", "end"].includes(name)) {
      const at = name === "home" ? 0 : name === "end" ? node.value.length : Math.max(0, node.selectionStart + (name === "left" ? -1 : 1));
      node.setSelectionRange(at, at);
    }
  };

  const tap = async (name) => {
    const node = target();
    const down = send(node, "keydown", name);
    const printable = name.length === 1 || name === "space" || name === "return";
    const pressed = down && printable && !held.has("control") && !held.has("cmd") ? send(node, "keypress", name) : down;
    if (down && pressed) await defaultAction(node, name);
    send(node, "keyup", name);
  };

  return {
    held: () => [...held],
    hold(name) {
      held.add(name);
      send(target(), "keydown", name);
    },
    release(name) {
      if (held.delete(name)) send(deepActive() ?? document.body, "keyup", name);
    },
    releaseAll() {
      const released = [...held];
      for (const name of released) this.release(name);
      return released;
    },
    async press(keys) {
      const modifiers = keys.slice(0, -1).filter((name) => !held.has(name));
      for (const name of modifiers) this.hold(name);
      try {
        await tap(keys.at(-1));
      } finally {
        for (const name of modifiers) this.release(name);
      }
    },
    async type(text, { confirmed = false } = {}) {
      const node = target();
      if (node.type === "password" && !confirmed) fail("secure_field: a password field takes text only after you allow it");
      if (node.closest?.(".xterm") || !isEditable(node)) {
        for (const char of text) await tap(char === "\n" ? "return" : char === " " ? "space" : char === "\t" ? "tab" : char);
        return;
      }
      const lines = text.split("\n");
      for (const [index, line] of lines.entries()) {
        if (index) await tap("return");
        if (line) insert(node, line);
      }
    },
  };
};

export const elementPoint = (entry, listed) => {
  const { node } = entry;
  if (!node.isConnected || roleOf(node) !== listed.role || (listed.role !== "password" && nameOf(node, listed.role) !== (listed.title ?? ""))) fail("stale_target: the element changed since it was listed");
  if (node.disabled) fail("element_disabled: that element is disabled");
  const offset = [...documents()].find(({ doc }) => doc === node.ownerDocument);
  if (!offset) fail("stale_target: the element's frame is gone");
  const rect = node.getBoundingClientRect();
  const x = offset.x + rect.left + rect.width / 2;
  const y = offset.y + rect.top + rect.height / 2;
  const hit = hitTest(x, y).node;
  if (hit !== node && !node.contains(hit) && !node.labels?.[0]?.contains(hit)) fail("covered_by_window: something is on top of the element");
  return { x, y, node };
};
