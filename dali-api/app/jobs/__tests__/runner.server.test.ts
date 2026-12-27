import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("~/lib/db.server");
const kicks = vi.hoisted(() => ({ dispatch: [] as Array<() => void>, deliver: [] as Array<() => void> }));
vi.mock("~/lib/events/bus.server", () => ({
  onEventDispatchKick: (run: () => void) => (kicks.dispatch.push(run), () => {}),
  onWebhookDeliveryKick: (run: () => void) => (kicks.deliver.push(run), () => {}),
}));

import { prisma } from "~/lib/db.server";
import { JOBS, resolveJobSettings, type JobDefinition } from "~/jobs/registry";
import { tick, runJob, kickJob, startJobRunner } from "~/jobs/runner.server";

const mockPrisma = prisma as unknown as {
  scheduledJob: Record<string, ReturnType<typeof vi.fn>>;
};

// The registry is a module-level list; tests swap in fakes and restore.
const savedJobs = [...JOBS];
let handler: ReturnType<typeof vi.fn>;

function fakeJob(overrides: Partial<JobDefinition> = {}): JobDefinition {
  return {
    name: "test-job",
    description: "test",
    intervalMinutes: 5,
    handler: handler as unknown as JobDefinition["handler"],
    ...overrides,
  };
}

function jobRow(overrides: Record<string, unknown> = {}) {
  return {
    name: "test-job",
    enabled: true,
    intervalMinutes: 5,
    settings: {},
    nextRunAt: new Date("2026-07-15T12:00:00Z"),
    lockedUntil: null,
    lastRunAt: null,
    lastSuccessAt: new Date("2026-07-14T12:00:00Z"),
    lastStatus: null,
    lastError: null,
    lastDurationMs: null,
    ...overrides,
  };
}

const NOW = new Date("2026-07-15T12:01:00Z");

beforeEach(() => {
  vi.resetAllMocks();
  handler = vi.fn().mockResolvedValue({ items: 3 });
  JOBS.splice(0, JOBS.length, fakeJob());
  mockPrisma.scheduledJob.createMany.mockResolvedValue({ count: 0 });
  mockPrisma.scheduledJob.findMany.mockResolvedValue([jobRow()]);
  mockPrisma.scheduledJob.findUnique.mockResolvedValue(jobRow());
  mockPrisma.scheduledJob.updateMany.mockResolvedValue({ count: 1 });
  mockPrisma.scheduledJob.update.mockResolvedValue({});
});

afterEach(() => {
  JOBS.splice(0, JOBS.length, ...savedJobs);
});

