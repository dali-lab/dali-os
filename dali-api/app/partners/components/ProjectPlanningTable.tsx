import { ROW_CLASS, ROWS_HEAD_CLASS } from "~/components/ui/Table";
import { Pill } from "~/components/ui/Pill";
import { cn } from "~/lib/cn";
import { PLANNING_STATE_MEANING, planningStateLabel, type PlanningProjectModel, type PlanningProjectRow } from "../lib/planning-gap";
import { spotsLabel } from "./PlanningTable";
import { maintenanceLabel } from "../lib/partner-renewals";
import type { PlanningMaintainingRow } from "../lib/planning-gap.server";

const GRID = "grid grid-cols-[minmax(200px,1.6fr)_minmax(110px,0.7fr)_minmax(120px,0.8fr)_60px_minmax(200px,1.6fr)] items-center gap-4";

function ProjectRow({
  row,
  onRowClick,
}: {
  row: PlanningProjectRow;
  onRowClick: (kind: "project" | "application", refId: string) => void;
}) {
  const cells = (
    <>
      <span className={cn("min-w-0 truncate", row.counted ? "font-semibold text-foreground" : "text-muted-foreground")}>
        {row.iconEmoji && <span aria-hidden className="mr-1.5">{row.iconEmoji}</span>}
        {row.name}
      </span>
      <span>
        <Pill dot={PLANNING_STATE_MEANING[row.state]}>{planningStateLabel(row)}</Pill>
      </span>
      <span className="min-w-0 truncate text-muted-foreground">{row.piName ?? "No PI"}</span>
      <span className={cn("tabular-nums", row.counted ? "text-foreground" : "text-os-muted")}>{row.counted || row.spots === 0 ? row.spots : `+${row.spots}`}</span>
      <span className="min-w-0 truncate text-muted-foreground">
        {row.domains.length > 0 ? row.domains.map((d) => `${d.name} ${d.count}`).join(", ") : "No spots set"}
      </span>
    </>
  );
  return (
    <button
      type="button"
      onClick={() => onRowClick(row.kind, row.refId)}
      className={cn(GRID, ROW_CLASS, "w-full", !row.counted && "bg-os-well")}
    >
      {cells}
    </button>
  );
}

function Group({
  label,
  rows,
  onRowClick,
}: {
  label: string;
  rows: PlanningProjectRow[];
  onRowClick: (kind: "project" | "application", refId: string) => void;
}) {
  if (rows.length === 0) return null;
  return (
    <>
      <div className="flex items-center gap-2 border-t border-border px-5 py-2 text-xs font-semibold text-muted-foreground">
        {label}
        <span className="font-normal tabular-nums">{rows.length}</span>
      </div>
      {rows.map((row) => (
        <ProjectRow key={row.key} row={row} onRowClick={onRowClick} />
      ))}
    </>
  );
}

export function ProjectPlanningTable({
  model,
  termCode,
  onRowClick,
  maintaining = [],
}: {
  model: PlanningProjectModel;
  termCode: string;
  onRowClick: (kind: "project" | "application", refId: string) => void;
  maintaining?: PlanningMaintainingRow[];
}) {
  const { renewing, fresh, totals } = model;
  if (renewing.length === 0 && fresh.length === 0 && maintaining.length === 0) {
    return (
      <div className="rounded-os-card bg-card p-5 text-sm text-muted-foreground border border-border">
        No projects or applications for {termCode} yet.
      </div>
    );
  }
  const waiting = [...renewing, ...fresh].reduce((n, r) => (r.counted ? n : n + r.spots), 0);
  return (
    <div className="overflow-x-auto rounded-os-card bg-card border border-border">
      <div className="min-w-[840px]">
        <div className={cn(GRID, ROWS_HEAD_CLASS)}>
          <span>Project</span>
          <span>Status</span>
          <span>PI</span>
          <span>Spots</span>
          <span>Domains</span>
        </div>
        <Group label="Renewing" rows={renewing} onRowClick={onRowClick} />
        <Group label="New" rows={fresh} onRowClick={onRowClick} />
        <div className={cn(GRID, ROW_CLASS, "font-semibold text-foreground")}>
          <span>Total</span>
          <span />
          <span />
          <span className="col-span-2 tabular-nums">
            {spotsLabel(totals.renewing, totals.fresh)}
            {waiting > 0 && (
              <span className="block text-sm font-normal text-muted-foreground">+{waiting} more if the undecided ones go ahead</span>
            )}
          </span>
        </div>
        {maintaining.length > 0 && (
          <>
            <div className={cn(GRID, "border-t border-os-container-hi px-5 pb-1 pt-3 text-xs font-semibold text-muted-foreground")}>
              <span className="flex items-center gap-2">
                Maintaining
                <span className="font-normal tabular-nums">{maintaining.length}</span>
              </span>
              <span className="col-span-4">Not counted in spots</span>
            </div>
            {maintaining.map((m) => (
              <button
                key={m.projectId}
                type="button"
                onClick={() => onRowClick("project", m.projectId)}
                className={cn(GRID, ROW_CLASS, "w-full")}
              >
                <span className="flex min-w-0 items-center gap-2 font-medium text-foreground">
                  {m.iconEmoji && <span aria-hidden>{m.iconEmoji}</span>}
                  <span className="min-w-0 truncate">{m.name}</span>
                </span>
                <span className="text-xs text-muted-foreground">{maintenanceLabel(m.plan)}</span>
                <span className="min-w-0 truncate text-muted-foreground">{m.piName ?? "No PI"}</span>
                <span className="text-muted-foreground">-</span>
                <span />
              </button>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
