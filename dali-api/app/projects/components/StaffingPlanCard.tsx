import type { SyntheticEvent } from "react";
import { Popover } from "~/components/ui/floating";
import { fundingLabel, type StaffingPlan } from "~/projects/lib/staffing-plan";

const stop = (e: SyntheticEvent) => e.stopPropagation();

/** A column's subtitle: how many are assigned, and what Planning set for the term on click. */
export function StaffingPlanSubtitle({
  projectName,
  assignedCount,
  possibleHires = 0,
  assignedByDomain,
  plan,
}: {
  projectName: string;
  assignedCount: number;
  possibleHires?: number;
  assignedByDomain: Map<string, number>;
  plan: StaffingPlan | undefined;
}) {
  const assigned =
    possibleHires > 0
      ? `${assignedCount} assigned · ${possibleHires} possible hire${possibleHires === 1 ? "" : "s"}`
      : `${assignedCount} assigned`;
  if (!plan) return <>{assigned}</>;
  return (
    <span className="inline-flex items-center gap-1">
      {assigned} ·
      <Popover
        ariaLabel={`Planning for ${projectName}`}
        panelClassName="w-72"
        trigger={
          <button
            type="button"
            onMouseDown={stop}
            onPointerDown={stop}
            onClick={stop}
            className="rounded underline decoration-dotted underline-offset-2 transition-colors hover:text-os-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40"
          >
            {plan.total > 0 ? `${plan.total} planned` : "Planning"}
          </button>
        }
      >
        <div onMouseDown={stop} onPointerDown={stop} className="flex flex-col gap-3 p-3 text-sm">
          <div className="font-medium text-foreground">Planned for this term</div>
          {plan.spots.length > 0 ? (
            <ul className="flex flex-col gap-1">
              {plan.spots.map((s) => (
                <li key={s.domainId} className="flex justify-between gap-3">
                  <span className="text-foreground">{s.name}</span>
                  <span className="tabular-nums text-muted-foreground">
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
                <dd className="text-foreground">{plan.pi}</dd>
              </>
            )}
            {plan.funding && (
              <>
                <dt className="text-muted-foreground">Funding</dt>
                <dd className="text-foreground">{fundingLabel(plan.funding)}</dd>
              </>
            )}
          </dl>
          {plan.note && <p className="whitespace-pre-line border-t border-os-container pt-2 text-muted-foreground">{plan.note}</p>}
        </div>
      </Popover>
    </span>
  );
}