describe("tick", () => {
  it("self-heals registry rows every tick", async () => {
    await tick(NOW);
    expect(mockPrisma.scheduledJob.createMany).toHaveBeenCalledWith({
      data: [{ name: "test-job", intervalMinutes: 5 }],
      skipDuplicates: true,
    });
  });

  it("claims via CAS and runs the handler with the row's lastSuccessAt and lastRunAt", async () => {
    const ran = await tick(NOW);
    expect(ran).toEqual(["test-job"]);

    expect(mockPrisma.scheduledJob.updateMany).toHaveBeenCalledWith({
      where: {
        name: "test-job",
        enabled: true,
        nextRunAt: { lte: NOW },
        OR: [{ lockedUntil: null }, { lockedUntil: { lt: NOW } }],
      },
      data: { lockedUntil: new Date(NOW.getTime() + 5 * 60_000), lastStartedAt: NOW },
    });
    expect(handler).toHaveBeenCalledWith({
      now: NOW,
      lastSuccessAt: new Date("2026-07-14T12:00:00Z"),
      lastRunAt: null,
      settings: {},
    });
  });

  it("advances nextRunAt from the ROW's interval, not the registry default", async () => {
    mockPrisma.scheduledJob.findMany.mockResolvedValue([
      jobRow({ intervalMinutes: 45 }), // operator edited; registry default is 5
    ]);
    await tick(NOW);
    expect(mockPrisma.scheduledJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          nextRunAt: new Date(NOW.getTime() + 45 * 60_000),
        }),
      }),
    );
  });

  it("resolves declared settings from the row, falling back per-key", async () => {
    JOBS.splice(
      0,
      JOBS.length,
      fakeJob({
        settings: [
          { key: "leadMinutes", label: "Lead", unit: "min", min: 1, max: 720, default: 15 },
          { key: "cap", label: "Cap", unit: "", min: 1, max: 500, default: 200 },
        ],
      }),
    );
    mockPrisma.scheduledJob.findMany.mockResolvedValue([
      // leadMinutes valid override; cap out of range → default wins.
      jobRow({ settings: { leadMinutes: 30, cap: 9999, unknown: 1 } }),
    ]);
    await tick(NOW);
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ settings: { leadMinutes: 30, cap: 200 } }),
    );
  });

  it("skips the handler when another machine wins the claim", async () => {
    mockPrisma.scheduledJob.updateMany.mockResolvedValue({ count: 0 });
    const ran = await tick(NOW);
    expect(ran).toEqual([]);
    expect(handler).not.toHaveBeenCalled();
  });

  it("writes success bookkeeping, advances nextRunAt, releases the lease", async () => {
    handler.mockResolvedValue({ items: 3, note: "3 sent" });
    await tick(NOW);
    expect(mockPrisma.scheduledJob.update).toHaveBeenCalledWith({
      where: { name: "test-job" },
      data: expect.objectContaining({
        lastRunAt: NOW,
        lastSuccessAt: NOW,
        lastStatus: "Success",
        lastError: null,
        lastItems: 3,
        lastFailed: 0,
        lastNote: "3 sent",
        nextRunAt: new Date(NOW.getTime() + 5 * 60_000),
        lockedUntil: null,
      }),
    });
  });

  it("records a run with work done in the history", async () => {
    handler.mockResolvedValue({ items: 3, note: "3 sent" });
    await tick(NOW);
    const { data } = mockPrisma.scheduledJob.update.mock.calls[0][0];
    expect(data.runs.create).toEqual(
      expect.objectContaining({
        trigger: "Schedule",
        status: "Success",
        startedAt: NOW,
        items: 3,
        failed: 0,
        note: "3 sent",
        error: null,
      }),
    );
  });

  it("keeps quiet scheduled runs out of the history", async () => {
    handler.mockResolvedValue({ items: 0, note: "nothing due" });
    await tick(NOW);
    const { data } = mockPrisma.scheduledJob.update.mock.calls[0][0];
    expect(data.runs).toBeUndefined();
    expect(data.lastNote).toBe("nothing due");
  });

  it("records Warning when some work failed, without advancing lastSuccessAt", async () => {
    handler.mockResolvedValue({ items: 2, failed: 1, errors: ["user u1: smtp down"] });
    await tick(NOW);
    const { data } = mockPrisma.scheduledJob.update.mock.calls[0][0];
    expect(data.lastStatus).toBe("Warning");
    expect(data.lastError).toBe("1 failed: user u1: smtp down");
    expect(data.lastFailed).toBe(1);
    expect(data.lastSuccessAt).toBeUndefined();
    expect(data.runs.create).toMatchObject({ status: "Warning", items: 2, failed: 1 });
  });

  it("records Error when everything attempted failed", async () => {
    handler.mockResolvedValue({ items: 0, failed: 4 });
    await tick(NOW);
    const { data } = mockPrisma.scheduledJob.update.mock.calls[0][0];
    expect(data.lastStatus).toBe("Error");
    expect(data.lastError).toBe("4 failed");
    expect(data.lastSuccessAt).toBeUndefined();
  });

  it("tolerates a handler that resolves without a result", async () => {
    handler.mockResolvedValue(undefined);
    await tick(NOW);
    expect(mockPrisma.scheduledJob.update.mock.calls[0][0].data).toMatchObject({
      lastStatus: "Success",
      lastItems: 0,
    });
  });

  it("does not fail the tick when the bookkeeping write fails", async () => {
    mockPrisma.scheduledJob.update.mockRejectedValue(new Error("db down"));
    await expect(tick(NOW)).resolves.toEqual(["test-job"]);
  });

  it("records a truncated error, still advances nextRunAt, keeps lastSuccessAt", async () => {
    handler.mockRejectedValue(new Error("x".repeat(2000)));
    await tick(NOW);
    const { data } = mockPrisma.scheduledJob.update.mock.calls[0][0];
    expect(data.lastStatus).toBe("Error");
    expect(data.lastError).toHaveLength(1000);
    expect(data.nextRunAt).toEqual(new Date(NOW.getTime() + 5 * 60_000));
    expect(data.lockedUntil).toBeNull();
    expect(data.lastSuccessAt).toBeUndefined();
    expect(data.runs.create).toMatchObject({ status: "Error", error: "x".repeat(1000) });
  });

  it("names the failure when the error has no message", async () => {
    const err = Object.assign(new Error(""), {
      name: "HttpError",
      status: 500,
      request: { method: "GET", url: "https://api.github.com/x" },
    });
    handler.mockRejectedValue(err);
    await tick(NOW);
    expect(mockPrisma.scheduledJob.update.mock.calls[0][0].data.lastError).toBe(
      "HttpError 500 GET https://api.github.com/x",
    );
  });

  it("falls back to the error name alone", async () => {
    handler.mockRejectedValue(Object.assign(new Error(""), { name: "TimeoutError" }));
    await tick(NOW);
    expect(mockPrisma.scheduledJob.update.mock.calls[0][0].data.lastError).toBe("TimeoutError");
  });

  it("stringifies non-Error throws", async () => {
    handler.mockRejectedValue("boom");
    await tick(NOW);
    expect(mockPrisma.scheduledJob.update.mock.calls[0][0].data.lastError).toBe("boom");
  });

  it("ignores rows for jobs no longer in the registry", async () => {
    mockPrisma.scheduledJob.findMany.mockResolvedValue([jobRow({ name: "ghost" })]);
    const ran = await tick(NOW);
    expect(ran).toEqual([]);
    expect(handler).not.toHaveBeenCalled();
  });
});

