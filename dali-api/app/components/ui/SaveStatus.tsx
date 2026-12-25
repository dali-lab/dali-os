import { Check, CircleAlert, CloudOff, LoaderCircle } from "lucide-react";
import { cn } from "~/lib/cn";

export type SaveState = "idle" | "saving" | "saved" | "error" | "offline";

const LABEL = { saving: "Saving", saved: "Saved", error: "Not saved", offline: "Offline" } as const;

/** What happened to work that saves by itself. */
export function SaveStatus({
  state,
  onRetry,
  compact = false,
  savedNote,
  title,
  className,
}: {
  state: SaveState;
  onRetry?: () => void;
  /** The icon alone, with the words for screen readers. */
  compact?: boolean;
  /** Said in place of "Saved", such as "Edited 2 hours ago". */
  savedNote?: string | null;
  title?: string;
  className?: string;
}) {
  return (
    <span
      role="status"
      data-save-state={state}
      title={title}
      className={cn("inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm text-muted-foreground", className)}
    >
      {state === "saving" && <LoaderCircle className="size-icon-sm animate-spin" aria-hidden />}
      {state === "saved" && <Check className="size-icon-sm text-os-green" aria-hidden />}
      {state === "offline" && <CloudOff className="size-icon-sm text-os-amber" aria-hidden />}
      {state === "error" && <CircleAlert className="size-icon-sm text-destructive" aria-hidden />}
      {state !== "idle" && <span className={cn(state === "error" && "text-destructive", compact && "sr-only")}>{state === "error" ? (onRetry ? "Not saved." : "Not saved. Try again") : state === "saved" && savedNote ? savedNote : LABEL[state]}</span>}
      {state === "error" && onRetry && " "}
      {state === "error" && onRetry && (
        <button type="button" onClick={onRetry} className="font-semibold text-destructive hover:underline">
          Try again
        </button>
      )}
    </span>
  );
}
