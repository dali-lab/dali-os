/* Payroll chart strings for a project, per term, with history.
 *
 * Replaces the two free-text inputs this panel grew out of. Those accepted
 * anything — which is how a `tel:`-autolinked value and a three-segment
 * truncation reached production — and had nowhere to put a second string or a
 * predecessor. Every save here runs the same validator as the MCP tool and
 * appends a row rather than overwriting, so a superseded string stays readable.
 *
 * Core-only. The rows never reach a non-Core payload at all (the loader sends
 * an empty list), so there is nothing here to hide client-side. */

import { useState } from "react";
import { useFetcher } from "react-router";
import { Info, Plus, History, AlertTriangle } from "lucide-react";
import { cn } from "~/lib/cn";
import { Pill } from "~/components/ui/Pill";
import { InfoTip, Select } from "~/components/ui/floating";
import { TextInput } from "~/components/ui/TextInput";
import { useFeatureFlag } from "~/components/FeatureFlags";
import { LAB_GL_PREFIX } from "~/lib/chart-string-ledger";
import {
  GrantPicker,
  LedgerCard,
  LedgerRowStatus,
  PaysForSelect,
  useLabLines,
  useLedgerCheck,
  type LedgerRowView,
} from "~/projects/components/ChartStringLedger";
import {
  GL_SUBACTIVITIES,
  PROJECT_FUNDING_TYPES,
  PROJECT_FUNDING_TYPE_LABELS,
  chartStringForFundingType,
  type ProjectFundingType,
} from "~/lib/chart-string";

export type ChartStringRowView = {
  id: string;
  termId: string;
  termCode: string;
  normalized: string;
  type: "GL" | "PTAEO";
  projectCode: string;
  subactivity: string | null;
  org: string | null;
  awardCode: string | null;
  fpNumber: string | null;
  awardId: string | null;
  rapportName: string | null;
  fundingType: ProjectFundingType | null;
  isCurrent: boolean;
  supersedeReason: string | null;
  note: string | null;
  createdAt: string;
  createdBy: string | null;
  ledger?: LedgerRowView;
};

type TermOption = { id: string; code: string };

/** Terms where a missing string matters now: the current one and the next.
 *  `termOptions` is newest first, so the next term sits just before current. */
export function upcomingTermIds(termOptions: TermOption[], currentTermId: string | null): string[] {
  const i = termOptions.findIndex((t) => t.id === currentTermId);
  if (i < 0) return [];
  return [termOptions[i].id, ...(i > 0 ? [termOptions[i - 1].id] : [])];
}

/** Upcoming terms with no string of their own, for a sponsored project that had
 *  a PTAEO in an earlier term. Payroll would charge it the lab GL. */
export function missingTerms(
  rows: Pick<ChartStringRowView, "termId" | "termCode" | "isCurrent" | "type">[],
  termOptions: TermOption[],
  currentTermId: string | null,
): { termId: string; termCode: string; lastCode: string }[] {
  const index = new Map(termOptions.map((t, i) => [t.id, i]));
  const current = rows.filter((r) => r.isCurrent);
  const out: { termId: string; termCode: string; lastCode: string }[] = [];
  for (const id of upcomingTermIds(termOptions, currentTermId)) {
    const at = index.get(id) as number;
    if (current.some((r) => r.termId === id)) continue;
    const earlier = current
      .filter((r) => r.type === "PTAEO" && (index.get(r.termId) ?? -1) > at)
      .sort((a, b) => (index.get(a.termId) as number) - (index.get(b.termId) as number))[0];
    if (earlier) out.push({ termId: id, termCode: termOptions[at].code, lastCode: earlier.termCode });
  }
  return out;
}

/** A chart string, dot-separated, with the segment that identifies the project
 *  picked out — GL puts it fourth (Activity), PTAEO first (Project). Seeing
 *  which segment carries the identity is most of understanding the string. */
function ChartString({ value, type }: { value: string; type: "GL" | "PTAEO" }) {
  const segments = value.split(".");
  const keyIndex = type === "GL" ? 3 : 0;
  return (
    <span className="break-all font-mono text-xs">
      {segments.map((seg, i) => (
        <span key={i}>
          {i > 0 && <span className="text-os-grey">.</span>}
          <span className={cn(i === keyIndex && "font-bold text-foreground")}>
            {seg}
          </span>
        </span>
      ))}
    </span>
  );
}

