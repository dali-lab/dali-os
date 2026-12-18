import { ListChecks } from "lucide-react";
import { Avatar } from "~/components/ui/Avatar";
import { cn } from "~/lib/cn";
import { useBump } from "./use-bump";
import type { AttendanceRow } from "~/components/AttendanceChecklist";
import type { HereCount } from "./attendance/panel-rows";

/** Attendance at the top of the note, where it's taken: everyone invited as a
 *  face you tap to mark here. The full roster (notes, scan, QR) is one click away. */
export function HereStrip({
  rows,
  count,
  canMark,
  pendingIds,
  onToggle,
  onOpenRoster,
}: {
  rows: AttendanceRow[];
  /** From summarize, so it agrees with the panel and the top bar. */
  count: HereCount;
  canMark: boolean;
  pendingIds?: Set<string>;
  onToggle: (userId: string, next: boolean) => void;
  onOpenRoster: () => void;
}) {
  const bump = useBump(count.here);
  return (
    <section
      data-testid="here-strip"
      className="os-enter-rise rounded-os-card border border-[color-mix(in_srgb,var(--area)_35%,transparent)] bg-[color-mix(in_srgb,var(--area)_9%,var(--color-os-card))] px-4 py-3"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-baseline gap-2">
          <span className="text-[13px] font-semibold text-foreground">Who&rsquo;s here</span>
          <span className="font-heading text-lg font-semibold tabular-nums text-foreground">
            <span key={bump} className={cn("inline-block", bump > 0 && "os-pop")}>
              {count.here}
            </span>
            <span className="text-os-muted">/{count.of}</span>
          </span>
        </p>
        <button
          type="button"
          onClick={onOpenRoster}
          className="flex h-7 items-center gap-1.5 rounded-os-item px-2 text-[13px] text-os-grey transition-[background-color,color,transform] duration-100 hover:bg-os-hover hover:text-foreground motion-safe:active:scale-[0.96]"
        >
          <ListChecks className="h-4 w-4" aria-hidden /> Full roster
        </button>
      </div>
      <ul className="mt-2.5 flex flex-wrap gap-1.5">
        {rows.map((r) => {
          const chip = (
            <>
              <span className={cn("shrink-0 transition-[opacity,filter] duration-200", !r.present && "opacity-40 grayscale")}>
                <Avatar photoUrl={r.photoUrl} name={r.name} size="compact" />
              </span>
              <span className="truncate">{r.name.split(" ")[0]}</span>
            </>
          );
          const chipClass = cn(
            "flex h-7 max-w-40 items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2.5 text-xs transition-[background-color,color,box-shadow,transform] duration-150",
            r.present
              ? "bg-os-container text-foreground"
              : "text-os-muted shadow-[inset_0_0_0_1px_var(--color-os-container)]",
          );
          return (
            <li key={r.userId}>
              {canMark ? (
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={r.present}
                  disabled={pendingIds?.has(r.userId)}
                  onClick={() => onToggle(r.userId, !r.present)}
                  title={r.present ? `${r.name} is here` : `Mark ${r.name} here`}
                  className={cn(chipClass, "hover:text-foreground motion-safe:hover:-translate-y-px motion-safe:active:scale-[0.95]")}
                >
                  {chip}
                </button>
              ) : (
                <span title={r.present ? `${r.name} is here` : r.name} className={chipClass}>
                  {chip}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
