import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { Tooltip } from "~/components/ui/floating";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";

// The cycle Setup tab's card: one surface, a sentence-case title, one line of
// explanation, then the section's fields. Every Setup section wears it so the
// tab reads as one stack (TermDatesCard is the reference).
export function SetupCard({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: ReactNode;
  /** Sits at the title row's right edge (a status pill, a Change button). */
  action?: ReactNode;
  children?: ReactNode;
}) {
  const { panel, panelPad, sectionTitle, bodyText } = useOsChrome();
  return (
    <section className={cn(panel, panelPad, "flex flex-col gap-4")}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className={sectionTitle}>{title}</h3>
          {description && <p className={bodyText}>{description}</p>}
        </div>
        {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
      </div>
      {children}
    </section>
  );
}

/** A small amber "!" with its reason in a tooltip (and for screen readers),
 *  for a row that needs attention: a domain that isn't ready, timeline weeks
 *  that don't line up. */
export function AlertIcon({ label }: { label: string }) {
  return (
    <Tooltip content={label}>
      <CircleAlert className="size-icon shrink-0 text-os-amber" aria-label={label} role="img" />
    </Tooltip>
  );
}
