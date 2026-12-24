import { Z } from "../z";

// Shared Tailwind for the floating primitives so Select / Menu / ContextMenu read
// identically. Kept in one place so a look change lands everywhere at once.

/** The raised-surface dress itself, without the panel's padding or z-index —
 *  hand-rolled popovers (the calendar's event and time-entry cards) wear the
 *  same one, so it lives here rather than being re-typed per page. */
export const OS_SURFACE_CLASS =
  "rounded-os-card border border-os-container bg-os-raised shadow-[0_16px_40px_var(--color-os-shadow)]";

export const OS_PANEL_CLASS = `${Z.popover} overflow-y-auto ${OS_SURFACE_CLASS} p-1.5 focus:outline-none motion-safe:animate-panel-in origin-top`;

// No text colour: cn() has no tailwind-merge, so a row's own colour
// (destructive, muted) would race a base text-foreground on stylesheet order.
export const OS_MENU_ITEM_CLASS =
  "flex min-h-[32px] w-full items-center gap-2.5 rounded-md px-2.5 py-1 text-left text-sm transition-colors touch:min-h-[40px] disabled:opacity-50 disabled:hover:bg-transparent";
