import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { ChartRangeControls, useChartRange } from "~/components/analytics/ChartRange";
import { dayKeys } from "~/components/analytics/chart-range";
import { TimeSeriesChart } from "~/components/analytics/TimeSeriesChart";
import { Segmented } from "~/components/ui/Segmented";
import { fmtBytes, fmtUsd } from "./format";
import { compactCount, fmtShare, shortDate, type ChartMetric, type ChartRow, type InfraView } from "~/lib/infra/infra-view";

const METRICS: Record<ChartMetric, { label: string; name: string; format: (n: number) => string; decimals: boolean }> = {
  requests: { label: "Requests", name: "Requests", format: (n) => Math.round(n).toLocaleString(), decimals: false },
  errors: { label: "Errors", name: "Server errors (5xx)", format: (n) => Math.round(n).toLocaleString(), decimals: false },
  memory: { label: "Memory", name: "Memory used by the busiest app", format: (n) => `${Math.round(n * 100)}%`, decimals: true },
  compute: { label: "Database compute", name: "Compute (CU·h)", format: (n) => (n >= 10 ? n.toFixed(0) : n.toFixed(1)), decimals: true },
  transfer: { label: "Data out", name: "Data out", format: fmtBytes, decimals: false },
};

const ORDER: ChartMetric[] = ["requests", "errors", "memory", "compute", "transfer"];

function Figure({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-3xl font-medium text-foreground">{value}</span>
      <span className="text-sm text-muted-foreground">{label}</span>
    </div>
  );
}

const link = "inline-flex items-center gap-1 text-sm text-os-accent-ink hover:underline";

export function InfraUsage({
  view,
  chart,
  flyOrg,
  neonOrgId,
  showBilling,
  today,
}: {
  view: InfraView;
  chart: Partial<Record<ChartMetric, ChartRow[]>>;
  flyOrg: string | null;
  neonOrgId: string | null;
  showBilling: boolean;
  today?: string;
}) {
  const range = useChartRange(today);
  const available = ORDER.filter((m) => chart[m]);
  const [picked, setPicked] = useState<ChartMetric | null>(null);
  const metric = picked && chart[picked] ? picked : available[0];
  const { neon, fly, requests30, errorShare30 } = view.usage;
  const rows = metric
    ? (() => {
        const byDay = new Map(chart[metric]!.map((r) => [r.day, r.value]));
        return dayKeys(range.from, range.to).map((day) => ({ day, value: byDay.get(day) ?? null }));
      })()
    : [];
  const flyCaption = view.flyStaleSince
    ? `Fly, ${shortDate(`${view.flyStaleSince.slice(0, 7)}-01`)} to ${shortDate(view.flyStaleSince)}, est.`
    : "Fly this month, est.";

  if (!neon && !fly && available.length === 0) return null;
  return (
    <section aria-label="Usage and cost" className="flex flex-col gap-4">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Usage and cost</h2>
        {showBilling && (
          <span className="flex gap-4">
            {flyOrg && (
              <a href={`https://fly.io/dashboard/${encodeURIComponent(flyOrg)}/billing`} target="_blank" rel="noreferrer" className={link}>
                Fly billing <ExternalLink className="size-icon-sm" aria-hidden />
              </a>
            )}
            {neonOrgId && (
              <a href={`https://console.neon.tech/app/${encodeURIComponent(neonOrgId)}`} target="_blank" rel="noreferrer" className={link}>
                Neon billing <ExternalLink className="size-icon-sm" aria-hidden />
              </a>
            )}
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-x-12 gap-y-4 px-1">
        {neon && (
          <Figure
            value={fmtUsd(neon.thisMonth)}
            label={`Neon this month, est.${neon.lastMonth != null ? ` · ${fmtUsd(neon.lastMonth)} last month` : ""}`}
          />
        )}
        {fly && (
          <Figure
            value={fmtUsd(fly.thisMonth)}
            label={`${flyCaption}${fly.lastMonth != null && !view.flyStaleSince ? ` · ${fmtUsd(fly.lastMonth)} last month` : ""}`}
          />
        )}
        {requests30 != null && <Figure value={compactCount(requests30)} label="requests, last 30 days" />}
        {errorShare30 != null && <Figure value={fmtShare(errorShare30)} label="server errors" />}
      </div>
      {metric && (
        <div className="flex flex-col gap-3 rounded-os-card bg-card p-4 border border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Segmented<ChartMetric>
              ariaLabel="Chart metric"
              value={metric}
              onChange={setPicked}
              options={available.map((k) => ({ value: k, label: METRICS[k].label }))}
            />
            <ChartRangeControls range={range} />
          </div>
          <TimeSeriesChart
            data={rows}
            series={[{ key: "value", name: METRICS[metric].name, color: "var(--color-os-accent)" }]}
            formatValue={METRICS[metric].format}
            allowDecimals={METRICS[metric].decimals}
            onSelectRange={range.setZoom}
            className="h-56"
          />
        </div>
      )}
    </section>
  );
}
