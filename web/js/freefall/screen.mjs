import { domToCanvas } from "../../vendor/modern-screenshot/index.mjs";

export const OWN_UI = "[data-freefall-ui]";
const SEE_THROUGH = ".window[data-freefall-ui], .freefall-ink";
const MAX_EDGE = 1280;
const MAX_ELEMENTS = 150;
const JPEG_QUALITY = 0.75;
const TEXT_LIMIT = 200;
const TERMINAL_LINES = 20;
const CONTROLS = new Set(["button", "field", "link", "tab", "menuitem", "cell", "row", "checkbox", "radio", "combobox", "slider", "terminal", "password"]);
const ARIA_ROLES = { button: "button", link: "link", checkbox: "checkbox", switch: "checkbox", radio: "radio", combobox: "combobox", listbox: "combobox", slider: "slider", spinbutton: "field", textbox: "field", searchbox: "field", tab: "tab", menuitem: "menuitem", menuitemcheckbox: "menuitem", menuitemradio: "menuitem", option: "menuitem", row: "row", gridcell: "cell", cell: "cell", heading: "text" };
const TEXT_TAGS = new Set(["H1", "H2", "H3", "H4", "H5", "H6", "LABEL", "LEGEND", "P", "LI", "TD", "TH", "DT", "DD", "SPAN", "STRONG", "EM", "DIV", "CODE", "PRE", "TIME"]);

const clean = (value) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, TEXT_LIMIT);

export const viewport = (win = window) => {
  const scale = Math.min(1, MAX_EDGE / Math.max(win.innerWidth, win.innerHeight));
  return { scale, width: Math.round(win.innerWidth * scale), height: Math.round(win.innerHeight * scale) };
};

const sameOrigin = (frame) => {
  try {
    return frame.contentDocument?.body ? frame.contentDocument : null;
  } catch {
    return null;
  }
};

const rendered = (node) => (node.checkVisibility ? node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) : node.getClientRects().length > 0);

export const documents = function* (doc = document, x = 0, y = 0, frame = null) {
  yield { doc, x, y, frame };
  for (const inner of doc.querySelectorAll("iframe")) {
    const child = sameOrigin(inner);
    if (!child || inner.matches(OWN_UI) || !rendered(inner)) continue;
    const rect = inner.getBoundingClientRect();
    yield* documents(child, x + rect.left + inner.clientLeft, y + rect.top + inner.clientTop, inner);
  }
};

export const hitTest = (x, y, doc = document) => {
  let node = doc.elementsFromPoint(x, y).find((candidate) => !candidate.closest(SEE_THROUGH));
  while (node?.shadowRoot) {
    const inner = node.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === node) break;
    node = inner;
  }
  if (node?.tagName === "IFRAME") {
    const child = sameOrigin(node);
    if (child) {
      const rect = node.getBoundingClientRect();
      return hitTest(x - rect.left - node.clientLeft, y - rect.top - node.clientTop, child);
    }
  }
  return { node: node ?? doc.body, doc, win: doc.defaultView, x, y };
};

export const deepActive = (doc = document) => {
  let node = doc.activeElement;
  while (node) {
    const inner = node.shadowRoot?.activeElement ?? (node.tagName === "IFRAME" ? sameOrigin(node)?.activeElement : null);
    if (!inner) break;
    node = inner;
  }
  return node && node !== node.ownerDocument.body ? node : null;
};

export const roleOf = (node) => {
  const tag = node.tagName;
  if (tag === "INPUT") {
    const type = node.type;
    if (type === "password") return "password";
    if (type === "hidden") return null;
    if (type === "checkbox" || type === "radio") return type;
    if (type === "range") return "slider";
    if (["button", "submit", "reset", "image", "file", "color"].includes(type)) return "button";
    return "field";
  }
  if (tag === "TEXTAREA") return node.closest(".xterm") ? null : "field";
  if (node.classList.contains("xterm")) return "terminal";
  const aria = node.getAttribute("role");
  if (aria && ARIA_ROLES[aria]) return ARIA_ROLES[aria];
  if (tag === "BUTTON" || tag === "SUMMARY" || node.classList.contains("desk-icon")) return "button";
  if (tag === "A" && node.hasAttribute("href")) return "link";
  if (tag === "SELECT") return "combobox";
  if (node.isContentEditable && !node.parentElement?.isContentEditable) return "field";
  if (tag === "IMG" && node.alt) return "image";
  if (node.getAttribute("tabindex") !== null && Number(node.getAttribute("tabindex")) >= 0 && !node.querySelector("button, a[href], input, textarea, select")) return "button";
  if (TEXT_TAGS.has(tag) && [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent.trim().length > 1)) return "text";
  return null;
};

const labelledBy = (node) => (node.getAttribute("aria-labelledby") ?? "").split(/\s+/).map((id) => node.ownerDocument.getElementById(id)?.textContent ?? "").join(" ").trim();

