import { useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Moon, OctagonAlert } from "lucide-react";
import type { InfraGroup, InfraRow, RowState } from "~/lib/infra/infra-view";
import { cn } from "~/lib/cn";

const ICON: Record<RowState, { Icon: typeof Moon; tone: string }> = {
  running: { Icon: CheckCircle2, tone: "text-os-green" },
  watch: { Icon: AlertTriangle, tone: "text-os-amber" },
  down: { Icon: OctagonAlert, tone: "text-destructive" },
  stopped: { Icon: OctagonAlert, tone: "text-destructive" },
  asleep: { Icon: Moon, tone: "text-os-grey" },
};

const SUMMARY_TONE: Record<RowState, string> = {
  running: "text-foreground",
  watch: "text-os-amber",
  down: "text-destructive",
  stopped: "text-destructive",
  asleep: "text-os-grey",
};

function Row({ row, stale }: { row: InfraRow; stale: boolean }) {
  const [open, setOpen] = useState(false);
  const { Icon, tone } = ICON[row.state];
  const muted = stale && row.kind === "fly";
  const body = (
    <>
      <Icon className={cn("h-4 w-4 shrink-0", muted ? "text-os-grey" : tone)} aria-hidden />
      <span className="min-w-0 flex-1 basis-1/3">
        <span className={cn("block truncate font-mono text-sm font-medium", row.state === "asleep" || muted ? "text-os-grey" : "text-foreground")}>
          {row.name}
        </span>
        <span className="block truncate text-xs text-os-grey">{row.sub}</span>
      </span>
      <span className={cn("hidden flex-1 basis-1/3 text-sm sm:block", muted ? "text-os-grey" : SUMMARY_TONE[row.state])}>{row.summary}</span>
      <span className="hidden w-40 text-right text-xs text-os-grey md:block">{row.size}</span>
    </>
  );
  const rowClass = "flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-os-hover";
  if (row.members) {
    return (
      <li>
        <button type="button" className={rowClass} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {body}
          <ChevronDown className={cn("h-4 w-4 shrink-0 text-os-grey transition-transform", open && "rotate-180")} aria-hidden />
        </button>
        {open && (
          <ul className="px-12 pb-3 text-xs text-os-grey">
            {row.members.map((m) => (
              <li key={m} className="font-mono">{m}</li>
            ))}
          </ul>
        )}
      </li>
    );
  }
  return (
    <li>
      <a href={row.href} target="_blank" rel="noreferrer" className={rowClass} aria-label={`${row.name}, open in ${row.kind === "fly" ? "Fly" : "Neon"}`}>
        {body}
        <ChevronRight className="h-4 w-4 shrink-0 text-os-grey" aria-hidden />
      </a>
    </li>
  );
}

export function InfraInventory({ groups, flyStale }: { groups: InfraGroup[]; flyStale: boolean }) {
  return (
    <div className="flex flex-col gap-6">
      {groups.map((g) => (
        <section key={g.env} aria-label={g.label} className="flex flex-col gap-2">
          <h2 className="px-1 text-xs font-semibold uppercase tracking-widest text-os-grey">{g.label}</h2>
          <ul className="divide-y divide-os-container overflow-hidden rounded-os-card bg-os-card">
            {g.rows.map((r) => (
              <Row key={r.key} row={r} stale={flyStale} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
