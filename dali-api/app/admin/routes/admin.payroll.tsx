import { formatDateShort } from "~/lib/display";
import { FetcherResult } from "~/components/FetcherResult";
import { useToast } from "~/components/ui/toast";
import { ReconcileEmpty } from "~/admin/components/AdminEmptyStates";
import { tabCrumb } from "~/lib/page-trails";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { Notice } from "~/components/ui/Notice";
import { SortableTh, type SortDir } from "~/components/ui/SortableTh";
import { Table } from "~/components/ui/Table";
import { PageTabRow } from "~/components/os-page";
import { PageTitle } from "~/components/PageTitle";
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { redirect, useFetcher, useLoaderData, useSearchParams, type ShouldRevalidateFunctionArgs } from "react-router";
import { skipClientOnlySearchChange } from "~/lib/should-revalidate";
import { FilterBar } from "~/components/FilterBar";
import { type TabItem } from "~/components/ui/Tabs";
import { useSearchParamChoice, useSearchParamState } from "~/hooks/useSearchParamState";
import type { Route } from "./+types/admin.payroll";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import { Building2, ChartColumn, FolderKanban, Hash, Table2, TriangleAlert, Wallet, type LucideIcon, Download, Upload, ChevronRight, StickyNote, Info, X } from "lucide-react";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isAdmin } from "~/lib/roles";
import { prisma } from "~/lib/db.server";
import {
  ChartStringValidationError,
  recordProjectChartString,
  resolveChartStringsForTerm,
} from "~/lib/chart-string.server";
import { resolveTermFilter } from "~/lib/terms";
import {
  getReconciliation,
  type ReconciliationResult,
  type TimesheetNoteView,
} from "~/admin/lib/payroll-reconcile.server";
import type { JobBreakdown } from "~/admin/lib/payroll-collation";
import { adminHandle } from "~/admin/adminNav";
import { Figure, Pill } from "~/admin/components/console-ui";
import { PayrollEmpty } from "~/admin/components/AdminEmptyStates";
import { TermPicker } from "~/components/TermPicker";
import { Modal, ModalHeader } from "~/components/Modal";
import { useOsChrome } from "~/components/os-chrome";
import { formatUsd } from "~/lib/money";
import { cn } from "~/lib/cn";
import { TextInput } from "~/components/ui/TextInput";
import { Tooltip as UiTooltip, InfoTip } from "~/components/ui/floating";
import { PayrollUploadModal } from "~/admin/components/PayrollUploadModal";
import { PayrollBudgetPanel } from "~/admin/components/PayrollBudgetPanel";
import { Button, buttonClasses } from "~/components/ui/Button";
import { IconButton, iconButtonClass } from "~/components/ui/IconButton";

const VIEW_LABELS = {
  summary: "Summary",
  "payroll-data": "Payroll data",
  projects: "Project summaries",
  "chart-strings": "Chart strings",
  discrepancies: "Discrepancies",
  external: "External",
  budget: "Budget",
};
type TabKey = keyof typeof VIEW_LABELS;
const VIEWS = Object.keys(VIEW_LABELS) as TabKey[];

export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return skipClientOnlySearchChange(args, ["term"]);
}

export const handle = adminHandle("reconcile", (params) => tabCrumb(params, "view", VIEW_LABELS, "summary"));

export const meta: Route.MetaFunction = () => [
  { title: "Reconcile · Admin · DALI OS" },
];

export type PeriodSummary = {
  id: string;
  name: string;
  termCode: string | null;
  entries: number;
  importedBy: string | null;
  importedAt: string | null;
};

export type MissingChartString = {
  projectId: string;
  name: string;
  /** The latest earlier term in which the project had its own string. */
  lastOwnTermCode: string;
};

export type ProjectChartString = {
  chartString: string;
  source: "project" | "labDefault" | "builtIn";
};

