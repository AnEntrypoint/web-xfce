import { el } from "./dom.mjs";

let current = null;
let opener = null;
let expanded = null;

const expand = (anchor, value) => anchor?.hasAttribute?.("aria-haspopup") && anchor.setAttribute("aria-expanded", String(value));

const escape = (event) => {
  if (event.key === "Escape") closePopup({ restoreFocus: true });
};

export const closePopup = ({ restoreFocus = false } = {}) => {
  if (!current) return;
  const refocus = restoreFocus && opener?.isConnected ? opener : null;
  current.remove();
  current = null;
  opener = null;
  expand(expanded, false);
  expanded = null;
  document.removeEventListener("pointerdown", dismiss, true);
  document.removeEventListener("keydown", escape, true);
  refocus?.focus();
};

const dismiss = (event) => {
  if (current && !current.contains(event.target)) closePopup();
};

const place = (menu, { anchor, x, y }) => {
  const size = menu.getBoundingClientRect();
  const origin = anchor ? anchor.getBoundingClientRect() : null;
  const left = origin ? origin.left : x;
  const below = origin && origin.top + origin.height / 2 < innerHeight / 2;
  const top = origin ? (below ? origin.bottom + 4 : origin.top - size.height - 4) : y;
  menu.style.left = `${Math.max(4, Math.min(left, innerWidth - size.width - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(top, innerHeight - size.height - 4))}px`;
};

const MOVES = { ArrowDown: (at, n) => (at + 1) % n, ArrowUp: (at, n) => (at - 1 + n) % n, Home: () => 0, End: (at, n) => n - 1 };

const navigate = (menu, event) => {
  if (event.key === "Tab") return closePopup({ restoreFocus: true });
  const move = !event.altKey && !event.ctrlKey && !event.metaKey && MOVES[event.key];
  if (!move) return;
  event.preventDefault();
  const items = [...menu.querySelectorAll(".popup-item")];
  if (items.length) items[move(items.indexOf(document.activeElement), items.length)].focus();
};

export const openPopup = ({ items, anchor, x = 0, y = 0 }) => {
  const previous = opener;
  closePopup();
  opener = previous ?? (document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null);
  const menu = el(
    "div",
    { class: "popup", role: "menu", on: { keydown: (event) => navigate(menu, event) } },
    ...items.map((item) => {
      if (item.separator) return el("div", { class: "popup-separator", role: "separator" });
      if (item.header) return el("div", { class: "popup-header", role: "presentation", text: item.header });
      return el("button", {
        class: "popup-item",
        role: "menuitem",
        tabindex: "-1",
        text: item.label,
        on: {
          click: () => {
            closePopup({ restoreFocus: true });
            item.action?.();
          },
        },
      });
    }),
  );
  document.body.append(menu);
  place(menu, { anchor, x, y });
  current = menu;
  expanded = anchor ?? null;
  expand(expanded, true);
  menu.querySelector(".popup-item")?.focus({ preventScroll: true });
  setTimeout(() => {
    if (current !== menu) return;
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("keydown", escape, true);
  }, 0);
};
