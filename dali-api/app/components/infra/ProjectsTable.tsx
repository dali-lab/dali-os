import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { ROW_CLASS, ROWS_CLASS, ROWS_HEAD_CLASS } from "~/components/ui/Table";
import { useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Moon } from "lucide-react";
import { Link } from "react-router";
import { cn } from "~/lib/cn";
import type { ProjectFleet } from "~/lib/infra/dashboard.server";
import type { ProjectRow, ProjectRowIcon } from "~/lib/infra/console-model";
import { fmtUsd, Sparkline } from "./format";
import { ManageProject, type ManageContext } from "./ManageProject";

const COLS =
  "grid grid-cols-[1.5rem_minmax(0,1fr)_auto_1.5rem] items-center gap-3 md:grid-cols-[1.5rem_minmax(0,1fr)_7rem_9rem_6.5rem_6rem_1.5rem] md:gap-4";
const WIDE = "hidden md:block";

const ICON: Record<ProjectRowIcon, { label: string; node: React.ReactNode }> = {
  ok: { label: "Running", node: <CheckCircle2 className="size-icon-lg text-os-green" aria-hidden /> },
  watch: { label: "Needs a look", node: <AlertTriangle className="size-icon-lg text-os-amber" aria-hidden /> },
  down: { label: "Down", node: <AlertTriangle className="size-icon-lg text-destructive" aria-hidden /> },
  asleep: { label: "Asleep", node: <Moon className="size-icon-lg text-os-muted" aria-hidden /> },
};

function Row({ row, fleet, manage }: { row: ProjectRow; fleet: ProjectFleet | undefined; manage: ManageContext }) {
  const [open, setOpen] = useState(false);
  const icon = ICON[row.icon];
  return (
    <li className="border-t border-border">
      <div className={cn(COLS, ROW_CLASS)} data-testid="infra-project-row">
        <span title={icon.label} role="img" aria-label={icon.label}>
          {icon.node}
        </span>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex min-w-0 flex-col text-left"
        >
          <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            {row.name}
            <ChevronDown className={cn("size-icon-sm text-os-muted transition-transform", !open && "-rotate-90")} aria-hidden />
          </span>
          {(row.isProtected || row.note) && (
            <span className="text-sm">
              {row.isProtected && <span className="text-muted-foreground">Protected</span>}
              {row.isProtected && row.note && <span className="text-muted-foreground"> · </span>}
              {row.note && <span className="text-os-amber">{row.note}</span>}
            </span>
          )}
        </button>
        <span className={cn(WIDE, "text-sm text-foreground")}>{row.apps}</span>
        <span className={cn(WIDE, "text-sm text-foreground")}>{row.databases}</span>
        <span className="text-right text-sm font-medium tabular-nums text-foreground">
          {row.lastMonth == null ? "—" : fmtUsd(row.lastMonth)}
        </span>
        <span className="hidden md:contents">
          <Sparkline points={row.spark} />
        </span>
        <Link to={`/projects/${row.projectId}/infrastructure`} aria-label={`Open ${row.name}`} className="text-os-muted hover:text-foreground">
          <ChevronRight className="size-icon" aria-hidden />
        </Link>
      </div>
      {open && fleet && (
        <div className="border-t border-border px-5 py-5">
          <ManageProject project={fleet} data={manage} />
        </div>
      )}
    </li>
  );
}

function namesLine(names: string[]): string {
  return names.length <= 2 ? names.join(" and ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

export function ProjectsTable({
  rows,
  withoutInfra,
  fleets,
  manage,
}: {
  rows: ProjectRow[];
  withoutInfra: { projectId: string; name: string }[];
  fleets: Record<string, ProjectFleet>;
  manage: ManageContext;
}) {
  const [showEmpty, setShowEmpty] = useState(false);
  const header = "text-xs";
  return (
    <section aria-label="Projects" className="flex flex-col gap-3">
      <h2 className="px-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground">Projects</h2>
      {rows.length === 0 && withoutInfra.length === 0 && (
        <EmptyState art="buildings" title="No projects yet">
          Each project's apps, databases and costs show up here.
        </EmptyState>
      )}
      <div className={cn(ROWS_CLASS, rows.length === 0 && withoutInfra.length === 0 && "hidden")}>
        <div className={cn(COLS, ROWS_HEAD_CLASS)}>
          <span />
          <span className={header}>Project</span>
          <span className={cn(WIDE, header)}>Apps</span>
          <span className={cn(WIDE, header)}>Databases</span>
          <span className={cn(header, "text-right")}>Last month</span>
          <span className={cn(WIDE, header)}>30 days</span>
          <span />
        </div>
        <ul>
          {rows.map((row) => (
            <Row key={row.projectId} row={row} fleet={fleets[row.projectId]} manage={manage} />
          ))}
        </ul>
        {withoutInfra.length > 0 && (
          <div className="border-t border-border px-5 py-3">
            <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
              <span>
                {withoutInfra.length} {withoutInfra.length === 1 ? "project" : "projects"} without infrastructure ·{" "}
                {namesLine(withoutInfra.map((p) => p.name))}
              </span>
              <button
                type="button"
                aria-expanded={showEmpty}
                onClick={() => setShowEmpty((v) => !v)}
                className="inline-flex items-center gap-1 text-os-accent-ink hover:underline"
              >
                {showEmpty ? "Hide" : "Show"}
                <ChevronDown className={cn("size-icon transition-transform", showEmpty && "rotate-180")} aria-hidden />
              </button>
            </div>
            {showEmpty && (
              <ul className="mt-2 flex flex-col">
                {withoutInfra.map((p) => (
                  <li key={p.projectId}>
                    <Link to={`/projects/${p.projectId}/infrastructure`} className="block py-1.5 text-sm text-foreground hover:underline">
                      {p.name}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