export type SetChartStringResult =
  | { ok: true; projectId: string; chartString: string; warnings: string[] }
  | { ok: false; projectId?: string; error: string };

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isAdmin(auth.user.sub))) return redirect("/admin/members");

  const termFilter = await resolveTermFilter(request);
  const { termId } = termFilter;

  if (!termId) {
    return {
      ...termFilter,
      reconciliation: null as ReconciliationResult | null,
      periods: [] as PeriodSummary[],
      missingChartStrings: [] as MissingChartString[],
      projectChartStrings: {} as Record<string, ProjectChartString>,
      isAdmin: true,
    };
  }

  const [reconciliation, periodRows, staffedRows] = await Promise.all([
    getReconciliation(termId),
    prisma.payPeriod.findMany({
      where: { termId },
      orderBy: { startDate: "asc" },
      select: {
        id: true,
        name: true,
        term: { select: { code: true } },
        _count: { select: { entries: true } },
        imports: {
          where: { kind: "Timesheet" },
          orderBy: { uploadedAt: "desc" },
          take: 1,
          select: {
            uploadedAt: true,
            uploadedBy: { select: { firstName: true, lastName: true } },
          },
        },
      },
    }),
    prisma.project.findMany({
      where: { assignments: { some: { termId } } },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);
  // Inheriting the lab default is right for projects on the lab GL and wrong
  // for a sponsored project whose string nobody re-entered for the new term,
  // so only projects that had their own string before count as missing.
  const resolved = await resolveChartStringsForTerm(
    termId,
    staffedRows.map((p) => p.id),
  );
  const missingChartStrings: MissingChartString[] = staffedRows.flatMap((p) => {
    const lastOwnTermCode = resolved.get(p.id)?.lastOwnTermCode;
    return lastOwnTermCode ? [{ projectId: p.id, name: p.name, lastOwnTermCode }] : [];
  });
  const projectChartStrings: Record<string, ProjectChartString> = {};
  for (const [id, r] of resolved) {
    projectChartStrings[id] = { chartString: r.normalized, source: r.source };
  }

  const periods: PeriodSummary[] = periodRows.map((p) => {
    const imp = p.imports[0];
    return {
      id: p.id,
      name: p.name,
      termCode: p.term?.code ?? null,
      entries: p._count.entries,
      importedBy: imp
        ? `${imp.uploadedBy.firstName} ${imp.uploadedBy.lastName}`.trim()
        : null,
      importedAt: imp ? imp.uploadedAt.toISOString() : null,
    };
  });

  return {
    ...termFilter,
    reconciliation,
    periods,
    missingChartStrings,
    projectChartStrings,
    isAdmin: true,
  };
}

// Sets this term's chart string for a staffed project from the warning
// banner. Goes through the same write path as the project page, which
// validates, supersedes and audit-logs.
export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isAdmin(auth.user.sub))) {
    return Response.json({ ok: false, error: "Forbidden" } satisfies SetChartStringResult, { status: 403 });
  }

  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (intent !== "set-chart-string") {
    return Response.json({ ok: false, error: "Unknown intent" } satisfies SetChartStringResult, { status: 400 });
  }
  const projectId = String(form.get("projectId") ?? "").trim();
  const termId = String(form.get("termId") ?? "").trim();
  const chartString = String(form.get("chartString") ?? "").trim();
  if (!projectId || !termId) {
    return Response.json(
      { ok: false, projectId, error: "Missing project or term." } satisfies SetChartStringResult,
      { status: 400 },
    );
  }
  if (!chartString) {
    return Response.json(
      { ok: false, projectId, error: "Chart string is required." } satisfies SetChartStringResult,
      { status: 400 },
    );
  }

  const staffed = await prisma.project.findFirst({
    where: { id: projectId, assignments: { some: { termId } } },
    select: { id: true },
  });
  if (!staffed) {
    return Response.json(
      { ok: false, projectId, error: "That project isn't staffed this term." } satisfies SetChartStringResult,
      { status: 404 },
    );
  }

  try {
    const result = await recordProjectChartString({
      projectId,
      termId,
      chartString,
      createdById: auth.user.sub,
      request,
    });
    return Response.json({
      ok: true,
      projectId,
      chartString: result.normalized,
      warnings: result.warnings.map((w) => w.message),
    } satisfies SetChartStringResult);
  } catch (err) {
    if (err instanceof ChartStringValidationError) {
      return Response.json(
        { ok: false, projectId, error: err.message } satisfies SetChartStringResult,
        { status: 400 },
      );
    }
    throw err;
  }
}