describe("runJob", () => {
  it("force-runs without the nextRunAt predicate but keeps the lease predicate", async () => {
    const result = await runJob("test-job", { force: true });
    expect(result).toEqual({ ran: true });

    const claim = mockPrisma.scheduledJob.updateMany.mock.calls[0][0];
    expect(claim.where.nextRunAt).toBeUndefined();
    expect(claim.where.enabled).toBeUndefined();
    expect(claim.where.OR).toEqual([
      { lockedUntil: null },
      { lockedUntil: { lt: expect.any(Date) } },
    ]);
    expect(handler).toHaveBeenCalled();
  });

  it("a kick run bypasses nextRunAt but still requires the job to be enabled", async () => {
    await runJob("test-job", { kick: true });
    const claim = mockPrisma.scheduledJob.updateMany.mock.calls[0][0];
    expect(claim.where.enabled).toBe(true);
    expect(claim.where.nextRunAt).toBeUndefined();
  });

  it("does not run a disabled job on a kick", async () => {
    mockPrisma.scheduledJob.updateMany.mockResolvedValue({ count: 0 });
    expect(await runJob("test-job", { kick: true })).toMatchObject({ ran: false });
    expect(handler).not.toHaveBeenCalled();
  });

  it("refuses to overlap an in-flight run", async () => {
    mockPrisma.scheduledJob.updateMany.mockResolvedValue({ count: 0 });
    const result = await runJob("test-job", { force: true });
    expect(result.ran).toBe(false);
    expect(handler).not.toHaveBeenCalled();
  });

  it("rejects unknown jobs", async () => {
    const result = await runJob("nope", { force: true });
    expect(result).toEqual({ ran: false, error: 'Unknown job "nope"' });
  });

  it("surfaces the handler error while reporting the run happened", async () => {
    handler.mockRejectedValue(new Error("boom"));
    const result = await runJob("test-job", { force: true });
    expect(result).toEqual({ ran: true, error: "boom" });
  });

  it("surfaces partial failures from a manual run", async () => {
    handler.mockResolvedValue({ items: 1, failed: 1, errors: ["x: nope"] });
    expect(await runJob("test-job", { force: true })).toEqual({ ran: true, error: "1 failed: x: nope" });
  });

  it("records every manual run in the history, even a quiet one", async () => {
    handler.mockResolvedValue({ items: 0 });
    await runJob("test-job", { force: true });
    expect(mockPrisma.scheduledJob.update.mock.calls[0][0].data.runs.create).toMatchObject({
      trigger: "Manual",
      status: "Success",
    });
  });
});

