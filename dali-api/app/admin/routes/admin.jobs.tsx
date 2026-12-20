import { formatMonthDayTime } from "~/lib/display";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { redirect, useFetcher, useLoaderData, useRevalidator } from "react-router";
import { useEffect, useRef, useState } from "react";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { Loader2, Play, RotateCw } from "lucide-react";
import { IconButton } from "~/components/ui/IconButton";
import type { Route } from "./+types/admin.jobs";
import { AdminSectionHeader, adminHandle } from "~/admin/adminNav";
import { Pill, adminTable, type Tone } from "~/admin/components/console-ui";
import { JobsEmpty } from "~/admin/components/AdminEmptyStates";
import { useOsChrome } from "~/components/os-chrome";
import { Toggle } from "~/components/ui/Toggle";
import { cn } from "~/lib/cn";
import { TextInput } from "~/components/ui/TextInput";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isCore, isAdmin } from "~/lib/roles";
import { JOBS, resolveJobSettings } from "~/jobs/registry";
import { jobHealth, lastRunSummary, type JobHealth } from "~/jobs/health";
import { filterCounts, formatInterval, matchesJobFilter, matchesJobQuery, sortJobs, type JobFilter } from "~/admin/lib/jobs-list";
import { SidePanelContent } from "~/components/side-panel/SidePanelContent";
import { useRecordPanel } from "~/components/side-panel/use-side-panel";
import { SearchInput } from "~/components/ui/SearchInput";
import { Segmented } from "~/components/ui/Segmented";
import { Tooltip, InfoTip } from "~/components/ui/floating";
import { Button, buttonClasses } from "~/components/ui/Button";

export const handle = adminHandle("jobs");