export default function PayrollReconcile() {
  const data = useLoaderData<typeof loader>();
  const { panel, bodyText } = useOsChrome();
  const [searchParams] = useSearchParams();
  const [tab] = useSearchParamChoice<TabKey>("view", VIEWS, "summary");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [chartWarningDismissed, setChartWarningDismissed] = useState(false);

  const toast = useToast();
  const [chartSaves, setChartSaves] = useState<ChartStringSave[]>([]);
  const [chartNotes, setChartNotes] = useState<(ChartStringSave & { warnings: string[] })[]>([]);
  const onChartStringSend = (save: ChartStringSave) =>
    setChartSaves((prev) => [...prev.filter((s) => chartStringKey(s) !== chartStringKey(save)), save]);
  const onChartStringResult = (save: ChartStringSave, result: SetChartStringResult) => {
    if (!result.ok) return;
    toast.success(`Chart string saved for ${save.projectName}.`);
    setChartNotes((prev) => [
      ...prev.filter((n) => chartStringKey(n) !== chartStringKey(save)),
      ...(result.warnings.length > 0 ? [{ ...save, warnings: result.warnings }] : []),
    ]);
  };

  const rec = data.reconciliation;
  const discrepancyCount = rec
    ? rec.discrepancies.assignedNoHours.length +
      rec.discrepancies.unassignedJobs.length +
      rec.discrepancies.rateMismatches.length +
      rec.discrepancies.unknownPersons.length
    : 0;

  const csvHref = (view: TabKey) =>
    `/admin/payroll.csv?view=${view}&term=${data.selected}`;

  const hasData =
    rec !== null &&
    (rec.summary.totalHours > 0 || rec.summary.totalPay > 0);

  const viewHref = (view: TabKey) => {
    const next = new URLSearchParams(searchParams);
    if (view === "summary") next.delete("view");
    else next.set("view", view);
    return `?${next}`;
  };
  const view = (key: TabKey, icon: LucideIcon, rest: Partial<TabItem> = {}): TabItem => ({
    label: VIEW_LABELS[key],
    icon,
    href: viewHref(key),
    active: tab === key,
    ...rest,
  });

  return (
    <div className="flex flex-col gap-6">
      <PageTitle hidden>Reconcile</PageTitle>
      {hasData && (
        <PageTabRow
          label="Reconcile views"
          controls={[{ key: "import", label: "Import", icon: Upload, primary: true, onClick: () => setUploadOpen(true) }]}
          tabs={[
            view("summary", ChartColumn),
            view("payroll-data", Table2),
            view("projects", FolderKanban),
            view("chart-strings", Hash),
            view("discrepancies", TriangleAlert, { count: discrepancyCount, countTone: "warning" }),
            view("external", Building2),
            view("budget", Wallet),
          ]}
        />
      )}
      <FilterBar
        lead={<TermPicker terms={data.terms} selected={data.selected} />}
        columns={[]}
        end={
          <>
            <InfoTip content="Headline totals are DALI only. Hours on job IDs outside DALI show under External and don't count toward them." />
            {hasData && (
              <a href={csvHref(tab)} download data-discover="false" className={buttonClasses("secondary")}>
                <Download className="size-icon" aria-hidden /> Export CSV
              </a>
            )}
          </>
        }
      />

      {chartSaves.map((save) => (
        <FetcherResult<SetChartStringResult>
          key={chartStringKey(save)}
          fetcherKey={chartStringKey(save)}
          onResult={(result) => onChartStringResult(save, result)}
        />
      ))}
      {chartNotes
        .filter((note) => note.termId === data.selected)
        .map((note) => (
          <Notice
            key={chartStringKey(note)}
            tone="warning"
            onClose={() => setChartNotes((prev) => prev.filter((n) => n !== note))}
          >
            <span className="font-semibold">{note.projectName}:</span> {note.warnings.join(" ")}
          </Notice>
        ))}

      {data.missingChartStrings.length > 0 && !chartWarningDismissed && data.selected && (
        <ChartStringWarning
          projects={data.missingChartStrings}
          termId={data.selected}
          onDismiss={() => setChartWarningDismissed(true)}
          onSend={onChartStringSend}
        />
      )}

      {!hasData ? (
        <ReconcileEmpty onUpload={() => setUploadOpen(true)} />
      ) : (
        <>
          <FiguresPanel rec={rec!} periods={data.periods} />

          <div>
              {tab === "summary" && <SummaryPanel rec={rec!} periods={data.periods} />}
              {tab === "payroll-data" && <PayrollDataPanel rec={rec!} />}
              {tab === "projects" && (
                <ProjectsPanel
                  rec={rec!}
                  chartStrings={data.projectChartStrings}
                  missing={data.missingChartStrings}
                  termId={data.selected}
                  onSend={onChartStringSend}
                />
              )}
              {tab === "chart-strings" && <ChartStringsPanel rec={rec!} />}
              {tab === "discrepancies" && <DiscrepanciesPanel rec={rec!} />}
              {tab === "external" && <ExternalPanel rec={rec!} />}
              {tab === "budget" && <PayrollBudgetPanel term={data.selected} />}
          </div>
        </>
      )}

      <PayrollUploadModal open={uploadOpen} onClose={() => setUploadOpen(false)} />
    </div>
  );
}

// ─── Figures ─────────────────────────────────────────────────────────────────

function FiguresPanel({ rec, periods }: { rec: ReconciliationResult; periods: PeriodSummary[] }) {
  const { panel } = useOsChrome();
  const { summary } = rec;
  const lastImport = periods
    .filter((p) => p.importedAt)
    .sort((a, b) => (a.importedAt! < b.importedAt! ? 1 : -1))[0];
  const entries = periods.reduce((s, p) => s + p.entries, 0);

  return (
    <section
      aria-label="Totals"
      className={cn(panel, "grid gap-6 p-6 sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,1.4fr)]")}
    >
      <Figure size="lg" label="DALI hours" value={summary.daliHours.toLocaleString()} />
      <Figure size="lg" label="DALI payroll" value={formatUsd(summary.daliPay)} />
      <Figure
        size="lg"
        label="Students paid"
        value={summary.daliStudentCount.toLocaleString()}
        detail={`Median ${formatUsd(summary.medianPay)}`}
      />
      <Figure
        size="lg"
        label="External (excluded)"
        value={<span className="text-muted-foreground">{formatUsd(summary.externalPay)}</span>}
        detail={`${summary.externalHours.toLocaleString()} hrs`}
      />
      <div className="flex flex-col justify-center gap-2 text-sm lg:border-l lg:border-border lg:pl-6">
        <p className="font-mono text-xs text-muted-foreground">
          <span className="text-foreground">DALI {formatUsd(summary.daliPay)}</span>
          {" + "}External {formatUsd(summary.externalPay)}
          {" = CSV total "}
          <span className="text-foreground">{formatUsd(summary.totalPay)}</span>
        </p>
        <p className="text-xs text-os-muted">
          {periods.length} pay period{periods.length === 1 ? "" : "s"} · {entries.toLocaleString()} entries
          {lastImport && (
            <>
              {" · "}Last import by {lastImport.importedBy ?? "unknown"},{" "}
              {formatDateShort(lastImport.importedAt!)}
            </>
          )}
        </p>
      </div>
    </section>
  );
}

