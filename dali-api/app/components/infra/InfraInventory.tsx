import { useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Moon, OctagonAlert } from "lucide-react";
import type { FlyListView, InfraRow, NeonDatabaseView, RowState } from "~/lib/infra/infra-view";
import { shortDate } from "~/lib/infra/infra-view";
import { cn } from "~/lib/cn";

const ICON: Record<RowState, { Icon: typeof Moon; tone: string }> = {
  running: { Icon: CheckCircle2, tone: "text-os-green" },
  watch: { Icon: AlertTriangle, tone: "text-os-amber" },
  down: { Icon: OctagonAlert, tone: "text-destructive" },
  stopped: { Icon: OctagonAlert, tone: "text-destructive" },
  asleep: { Icon: Moon, tone: "text-muted-foreground" },
};

const SUMMARY_TONE: Record<RowState, string> = {
  running: "text-foreground",
  watch: "text-os-amber",
  down: "text-destructive",
  stopped: "text-destructive",
  asleep: "text-muted-foreground",
};

function Row({ row, stale }: { row: InfraRow; stale: boolean }) {
  const [open, setOpen] = useState(false);
  const { Icon, tone } = ICON[row.state];
  const muted = stale && row.kind === "fly";
  const body = (
    <>
      <Icon className={cn("size-icon shrink-0", muted ? "text-muted-foreground" : tone)} aria-hidden />
      <span className="flex min-w-0 flex-1 basis-1/3 gap-2" style={row.depth ? { paddingLeft: `${(row.depth - 1) * 1.25}rem` } : undefined}>
        {row.depth ? (
          <span className="w-4 shrink-0 text-sm text-os-muted" aria-hidden>
            ↳
          </span>
        ) : null}
        <span className="min-w-0">
          <span className="flex items-center gap-2">
            <span className={cn("truncate text-sm font-medium", !row.members && "font-mono", row.state === "asleep" || muted ? "text-muted-foreground" : "text-foreground")}>
              {row.name}
            </span>
            {row.badge && <span className="rounded-full bg-os-well px-1.5 text-xs font-semibold text-muted-foreground">{row.badge}</span>}
          </span>
          <span className="block truncate text-xs text-muted-foreground">{row.sub}</span>
        </span>
      </span>
      <span className={cn("hidden flex-1 basis-1/3 text-sm sm:block", muted ? "text-muted-foreground" : SUMMARY_TONE[row.state])}>{row.summary}</span>
      <span className="hidden w-40 text-right text-xs text-muted-foreground md:block">{row.size}</span>
    </>
  );
  const rowClass = "flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-os-hover";
  if (row.members) {
    return (
      <li>
        <button type="button" className={rowClass} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {body}
          <ChevronDown className={cn("size-icon shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
        </button>
        {open && (
          <ul className="px-12 pb-3 text-xs text-muted-foreground">
            {row.members.map((m) => (
              <li key={m} className="font-mono">
                {m}
              </li>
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
        <ChevronRight className="size-icon shrink-0 text-muted-foreground" aria-hidden />
      </a>
    </li>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const money = (n: number) => `$${n.toFixed(2)}`;

function DatabaseMeta({ db }: { db: NeonDatabaseView }) {
  return (
    <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2.5">
      <span className={cn("text-base font-semibold", db.folded ? "text-muted-foreground" : "text-foreground")}>{db.name}</span>
      <span className="text-xs text-muted-foreground">
        {[db.region, db.id, db.pgVersion ? `Postgres ${db.pgVersion}` : null].filter(Boolean).join(" · ")}
      </span>
    </span>
  );
}

function Database({ db, stale }: { db: NeonDatabaseView; stale: boolean }) {
  const [open, setOpen] = useState(false);
  const cost = db.thisMonth != null ? `${money(db.thisMonth)} this month, est.` : null;
  if (db.folded) {
    return (
      <li className="overflow-hidden rounded-os-card bg-card border border-border" aria-label={`${db.name}, ${db.region}`}>
        <button type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-os-hover" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <Moon className="size-icon shrink-0 text-muted-foreground" aria-hidden />
          <span className="flex min-w-0 flex-1 flex-col">
            <DatabaseMeta db={db} />
            <span className="text-xs text-muted-foreground">
              {[plural(db.branchCount, "branch", "branches"), "nothing running", db.lastActive ? `last active ${shortDate(db.lastActive)}` : null]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
          {cost && <span className="hidden text-xs text-muted-foreground md:block">{cost}</span>}
          <ChevronDown className={cn("size-icon shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
        </button>
        {open && (
          <ul className="divide-y divide-border border-t border-border">
            {db.rows.map((r) => (
              <Row key={r.key} row={r} stale={stale} />
            ))}
          </ul>
        )}
      </li>
    );
  }
  return (
    <li className="overflow-hidden rounded-os-card bg-card border border-border" aria-label={`${db.name}, ${db.region}`}>
      <div className="flex flex-wrap items-baseline gap-3 px-4 py-3">
        <DatabaseMeta db={db} />
        <span className="text-xs text-muted-foreground">{[plural(db.branchCount, "branch", "branches"), cost].filter(Boolean).join(" · ")}</span>
      </div>
      <ul className="divide-y divide-border border-t border-border">
        {db.rows.map((r) => (
          <Row key={r.key} row={r} stale={stale} />
        ))}
      </ul>
    </li>
  );
}

function SectionHead({ title, detail }: { title: string; detail: string | null }) {
  return (
    <div className="flex items-baseline gap-2.5 px-1">
      <h2 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">{title}</h2>
      {detail && <span className="text-xs text-muted-foreground">{detail}</span>}
    </div>
  );
}

export function InfraInventory({ fly, databases, flyStale }: { fly: FlyListView | null; databases: NeonDatabaseView[]; flyStale: boolean }) {
  return (
    <div className="flex flex-col gap-6">
      {fly && fly.rows.length > 0 && (
        <section aria-label="Apps on Fly" className="flex flex-col gap-2">
          <SectionHead title="Apps on Fly" detail={[fly.org ? `${fly.org} org` : null, plural(fly.total, "app", "apps")].filter(Boolean).join(" · ")} />
          <ul className="divide-y divide-border overflow-hidden rounded-os-card bg-card border border-border">
            {fly.rows.map((r) => (
              <Row key={r.key} row={r} stale={flyStale} />
            ))}
          </ul>
        </section>
      )}
      {databases.length > 0 && (
        <section aria-label="Databases on Neon" className="flex flex-col gap-2">
          <SectionHead title="Databases on Neon" detail={plural(databases.length, "database", "databases")} />
          <ul className="flex flex-col gap-3">
            {databases.map((db) => (
              <Database key={db.id} db={db} stale={flyStale} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
