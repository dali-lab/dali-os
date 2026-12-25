import { Notice } from "~/components/ui/Notice";
import { Link } from "react-router";
import { Check, OctagonAlert } from "lucide-react";
import { fmtUsd } from "./format";
import type { InfraCardData } from "~/lib/infra/infra-page-types";

const LEVEL = {
  ok: { Icon: Check, tone: "text-os-green" },
  watch: { Icon: Check, tone: "text-os-green" },
  down: { Icon: OctagonAlert, tone: "text-destructive" },
  stopped: { Icon: OctagonAlert, tone: "text-destructive" },
} as const;

export function combinedCost(card: Pick<InfraCardData, "neon" | "fly">): { thisMonth: number; lastMonth: number | null } | null {
  const parts = [card.neon, card.fly].filter((c): c is NonNullable<typeof c> => c != null);
  if (parts.length === 0) return null;
  const last = parts.filter((c) => c.lastMonth != null);
  return {
    thisMonth: parts.reduce((a, c) => a + c.thisMonth, 0),
    lastMonth: last.length > 0 ? last.reduce((a, c) => a + (c.lastMonth ?? 0), 0) : null,
  };
}

export function InfraSummaryCard({
  projectId,
  card,
  setupErrors = [],
}: {
  projectId: string;
  card: InfraCardData | null;
  setupErrors?: string[];
}) {
  if (!card) return setupErrors.length > 0 ? <SetupErrors errors={setupErrors} /> : null;
  const { Icon, tone } = LEVEL[card.level];
  const total = combinedCost(card);
  return (
    <section aria-label="Infrastructure" className="flex flex-col gap-3 rounded-os-card bg-card p-5 border border-border">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Infrastructure</h2>
        <Link to={`/projects/${projectId}/infrastructure`} className="text-sm font-medium text-os-accent-ink hover:underline">
          View →
        </Link>
      </div>
      <p className="flex items-center gap-2 text-sm">
        <Icon className={`size-icon ${tone}`} aria-hidden />
        <span className="font-semibold text-foreground">{card.headline}</span>
        {card.watch > 0 && card.level !== "stopped" && <span className="text-os-amber">· {card.watch} to watch</span>}
      </p>
      {total && (
        <p className="text-sm text-muted-foreground">
          <span className="font-semibold text-foreground">{fmtUsd(total.thisMonth)}</span> this month
          {total.lastMonth != null && <> · {fmtUsd(total.lastMonth)} last month</>}
        </p>
      )}
      {setupErrors.length > 0 && <SetupErrors errors={setupErrors} />}
      {card.access && (
        <p className="flex items-center gap-2 border-t border-border pt-3 text-sm text-muted-foreground">
          <span className={`h-2 w-2 shrink-0 rounded-full ${card.access.complete ? "bg-os-green" : "bg-os-amber"}`} aria-hidden />
          {card.access.text}
        </p>
      )}
    </section>
  );
}

function SetupErrors({ errors }: { errors: string[] }) {
  return (
    <Notice tone="warning">
      <p className="font-medium">Some starting infrastructure wasn't created:</p>
      <ul className="mt-1 list-disc pl-4">
        {errors.map((e) => (
          <li key={e}>{e}</li>
        ))}
      </ul>
    </Notice>
  );
}