// ─── Chart-string warning + inline entry ─────────────────────────────────────

type ChartStringSave = { projectId: string; projectName: string; termId: string };

const chartStringKey = (save: { projectId: string; termId: string }) => `chart-string:${save.termId}:${save.projectId}`;

function ChartStringWarning({
  projects,
  termId,
  onDismiss,
  onSend,
}: {
  projects: MissingChartString[];
  termId: string;
  onDismiss: () => void;
  onSend: (save: ChartStringSave) => void;
}) {
  return (
    <Notice
      tone="warning"
      role="alert"
      className="items-start"
      action={
        <IconButton label="Dismiss chart string warning" icon={X} onClick={onDismiss} />
      }
    >
        <p className="font-semibold">
          {projects.length} staffed project{projects.length === 1 ? "" : "s"} with no chart string this term
        </p>
        <p className="mt-0.5">
          {projects.length === 1 ? "It" : "They"} had {projects.length === 1 ? "its own" : "their own"} in an
          earlier term and {projects.length === 1 ? "is" : "are"} now charging the lab default. Export still works.
          If the default is wrong, add this term's string.
        </p>
        <ul className="mt-3 flex flex-col gap-2">
          {projects.map((p) => (
            <li key={p.projectId} className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="font-semibold text-foreground">{p.name}</span>
              <span className="text-xs text-muted-foreground">Last own string in {p.lastOwnTermCode}</span>
              <ChartStringEntry projectId={p.projectId} projectName={p.name} termId={termId} onSend={onSend} />
            </li>
          ))}
        </ul>
    </Notice>
  );
}

function ChartStringEntry({
  projectId,
  projectName,
  termId,
  onSend,
}: ChartStringSave & { onSend: (save: ChartStringSave) => void }) {
  const fetcher = useFetcher<SetChartStringResult>({ key: chartStringKey({ projectId, termId }) });
  const [editing, setEditing] = useState(false);
  const saving = fetcher.state !== "idle";
  const result = fetcher.data;

  useEffect(() => {
    if (fetcher.state === "idle" && result?.ok) setEditing(false);
  }, [fetcher.state, result]);

  if (result?.ok && !editing) {
    return (
      <span className="inline-flex flex-wrap items-center gap-2 text-xs">
        <Pill tone="ok">Saved</Pill>
        <span className="font-mono text-foreground">{result.chartString}</span>
        {result.warnings.length > 0 && <span className="text-os-amber">{result.warnings.join(" ")}</span>}
      </span>
    );
  }

  if (!editing) {
    return (
      <button type="button" onClick={() => setEditing(true)} className="transition-opacity hover:opacity-80">
        <Pill tone="warn">Missing · Add</Pill>
      </button>
    );
  }

  return (
    <fetcher.Form
      method="post"
      className="flex flex-wrap items-center gap-2"
      onSubmit={() => onSend({ projectId, projectName, termId })}
    >
      <input type="hidden" name="intent" value="set-chart-string" />
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="termId" value={termId} />
      <TextInput
        size="sm"
        mono
        name="chartString"
        autoFocus
        required
        placeholder="Chart string"
        aria-label={`Chart string for ${projectName}`}
        className="w-60"
      />
      <Button variant="primary" type="submit" pending={saving}>
        Save
      </Button>
      <button type="button" onClick={() => setEditing(false)} className={buttonClasses("ghost")}>
        Cancel
      </button>
      {result && !result.ok && <span className="w-full text-xs text-destructive">{result.error}</span>}
    </fetcher.Form>
  );
}

// ─── Shared bits ─────────────────────────────────────────────────────────────


function PanelEmpty({ children }: { children: ReactNode }) {
  const { panel } = useOsChrome();
  return (
    <div className={panel}>
      <PayrollEmpty>{children}</PayrollEmpty>
    </div>
  );
}

function Footnote({ children }: { children: ReactNode }) {
  return <p className="text-xs text-os-muted">{children}</p>;
}

// ─── Summary ─────────────────────────────────────────────────────────────────

