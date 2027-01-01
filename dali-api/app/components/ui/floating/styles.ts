import { Z } from "../z";

// Shared Tailwind for the floating primitives so Select / Menu / ContextMenu read
// identically. Kept in one place so a look change lands everywhere at once.

/** The raised-surface dress itself, without the panel's padding or z-index —
 *  hand-rolled popovers (the calendar's event and time-entry cards) wear the
 *  same one, so it lives here rather than being re-typed per page. */
export const OS_SURFACE_CLASS =
  "rounded-os-card border border-os-container bg-os-raised shadow-[0_16px_40px_var(--color-os-shadow)]";

export const OS_PANEL_CLASS = `${Z.popover} overflow-y-auto ${OS_SURFACE_CLASS} p-1.5 focus:outline-none motion-safe:animate-panel-in origin-top`;

/** A panel with a search box over rows. Only PANEL_ROWS_CLASS scrolls; everything else in the column stays put.
 *  A wrapper between the panel and the rows needs PANEL_COLUMN_CLASS to pass the height down. */
export const PANEL_COLUMN_CLASS = "flex min-h-0 flex-col";
export const PANEL_ROWS_CLASS = "min-h-0 overflow-y-auto";
export const SEARCH_PANEL_CLASS = `${OS_PANEL_CLASS} ${PANEL_COLUMN_CLASS} max-w-[22rem]`;

// No text colour: cn() has no tailwind-merge, so a row's own colour
// (destructive, muted) would race a base text-foreground on stylesheet order.
export const OS_MENU_ITEM_CLASS =
  "flex min-h-[32px] w-full items-center gap-2.5 rounded-md px-2.5 py-1 text-left text-sm transition-colors touch:min-h-[40px] disabled:opacity-50 disabled:hover:bg-transparent";
