import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import type { Location } from "react-router";
import { useLeaveGuard } from "~/components/leave-guard";
import { Button } from "~/components/ui/Button";
import { OS_SURFACE_CLASS } from "~/components/ui/floating/styles";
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
  /** The labels of the fields that changed, named when someone leaves without saving. */
  changed?: readonly string[];
  className?: string;
};

/** The one place to save a page form: a card as wide as the form, floating at the bottom while something changed. It goes after the form's cards, never inside one. Leaving with edits asks first. */
export function SaveBar({ dirty, leaveOn = PAGE_TAB, changed, ...bar }: SaveBarProps) {
  const { saving = false, disabled = false, onDiscard, onSave } = bar;
  const saveRef = useRef<HTMLButtonElement>(null);
  const blocks = ({ currentLocation, nextLocation }: { currentLocation: Location; nextLocation: Location }) => {
    if (currentLocation.pathname !== nextLocation.pathname) return true;
    const from = new URLSearchParams(currentLocation.search);
    const to = new URLSearchParams(nextLocation.search);
    return leaveOn.some((param) => from.get(param) !== to.get(param));
  };
  useLeaveGuard({
    dirty: () => dirty && !saving && onDiscard !== undefined,
    blocks,
    changed: () => changed ?? [],
    save: disabled ? undefined : { start: () => startSave(saveRef.current, onSave), saving: () => saving },
  });
  return dirty ? <Bar {...bar} saveRef={saveRef} /> : null;
}

function startSave(button: HTMLButtonElement | null, onSave: (() => void) | undefined): boolean {
  if (onSave) {
    onSave();
    return true;
  }
  if (!button?.form?.reportValidity()) return false;
  button.form.requestSubmit(button);
  return true;
}

function Bar({
  saveRef,
  saving = false,
  disabled = false,
  error,
  what,
  note = what ? `Unsaved ${what} changes` : "Unsaved changes",
  onDiscard,
  onSave,
  className,
}: Omit<SaveBarProps, "dirty" | "leaveOn" | "changed"> & { saveRef: RefObject<HTMLButtonElement | null> }) {
  const ref = useRef<HTMLDivElement>(null);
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
  }, [saving, saveRef]);

  return (
    <div
      ref={ref}
      data-save-bar
      className={cn("os-save-bar sticky bottom-4 flex min-h-[56px] items-center gap-2 py-2 pl-5 pr-3", OS_SURFACE_CLASS, Z.sticky, className)}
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
