import { Button } from "~/components/ui/Button";
import { Z } from "~/components/ui/z";
import { cn } from "~/lib/cn";

/** The one place to save a page form: it sits at the bottom of the page and shows only when something changed. */
export function SaveBar({
  dirty,
  saving = false,
  disabled = false,
  error,
  note = "Unsaved changes",
  onDiscard,
  onSave,
  className,
}: {
  dirty: boolean;
  saving?: boolean;
  disabled?: boolean;
  /** Why it can't save, in place of "Unsaved changes". */
  error?: string | null;
  /** What there is to save, when it isn't an edit. */
  note?: string;
  /** Leave out when there is nothing to go back to. */
  onDiscard?: () => void;
  /** Leave out inside a form, where the button submits it. */
  onSave?: () => void;
  className?: string;
}) {
  if (!dirty) return null;
  return (
    <div
      data-save-bar
      className={cn("os-save-bar sticky bottom-0 flex min-h-[56px] items-center gap-2 border-t border-border bg-card px-4 py-2", Z.sticky, className)}
    >
      <p role="status" className={cn("min-w-0 flex-1 text-sm font-semibold", error ? "text-destructive" : "text-foreground")}>
        {error || note}
      </p>
      {onDiscard && (
        <Button variant="ghost" onClick={onDiscard} disabled={saving}>
          Discard
        </Button>
      )}
      <Button type={onSave ? "button" : "submit"} onClick={onSave} pending={saving} disabled={disabled}>
        Save changes
      </Button>
    </div>
  );
}
