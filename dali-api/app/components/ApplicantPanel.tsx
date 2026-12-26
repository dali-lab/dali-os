import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "~/lib/cn";

export const PANEL_CARD = "rounded-os-card bg-card overflow-hidden border border-border";
export const PANEL_HEADER = "px-6 pt-5";
export const PANEL_TITLE = "text-base font-semibold text-foreground";
export const PANEL_ROW = "rounded-os-item bg-popover px-4 py-3 border border-border";

// The card every block on an applicant page wears (the application itself,
// education history, email threads, prior cycles), so they read as one stack.
export function ApplicantPanel({
  title,
  subtitle,
  footer,
  defaultOpen = true,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  footer?: ReactNode;
  /** False starts the panel folded to its title row; the title toggles it. */
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const heading = (
    <>
      <h2 className={PANEL_TITLE}>{title}</h2>
      {subtitle != null && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
    </>
  );
  return (
    <section className={PANEL_CARD}>
      {defaultOpen ? (
        <div className={PANEL_HEADER}>{heading}</div>
      ) : (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className={cn(
            PANEL_HEADER,
            "flex w-full items-start justify-between gap-3 text-left",
            !open && "pb-5",
          )}
        >
          <div className="min-w-0">{heading}</div>
          <ChevronDown
            className={cn("mt-1 size-icon-lg shrink-0 text-muted-foreground transition-transform", open && "rotate-180")}
            aria-hidden
          />
        </button>
      )}
      {open && (
        <>
          <ul className="flex flex-col gap-2 px-6 pb-6 pt-4">{children}</ul>
          {footer != null && <p className="-mt-2 px-6 pb-5 text-xs text-muted-foreground">{footer}</p>}
        </>
      )}
    </section>
  );
}