function SummaryPanel({
  rec,
  periods,
}: {
  rec: ReconciliationResult;
  periods: PeriodSummary[];
}) {
  const { panel, sectionTitle } = useOsChrome();

  const chartData = useMemo(
    () =>
      [...rec.projects]
        .sort((a, b) => b.totalHours - a.totalHours)
        .map((p) => ({ name: p.projectName, hours: p.totalHours })),
    [rec.projects],
  );

  return (
    <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <section className="flex flex-col gap-3">
        <h2 className={sectionTitle}>Pay periods</h2>
        <div className="overflow-hidden rounded-os-card border border-border bg-card">
          {periods.length === 0 ? (
            <PayrollEmpty title="No pay periods for this term">Hours show up here once members log time against a job.</PayrollEmpty>
          ) : (
            <Table dense card={false}>
              <thead>
                <tr>
                  <th>Period</th>
                  <th>Term</th>
                  <th className="text-right">Entries</th>
                  <th>Imported by</th>
                </tr>
              </thead>
              <tbody>
                {periods.map((p) => (
                  <tr key={p.id}>
                    <td className="font-semibold font-mono">{p.name}</td>
                    <td>{p.termCode ? <Pill>{p.termCode}</Pill> : "—"}</td>
                    <td className="text-right">{p.entries.toLocaleString()}</td>
                    <td>
                      {p.importedBy ?? "—"}
                      {p.importedAt && (
                        <span className="text-os-muted">
                          {" · "}
                          {formatDateShort(p.importedAt)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </div>
      </section>

      {chartData.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className={sectionTitle}>Hours by project</h2>
          <div className={cn(panel, "p-5")}>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} layout="vertical" margin={{ left: 12, right: 16, top: 4, bottom: 4 }}>
                  <CartesianGrid horizontal={false} stroke="var(--color-os-container)" />
                  <XAxis type="number" tick={{ fontSize: 12, fill: "var(--color-os-muted)" }} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={140}
                    tick={{ fontSize: 12, fill: "var(--color-foreground)" }}
                  />
                  <Tooltip
                    cursor={{ fill: "var(--color-os-container)", opacity: 0.4 }}
                    contentStyle={{
                      backgroundColor: "var(--color-os-card)",
                      border: "1px solid var(--color-os-container)",
                      borderRadius: 10,
                      color: "var(--color-foreground)",
                    }}
                  />
                  <Bar dataKey="hours" fill="var(--color-os-accent)" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

// ─── Payroll Data ────────────────────────────────────────────────────────────

type SortKey = "name" | "hours" | "pay";

type FlatJob = JobBreakdown & { projects: string };

function PayrollDataPanel({ rec }: { rec: ReconciliationResult }) {
  const [query, setQuery] = useSearchParamState("q", { debounceMs: 300 });
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: "hours", dir: "desc" });
  const onSort = (key: SortKey) =>
    setSort((cur) => ({ key, dir: cur.key === key ? (cur.dir === "asc" ? "desc" : "asc") : key === "name" ? "asc" : "desc" }));
  const [notesFor, setNotesFor] = useState<FlatJob | null>(null);

  const notesByJobKey = rec.notesByJobKey;
  const notesForJob = (j: { netId: string; jobId: string }): TimesheetNoteView[] =>
    notesByJobKey[`${j.netId}::${j.jobId}`] ?? [];

  const jobs = useMemo<FlatJob[]>(() => {
    const flat: FlatJob[] = [];
    for (const p of rec.projects) {
      for (const j of p.jobs) {
        flat.push({ ...j, projects: p.projectName });
      }
    }
    for (const j of rec.core.jobs) flat.push({ ...j, projects: "Core" });
    for (const j of rec.instructor.jobs) flat.push({ ...j, projects: "Instructor" });
    return flat;
  }, [rec]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? jobs.filter(
          (j) =>
            j.name.toLowerCase().includes(q) ||
            j.netId.toLowerCase().includes(q) ||
            j.jobId.toLowerCase().includes(q),
        )
      : jobs;
    return [...filtered].sort((a, b) => {
      const by = sort.key === "name" ? a.name.localeCompare(b.name) : sort.key === "hours" ? a.hours - b.hours : a.pay - b.pay;
      return sort.dir === "asc" ? by : -by;
    });
  }, [jobs, query, sort]);

  if (jobs.length === 0) {
    return <PanelEmpty>Hours matched to a staffed student show up here. Check Discrepancies for the rest.</PanelEmpty>;
  }

  return (
    <div className="flex flex-col gap-3">
      <FilterBar search={{ value: query, onChange: setQuery, placeholder: "Search students" }} columns={[]} />
      <Table dense minWidth={760}>
          <thead>
            <tr>
              <SortableTh label="Student" sortKey="name" sort={sort} onSort={onSort} />
              <th>NetID</th>
              <th>Job</th>
              <th>Project(s)</th>
              <SortableTh label="Hours" sortKey="hours" sort={sort} onSort={onSort} className="text-right" />
              <SortableTh label="Earnings" sortKey="pay" sort={sort} onSort={onSort} className="text-right" />
              <th className="text-right">Notes</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={7}>
                  <NoResults title="No rows match" onClear={() => setQuery("")} />
                </td>
              </tr>
            )}
            {rows.map((j, i) => {
              const count = notesForJob(j).length;
              return (
                <tr key={`${j.netId}-${j.jobId}-${i}`}>
                  <td className="font-semibold">{j.name}</td>
                  <td className="font-mono">{j.netId}</td>
                  <td>
                    <span className="font-mono text-xs text-foreground">{j.jobId}</span> {j.jobTitle}
                  </td>
                  <td>
                    {j.projects}
                    {j.sharedWith.length > 0 && (
                      <Pill className="ml-1.5">Shared: {j.sharedWith.join(", ")}</Pill>
                    )}
                  </td>
                  <td className="text-right">{j.hours.toLocaleString()}</td>
                  <td className="text-right">{formatUsd(j.pay)}</td>
                  <td className="text-right">
                    <UiTooltip content={count > 0 ? `${count} note${count === 1 ? "" : "s"}` : "No notes"}>
                      <button
                        type="button"
                        onClick={() => setNotesFor(j)}
                        aria-label={`View notes for ${j.name}`}
                        className={iconButtonClass("sm", cn("w-auto min-w-[28px] gap-1 px-1.5", count > 0 ? "text-os-accent-ink" : "text-os-muted"))}
                      >
                        <StickyNote className="size-icon" />
                        {count > 0 && <span className="text-xs font-bold tabular-nums">{count}</span>}
                      </button>
                    </UiTooltip>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      <Footnote>
        Earnings come from the timesheet. The assignment wage is shown for reference only.
      </Footnote>

      <NotesModal job={notesFor} notes={notesFor ? notesForJob(notesFor) : []} onClose={() => setNotesFor(null)} />
    </div>
  );
}

function NotesModal({
  job,
  notes,
  onClose,
}: {
  job: FlatJob | null;
  notes: TimesheetNoteView[];
  onClose: () => void;
}) {
  return (
    <Modal open={job !== null} onClose={onClose} labelledBy="notes-modal-title">
      <ModalHeader
        titleId="notes-modal-title"
        title="Notes"
        subtitle={job ? `${job.name} · ${job.jobId}` : undefined}
        onClose={onClose}
      />
      {notes.length === 0 ? (
        <p className="text-sm text-muted-foreground">No notes recorded for this person and job.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {notes.map((n, i) => (
            <li key={i} className="rounded-os-item bg-popover px-3.5 py-3 text-sm border border-border">
              <p className="whitespace-pre-wrap text-foreground">{n.note}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-os-muted">
                <span className="font-mono">{n.payPeriodName}</span>
                {n.validatedChartstring && <span className="font-mono">· {n.validatedChartstring}</span>}
                {n.linkToTimesheet && (
                  <a
                    href={n.linkToTimesheet}
                    target="_blank"
                    rel="noreferrer"
                    className="text-os-accent-ink underline hover:text-os-accent-hover"
                  >
                    Timesheet
                  </a>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

// ─── Project Summaries ───────────────────────────────────────────────────────

function ProjectsPanel({
  rec,
  chartStrings,
  missing,
  termId,
  onSend,
}: {
  rec: ReconciliationResult;
  chartStrings: Record<string, ProjectChartString>;
  missing: MissingChartString[];
  termId: string;
  onSend: (save: ChartStringSave) => void;
}) {
  const projects = [...rec.projects].sort((a, b) => b.totalHours - a.totalHours);
  const missingIds = new Set(missing.map((m) => m.projectId));
  const totalStudents = new Set(projects.flatMap((p) => p.jobs.map((j) => j.netId))).size;
  const totalHours = projects.reduce((s, p) => s + p.totalHours, 0);
  const totalShared = projects.reduce((s, p) => s + p.sharedHours, 0);
  const totalPay = projects.reduce((s, p) => s + p.totalPay, 0);

  if (projects.length === 0) {
    return (
      <PanelEmpty>
        No hours on a project this term. Hours may be on Core, Instructor or External instead.
      </PanelEmpty>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <Table dense minWidth={760}>
          <thead>
            <tr>
              <th>Project</th>
              <th>Chart string</th>
              <th className="text-right">Students</th>
              <th className="text-right">Hours</th>
              <th className="text-right">Of which shared</th>
              <th className="text-right">Earnings</th>
            </tr>
          </thead>
          <tbody>
            {projects.map((p) => {
              const students = new Set(p.jobs.map((j) => j.netId)).size;
              const cs = chartStrings[p.projectId];
              return (
                <tr key={p.projectId}>
                  <td className="font-semibold">{p.projectName}</td>
                  <td>
                    {missingIds.has(p.projectId) && termId ? (
                      <ChartStringEntry projectId={p.projectId} projectName={p.projectName} termId={termId} onSend={onSend} />
                    ) : cs ? (
                      <span className="inline-flex items-center gap-2">
                        <span className="font-mono text-xs">{cs.chartString}</span>
                        {cs.source !== "project" && <span className="text-xs text-os-muted">Lab default</span>}
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="text-right">{students}</td>
                  <td className="text-right">{p.totalHours.toLocaleString()}</td>
                  <td className="text-right">{p.sharedHours.toLocaleString()}</td>
                  <td className="text-right">{formatUsd(p.totalPay)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td className="font-semibold" colSpan={2}>
                Grand total (DALI projects)
              </td>
              <td className="text-right font-semibold">{totalStudents}</td>
              <td className="text-right font-semibold">{totalHours.toLocaleString()}</td>
              <td className="text-right font-semibold">{totalShared.toLocaleString()}</td>
              <td className="text-right font-semibold">{formatUsd(totalPay)}</td>
            </tr>
          </tfoot>
        </Table>
      <Footnote>
        A person on several projects counts full hours on each, never divided. "Of which shared" counts those hours.
        Core and Instructor hours are not project attributed.
      </Footnote>
    </div>
  );
}

// ─── Chart Strings ───────────────────────────────────────────────────────────

function ChartStringsPanel({ rec }: { rec: ReconciliationResult }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (cs: string) => {
    const next = new Set(open);
    if (next.has(cs)) next.delete(cs);
    else next.add(cs);
    setOpen(next);
  };

  if (rec.chartStrings.length === 0) {
    return <PanelEmpty>No chart strings charged this term.</PanelEmpty>;
  }

  return (
    <div className="flex flex-col gap-3">
      <Table dense minWidth={640}>
          <thead>
            <tr>
              <th className="w-10">
                <span className="sr-only">Expand</span>
              </th>
              <th>
                <span className="inline-flex items-center gap-1">
                  Chart string
                  <InfoTip content="The Dartmouth financial account code (oracle chart string) that payroll charges are posted to for each project." />
                </span>
              </th>
              <th>Project</th>
              <th className="text-right">Hours</th>
              <th className="text-right">Earnings</th>
            </tr>
          </thead>
          <tbody>
            {rec.chartStrings.map((cs) => {
              const isOpen = open.has(cs.chartString);
              return (
                <Fragment key={cs.chartString}>
                  <tr className="cursor-pointer" onClick={() => toggle(cs.chartString)}>
                    <td>
                      <IconButton
                        label={isOpen ? "Collapse" : "Expand"}
                        icon={ChevronRight}
                        iconClassName={cn("transition-transform", isOpen && "rotate-90")}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggle(cs.chartString);
                        }}
                        aria-expanded={isOpen}
                      />
                    </td>
                    <td className="font-semibold font-mono">{cs.chartString}</td>
                    <td>
                      {cs.projects.length === 0 ? (
                        <Pill tone="idle">No project</Pill>
                      ) : (
                        <>
                          {cs.projects.map((p) => p.name).join(", ")}
                          {cs.ambiguousProject && (
                            <Pill tone="warn" className="ml-1.5">
                              Ambiguous
                            </Pill>
                          )}
                        </>
                      )}
                    </td>
                    <td className="text-right">{cs.totalHours.toLocaleString()}</td>
                    <td className="text-right">{formatUsd(cs.totalPay)}</td>
                  </tr>
                  {isOpen && (
                    <tr>
                      <td colSpan={5}>
                        <Table dense card={false}>
                          <thead>
                            <tr>
                              <th>Student</th>
                              <th>NetID</th>
                              <th className="text-right">Hours</th>
                              <th className="text-right">Earnings</th>
                            </tr>
                          </thead>
                          <tbody>
                            {cs.students.map((s) => (
                              <tr key={s.netId}>
                                <td className="font-semibold">{s.name}</td>
                                <td className="font-mono">{s.netId}</td>
                                <td className="text-right">{s.hours.toLocaleString()}</td>
                                <td className="text-right">{formatUsd(s.pay)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </Table>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </Table>
      <Footnote>
        Grouped by the chart string that was charged. The first part of a chart string can change, so it is ignored when
        matching a project.
      </Footnote>
    </div>
  );
}

// ─── Discrepancies ───────────────────────────────────────────────────────────

function DiscrepanciesPanel({ rec }: { rec: ReconciliationResult }) {
  const d = rec.discrepancies;
  const total =
    d.assignedNoHours.length + d.unassignedJobs.length + d.rateMismatches.length + d.unknownPersons.length;

  if (total === 0) {
    return <PanelEmpty>No discrepancies for this term. Actuals reconcile cleanly against staffing.</PanelEmpty>;
  }

  return (
    <div className="flex flex-col gap-6">
      <DiscCard title="Assigned, but no hours" count={d.assignedNoHours.length}>
        <Table dense card={false}>
          <thead>
            <tr>
              <th>Student</th>
              <th>Project</th>
            </tr>
          </thead>
          <tbody>
            {d.assignedNoHours.map((x, i) => (
              <tr key={`${x.netId}-${i}`}>
                <td className="font-semibold">{x.name}</td>
                <td>{x.projectName}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </DiscCard>

      <DiscCard title="DALI job with no matching assignment" count={d.unassignedJobs.length}>
        <Table dense card={false} minWidth={640}>
          <thead>
            <tr>
              <th>Student</th>
              <th>NetID</th>
              <th>Job</th>
              <th className="text-right">Hours</th>
              <th>Inferred project</th>
            </tr>
          </thead>
          <tbody>
            {d.unassignedJobs.map((x, i) => (
              <tr key={`${x.netId}-${i}`}>
                <td className="font-semibold">{x.name}</td>
                <td className="font-mono">{x.netId}</td>
                <td className="font-mono">{x.jobId}</td>
                <td className="text-right">{x.hours.toLocaleString()}</td>
                <td>{x.inferredProjectName ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      </DiscCard>

      <DiscCard
        title="Rate mismatch"
        count={d.rateMismatches.length}
        footer={
          <>
            <Info className="mt-0.5 size-icon-sm shrink-0" aria-hidden />
            Shown only for the active term. There is no wage history, so comparing past terms against today's lookup
            rates would show false mismatches.
          </>
        }
      >
        <Table dense card={false} minWidth={560}>
          <thead>
            <tr>
              <th>Student</th>
              <th>Job</th>
              <th className="text-right">Earnings</th>
              <th className="text-right">Expected</th>
              <th className="text-right">Difference</th>
            </tr>
          </thead>
          <tbody>
            {d.rateMismatches.map((x, i) => (
              <tr key={`${x.netId}-${i}`}>
                <td className="font-semibold">{x.name}</td>
                <td className="font-mono">{x.jobId}</td>
                <td className="text-right">{formatUsd(x.actualPay)}</td>
                <td className="text-right">{formatUsd(x.expectedPay)}</td>
                <td className={cn("text-right", x.difference < 0 && "font-semibold text-destructive")}>
                  {x.difference < 0 ? "−" : "+"}
                  {formatUsd(Math.abs(x.difference))}
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </DiscCard>

      <DiscCard title="Unknown person" count={d.unknownPersons.length}>
        <Table dense card={false} minWidth={640}>
          <thead>
            <tr>
              <th>NetID</th>
              <th>Name on timesheet</th>
              <th className="text-right">Hours</th>
              <th className="text-right">Earnings</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {d.unknownPersons.map((x, i) => (
              <tr key={`${x.netId}-${i}`}>
                <td className="font-semibold font-mono">{x.netId}</td>
                <td>{x.name}</td>
                <td className="text-right">{x.hours.toLocaleString()}</td>
                <td className="text-right">{formatUsd(x.pay)}</td>
                <td>
                  <Pill tone="bad">Not in DALI OS, still counted</Pill>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </DiscCard>
    </div>
  );
}

function DiscCard({
  title,
  count,
  footer,
  children,
}: {
  title: string;
  count: number;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const { panel } = useOsChrome();
  if (count === 0) return null;
  return (
    <section className={cn(panel, "overflow-hidden")}>
      <div className="flex items-center gap-2 px-6 py-4">
        <h3 className="font-semibold text-foreground">{title}</h3>
        <Pill tone="warn">{count}</Pill>
      </div>
      <div className="relative overflow-x-auto">{children}</div>
      {footer && (
        <div className="flex items-start gap-2 border-t border-border px-6 py-3 text-xs text-os-muted">
          {footer}
        </div>
      )}
    </section>
  );
}

// ─── External ────────────────────────────────────────────────────────────────

function ExternalPanel({ rec }: { rec: ReconciliationResult }) {
  const { panel } = useOsChrome();
  const [open, setOpen] = useState(false);
  const ext = rec.external;
  const people = new Set(ext.jobs.map((j) => j.netId)).size;
  if (ext.jobs.length === 0) return <PanelEmpty>No hours outside DALI jobs this term.</PanelEmpty>;

  return (
    <div className="flex flex-col gap-3">
      <section className={cn(panel, "overflow-hidden")}>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex w-full items-center gap-3 px-6 py-4 text-left"
        >
          <ChevronRight className={cn("size-icon text-muted-foreground transition-transform", open && "rotate-90")} />
          <span className="flex-1 text-sm font-semibold text-foreground">
            External, not DALI: {people} people · {ext.totalHours.toLocaleString()} hrs · {formatUsd(ext.totalPay)}{" "}
            <span className="font-normal text-os-muted">(excluded from DALI totals)</span>
          </span>
        </button>
        {open && (
          <Table dense card={false} minWidth={640}>
              <thead>
                <tr>
                  <th>NetID</th>
                  <th>Name</th>
                  <th>Job</th>
                  <th className="text-right">Hours</th>
                  <th className="text-right">Earnings</th>
                </tr>
              </thead>
              <tbody>
                {ext.jobs.map((j, i) => (
                  <tr key={`${j.netId}-${j.jobId}-${i}`}>
                    <td className="font-mono">{j.netId}</td>
                    <td className="font-semibold">{j.name}</td>
                    <td>
                      <span className="font-mono text-xs text-foreground">{j.jobId}</span> {j.jobTitle}
                    </td>
                    <td className="text-right">{j.hours.toLocaleString()}</td>
                    <td className="text-right">{formatUsd(j.pay)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
        )}
      </section>
      <Footnote>
        Jobs that aren&apos;t DALI jobs are listed here. Their earnings are left out of every DALI total.
      </Footnote>
    </div>
  );
}