describe("kicked runs", () => {
  it("do not move nextRunAt, so tick-only work still runs on schedule", async () => {
    await runJob("test-job", { kick: true });
    expect(mockPrisma.scheduledJob.update.mock.calls[0][0].data.nextRunAt).toBeUndefined();
  });

  it("do not overwrite a scheduled run's error with a clean result", async () => {
    mockPrisma.scheduledJob.findUnique.mockResolvedValue(jobRow({ lastStatus: "Error", lastError: "prune failed" }));
    await runJob("test-job", { kick: true });
    const { data } = mockPrisma.scheduledJob.update.mock.calls[0][0];
    expect(data.lastStatus).toBeUndefined();
    expect(data.lastError).toBeUndefined();
    expect(data.lastRunAt).toBeInstanceOf(Date);
    expect(data.lastSuccessAt).toBeUndefined();
  });

  it("advance lastSuccessAt when the last run was clean", async () => {
    mockPrisma.scheduledJob.findUnique.mockResolvedValue(jobRow({ lastStatus: "Success" }));
    await runJob("test-job", { kick: true });
    expect(mockPrisma.scheduledJob.update.mock.calls[0][0].data.lastSuccessAt).toBeInstanceOf(Date);
  });

  it("do not add a history row for a failure the last run already recorded", async () => {
    mockPrisma.scheduledJob.findUnique.mockResolvedValue(jobRow({ lastStatus: "Error", lastError: "boom" }));
    handler.mockRejectedValue(new Error("boom"));
    await runJob("test-job", { kick: true });
    const { data } = mockPrisma.scheduledJob.update.mock.calls[0][0];
    expect(data.runs).toBeUndefined();
    expect(data.lastStatus).toBe("Error");
  });

  it("add a history row when a kick fails differently", async () => {
    mockPrisma.scheduledJob.findUnique.mockResolvedValue(jobRow({ lastStatus: "Error", lastError: "other" }));
    handler.mockRejectedValue(new Error("boom"));
    await runJob("test-job", { kick: true });
    expect(mockPrisma.scheduledJob.update.mock.calls[0][0].data.runs.create).toMatchObject({ trigger: "Kick", error: "boom" });
  });

  it("leave no history row when clean, even with work done", async () => {
    handler.mockResolvedValue({ items: 5 });
    await runJob("test-job", { kick: true });
    expect(mockPrisma.scheduledJob.update.mock.calls[0][0].data.runs).toBeUndefined();
  });

  it("record a Warning in the history", async () => {
    handler.mockResolvedValue({ items: 1, failed: 1, errors: ["x: nope"] });
    await runJob("test-job", { kick: true });
    expect(mockPrisma.scheduledJob.update.mock.calls[0][0].data.runs.create).toMatchObject({ trigger: "Kick", status: "Warning" });
  });

  it("still record their own failures", async () => {
    mockPrisma.scheduledJob.findUnique.mockResolvedValue(jobRow({ lastStatus: "Error" }));
    handler.mockRejectedValue(new Error("boom"));
    await runJob("test-job", { kick: true });
    const { data } = mockPrisma.scheduledJob.update.mock.calls[0][0];
    expect(data.lastStatus).toBe("Error");
    expect(data.runs.create).toMatchObject({ trigger: "Kick", status: "Error", error: "boom" });
  });
});

