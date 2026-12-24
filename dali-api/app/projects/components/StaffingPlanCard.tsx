import { ChevronDown, Users } from "lucide-react";
import { Popover } from "~/components/ui/floating";
import { OS_PANEL_CLASS } from "~/components/ui/floating/styles";
import { cn } from "~/lib/cn";
import { fundingLabel, type StaffingPlan } from "~/projects/lib/staffing-plan";
import { STAFFING_CONTROL } from "./staffing-controls";

export function StaffingPlanCount({
  projectName,
  assignedCount,
  assignedByDomain,
  plan,
}: {
  projectName: string;
  assignedCount: number;
  assignedByDomain: Map<string, number>;
  plan: StaffingPlan | undefined;
}) {
  if (!plan) {
    return <span className="shrink-0 text-xs text-muted-foreground">{assignedCount} placed</span>;
  }
  const label = plan.total > 0 ? `${assignedCount} of ${plan.total}` : `${assignedCount} placed`;
  const spoken = plan.total > 0 ? `${label} placed` : label;
  return (
    <Popover
      align="right"
      ariaLabel={`Planning for ${projectName}`}
      panelClassName={cn(OS_PANEL_CLASS, "w-72")}
      trigger={
        <button
          type="button"
          aria-label={`${spoken} on ${projectName}, see the plan`}
          className={cn(STAFFING_CONTROL, "tabular-nums")}
        >
          <Users className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
          {label}
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      }
    >
      <div className="flex flex-col gap-3 p-2.5 text-sm">
        <div className="font-medium text-foreground">Planned for this term</div>
        {plan.spots.length > 0 ? (
          <ul className="flex flex-col gap-1.5">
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
        <dl className="flex flex-col gap-1.5 border-t border-os-container pt-3">
          <Fact term="Team size" value={String(plan.total)} />
          {plan.pi && <Fact term="PI" value={plan.pi} />}
          {plan.funding && <Fact term="Funding" value={fundingLabel(plan.funding)} />}
        </dl>
        {plan.note && (
          <p className="whitespace-pre-line border-t border-os-container pt-3 text-muted-foreground">{plan.note}</p>
        )}
      </div>
    </Popover>
  );
}

function Fact({ term, value }: { term: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-foreground">{term}</dt>
      <dd className="text-right text-muted-foreground">{value}</dd>
    </div>
  );
}
