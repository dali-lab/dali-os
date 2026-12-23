const DOT = /--os-status-(\w+)-edge/;

export const dotOf = (el: Element | null) => el?.querySelector('.rounded-full[class*="--os-status-"]')?.className.match(DOT)?.[1] ?? null;

export const menuDots = () =>
  Object.fromEntries(
    [...document.querySelectorAll("[role=option], [role=menuitem], [role=menuitemcheckbox]")].map((o) => [o.textContent, dotOf(o)]),
  );