export const meta: Route.MetaFunction = () => [{ title: "Jobs · Admin · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isCore(auth.user.sub))) return redirect("/");

  const rows = await prisma.scheduledJob.findMany();
  const rowByName = new Map(rows.map((r) => [r.name, r]));
  const now = new Date();

  const jobs = JOBS.map((def) => {
    const row = rowByName.get(def.name);
    return {
      name: def.name,
      description: def.description,
      intervalMinutes: row?.intervalMinutes ?? def.intervalMinutes,
      defaultIntervalMinutes: def.intervalMinutes,
      settingDefs: (def.settings ?? []).map((s) => ({
        key: s.key,
        label: s.label,
        unit: s.unit,
        min: s.min,
        max: s.max,
        default: s.default,
      })),
      settings: resolveJobSettings(def, row?.settings),
      enabled: row?.enabled ?? true,
      health: row ? jobHealth(row, now) : "never",
      nextRunAt: row?.nextRunAt?.toISOString() ?? null,
      lastRunAt: row?.lastRunAt?.toISOString() ?? null,
      lastStartedAt: row?.lastStartedAt?.toISOString() ?? null,
      lockedUntil: row?.lockedUntil && row.lockedUntil > now ? row.lockedUntil.toISOString() : null,
      lastStatus: row?.lastStatus ?? null,
      lastError: row?.lastError ?? null,
      lastDurationMs: row?.lastDurationMs ?? null,
      lastItems: row?.lastItems ?? null,
      lastFailed: row?.lastFailed ?? null,
      lastNote: row?.lastNote ?? null,
    } satisfies JobView;
  });

  const admin = await isAdmin(auth.user.sub);
  return { jobs, isAdmin: admin };
}

type JobView = {
  name: string;
  description: string;
  intervalMinutes: number;
  defaultIntervalMinutes: number;
  settingDefs: {
    key: string;
    label: string;
    unit: string;
    min: number;
    max: number;
    default: number;
  }[];
  settings: Record<string, number>;
  enabled: boolean;
  health: JobHealth;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastStartedAt: string | null;
  lockedUntil: string | null;
  lastStatus: "Success" | "Warning" | "Error" | null;
  lastError: string | null;
  lastDurationMs: number | null;
  lastItems: number | null;
  lastFailed: number | null;
  lastNote: string | null;
};

type JobRunView = {
  id: string;
  trigger: "Schedule" | "Kick" | "Manual";
  status: "Success" | "Warning" | "Error";
  startedAt: string;
  durationMs: number;
  items: number;
  failed: number;
  note: string | null;
  error: string | null;
};

function formatDuration(ms: number | null): string | null {
  if (ms == null) return null;
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
}

const STATE: Record<JobHealth, { tone: Tone; label: string }> = {
  ok: { tone: "ok", label: "Healthy" },
  failing: { tone: "bad", label: "Failing" },
  warning: { tone: "warn", label: "Partial failures" },
  overdue: { tone: "warn", label: "Overdue" },
  running: { tone: "warn", label: "Running" },
  paused: { tone: "idle", label: "Paused" },
  never: { tone: "idle", label: "Not run yet" },
};

const RUN_TONE: Record<JobRunView["status"], Tone> = { Success: "ok", Warning: "warn", Error: "bad" };
const TRIGGER_LABEL: Record<JobRunView["trigger"], string> = {
  Schedule: "Scheduled",
  Kick: "Triggered",
  Manual: "Run now",
};

function JobHistory({ name }: { name: string }) {
  const timeZone = useUserTimeZone();
  const fetcher = useFetcher<{ runs: JobRunView[] }>();
  useEffect(() => {
    fetcher.load(`/api/jobs/${name}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);
  const runs = fetcher.data?.runs;
  if (!runs) return <p className="text-xs text-os-muted">Loading history…</p>;
  if (runs.length === 0) {
    return <p className="text-xs text-os-muted">No runs recorded yet. Runs that do nothing are not kept.</p>;
  }
  return (
    <ul className="flex flex-col divide-y divide-os-container/70 text-xs">
      {runs.map((run) => (
        <li key={run.id} className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Pill tone={RUN_TONE[run.status]}>{run.status}</Pill>
            <span className="text-os-grey">
              {formatMonthDayTime(run.startedAt, timeZone)} · {TRIGGER_LABEL[run.trigger]} · {formatDuration(run.durationMs)}
            </span>
          </div>
          <p className="text-foreground">
            {run.items} done{run.failed > 0 ? ` · ${run.failed} failed` : ""}
            {run.note ? ` · ${run.note}` : ""}
          </p>
          {run.error && <p className="break-words font-mono text-destructive">{run.error}</p>}
        </li>
      ))}
    </ul>
  );
}

function useJobControls(job: JobView) {
  const toggleFetcher = useFetcher();
  const runFetcher = useFetcher<{ ok?: boolean; error?: string | null }>();
  const saveFetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const toast = useToast();
  const revalidator = useRevalidator();
  const dialog = useDialog();

  useEffect(() => {
    if (runFetcher.state !== "idle" || !runFetcher.data) return;
    const { ok, error } = runFetcher.data;
    if (!ok) toast.error(error ?? `${job.name} did not run`);
    else if (error) toast.error(`${job.name} ran with problems: ${error.slice(0, 200)}`);
    else toast.success(`${job.name} ran`);
    revalidator.revalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runFetcher.state]);
  useEffect(() => {
    if (saveFetcher.state === "idle" && saveFetcher.data?.ok) revalidator.revalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveFetcher.state]);

  const optimistic = toggleFetcher.json as { enabled?: boolean } | undefined;
  const enabled = optimistic?.enabled ?? job.enabled;
  const running = runFetcher.state !== "idle";
  const health: JobHealth = running ? "running" : enabled ? (job.health === "paused" ? "never" : job.health) : "paused";

  async function runNow() {
    const ok = await dialog.confirm({
      title: `Run ${job.name} now?`,
      description:
        "This runs the job immediately. Some jobs (digests, reminders, scheduled announcements) may email or Slack members right away.",
      confirmLabel: "Run now",
    });
    if (!ok) return;
    runFetcher.submit({ action: "run" }, { method: "POST", action: `/api/jobs/${job.name}`, encType: "application/json" });
  }

  function toggle() {
    toggleFetcher.submit({ enabled: !enabled }, { method: "PATCH", action: `/api/jobs/${job.name}`, encType: "application/json" });
  }

  return {
    enabled,
    running,
    health,
    failing: enabled && (job.lastStatus === "Error" || job.lastStatus === "Warning"),
    busy: toggleFetcher.state !== "idle" || running || saveFetcher.state !== "idle",
    saveFetcher,
    runNow,
    toggle,
  };
}

type JobControls = ReturnType<typeof useJobControls>;

function nextRunLabel(job: JobView, controls: JobControls, timeZone: string): string {
  if (job.lockedUntil) return `Running since ${formatMonthDayTime(job.lastStartedAt, timeZone)}`;
  if (!controls.enabled) return "Paused";
  return formatMonthDayTime(job.nextRunAt, timeZone);
}

function RunButton({ job, controls }: { job: JobView; controls: JobControls }) {
  const { actionBtn } = useOsChrome();
  return (
    <button
      type="button"
      disabled={controls.busy || Boolean(job.lockedUntil)}
      onClick={controls.runNow}
      className={cn(controls.failing ? buttonClasses("primary", "sm") : actionBtn(), "disabled:opacity-50")}
    >
      {controls.running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
      {controls.running ? "Running…" : controls.failing ? "Retry now" : "Run now"}
    </button>
  );
}

function JobPanel({
  job,
  position,
  onStep,
  onClose,
}: {
  job: JobView;
  position: { text: string; prev: string | null; next: string | null };
  onStep: (name: string) => void;
  onClose: () => void;
}) {
  const controls = useJobControls(job);
  const timeZone = useUserTimeZone();
  const { saveFetcher } = controls;
  const [interval, setInterval] = useState(String(job.intervalMinutes));
  const [settings, setSettings] = useState<Record<string, string>>(
    Object.fromEntries(job.settingDefs.map((s) => [s.key, String(job.settings[s.key] ?? s.default)])),
  );
  const dirty =
    Number(interval) !== job.intervalMinutes ||
    job.settingDefs.some((s) => Number(settings[s.key]) !== job.settings[s.key]);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const state = STATE[controls.health];
  const duration = formatDuration(job.lastDurationMs);
  const summary = lastRunSummary(job);

  function save() {
    saveFetcher.submit(
      {
        intervalMinutes: Number(interval),
        settings: Object.fromEntries(job.settingDefs.map((s) => [s.key, Number(settings[s.key])])),
      },
      { method: "PATCH", action: `/api/jobs/${job.name}`, encType: "application/json" },
    );
  }

  return (
    <SidePanelContent
      type="job"
      id={job.name}
      title={job.name}
      crumbs={[
        { id: "jobs", label: "Jobs", onSelect: onClose },
        { id: job.name, label: job.name },
      ]}
      nav={{
        position: position.text,
        prev: position.prev ? () => onStep(position.prev!) : undefined,
        next: position.next ? () => onStep(position.next!) : undefined,
      }}
      isDirty={() => dirtyRef.current}
      onClose={onClose}
      footer={
        <div className="flex items-center justify-end gap-3">
          {dirty && (
            <Button variant="primary" size="sm" type="button" disabled={controls.busy} onClick={save}>
              {saveFetcher.state !== "idle" ? "Saving…" : "Save"}
            </Button>
          )}
          <RunButton job={job} controls={controls} />
        </div>
      }
    >
      <div className="os-scroll flex flex-col gap-6 overflow-y-auto px-6 pb-6">
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <Pill tone={state.tone}>{state.label}</Pill>
            <Toggle
              tone="os"
              checked={controls.enabled}
              disabled={controls.busy}
              aria-label={`${controls.enabled ? "Pause" : "Resume"} ${job.name}`}
              onChange={controls.toggle}
            />
          </div>
          <p className="text-sm text-os-grey">{job.description}</p>
        </div>

        {job.lastError && (
          <p
            className={cn(
              "break-words rounded-lg px-3 py-2 font-mono text-xs",
              job.lastStatus === "Warning" ? "bg-os-amber/15 text-os-amber" : "bg-destructive/10 text-destructive",
            )}
          >
            {job.lastError}
          </p>
        )}

        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 text-sm">
          <dt className="text-os-muted">Last run</dt>
          <dd className="text-foreground">
            {formatMonthDayTime(job.lastRunAt, timeZone)}
            {duration && <span className="text-os-muted"> ({duration})</span>}
          </dd>
          {summary && (
            <>
              <dt className="text-os-muted">Result</dt>
              <dd className="break-words text-foreground">{summary}</dd>
            </>
          )}
          <dt className="text-os-muted">Next run</dt>
          <dd className="text-foreground">{nextRunLabel(job, controls, timeZone)}</dd>
        </dl>

        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-foreground">Settings</h3>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1 text-xs text-os-grey">
              Minutes between runs
              <Tooltip content={`1–10080 · default ${job.defaultIntervalMinutes}`}>
                <TextInput
                  size="sm"
                  align="right"
                  type="number"
                  min={1}
                  max={10080}
                  value={interval}
                  onChange={(e) => setInterval(e.target.value)}
                  aria-label={`${job.name} interval in minutes`}
                />
              </Tooltip>
            </label>
            {job.settingDefs.map((s) => (
              <label key={s.key} className="flex flex-col gap-1 text-xs text-os-grey">
                {s.unit ? `${s.label} (${s.unit})` : s.label}
                <Tooltip content={`${s.min}–${s.max}${s.unit ? ` ${s.unit}` : ""} · default ${s.default}`}>
                  <TextInput
                    size="sm"
                    align="right"
                    type="number"
                    min={s.min}
                    max={s.max}
                    value={settings[s.key] ?? ""}
                    onChange={(e) => setSettings((prev) => ({ ...prev, [s.key]: e.target.value }))}
                  />
                </Tooltip>
              </label>
            ))}
          </div>
          <p className="text-xs text-os-muted">Changes apply from the next run.</p>
          {saveFetcher.data?.error && <p className="text-xs text-destructive">{saveFetcher.data.error}</p>}
        </section>

        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-foreground">History</h3>
          <JobHistory name={job.name} />
        </section>
      </div>
    </SidePanelContent>
  );
}

function JobRow({ job, onOpen }: { job: JobView; onOpen: () => void }) {
  const timeZone = useUserTimeZone();
  const controls = useJobControls(job);
  const state = STATE[controls.health];
  const summary = lastRunSummary(job);
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  return (
    <tr className={cn(adminTable.row, "cursor-pointer hover:bg-os-container/30")} onClick={onOpen}>
      <td className={adminTable.td}>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
          className="whitespace-nowrap text-left font-mono text-sm font-semibold text-foreground hover:underline"
        >
          {job.name}
        </button>
      </td>
      <td className={cn(adminTable.td, "whitespace-nowrap")}>
        <Pill tone={state.tone}>{state.label}</Pill>
      </td>
      <td className={adminTable.td}>
        <p className="whitespace-nowrap text-foreground">{formatInterval(job.intervalMinutes)}</p>
        <p className="whitespace-nowrap text-xs text-os-grey">
          {job.lockedUntil || !controls.enabled ? "" : "Next: "}
          {nextRunLabel(job, controls, timeZone)}
        </p>
      </td>
      <td className={adminTable.td}>
        <p className="whitespace-nowrap text-foreground">{formatMonthDayTime(job.lastRunAt, timeZone)}</p>
        {summary && <p className="max-w-[16rem] truncate text-xs text-os-grey">{summary}</p>}
      </td>
      <td className={adminTable.td} onClick={stop}>
        <div className="flex items-center justify-end gap-2">
          <IconButton
            label={controls.running ? "Running…" : controls.failing ? "Retry now" : "Run now"}
            icon={controls.running ? Loader2 : controls.failing ? RotateCw : Play}
            iconClassName={controls.running ? "animate-spin" : undefined}
            disabled={controls.busy || Boolean(job.lockedUntil)}
            onClick={controls.runNow}
            className="disabled:opacity-50"
          />
          <Toggle
            tone="os"
            checked={controls.enabled}
            disabled={controls.busy}
            aria-label={`${controls.enabled ? "Pause" : "Resume"} ${job.name}`}
            onChange={controls.toggle}
          />
        </div>
      </td>
    </tr>
  );
}

const COLUMNS = ["Job", "Status", "Schedule", "Last run", ""];

export default function AdminJobs() {
  const { jobs } = useLoaderData<typeof loader>();
  const { panel, bodyText } = useOsChrome();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<JobFilter>("all");
  const { id: openJob, open: openPanel, close: closePanel } = useRecordPanel("job");
  const counts = filterCounts(jobs);
  const visible = sortJobs(jobs).filter((j) => matchesJobFilter(j.health, filter) && matchesJobQuery(j, query));

  const openIndex = openJob ? visible.findIndex((j) => j.name === openJob) : -1;
  const openJobView = openIndex >= 0 ? visible[openIndex]! : null;

  return (
    <div className="flex flex-col gap-8">
      <AdminSectionHeader section="platform" />
      <div className="-mt-2 flex flex-col gap-4">
        <p className={cn(bodyText, "flex max-w-3xl items-center gap-1.5")}>
          Jobs run on a one-minute tick. Open a job to change its settings or see its history.
          <InfoTip content="Partial failures means some of a run's work did not go through. Overdue means the job has not run on schedule. Run now never overlaps a run in progress. History keeps runs that did work, failed, or were run by hand." />
        </p>
        {jobs.length > 0 && (
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <SearchInput
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search jobs"
              aria-label="Search jobs"
              containerClassName="md:w-80"
            />
            <Segmented<JobFilter>
              ariaLabel="Filter jobs"
              value={filter}
              onChange={setFilter}
              options={[
                { value: "all", label: "All", count: counts.all },
                { value: "attention", label: "Needs attention", count: counts.attention },
                { value: "paused", label: "Paused", count: counts.paused },
              ]}
            />
          </div>
        )}
      </div>
      {jobs.length === 0 ? (
        <div className={panel}>
          <JobsEmpty />
        </div>
      ) : visible.length === 0 ? (
        <div className={panel}>
          <JobsEmpty filtered />
        </div>
      ) : (
        <div className={cn(adminTable.wrap, "os-scroll")}>
          <table className="w-full min-w-[720px]">
            <thead>
              <tr>
                {COLUMNS.map((label) => (
                  <th key={label || "actions"} className={adminTable.th}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map((job) => (
                <JobRow key={job.name} job={job} onOpen={() => openPanel(job.name)} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {openJobView && (
        <JobPanel
          key={openJobView.name}
          job={openJobView}
          position={{
            text: `${openIndex + 1} of ${visible.length}`,
            prev: visible[openIndex - 1]?.name ?? null,
            next: visible[openIndex + 1]?.name ?? null,
          }}
          onStep={openPanel}
          onClose={closePanel}
        />
      )}
    </div>
  );
}