function RowSummary({ row }: { row: ChartStringRowView }) {
  const sub =
    row.subactivity && GL_SUBACTIVITIES[row.subactivity]
      ? `${row.subactivity} ${GL_SUBACTIVITIES[row.subactivity]}`
      : row.subactivity;
  const bits = [
    row.type,
    row.fundingType ? PROJECT_FUNDING_TYPE_LABELS[row.fundingType] : null,
    row.awardCode,
    row.fpNumber,
    sub,
  ].filter(Boolean);
  return (
    <span className="text-xs text-os-grey">
      {bits.join(" · ")}
      {row.createdBy ? ` · ${row.createdBy}` : ""}
    </span>
  );
}

export function ChartStringPanel({
  chartStrings,
  termOptions,
  currentTermId,
}: {
  chartStrings: ChartStringRowView[];
  termOptions: { id: string; code: string }[];
  currentTermId: string | null;
}) {
  const fetcher = useFetcher<{
    error?: string;
    ok?: boolean;
    chartStringWarnings?: string[];
  }>();
  const [adding, setAdding] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  // Controlled so choosing a GL project type can fill the string in.
  const [fundingType, setFundingType] = useState("");
  const [chartString, setChartString] = useState("");
  const [termId, setTermId] = useState(currentTermId ?? termOptions[0]?.id ?? "");
  const [rapportName, setRapportName] = useState("");
  const isGlType = fundingType === "DALI_GL" || fundingType === "TRANSFER_GL";
  const isPtaeoType = fundingType === "DALI_PTAEO" || fundingType === "OTHER_PTAEO";
  const ledgerOn = useFeatureFlag("chart-string-ledger");
  const labLines = useLabLines(ledgerOn && adding && isGlType);
  const check = useLedgerCheck(chartString, ledgerOn && adding);
  const paysFor = chartString.toUpperCase().startsWith(LAB_GL_PREFIX) ? chartString.slice(LAB_GL_PREFIX.length) : "";
  const loudTerms = new Set(upcomingTermIds(termOptions, currentTermId));

  const openForm = (prefill: { termId?: string; chartString?: string } = {}) => {
    setFundingType("");
    setChartString(prefill.chartString ?? "");
    setTermId(prefill.termId ?? currentTermId ?? termOptions[0]?.id ?? "");
    setRapportName("");
    setAdding(true);
  };

  const busy = fetcher.state !== "idle";
  const error = fetcher.data?.error;
  const warnings = fetcher.data?.chartStringWarnings ?? [];

  const current = chartStrings.filter((r) => r.isCurrent);
  const superseded = chartStrings.filter((r) => !r.isCurrent);

  // Close the add form once a save lands, but keep any warnings visible.
  if (adding && fetcher.state === "idle" && fetcher.data?.ok) {
    setAdding(false);
  }

  return (
    <div className="flex flex-col gap-3">
      {current.length === 0 && (
        <p className="text-sm text-os-grey">
          No chart string recorded. Projects without one inherit the lab
          default for the term.
        </p>
      )}

      {current.map((row) => (
        <div
          key={row.id}
          className="flex flex-col gap-1 border-b border-os-container pb-3 last:border-0"
        >
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-sm font-medium text-foreground">
              {row.termCode}
            </span>
            <ChartString value={row.normalized} type={row.type} />
          </div>
          <RowSummary row={row} />
          {row.note && <span className="text-xs text-os-grey">{row.note}</span>}
          {ledgerOn && (
            <LedgerRowStatus
              ledger={row.ledger}
              normalized={row.normalized}
              loud={loudTerms.has(row.termId)}
              onUse={(value) => openForm({ termId: row.termId, chartString: value })}
            />
          )}
        </div>
      ))}

      {ledgerOn &&
        missingTerms(chartStrings, termOptions, currentTermId).map((m) => (
          <div key={m.termId} className="flex flex-col gap-1 border-b border-os-container pb-3 last:border-0">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm font-medium text-foreground">{m.termCode}</span>
            </div>
            <span className="text-xs text-os-grey">
              No {m.termCode} string. This project had its own in {m.lastCode}.
            </span>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Pill size="sm" dot="warning">
                Charges the lab GL
              </Pill>
              <button
                type="button"
                className="font-semibold text-os-accent-ink hover:underline"
                onClick={() => openForm({ termId: m.termId })}
              >
                Add {m.termCode} string
              </button>
            </div>
          </div>
        ))}

      {superseded.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="flex items-center gap-1.5 text-xs text-os-grey hover:text-foreground"
          >
            <History className="h-3.5 w-3.5" />
            {showHistory ? "Hide" : "Show"} {superseded.length} superseded
          </button>
          {showHistory && (
            <div className="mt-2 flex flex-col gap-2 border-l border-os-container pl-3">
              {superseded.map((row) => (
                <div key={row.id} className="flex flex-col gap-0.5 opacity-60">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-xs">{row.termCode}</span>
                    <ChartString value={row.normalized} type={row.type} />
                  </div>
                  <RowSummary row={row} />
                  {row.supersedeReason && (
                    <span className="text-xs italic text-os-grey">
                      {row.supersedeReason}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {error && (
        <p className="flex items-start gap-1.5 text-xs text-destructive">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      )}
      {warnings.length > 0 && (
        <div className="flex flex-col gap-1">
          {warnings.map((w) => (
            <p key={w} className="flex items-start gap-1.5 text-xs text-os-amber">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {w}
            </p>
          ))}
        </div>
      )}

      {!adding ? (
        <button
          type="button"
          onClick={() => openForm()}
          className="flex items-center gap-1.5 self-start text-xs text-os-grey hover:text-foreground touch:min-h-[40px]"
        >
          <Plus className="h-3.5 w-3.5" />
          Add a chart string
        </button>
      ) : (
        <fetcher.Form method="post" className="flex flex-col gap-2">
          <input type="hidden" name="intent" value="chart-string" />

          <label className="flex flex-col gap-1">
            <span className="text-xs text-os-grey">Term</span>
            <Select
              name="termId"
              value={termId}
              onChange={setTermId}
              options={termOptions.map((t) => ({ value: t.id, label: t.code }))}
              required
            />
          </label>

          {/* Type first: it decides what the string should look like, and for
              the two GL types it fills the string in. */}
          <label className="flex flex-col gap-1">
            <span className="text-xs text-os-grey">Project type</span>
            {/* GL vs PTAEO is the string's format and the validator reads it
                off the shape — asking for it again is how a PTAEO ended up
                labelled GL. This asks only how the work is paid for. */}
            <Select
              name="fundingType"
              value={fundingType}
              onChange={(v) => {
                setFundingType(v);
                setChartString((cur) => chartStringForFundingType(cur, (v || null) as ProjectFundingType | null));
              }}
              options={[
                { value: "", label: "Not set" },
                ...PROJECT_FUNDING_TYPES.map((t) => ({ value: t, label: PROJECT_FUNDING_TYPE_LABELS[t] })),
              ]}
            />
          </label>

          {ledgerOn && isPtaeoType && (
            <div className="flex flex-col gap-1">
              <span className="text-xs text-os-grey">Grant</span>
              <GrantPicker
                onPick={(g) => {
                  setChartString(`${g.pta}.XXXXX.${g.org}`);
                  setRapportName((cur) => cur || g.projectName);
                }}
              />
            </div>
          )}

          {ledgerOn && isGlType && labLines.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="text-xs text-os-grey">Pays for</span>
              <PaysForSelect
                lines={labLines}
                value={paysFor}
                onChange={(code) => setChartString(`${LAB_GL_PREFIX}${code}`)}
              />
            </div>
          )}

          <label className="flex flex-col gap-1">
            <span className="flex items-center gap-1.5 text-xs text-os-grey">
              Chart string
              <InfoTip content="GL is entity.org.funding.activity.subactivity. PTAEO is project.task.award.expenditure-type.org, and XXXXX in the expenditure type is expected because each charge sets its own." />
            </span>
            <TextInput
              name="chartString"
              value={chartString}
              onChange={(e) => setChartString(e.target.value)}
              mono
              placeholder="523241.5000.B04662.XXXXX.330"
              required
            />
          </label>

          {ledgerOn && check && <LedgerCard check={check} onUse={setChartString} />}

          <div className="grid gap-2 sm:grid-cols-2">
            <TextInput name="fpNumber" placeholder="FP number" />
            <TextInput name="awardId" placeholder="Award (AWD…)" />
          </div>
          <TextInput
            name="rapportName"
            value={rapportName}
            onChange={(e) => setRapportName(e.target.value)}
            placeholder="RAPPORT title, if it differs from the project name"
          />
          {current.length > 0 && (
            <TextInput
              name="supersedeReason"
              placeholder="Why this replaces the current one"
            />
          )}
          <TextInput name="note" placeholder="Note (optional)" />

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-os-input bg-os-accent px-3 py-2 text-sm text-os-bg disabled:opacity-50"
            >
              {busy ? "Saving…" : "Save"}
            </button>
            <button
              type="button"
              onClick={() => setAdding(false)}
              className="rounded-os-input border border-os-container px-3 py-2 text-sm text-os-grey"
            >
              Cancel
            </button>
          </div>
        </fetcher.Form>
      )}
    </div>
  );
}

export const CHART_STRING_PANEL_ICON = Info;