describe("runJob kick mode", () => {
  const flush = () => new Promise((r) => setTimeout(r, 0));

  function holdFirstRun() {
    let release!: () => void;
    handler.mockImplementationOnce(() => new Promise((r) => (release = () => r({ items: 1 }))));
    return () => release();
  }

  it("bypasses nextRunAt but respects enabled", async () => {
    await runJob("test-job", { kick: true });
    const claim = mockPrisma.scheduledJob.updateMany.mock.calls[0][0];
    expect(claim.where.enabled).toBe(true);
    expect(claim.where.nextRunAt).toBeUndefined();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("tells the handler it was a kick, and not on tick or force runs", async () => {
    await runJob("test-job", { kick: true });
    await runJob("test-job", { force: true });
    await tick(NOW);
    expect(handler.mock.calls[0]![0]).toMatchObject({ kick: true });
    expect(handler.mock.calls[1]![0].kick).toBeUndefined();
    expect(handler.mock.calls[2]![0].kick).toBeUndefined();
  });

  it("does not run a disabled job", async () => {
    mockPrisma.scheduledJob.updateMany.mockResolvedValue({ count: 0 });
    expect(await runJob("test-job", { kick: true })).toMatchObject({ ran: false });
    expect(handler).not.toHaveBeenCalled();
  });

  it("marks dirty without touching the DB when a local run is in flight, then reruns once", async () => {
    const release = holdFirstRun();
    const first = runJob("test-job", { kick: true });
    await flush();
    const callsBefore = mockPrisma.scheduledJob.updateMany.mock.calls.length;
    const findsBefore = mockPrisma.scheduledJob.findUnique.mock.calls.length;

    await runJob("test-job", { kick: true });
    await runJob("test-job", { kick: true });
    expect(mockPrisma.scheduledJob.updateMany).toHaveBeenCalledTimes(callsBefore);
    expect(mockPrisma.scheduledJob.findUnique).toHaveBeenCalledTimes(findsBefore);
    expect(handler).toHaveBeenCalledTimes(1);

    release();
    await first;
    await flush();
    expect(handler).toHaveBeenCalledTimes(2);
    await flush();
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it("also reruns when the scheduled tick is the local run", async () => {
    const release = holdFirstRun();
    const ticking = tick(NOW);
    await flush();
    await runJob("test-job", { kick: true });
    release();
    await ticking;
    await flush();
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it("does not mark dirty when the lease is held by another machine", async () => {
    mockPrisma.scheduledJob.updateMany.mockResolvedValueOnce({ count: 0 });
    await runJob("test-job", { kick: true });
    await runJob("test-job", { kick: true });
    await flush();
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

describe("runJob without kick mode", () => {
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it.each([{ force: true }, {}])("never reruns after a refused run (%o)", async (opts) => {
    let release!: () => void;
    handler.mockImplementationOnce(() => new Promise((r) => (release = () => r({ items: 1 }))));
    mockPrisma.scheduledJob.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValue({ count: 0 });

    const first = runJob("test-job", { force: true });
    await flush();
    expect(await runJob("test-job", opts)).toMatchObject({ ran: false });
    mockPrisma.scheduledJob.updateMany.mockResolvedValue({ count: 1 });
    release();
    await first;
    await flush();
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

describe("kickJob", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("coalesces a burst of kicks into one run", async () => {
    kickJob("test-job");
    kickJob("test-job");
    kickJob("test-job");
    expect(handler).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(300);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("runs again for a kick after the window", async () => {
    kickJob("test-job");
    await vi.advanceTimersByTimeAsync(300);
    kickJob("test-job");
    await vi.advanceTimersByTimeAsync(300);
    expect(handler).toHaveBeenCalledTimes(2);
  });
});

describe("resolveJobSettings", () => {
  const def = fakeJob({
    settings: [
      { key: "hours", label: "Hours", unit: "h", min: 0, max: 24, default: 2 },
    ],
  });

  it("uses stored values when valid, defaults otherwise", () => {
    expect(resolveJobSettings(def, { hours: 5 })).toEqual({ hours: 5 });
    expect(resolveJobSettings(def, { hours: 99 })).toEqual({ hours: 2 });
    expect(resolveJobSettings(def, { hours: "5" })).toEqual({ hours: 2 });
    expect(resolveJobSettings(def, null)).toEqual({ hours: 2 });
    expect(resolveJobSettings(def, { other: 1 })).toEqual({ hours: 2 });
  });

  it("returns an empty object for jobs with no declared settings", () => {
    expect(resolveJobSettings(fakeJob(), { anything: 1 })).toEqual({});
  });
});

describe("startJobRunner kicks", () => {
  it("kick-runs events-dispatch and webhook-deliver (respecting enabled) when their kicks arrive", async () => {
    const dispatch = vi.fn().mockResolvedValue({});
    const deliver = vi.fn().mockResolvedValue({});
    JOBS.splice(
      0,
      JOBS.length,
      fakeJob({ name: "events-dispatch", handler: dispatch as never }),
      fakeJob({ name: "webhook-deliver", handler: deliver as never }),
    );
    startJobRunner();
    kicks.deliver.forEach((run) => run());
    await vi.waitFor(() => expect(deliver).toHaveBeenCalledOnce());
    expect(mockPrisma.scheduledJob.updateMany.mock.calls[0][0].where.enabled).toBe(true);
    expect(dispatch).not.toHaveBeenCalled();
    kicks.dispatch.forEach((run) => run());
    await vi.waitFor(() => expect(dispatch).toHaveBeenCalledOnce());
  });
});
