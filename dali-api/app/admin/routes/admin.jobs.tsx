import { formatMonthDayTime } from "~/lib/display";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";
import { redirect, useFetcher, useLoaderData, useRevalidator } from "react-router";
import { useEffect, useState } from "react";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { History, Loader2, Play } from "lucide-react";
import type { Route } from "./+types/admin.jobs";
import { AdminSectionHeader, adminHandle } from "~/admin/adminNav";
import { Pill, type Tone } from "~/admin/components/console-ui";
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
import { Tooltip, InfoTip } from "~/components/ui/floating";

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
    <ul className="flex flex-col gap-1.5 text-xs">
      {runs.map((run) => (
        <li key={run.id} className="grid grid-cols-[auto_auto_minmax(0,1fr)] items-start gap-x-3">
          <Pill tone={RUN_TONE[run.status]}>{run.status}</Pill>
          <span className="whitespace-nowrap text-os-grey">
            {formatMonthDayTime(run.startedAt, timeZone)} · {TRIGGER_LABEL[run.trigger]} ·{" "}
            {formatDuration(run.durationMs)}
          </span>
          <span className="min-w-0 break-words text-foreground">
            {run.items} done{run.failed > 0 ? ` · ${run.failed} failed` : ""}
            {run.note ? ` · ${run.note}` : ""}
            {run.error && <span className="block font-mono text-destructive">{run.error}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function JobRow({ job }: { job: JobView }) {
  const timeZone = useUserTimeZone();
  const { actionBtn, actionBtnPrimary } = useOsChrome();
  const toggleFetcher = useFetcher();
  const runFetcher = useFetcher<{ ok?: boolean; error?: string | null }>();
  const toast = useToast();
  const [showHistory, setShowHistory] = useState(false);
  const saveFetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const revalidator = useRevalidator();
  const dialog = useDialog();
  const busy =
    toggleFetcher.state !== "idle" ||
    runFetcher.state !== "idle" ||
    saveFetcher.state !== "idle";

  const [interval, setInterval] = useState(String(job.intervalMinutes));
  const [settings, setSettings] = useState<Record<string, string>>(
    Object.fromEntries(
      job.settingDefs.map((s) => [s.key, String(job.settings[s.key] ?? s.default)]),
    ),
  );
  const dirty =
    Number(interval) !== job.intervalMinutes ||
    job.settingDefs.some((s) => Number(settings[s.key]) !== job.settings[s.key]);

  // Refresh once a Run-now or Save round-trip finishes so lastRunAt/status and
  // stored values reflect the change without a reload.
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
  const state = STATE[health];
  const failing = enabled && (job.lastStatus === "Error" || job.lastStatus === "Warning");
  const duration = formatDuration(job.lastDurationMs);
  const summary = lastRunSummary(job);

  function save() {
    saveFetcher.submit(
      {
        intervalMinutes: Number(interval),
        settings: Object.fromEntries(
          job.settingDefs.map((s) => [s.key, Number(settings[s.key])]),
        ),
      },
      { method: "PATCH", action: `/api/jobs/${job.name}`, encType: "application/json" },
    );
  }

  async function runNow() {
    const ok = await dialog.confirm({
      title: `Run ${job.name} now?`,
      description:
        "This runs the job immediately. Some jobs (digests, reminders, scheduled announcements) may email or Slack members right away.",
      confirmLabel: "Run now",
    });
    if (!ok) return;
    runFetcher.submit(
      { action: "run" },
      { method: "POST", action: `/api/jobs/${job.name}`, encType: "application/json" },
    );
  }

  return (
    <li className="grid gap-4 px-6 py-5 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_auto] md:items-start">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-mono text-sm font-semibold text-foreground">{job.name}</p>
          <Pill tone={state.tone}>{state.label}</Pill>
        </div>
        <p className="mt-0.5 text-sm text-os-grey">{job.description}</p>
        {job.lastError && (
          <Tooltip content={job.lastError} variant="rich" placement="bottom">
            <p
              className={cn(
                "mt-2 break-all rounded-lg px-3 py-2 font-mono text-xs",
                job.lastStatus === "Warning" ? "bg-os-amber/15 text-os-amber" : "bg-destructive/10 text-destructive",
              )}
            >
              {job.lastError.length > 200 ? `${job.lastError.slice(0, 200)}…` : job.lastError}
            </p>
          </Tooltip>
        )}
        {showHistory && (
          <div className="mt-3 rounded-lg bg-os-container/40 px-3 py-2">
            <JobHistory name={job.name} />
          </div>
        )}
        {saveFetcher.data?.error && (
          <p className="mt-2 text-xs text-destructive">{saveFetcher.data.error}</p>
        )}
      </div>

      <div className="flex flex-col gap-2 text-sm">
        <p className="text-xs text-os-muted">Schedule</p>
        <label className="flex items-center gap-1.5 text-os-grey">
          Every
          <Tooltip content={`Minutes between runs · 1–10080 · default ${job.defaultIntervalMinutes}`}>
            <TextInput
              size="sm"
              align="right"
              type="number"
              min={1}
              max={10080}
              value={interval}
              onChange={(e) => setInterval(e.target.value)}
              aria-label={`${job.name} interval in minutes`}
              className="w-16"
            />
          </Tooltip>
          min
        </label>
        {job.settingDefs.map((s) => (
          <label key={s.key} className="flex flex-col gap-1 text-xs text-os-grey">
            {s.label}
            <span className="flex items-center gap-1.5">
              <Tooltip content={`${s.min}–${s.max}${s.unit ? ` ${s.unit}` : ""} · default ${s.default}`}>
                <TextInput
                  size="sm"
                  align="right"
                  type="number"
                  min={s.min}
                  max={s.max}
                  value={settings[s.key] ?? ""}
                  onChange={(e) => setSettings((prev) => ({ ...prev, [s.key]: e.target.value }))}
                  className="w-16"
                />
              </Tooltip>
              {s.unit}
            </span>
          </label>
        ))}
      </div>

      <div className="text-sm">
        <p className="text-xs text-os-muted">Last run · next</p>
        <p className="text-foreground">
          {formatMonthDayTime(job.lastRunAt, timeZone)}
          {duration && <span className="text-os-muted"> ({duration})</span>}
        </p>
        {summary && <p className="mt-0.5 break-words text-xs text-os-grey">{summary}</p>}
        <p className="text-os-grey">
          {job.lockedUntil
            ? `Running since ${formatMonthDayTime(job.lastStartedAt, timeZone)}`
            : enabled
              ? formatMonthDayTime(job.nextRunAt, timeZone)
              : "Paused"}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3 md:justify-end">
        {dirty && (
          <button type="button" disabled={busy} onClick={save} className={actionBtnPrimary}>
            {saveFetcher.state !== "idle" ? "Saving…" : "Save"}
          </button>
        )}
        <button
          type="button"
          onClick={() => setShowHistory((v) => !v)}
          aria-expanded={showHistory}
          className={actionBtn()}
        >
          <History className="h-4 w-4" />
          History
        </button>
        <button
          type="button"
          disabled={busy || Boolean(job.lockedUntil)}
          onClick={runNow}
          className={cn(failing && !dirty ? actionBtnPrimary : actionBtn(), "disabled:opacity-50")}
        >
          {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          {running ? "Running…" : failing ? "Retry now" : "Run now"}
        </button>
        <Toggle
          tone="os"
          checked={enabled}
          disabled={busy}
          aria-label={`${enabled ? "Pause" : "Resume"} ${job.name}`}
          onChange={() =>
            toggleFetcher.submit(
              { enabled: !enabled },
              { method: "PATCH", action: `/api/jobs/${job.name}`, encType: "application/json" },
            )
          }
        />
      </div>
    </li>
  );
}

const ATTENTION_RANK: Record<JobHealth, number> = {
  failing: 0,
  overdue: 1,
  warning: 2,
  running: 3,
  ok: 3,
  never: 3,
  paused: 3,
};

export default function AdminJobs() {
  const { jobs } = useLoaderData<typeof loader>();
  const { panel } = useOsChrome();
  const ordered = [...jobs].sort((a, b) => ATTENTION_RANK[a.health] - ATTENTION_RANK[b.health]);
  return (
    <div className="flex flex-col gap-8">
      <AdminSectionHeader section="platform" />
      <p className="-mt-2 flex items-center gap-1.5 text-sm text-os-grey">
        Jobs run on a one-minute tick. Pause a job to stop it; Run now never overlaps a run in progress.
        Interval and setting changes apply from the next run.
        <InfoTip content="Partial failures means some of a run's work did not go through. Overdue means the job has not run on schedule. History keeps runs that did work, failed, or were run by hand." />
      </p>
      {jobs.length === 0 ? (
        <div className={panel}>
          <JobsEmpty />
        </div>
      ) : (
        <ul className={cn(panel, "divide-y divide-os-container/70")}>
          {ordered.map((job) => (
            <JobRow key={job.name} job={job} />
          ))}
        </ul>
      )}
    </div>
  );
}
