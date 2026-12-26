export const dotOf = (el: Element | null) => el?.querySelector("[data-meaning]")?.getAttribute("data-meaning") ?? null;

export const menuDots = () =>
  Object.fromEntries(
    [...document.querySelectorAll("[role=option], [role=menuitem], [role=menuitemcheckbox]")].map((o) => [o.textContent, dotOf(o)]),
  );
