import { useEffect, useLayoutEffect, useRef } from "react";
import type { Location } from "react-router";
import { useLeaveGuard } from "~/components/leave-guard";
import { Button } from "~/components/ui/Button";
import { Z } from "~/components/ui/z";
import { cn } from "~/lib/cn";
import { focusQuietly } from "~/lib/focus-quietly";

const PAGE_TAB = ["tab"];

type SaveBarProps = {
  dirty: boolean;
  saving?: boolean;
  disabled?: boolean;
  /** Why it can't save, or why the last save was refused, in place of "Unsaved changes". Every form's save error shows here. */
  error: string | null;
  /** What there is to save, when it isn't an edit. */
  note?: string;
  /** Names the part being saved, such as "profile", on a page with more than one bar. */
  what?: string;
  /** Leave out when there is nothing to go back to. */
  onDiscard?: () => void;
  /** Leave out inside a form, where the button submits it. */
  onSave?: () => void;
  /** Search params that swap this form for another. Pass `[]` when a tab switch keeps the edits. */
  leaveOn?: readonly string[];
  className?: string;
};

/** The one place to save a page form: it sits at the bottom of the page and shows only when something changed. Leaving with edits asks first. */
export function SaveBar({ dirty, leaveOn = PAGE_TAB, ...bar }: SaveBarProps) {
  const { saving = false, onDiscard } = bar;
  const blocks = ({ currentLocation, nextLocation }: { currentLocation: Location; nextLocation: Location }) => {
    if (currentLocation.pathname !== nextLocation.pathname) return true;
    const from = new URLSearchParams(currentLocation.search);
    const to = new URLSearchParams(nextLocation.search);
    return leaveOn.some((param) => from.get(param) !== to.get(param));
  };
  useLeaveGuard({ dirty: () => dirty && !saving && onDiscard !== undefined, blocks });
  return dirty ? <Bar {...bar} /> : null;
}

function Bar({
  saving = false,
  disabled = false,
  error,
  what,
  note = what ? `Unsaved ${what} changes` : "Unsaved changes",
  onDiscard,
  onSave,
  className,
}: Omit<SaveBarProps, "dirty" | "leaveOn">) {
  const ref = useRef<HTMLDivElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const focusWasHere = useRef(false);

  useLayoutEffect(() => {
    const bar = ref.current;
    const home = bar?.closest<HTMLElement>("form") ?? bar?.parentElement;
    const track = (e: FocusEvent) => {
      focusWasHere.current = !!bar?.contains(e.target as Node);
    };
    document.addEventListener("focusin", track);
    return () => {
      document.removeEventListener("focusin", track);
      const active = document.activeElement;
      if (focusWasHere.current && (!active || active === document.body || bar?.contains(active))) focusQuietly(home);
    };
  }, []);

  useEffect(() => {
    if (!saving && focusWasHere.current && document.activeElement === document.body) {
      saveRef.current?.focus({ preventScroll: true });
    }
  }, [saving]);

  return (
    <div
      ref={ref}
      data-save-bar
      className={cn("os-save-bar sticky bottom-0 flex min-h-[56px] items-center gap-2 border-t border-border bg-card px-4 py-2", Z.sticky, className)}
    >
      <p role="status" className={cn("min-w-0 flex-1 text-sm font-semibold", error ? "text-destructive" : "text-foreground")}>
        {error || note}
      </p>
      {onDiscard && (
        <Button variant="ghost" onClick={onDiscard} disabled={saving} aria-label={what && `Discard ${what} changes`}>
          Discard
        </Button>
      )}
      <Button ref={saveRef} type={onSave ? "button" : "submit"} onClick={onSave} pending={saving} disabled={disabled}>
        {what ? `Save ${what}` : "Save changes"}
      </Button>
    </div>
  );
}
