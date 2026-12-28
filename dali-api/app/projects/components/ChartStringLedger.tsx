import type { StatusMeaning } from "~/lib/status-meaning";
import { useEffect, useRef, useState } from "react";
import { Pill } from "~/components/ui/Pill";
import { Button } from "~/components/ui/Button";
import { Combobox, Select } from "~/components/ui/floating";
import { parseChartString } from "~/lib/chart-string";
import {
  formatAwardEnd,
  grantStatus,
  grantTone,
  hasEnded,
  type GrantRow,
  type LedgerCheck,
  type LedgerStatus,
  type LedgerSummary,
} from "~/lib/chart-string-ledger";

export type LedgerRowView = {
  status: LedgerStatus | null;
  checkedAt: string | null;
  summary: LedgerSummary | null;
};

export type LabLine = { code: string; name: string };

function StatusPill({ tone, children }: { tone: StatusMeaning; children: string }) {
  return (
    <Pill dot={tone}>
      {children}
    </Pill>
  );
}

export function grantLine(g: GrantRow, now = new Date()): string {
  return [g.projectName, g.sponsor, formatAwardEnd(g.awardEnd, now)].filter(Boolean).join(" · ");
}

export function summaryPill(summary: LedgerSummary): { tone: StatusMeaning; label: string } {
  if (summary.kind === "GL") return summary.legal ? { tone: "done", label: "Valid" } : { tone: "unset", label: "Turned off" };
  if (!summary.found || !summary.grant) return { tone: "unset", label: "Not in Dartmouth yet" };
  const status = grantStatus(summary.grant.projectStatus, summary.grant.awardStatus);
  return { tone: grantTone(status), label: status };
}

/** The card under the chart string field while adding one. */
export function LedgerCard({ check, onUse }: { check: LedgerCheck; onUse: (value: string) => void }) {
  if (check.status === "unavailable" || !check.summary) {
    return (
      <div className="rounded-os-card bg-card p-4 text-sm text-muted-foreground border border-border">
        Dartmouth's ledger didn't answer. The string can still be saved, and it is checked again each day.
      </div>
    );
  }
  const s = check.summary;
  const pill = summaryPill(s);
  const now = new Date();
  return (
    <div className="flex flex-col gap-3 rounded-os-card bg-card p-4 border border-border" data-testid="ledger-card">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-bold text-foreground">
          {s.kind === "GL" ? s.description ?? "General ledger line" : s.grant ? s.grant.projectName : "This grant"}
        </span>
        <StatusPill tone={pill.tone}>{pill.label}</StatusPill>
      </div>
      {s.kind === "PTAEO" && s.grant && (
        <dl className="grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">Award</dt>
          <dd className="text-foreground">
            {[s.grant.awardNumber, formatAwardEnd(s.grant.awardEnd, now)].filter(Boolean).join(" · ")}
          </dd>
          <dt className="text-muted-foreground">Org</dt>
          <dd className="text-foreground">{[s.grant.org, s.grant.orgName].filter(Boolean).join(" ")}</dd>
          {s.grant.sponsor && (
            <>
              <dt className="text-muted-foreground">Sponsor</dt>
              <dd className="text-foreground">{s.grant.sponsor}</dd>
            </>
          )}
          {s.payrollOk !== null && (
            <>
              <dt className="text-muted-foreground">Payroll</dt>
              <dd className={s.payrollOk ? "text-foreground" : "font-semibold text-os-amber"}>
                {s.payrollOk
                  ? "Accepted"
                  : hasEnded(s.grant.awardEnd, now)
                    ? "Not accepted, the award has ended"
                    : `Not accepted. ${s.payrollSays ?? ""}`.trim()}
              </dd>
            </>
          )}
        </dl>
      )}
      {s.kind === "PTAEO" && !s.found && (
        <p className="text-sm text-muted-foreground">
          New awards appear after OSP sets them up. Admin gets a notification when this one does.
        </p>
      )}
      {s.kind === "GL" && !s.legal && (
        <dl className="grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-1.5 text-sm">
          {s.reason && (
            <>
              <dt className="text-muted-foreground">Why</dt>
              <dd className="text-foreground">{s.reason}</dd>
            </>
          )}
          {s.dartmouthSays && (
            <>
              <dt className="text-muted-foreground">Dartmouth says</dt>
              <dd className="italic text-muted-foreground">{s.dartmouthSays}</dd>
            </>
          )}
        </dl>
      )}
      {s.suggestion && (
        <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
          <span className="min-w-0 break-all font-mono text-xs text-foreground">{s.suggestion}</span>
          <Button type="button" variant="secondary" onClick={() => onUse(s.suggestion as string)}>
            Use this string
          </Button>
        </div>
      )}
      {check.status === "warning" && (
        <p className="border-t border-border pt-3 text-sm text-muted-foreground">
          It can still be saved as typed, for example while Dartmouth is about to open it.
        </p>
      )}
    </div>
  );
}

