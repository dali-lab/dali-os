import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { Tooltip } from "~/components/ui/floating";
import { cn } from "~/lib/cn";
import { fundingLabel, type StaffingPlan } from "~/projects/lib/staffing-plan";

const PILL =
  "inline-flex max-w-full min-w-0 items-center rounded-full px-2 py-0.5 text-[11px] font-medium leading-4 tabular-nums";

const stop = (e: SyntheticEvent) => e.stopPropagation();

/** A column's status pill: how many are assigned, and what Planning set for the term on hover or focus. */
export function StaffingPlanPill({
  assignedCount,
  assignedByDomain,
  plan,
}: {
  assignedCount: number;
  assignedByDomain: Map<string, number>;
  plan: StaffingPlan | undefined;
}) {
  if (!plan) {
    return <span className={cn(PILL, "bg-os-on-band/10 text-os-on-band-meta")}>{`${assignedCount} assigned`}</span>;
  }
  return (
      <Tooltip
        variant="rich"
        placement="bottom-end"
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
      </Tooltip>
  );
}

/** The rows under a column's title: the possible hires count, then the Finalize control across the full width. */
export function StaffingPlanSubtitle({ possibleHires = 0, action }: { possibleHires?: number; action?: ReactNode }) {
  const hires = possibleHires > 0 ? `${possibleHires} possible hire${possibleHires === 1 ? "" : "s"}` : null;
  return (
    <div className="flex flex-col gap-2 pt-3">
      {hires && <span className="max-w-full truncate text-os-on-band-meta">{hires}</span>}
      {action}
    </div>
  );
}

const FINALIZE_BUTTON =
  "relative inline-flex min-h-8 items-center justify-center gap-2 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium leading-4 text-os-on-band transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-on-band";
const FINALIZE_FULL = "w-full";
const FINALIZE_IDLE = "bg-os-on-band/15 hover:bg-os-on-band/25";
const FINALIZE_DONE =
  "self-end bg-os-success-fill font-semibold tracking-wide text-os-success-ink hover:brightness-95";

export function PausedLabel() {
  return (
    <span className="flex min-h-8 w-full items-center justify-center text-xs font-medium leading-4 text-os-on-band-meta">
      Paused
    </span>
  );
}

type FinalizeState = "none" | "unfinalized" | "drifted" | "finalized";

/**
 * A column's Finalize control. Plays a short celebration around the button when the project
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
  hold = false,
}: {
  projectName: string;
  state: FinalizeState;
  pending: number;
  canManage: boolean;
  /** Set when finalizing is blocked (for example, waitlisted members still to resolve). */
  blockedReason?: string | null;
  tooltip: string;
  onFinalize: () => void;
  /** True while this project's finalize modal is open: the celebration waits until it closes. */
  hold?: boolean;
}) {
  const prev = useRef(state);
  const owed = useRef(false);
  const [celebrating, setCelebrating] = useState(false);
  useEffect(() => {
    const was = prev.current;
    prev.current = state;
    if (was !== "finalized" && state === "finalized") owed.current = true;
    if (!owed.current || hold) return;
    owed.current = false;
    setCelebrating(true);
  }, [state, hold]);
  useEffect(() => {
    if (!celebrating) return;
    const t = setTimeout(() => setCelebrating(false), 900);
    return () => clearTimeout(t);
  }, [celebrating]);

  const label = `Finalize ${projectName}`;
  if (canManage && blockedReason) {
    return (
      <Tooltip variant="rich" content={blockedReason}>
        <button
          type="button"
          aria-disabled="true"
          aria-label={label}
          className={cn(FINALIZE_BUTTON, FINALIZE_FULL, "cursor-not-allowed bg-os-on-band/5 text-os-on-band-meta opacity-60")}
        >
          Finalize
        </button>
      </Tooltip>
    );
  }
  if (state === "finalized" || state === "drifted") {
    const done = state === "finalized";
    const text = done ? "Finalized" : "Finalize again";
    const content = (
      <>
        {celebrating && (
          <span aria-hidden className="os-finalize-ring pointer-events-none absolute inset-0 rounded-md" />
        )}
        <span className={cn("inline-flex items-center gap-2", celebrating && "os-finalize-pop")}>
          <span className={cn(celebrating && "os-finalize-label")}>{text}</span>
          {!done && (
            <span className="rounded-full bg-os-amber/25 px-1.5 py-0.5 text-[10px] font-semibold leading-none">{pending}</span>
          )}
        </span>
      </>
    );
    if (!canManage) {
      return (
        <Tooltip variant="rich" content={tooltip}>
          <span
            aria-label={label}
            className={cn(FINALIZE_BUTTON, "cursor-default", done ? FINALIZE_DONE : cn(FINALIZE_FULL, "bg-os-on-band/10"))}
          >
            {content}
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
          className={cn(FINALIZE_BUTTON, done ? FINALIZE_DONE : cn(FINALIZE_FULL, FINALIZE_IDLE))}
        >
          {content}
        </button>
      </Tooltip>
    );
  }
  if (!canManage) return null;
  return (
    <button type="button" aria-label={label} onClick={onFinalize} className={cn(FINALIZE_BUTTON, FINALIZE_FULL, FINALIZE_IDLE)}>
      Finalize
    </button>
  );
}
