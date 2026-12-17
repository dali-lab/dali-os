export const CARD_PRESSABLE =
  "outline-none transition-[background-color,scale] duration-100 ease-out motion-safe:active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-[var(--os-accent-ink)]";

// A text-only action on a profile card ("+ Add", "View", "Set a 1:1 time").
export const TEXT_ACTION = "font-semibold text-os-accent underline-offset-2 hover:underline";

// Grows a short control's tap area to 44px tall on touch screens without moving anything.
export const TOUCH_TARGET = "relative touch:before:absolute touch:before:-inset-x-1.5 touch:before:-inset-y-[13px] touch:before:content-['']";
