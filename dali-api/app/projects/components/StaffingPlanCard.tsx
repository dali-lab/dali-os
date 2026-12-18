import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { AlertCircle, Check, CheckCircle2 } from "lucide-react";
import { Tooltip } from "~/components/ui/floating";
import { cn } from "~/lib/cn";
import { fundingLabel, type StaffingPlan } from "~/projects/lib/staffing-plan";

const PILL = "inline-flex max-w-full min-w-0 items-center rounded-full px-2.5 py-1 text-xs font-medium tabular-nums";

const stop = (e: SyntheticEvent) => e.stopPropagation();

/** A column's subtitle: how many are assigned, and what Planning set for the term on hover or focus. */
export function StaffingPlanSubtitle({
  projectName,
  assignedCount,
  possibleHires = 0,
  assignedByDomain,
  plan,
  action,
}: {
  projectName: string;
  assignedCount: number;
  possibleHires?: number;
  assignedByDomain: Map<string, number>;
  plan: StaffingPlan | undefined;
  /** The column's Finalize control, set on the right of the same row as the pill. */
  action?: ReactNode;
}) {
  const hires =
    possibleHires > 0 ? `${possibleHires} possible hire${possibleHires === 1 ? "" : "s"}` : null;
  const row = (pill: ReactNode) => (
    <div className="flex items-start justify-between gap-2 pt-2">
      <div className="flex min-w-0 flex-col items-start gap-1">
        {pill}
        {hires && <span className="max-w-full truncate text-os-on-band-meta">{hires}</span>}
      </div>
      {action && <div className="flex-shrink-0">{action}</div>}
    </div>
  );
  if (!plan) {
    return row(<span className={cn(PILL, "bg-os-on-band/10 text-os-on-band-meta")}>{`${assignedCount} assigned`}</span>);
  }
  return row(
      <Tooltip
        variant="rich"
        placement="bottom-start"
        className="w-72 max-w-none p-0"
        content={
        <div onMouseDown={stop} onPointerDown={stop} className="flex flex-col gap-3 p-3 text-sm">
          <div className="font-medium text-foreground">Planned for this term</div>
          {plan.spots.length > 0 ? (
            <ul className="flex flex-col gap-1">
              {plan.spots.map((s) => (
                <li key={s.domainId} className="flex justify-between gap-3">
                  <span className="min-w-0 break-words text-foreground">{s.name}</span>
                  <span className="flex-shrink-0 tabular-nums text-muted-foreground">
                    {assignedByDomain.get(s.domainId) ?? 0} of {s.slots}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No spots planned.</p>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt className="text-muted-foreground">Team size</dt>
            <dd className="text-foreground">{plan.total}</dd>
            {plan.pi && (
              <>
                <dt className="text-muted-foreground">PI</dt>
                <dd className="min-w-0 break-words text-foreground">{plan.pi}</dd>
              </>
            )}
            {plan.funding && (
              <>
                <dt className="text-muted-foreground">Funding</dt>
                <dd className="text-foreground">{fundingLabel(plan.funding)}</dd>
              </>
            )}
          </dl>
          {plan.note && <p className="max-h-40 overflow-y-auto whitespace-pre-line break-words border-t border-os-container pt-2 text-muted-foreground">{plan.note}</p>}
        </div>
        }
      >
        <button
          type="button"
          onMouseDown={stop}
          onPointerDown={stop}
          onClick={stop}
          className={cn(
            PILL,
            "transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-on-band",
            plan.total > 0 && assignedCount > plan.total
              ? "bg-os-amber/25 text-os-on-band hover:bg-os-amber/35"
              : "bg-os-on-band/10 text-os-on-band-meta hover:bg-os-on-band/15 hover:text-os-on-band",
          )}
        >
          <span className="truncate">{plan.total > 0 ? `${assignedCount} of ${plan.total} assigned` : `${assignedCount} assigned`}</span>
        </button>
      </Tooltip>,
  );
}

const FINALIZE_BUTTON =
  "relative inline-flex flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-os-on-band/15 px-3 py-1.5 text-xs font-medium text-os-on-band transition-colors hover:bg-os-on-band/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-on-band";

type FinalizeState = "none" | "unfinalized" | "drifted" | "finalized";

/**
 * A column's Finalize control. Plays a short celebration on the check when the project
 * moves to finalized while this is mounted, never on the first render of an already
 * finalized project. The motion is transform and opacity only and is switched off for
 * reduced-motion in app.css.
 */
export function FinalizeAction({
  projectName,
  state,
  pending,
  canManage,
  blockedReason,
  tooltip,
  onFinalize,
}: {
  projectName: string;
  state: FinalizeState;
  pending: number;
  canManage: boolean;
  /** Set when finalizing is blocked (for example, waitlisted members still to resolve). */
  blockedReason?: string | null;
  tooltip: string;
  onFinalize: () => void;
}) {
  const prev = useRef(state);
  const [celebrating, setCelebrating] = useState(false);
  useEffect(() => {
    const was = prev.current;
    prev.current = state;
    if (was === "finalized" || state !== "finalized") return;
    setCelebrating(true);
    const t = setTimeout(() => setCelebrating(false), 900);
    return () => clearTimeout(t);
  }, [state]);

  const label = `Finalize ${projectName}`;
  if (canManage && blockedReason) {
    return (
      <Tooltip variant="rich" content={blockedReason}>
        <button
          type="button"
          aria-disabled="true"
          aria-label={label}
          className={cn(FINALIZE_BUTTON, "cursor-not-allowed opacity-60 hover:bg-os-on-band/15")}
        >
          <Check className="h-4 w-4" aria-hidden />
          Finalize
        </button>
      </Tooltip>
    );
  }
  if (state === "finalized" || state === "drifted") {
    const done = state === "finalized";
    const icon = done ? (
      <span className="relative inline-flex h-4 w-4 items-center justify-center">
        {celebrating && (
          <span aria-hidden className="os-finalize-ring pointer-events-none absolute inset-0 rounded-full bg-os-on-band/40" />
        )}
        <CheckCircle2 className={cn("h-4 w-4", celebrating && "os-finalize-pop")} />
      </span>
    ) : (
      <span className="inline-flex items-center gap-1">
        <AlertCircle className="h-4 w-4 text-os-amber" aria-hidden />
        <span className="rounded-full bg-os-amber/25 px-1.5 py-0.5 text-[10px] font-semibold leading-none">{pending}</span>
      </span>
    );
    if (!canManage) {
      return (
        <Tooltip variant="rich" content={tooltip}>
          <span aria-label={label} className="inline-flex flex-shrink-0 rounded-md bg-os-on-band/10 px-2 py-1.5">
            {icon}
          </span>
        </Tooltip>
      );
    }
    return (
      <Tooltip variant="rich" content={tooltip}>
        <button
          type="button"
          onClick={onFinalize}
          aria-label={label}
          data-celebrating={celebrating || undefined}
          className={FINALIZE_BUTTON}
        >
          {icon}
          <span className={cn(celebrating && "os-finalize-label")}>{done ? "Finalized" : "Finalize again"}</span>
        </button>
      </Tooltip>
    );
  }
  if (!canManage) return null;
  return (
    <button type="button" aria-label={label} onClick={onFinalize} className={FINALIZE_BUTTON}>
      <Check className="h-4 w-4" aria-hidden />
      Finalize
    </button>
  );
}
