// Background job runner: an in-process 60s tick started at module load from
// entry.server.tsx (same pattern as the Hocuspocus collab server). Prod runs
// two always-on machines, so BOTH tick — a job is executed once because each
// tick claims it with an atomic CAS UPDATE on its ScheduledJob row (the
// loser's updateMany matches 0 rows). No advisory locks (pooled connections
// make session locks unsafe) and no transaction is held across handler I/O;
// a machine dying mid-handler leaves lockedUntil set, and lease expiry is
// the recovery. Handlers are idempotent (per-consumer marker tables), so a
// crash-rerun at worst re-sends the un-marked remainder.
//
// Dev/staging machines auto-stop at zero traffic, pausing ticks — acceptable:
// those DBs are wiped/restored on every deploy anyway.

import { prisma } from "~/lib/db.server";
import type { JobRunStatus, JobRunTrigger } from "~/generated/prisma/client";
import { describeError } from "~/lib/job-failures.server";
import { onEventDispatchKick, onWebhookDeliveryKick } from "~/lib/events/bus.server";
import {
  JOBS,
  jobByName,
  resolveJobSettings,
  type JobDefinition,
  type JobResult,
} from "~/jobs/registry";

const TICK_MS = 60_000;
// Handler budget: a claim older than this is considered crashed and up for
// grabs. Generous vs. the per-tick work caps (~200 items).
const LEASE_MS = 5 * 60_000;
const MAX_TEXT_LEN = 1_000;

const EVENTS_DISPATCH_JOB = "events-dispatch";
const WEBHOOK_DELIVER_JOB = "webhook-deliver";

const globalForJobs = global as unknown as {
  jobRunnerTimer?: NodeJS.Timeout;
  jobRunnerUnsubscribe?: () => void;
};

const KICK_DEBOUNCE_MS = 250;

const dirty = new Set<string>();
const runningLocally = new Set<string>();
const kickTimers = new Map<string, NodeJS.Timeout>();

export function kickJob(name: string): void {
  if (kickTimers.has(name)) return;
  const timer = setTimeout(() => {
    kickTimers.delete(name);
    void runJob(name, { kick: true }).catch((err) =>
      console.error(`[jobs] ${name} kick failed:`, err),
    );
  }, KICK_DEBOUNCE_MS);
  timer.unref();
  kickTimers.set(name, timer);
}

export function startJobRunner(): void {
  if (globalForJobs.jobRunnerTimer) return;
  if (JOBS.length === 0) return;

  // Boot-time registry sync outside the tick: ensure a row per job and prune
  // rows for jobs deleted from code. Never overwrites intervalMinutes or
  // settings — those are operator-editable, the registry only seeds them.
  // Fire-and-forget — a cold DB must not break boot.
  void syncJobRegistry().catch((err) =>
    console.error("[jobs] registry sync failed:", err),
  );

  const timer = setInterval(() => {
    void tick().catch((err) => console.error("[jobs] tick failed:", err));
  }, TICK_MS);
  timer.unref();
  globalForJobs.jobRunnerTimer = timer;
  const stopDispatchKicks = onEventDispatchKick(() => kickJob(EVENTS_DISPATCH_JOB));
  const stopDeliveryKicks = onWebhookDeliveryKick(() => kickJob(WEBHOOK_DELIVER_JOB));
  globalForJobs.jobRunnerUnsubscribe = () => {
    stopDispatchKicks();
    stopDeliveryKicks();
  };
  console.log(`[jobs] runner started (${JOBS.length} job(s), ${TICK_MS / 1000}s tick)`);
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    if (globalForJobs.jobRunnerTimer) {
      clearInterval(globalForJobs.jobRunnerTimer);
      delete globalForJobs.jobRunnerTimer;
    }
    globalForJobs.jobRunnerUnsubscribe?.();
    delete globalForJobs.jobRunnerUnsubscribe;
    for (const timer of kickTimers.values()) clearTimeout(timer);
    kickTimers.clear();
  });
}