/** The status line under a saved row. Past terms stay quiet: text, no pill. */
export function LedgerRowStatus({
  ledger,
  normalized,
  loud,
  onUse,
}: {
  ledger: LedgerRowView | undefined;
  normalized: string;
  loud: boolean;
  onUse: (value: string) => void;
}) {
  const damaged = parseChartString(normalized).errors.length > 0;
  const s = ledger?.summary ?? null;
  if (damaged) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <StatusPill tone="stopped">Not valid</StatusPill>
        {s?.suggestion && s.kind === "PTAEO" && s.grant && (
          <>
            <span className="text-muted-foreground">
              Dartmouth has {s.suggestion.split(".").slice(0, 3).join(".")}, {s.grant.projectName}.
            </span>
            <button type="button" className="font-semibold text-os-accent-ink hover:underline" onClick={() => onUse(s.suggestion as string)}>
              Use it
            </button>
          </>
        )}
      </div>
    );
  }
  if (!ledger?.status) return null;
  if (ledger.status === "unavailable" && !s) {
    return <span className="text-xs text-os-muted">Not checked yet. Dartmouth's ledger didn't answer.</span>;
  }
  if (!s) return null;
  const text =
    s.kind === "GL"
      ? s.legal
        ? s.description
        : s.reason ?? s.dartmouthSays
      : s.grant
        ? grantLine(s.grant)
        : "New awards appear after OSP sets them up.";
  if (!loud) return text ? <span className="text-xs text-muted-foreground">{text}</span> : null;
  const pill = summaryPill(s);
  const payrollOff = s.kind === "PTAEO" && s.payrollOk === false;
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <StatusPill tone={payrollOff && pill.tone === "active" ? "waiting" : pill.tone}>{pill.label}</StatusPill>
      {text && <span className="text-muted-foreground">{text}</span>}
      {payrollOff && <span className="text-os-amber">Payroll not accepted</span>}
    </div>
  );
}

function useDebounced<T>(value: T, ms: number): T {
  const [out, setOut] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setOut(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return out;
}

async function getJson<T>(url: string, signal: AbortSignal): Promise<T | null> {
  try {
    const res = await fetch(url, { signal, headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/** Live ledger check for what is in the field, after typing pauses. */
export function useLedgerCheck(value: string, enabled: boolean): LedgerCheck | null {
  const debounced = useDebounced(value.trim(), 400);
  const [check, setCheck] = useState<LedgerCheck | null>(null);
  useEffect(() => {
    setCheck(null);
    if (!enabled || debounced.length < 10) return;
    const ctrl = new AbortController();
    void getJson<{ check: LedgerCheck | null }>(`/api/chart-strings/check?s=${encodeURIComponent(debounced)}`, ctrl.signal).then(
      (body) => {
        if (!ctrl.signal.aborted) setCheck(body?.check ?? null);
      },
    );
    return () => ctrl.abort();
  }, [debounced, enabled]);
  return check;
}

export function GrantPicker({ onPick }: { onPick: (grant: GrantRow) => void }) {
  const [query, setQuery] = useState("");
  const debounced = useDebounced(query.trim(), 300);
  const [grants, setGrants] = useState<GrantRow[]>([]);
  const [picked, setPicked] = useState("");
  const byPta = useRef(new Map<string, GrantRow>());

  useEffect(() => {
    const ctrl = new AbortController();
    void getJson<{ grants: GrantRow[] }>(
      `/api/chart-strings/grants${debounced.length >= 2 ? `?q=${encodeURIComponent(debounced)}` : ""}`,
      ctrl.signal,
    ).then((body) => {
      if (ctrl.signal.aborted || !body) return;
      for (const g of body.grants) byPta.current.set(g.pta, g);
      setGrants(body.grants);
    });
    return () => ctrl.abort();
  }, [debounced]);

  const options = grants.map((g) => ({ value: g.pta, label: `${g.projectName} ${g.pta} ${g.awardNumber} ${g.sponsor ?? ""}` }));
  const pickedGrant = byPta.current.get(picked);
  if (pickedGrant && !options.some((o) => o.value === picked)) {
    options.push({ value: picked, label: pickedGrant.projectName });
  }

  return (
    <Combobox
      value={picked}
      options={options}
      ariaLabel="Grant"
      placeholder="Grant name, project number or award"
      emptyLabel="No grant matches"
      filterLocally={false}
      onQueryChange={setQuery}
      displayValue={pickedGrant?.projectName}
      onChange={(pta) => {
        setPicked(pta);
        const g = byPta.current.get(pta);
        if (g) onPick(g);
      }}
      renderLabel={(option) => {
        const g = byPta.current.get(option.value);
        if (!g) return option.label;
        const status = grantStatus(g.projectStatus, g.awardStatus);
        const end = formatAwardEnd(g.awardEnd);
        return (
          <span className="flex w-full min-w-0 items-center gap-3">
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium text-foreground">{g.projectName}</span>
              <span className="truncate text-xs text-muted-foreground">
                <span className="font-mono">{g.pta}</span>
                {g.sponsor ? ` · ${g.sponsor}` : ""}
              </span>
            </span>
            <span className="flex shrink-0 flex-col items-end gap-0.5">
              <StatusPill tone={grantTone(status)}>{status}</StatusPill>
              {end && (
                <span className={status !== "Closed" && hasEnded(g.awardEnd) ? "text-xs text-os-amber" : "text-xs text-muted-foreground"}>{end}</span>
              )}
            </span>
          </span>
        );
      }}
    />
  );
}

export function useLabLines(enabled: boolean): LabLine[] {
  const [lines, setLines] = useState<LabLine[]>([]);
  useEffect(() => {
    if (!enabled) return;
    const ctrl = new AbortController();
    void getJson<{ lines: LabLine[] }>("/api/chart-strings/lab-lines", ctrl.signal).then((body) => {
      if (!ctrl.signal.aborted && body) setLines(body.lines);
    });
    return () => ctrl.abort();
  }, [enabled]);
  return lines;
}

export function PaysForSelect({
  lines,
  value,
  onChange,
}: {
  lines: LabLine[];
  value: string;
  onChange: (code: string) => void;
}) {
  return (
    <Select
      value={value}
      ariaLabel="Pays for"
      placeholder="Choose a line"
      options={lines.map((l) => ({ value: l.code, label: `${l.code} ${l.name}` }))}
      onChange={onChange}
    />
  );
}
