export const CARD_PRESSABLE =
  "outline-none transition-[background-color,scale] motion-safe:active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-ring";

// A text-only action on a profile card ("+ Add", "View", "Set a 1:1 time").
export const TEXT_ACTION = "font-semibold text-os-accent-ink underline-offset-2 hover:underline";

// Grows a short control's tap area to 44px tall on touch screens without moving anything.
export const TOUCH_TARGET = "relative touch:before:absolute touch:before:-inset-x-1.5 touch:before:-inset-y-[13px] touch:before:content-['']";

export const PROFILE_CARD = "flex min-w-0 flex-col gap-2 rounded-os-card border border-border bg-card p-5";