async function syncJobRegistry(): Promise<void> {
  await prisma.scheduledJob.createMany({
    data: JOBS.map((j) => ({
      name: j.name,
      intervalMinutes: j.intervalMinutes,
      // Only seed enabled=false when the registry explicitly opts out; all
      // existing jobs omit enabledByDefault and get the DB default (true).
      ...(j.enabledByDefault === false ? { enabled: false } : {}),
    })),
    skipDuplicates: true,
  });
  await prisma.scheduledJob.deleteMany({
    where: { name: { notIn: JOBS.map((j) => j.name) } },
  });
}

export async function tick(now: Date = new Date()): Promise<string[]> {
  // Self-heal against a mid-run dev DB wipe: existence only; full sync
  // (interval refresh + prune) happens at boot.
  await prisma.scheduledJob.createMany({
    data: JOBS.map((j) => ({
      name: j.name,
      intervalMinutes: j.intervalMinutes,
      ...(j.enabledByDefault === false ? { enabled: false } : {}),
    })),
    skipDuplicates: true,
  });

  const due = await prisma.scheduledJob.findMany({
    where: { enabled: true, nextRunAt: { lte: now } },
  });

  const ran: string[] = [];
  // Sequential on purpose: ~a dozen scans; keeps DB/Gmail/Slack pressure flat.
  for (const row of due) {
    const def = jobByName(row.name);
    if (!def) continue; // row for a deleted job; boot-time prune removes it

    const claimed = await prisma.scheduledJob.updateMany({
      where: {
        name: row.name,
        enabled: true,
        nextRunAt: { lte: now },
        OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
      },
      data: { lockedUntil: new Date(now.getTime() + LEASE_MS), lastStartedAt: now },
    });
    if (claimed.count === 0) continue; // another machine won the race

    await executeTracked(def, row, now, "Schedule");
    ran.push(row.name);
  }
  return ran;
}

// `force` (admin Run-now) bypasses enabled and nextRunAt but not the lease.
// `kick` bypasses only nextRunAt, and a kick that lands during a local run
// just marks the job dirty for one rerun, with no DB queries.
export async function runJob(
  name: string,
  opts: { force?: boolean; kick?: boolean } = {},
): Promise<{ ran: boolean; error?: string }> {
  const def = jobByName(name);
  if (!def) return { ran: false, error: `Unknown job "${name}"` };
  if (opts.kick && !opts.force && runningLocally.has(name)) {
    dirty.add(name);
    return { ran: false, error: "Job is currently running" };
  }
  const now = new Date();

  // Ensure the row exists (fresh DB) before claiming.
  await prisma.scheduledJob.createMany({
    data: [{ name: def.name, intervalMinutes: def.intervalMinutes }],
    skipDuplicates: true,
  });
  const row = await prisma.scheduledJob.findUnique({ where: { name } });
  if (!row) return { ran: false, error: "Job row missing" };

  const claimed = await prisma.scheduledJob.updateMany({
    where: {
      name,
      ...(opts.force ? {} : opts.kick ? { enabled: true } : { enabled: true, nextRunAt: { lte: now } }),
      OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
    },
    data: { lockedUntil: new Date(now.getTime() + LEASE_MS), lastStartedAt: now },
  });
  if (claimed.count === 0) {
    if (opts.kick && runningLocally.has(name)) dirty.add(name);
    return { ran: false, error: "Job is currently running or not due" };
  }

  const trigger: JobRunTrigger = opts.force ? "Manual" : opts.kick ? "Kick" : "Schedule";
  const error = await executeTracked(def, row, now, trigger);
  return error ? { ran: true, error } : { ran: true };
}

async function executeTracked(
  def: JobDefinition,
  row: ClaimedRow,
  now: Date,
  trigger: JobRunTrigger,
): Promise<string | null> {
  runningLocally.add(def.name);
  try {
    return await executeClaimed(def, row, now, trigger);
  } finally {
    runningLocally.delete(def.name);
    if (dirty.delete(def.name)) {
      void runJob(def.name, { kick: true }).catch((err) =>
        console.error(`[jobs] ${def.name} rerun failed:`, err),
      );
    }
  }
}

type ClaimedRow = {
  intervalMinutes: number;
  settings: unknown;
  lastSuccessAt: Date | null;
  lastRunAt?: Date | null;
  lastStatus?: JobRunStatus | null;
  lastError?: string | null;
};

type Outcome = {
  status: JobRunStatus;
  items: number;
  failed: number;
  note: string | null;
  error: string | null;
};

