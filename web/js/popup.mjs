import { el } from "./dom.mjs";

let current = null;

const escape = (event) => {
  if (event.key === "Escape") closePopup();
};

export const closePopup = () => {
  if (!current) return;
  current.remove();
  current = null;
  document.removeEventListener("pointerdown", dismiss, true);
  document.removeEventListener("keydown", escape, true);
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

export const openPopup = ({ items, anchor, x = 0, y = 0 }) => {
  closePopup();
  const menu = el(
    "div",
    { class: "popup", role: "menu" },
    ...items.map((item) => {
      if (item.separator) return el("div", { class: "popup-separator" });
      if (item.header) return el("div", { class: "popup-header", text: item.header });
      return el("button", {
        class: "popup-item",
        role: "menuitem",
        text: item.label,
        on: {
          click: () => {
            closePopup();
            item.action?.();
          },
        },
      });
    }),
  );
  document.body.append(menu);
  place(menu, { anchor, x, y });
  current = menu;
  setTimeout(() => {
    if (current !== menu) return;
    document.addEventListener("pointerdown", dismiss, true);
    document.addEventListener("keydown", escape, true);
  }, 0);
};