export const nameOf = (node, role = roleOf(node)) => {
  if (role === "password") return "";
  const own = node.getAttribute("aria-label") || labelledBy(node) || node.getAttribute("title") || node.getAttribute("alt") || node.labels?.[0]?.textContent;
  if (own) return clean(own);
  if (role === "field" || role === "combobox" || role === "terminal") return clean(node.getAttribute("placeholder") ?? node.getAttribute("name") ?? "");
  if (node.tagName === "INPUT") return clean(node.value);
  const label = node.querySelector(":scope > .desk-label");
  return clean(label?.textContent ?? node.innerText ?? node.textContent);
};

const terminalText = (node) => [...node.querySelectorAll(".xterm-rows > div")].map((row) => row.textContent.replace(/\u00a0/g, " ").trimEnd()).filter(Boolean).slice(-TERMINAL_LINES).join("\n");

const valueOf = (node, role) => {
  if (role === "terminal") return terminalText(node).slice(-1000);
  if (role === "checkbox" || role === "radio") return node.checked ?? node.getAttribute("aria-checked") === "true" ? "checked" : "unchecked";
  if (node.tagName === "SELECT") return clean(node.selectedOptions[0]?.textContent);
  if (role === "field") return clean(node.value ?? node.textContent);
  if (role === "slider") return clean(node.value ?? node.getAttribute("aria-valuenow"));
  return "";
};

const insideControl = (node) => {
  for (let at = node.parentElement; at; at = at.parentElement) if (CONTROLS.has(roleOf(at))) return true;
  return false;
};

const contains = (node, hit) => {
  for (let at = hit; at; at = at.parentNode ?? at.host) if (at === node) return true;
  return false;
};

const layerOf = (node) => {
  const layer = node.closest('[role="menu"], [role="dialog"], [role="alertdialog"]');
  if (!layer) return {};
  return layer.getAttribute("role") === "menu" ? { layer: "menu" } : { layer: "dialog", dialog: clean(layer.getAttribute("aria-label") || layer.innerText) };
};

const walk = function* (root) {
  for (const node of root.querySelectorAll("*")) {
    yield node;
    if (node.shadowRoot) yield* walk(node.shadowRoot);
  }
};

export const readElements = ({ scale }) => {
  const found = [];
  for (const { doc, x, y } of documents()) {
    for (const node of walk(doc)) {
      const role = roleOf(node);
      if (!role || node.closest(OWN_UI) || !rendered(node)) continue;
      if ((role === "text" || role === "image") && insideControl(node)) continue;
      const rect = node.getBoundingClientRect();
      const cx = x + rect.left + rect.width / 2;
      const cy = y + rect.top + rect.height / 2;
      if (rect.width < 2 || rect.height < 2 || cx < 0 || cy < 0 || cx >= window.innerWidth || cy >= window.innerHeight) continue;
      const hit = hitTest(cx, cy);
      if (!contains(node, hit.node) && !contains(node.labels?.[0] ?? node, hit.node)) continue;
      const name = nameOf(node, role);
      if (role === "text" && !name) continue;
      const enabled = !(node.disabled || node.getAttribute("aria-disabled") === "true");
      const value = role === "password" ? "" : valueOf(node, role);
      const row = {
        role,
        x: Math.round((x + rect.left) * scale),
        y: Math.round((y + rect.top) * scale),
        w: Math.round(rect.width * scale),
        h: Math.round(rect.height * scale),
        ...(name && { title: name }),
        ...(value && { value }),
        ...(!enabled && { enabled: false }),
        ...(role !== "password" && layerOf(node)),
      };
      found.push({ row, node, rank: role === "text" || role === "image" ? 2 : enabled ? 0 : 1 });
    }
  }
  found.sort((a, b) => a.rank - b.rank || Number(Boolean(b.row.layer)) - Number(Boolean(a.row.layer)) || a.row.y - b.row.y || a.row.x - b.row.x);
  const kept = found.filter(({ row, rank }, index) => rank < 2 || !found.slice(0, index).some((other) => other.row.title === row.title && Math.abs(other.row.x - row.x) < 8 && Math.abs(other.row.y - row.y) < 8));
  const listed = kept.slice(0, MAX_ELEMENTS);
  return {
    elements: listed.map(({ row }, index) => ({ n: index + 1, ...row })),
    nodes: listed.map(({ node }) => node),
    truncated: kept.length > listed.length,
  };
};

export const focusOf = () => {
  const node = deepActive();
  if (!node) return null;
  const terminal = node.closest(".xterm");
  const role = terminal ? "terminal" : roleOf(node) ?? "element";
  return role === "password" ? { role, title: "" } : { role: CONTROLS.has(role) ? role : "element", title: nameOf(terminal ?? node, role) };
};

const maskSecrets = (context, scale) => {
  context.fillStyle = "#000";
  for (const { doc, x, y } of documents()) {
    for (const field of doc.querySelectorAll('input[type="password"]')) {
      const rect = field.getBoundingClientRect();
      context.fillRect((x + rect.left) * scale, (y + rect.top) * scale, rect.width * scale, rect.height * scale);
    }
  }
};

const PICTURE = "data-freefall-picture";
const HTML = "http://www.w3.org/1999/xhtml";