function outcomeOf(result: JobResult | undefined | null): Outcome {
  const items = result?.items ?? 0;
  const failed = result?.failed ?? 0;
  const note = result?.note ? clip(result.note) : null;
  if (failed <= 0) return { status: "Success", items, failed: 0, note, error: null };
  const samples = (result?.errors ?? []).filter(Boolean);
  const error = clip(`${failed} failed${samples.length > 0 ? `: ${samples.join("; ")}` : ""}`);
  return { status: items > 0 ? "Warning" : "Error", items, failed, note, error };
}

// Clean kicks, kicks that repeat the last failure, and quiet scheduled runs leave
// no history row, so busy event jobs and the 1-minute jobs don't flood JobRun.
function shouldRecordRun(outcome: Outcome, trigger: JobRunTrigger, row: ClaimedRow): boolean {
  if (trigger === "Manual") return true;
  if (trigger === "Kick") {
    if (outcome.status === "Success") return false;
    return outcome.status !== row.lastStatus || outcome.error !== (row.lastError ?? null);
  }
  return outcome.status !== "Success" || outcome.items > 0;
}

// Cadence and settings come from the ROW, not the registry defaults. nextRunAt
// advances on error too, so a failing job retries at its normal cadence. Only
// a clean Success advances lastSuccessAt. A kick never moves nextRunAt (or a
// steady stream of kicks would starve tick-only work) and a clean kick never
// overwrites a tick's Warning or Error.
async function executeClaimed(
  def: JobDefinition,
  row: ClaimedRow,
  now: Date,
  trigger: JobRunTrigger,
): Promise<string | null> {
  const started = Date.now();
  const kick = trigger === "Kick";
  const nextRunAt = kick ? undefined : new Date(now.getTime() + row.intervalMinutes * 60_000);
  let outcome: Outcome;
  try {
    const result = await def.handler({
      now,
      lastSuccessAt: row.lastSuccessAt,
      lastRunAt: row.lastRunAt ?? null,
      settings: resolveJobSettings(def, row.settings),
      ...(kick ? { kick: true } : {}),
    });
    outcome = outcomeOf(result);
  } catch (err) {
    console.error(`[jobs] ${def.name} failed after ${Date.now() - started}ms:`, err);
    outcome = { status: "Error", items: 0, failed: 0, note: null, error: clip(describeError(err)) };
  }

  const durationMs = Date.now() - started;
  const finishedAt = new Date(now.getTime() + durationMs);
  if (outcome.status !== "Error" || outcome.failed > 0) {
    const log = outcome.status === "Success" ? console.log : console.warn;
    log(
      `[jobs] ${def.name} ${outcome.status.toLowerCase()} items=${outcome.items} failed=${outcome.failed} dur=${durationMs}ms` +
        (outcome.note ? ` note=${outcome.note}` : "") +
        (outcome.error ? ` error=${outcome.error}` : ""),
    );
  }

  const keepPriorStatus =
    kick && outcome.status === "Success" && (row.lastStatus === "Error" || row.lastStatus === "Warning");
  await prisma.scheduledJob
    .update({
      where: { name: def.name },
      data: {
        lastRunAt: now,
        lastDurationMs: durationMs,
        lockedUntil: null,
        ...(nextRunAt ? { nextRunAt } : {}),
        ...(outcome.status === "Success" && !keepPriorStatus ? { lastSuccessAt: now } : {}),
        ...(keepPriorStatus
          ? {}
          : {
              lastStatus: outcome.status,
              lastError: outcome.error,
              lastItems: outcome.items,
              lastFailed: outcome.failed,
              lastNote: outcome.note,
            }),
        ...(shouldRecordRun(outcome, trigger, row)
          ? {
              runs: {
                create: {
                  trigger,
                  status: outcome.status,
                  startedAt: now,
                  finishedAt,
                  durationMs,
                  items: outcome.items,
                  failed: outcome.failed,
                  note: outcome.note,
                  error: outcome.error,
                },
              },
            }
          : {}),
      },
    })
    .catch((writeErr) => console.error(`[jobs] ${def.name} bookkeeping write failed:`, writeErr));

  return outcome.status === "Success" ? null : outcome.error;
}

function clip(text: string): string {
  return text.slice(0, MAX_TEXT_LEN);
}