const undisplayed = (node) => node.namespaceURI === HTML && node.nodeName !== "STYLE" && node.ownerDocument.body?.contains(node) && node.ownerDocument.defaultView.getComputedStyle(node).display === "none";

const shown = (node) => {
  if (node.parentNode?.nodeType === 1 && node.parentNode.hasAttribute(PICTURE)) return false;
  return !(node.nodeType === 1 && (node.matches(OWN_UI) || (node.id === "backend-frame" && !node.dataset.seated) || undisplayed(node)));
};

const fromStream = async (video, view) => {
  const canvas = document.createElement("canvas");
  canvas.width = view.width;
  canvas.height = view.height;
  canvas.getContext("2d").drawImage(video, 0, 0, view.width, view.height);
  return canvas;
};

const PLACEMENT = ["position", "left", "top", "right", "bottom", "z-index", "margin", "float", "flex", "align-self", "transform", "transform-origin", "visibility", "opacity", "clip-path", "border-radius"];

const placement = (frame) => {
  const style = frame.ownerDocument.defaultView.getComputedStyle(frame);
  return PLACEMENT.map((name) => name + ":" + style.getPropertyValue(name)).join(";");
};

const showValue = (copy) => {
  if (copy.nodeName === "TEXTAREA") copy.textContent = copy.getAttribute("value");
  if (copy.nodeName !== "SELECT") return;
  for (const option of copy.querySelectorAll("option")) option.toggleAttribute("selected", option.value === copy.getAttribute("value"));
};

const paint = (node, width, height, scale, pictures) =>
  domToCanvas(node, {
    width,
    height,
    scale,
    filter: shown,
    backgroundColor: getComputedStyle(node.ownerDocument.body).backgroundColor,
    features: { restoreScrollPosition: true },
    onCloneEachNode: showValue,
    onCloneNode: (copy) => {
      for (const framed of copy.querySelectorAll("[" + PICTURE + "]")) {
        const picture = pictures.get(framed.getAttribute(PICTURE));
        const image = framed.ownerDocument.createElement("img");
        image.setAttribute("src", picture.url);
        image.setAttribute("style", picture.style);
        framed.replaceWith(image);
      }
    },
  });

const CRAFT_PATH = /\/craft-live\/([a-z0-9-]+)\//;
const APP_PICTURE_MS = 2000;

const appPicture = async (frame, doc) => {
  const id = frame.dataset.craft ?? CRAFT_PATH.exec(doc.location.pathname)?.[1];
  const api = id && doc.defaultView[id];
  const take = typeof api?.screenshot === "function" ? () => api.screenshot() : typeof api?.request === "function" ? () => api.request("ui.screenshot", {}) : null;
  if (!take) return null;
  let timer = null;
  try {
    const shot = await Promise.race([take(), new Promise((resolve) => (timer = setTimeout(resolve, APP_PICTURE_MS)))]);
    const data = shot?.base64 ?? shot?.data?.replace?.(/^data:[^,]*,/, "");
    return data ? await createImageBitmap(await (await fetch("data:image/png;base64," + data)).blob()) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

const drawApp = async (canvas, frame, doc, scale) => {
  const image = await appPicture(frame, doc);
  if (!image) return;
  const [target] = [...doc.querySelectorAll("canvas")].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight);
  if (!target) return;
  const rect = target.getBoundingClientRect();
  canvas.getContext("2d").drawImage(image, rect.left * scale, rect.top * scale, rect.width * scale, rect.height * scale);
};

const paintFrames = async (doc, scale, pictures) => {
  for (const frame of doc.querySelectorAll("iframe")) {
    const child = sameOrigin(frame);
    if (!child || !shown(frame) || !rendered(frame) || frame.clientWidth < 1 || frame.clientHeight < 1) continue;
    await paintFrames(child, scale, pictures);
    const canvas = await paint(child.documentElement, frame.clientWidth, frame.clientHeight, scale, pictures);
    await drawApp(canvas, frame, child, scale);
    const key = String(pictures.size + 1);
    pictures.set(key, { url: canvas.toDataURL("image/png"), style: placement(frame) + ";display:block;box-sizing:content-box;width:" + frame.clientWidth + "px;height:" + frame.clientHeight + "px", root: child.documentElement });
    child.documentElement.setAttribute(PICTURE, key);
  }
};

const fromPage = async (view) => {
  const pictures = new Map();
  try {
    await paintFrames(document, view.scale, pictures);
    return await paint(document.body, window.innerWidth, window.innerHeight, view.scale, pictures);
  } finally {
    for (const { root } of pictures.values()) root.removeAttribute(PICTURE);
  }
};

export const capture = async ({ video = null } = {}) => {
  const view = viewport();
  const canvas = video ? await fromStream(video, view) : await fromPage(view);
  maskSecrets(canvas.getContext("2d"), view.scale);
  const blob = await new Promise((resolve, reject) => canvas.toBlob((made) => (made ? resolve(made) : reject(new Error("the screen could not be encoded"))), "image/jpeg", JPEG_QUALITY));
  return { ...view, width: canvas.width, height: canvas.height, jpeg: new Uint8Array(await blob.arrayBuffer()) };
};
