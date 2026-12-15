import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    outboundMessage: { count: vi.fn() },
    scheduledJob: { findMany: vi.fn() },
    infraSnapshot: { findFirst: vi.fn() },
  },
}));

import { prisma } from "~/lib/db.server";
import { loadAdminAttention } from "~/admin/lib/attention.server";

const count = vi.mocked(prisma.outboundMessage.count);
const jobs = vi.mocked(prisma.scheduledJob.findMany);
const needsYou = vi.mocked(prisma.infraSnapshot.findFirst);

beforeEach(() => {
  vi.clearAllMocks();
  needsYou.mockResolvedValue(null);
});

const NOW = new Date("2026-07-15T12:00:00Z");

function jobRow(overrides: Record<string, unknown> = {}) {
  return {
    name: "digest",
    enabled: true,
    intervalMinutes: 15,
    nextRunAt: new Date(NOW.getTime() + 60_000),
    lockedUntil: null,
    lastStatus: "Success",
    lastError: null,
    ...overrides,
  };
}

describe("loadAdminAttention", () => {
  it("is empty when nothing failed", async () => {
    count.mockResolvedValue(0);
    jobs.mockResolvedValue([]);
    expect(await loadAdminAttention(NOW)).toEqual({ counts: { messaging: 0, platform: 0, infrastructure: 0 }, items: [] });
  });

  it("counts dead messages and enabled jobs whose last run errored", async () => {
    count.mockResolvedValue(3);
    jobs.mockResolvedValue([
      jobRow({ lastStatus: "Error", lastError: "cap reached" }),
      jobRow({ name: "healthy" }),
    ] as never);
    const { counts, items } = await loadAdminAttention(NOW);
    expect(count).toHaveBeenCalledWith({ where: { status: "Dead" } });
    expect(jobs.mock.calls[0]![0]).toMatchObject({ where: { enabled: true } });
    expect(counts).toEqual({ messaging: 3, platform: 1, infrastructure: 0 });
    expect(items.map((i) => [i.key, i.severity, i.to])).toEqual([
      ["outbox-dead", "red", "/admin/messaging/outbox?status=Dead"],
      ["job-digest", "red", "/admin/platform/jobs"],
    ]);
    expect(items[0]!.title).toBe("3 outbound messages failed permanently");
    expect(items[1]!.detail).toBe("Last error: cap reached");
  });

  it("counts what the console says needs Core, from the stored count", async () => {
    count.mockResolvedValue(0);
    jobs.mockResolvedValue([]);
    needsYou.mockResolvedValue({ payload: { count: 5 } } as never);
    const { counts, items } = await loadAdminAttention(NOW);
    expect(counts.infrastructure).toBe(5);
    expect(items).toEqual([]);
  });

  it("says one message, singular, and covers a job with no recorded error", async () => {
    count.mockResolvedValue(1);
    jobs.mockResolvedValue([jobRow({ name: "sweep", lastStatus: "Error" })] as never);
    const { items } = await loadAdminAttention(NOW);
    expect(items[0]!.title).toBe("1 outbound message failed permanently");
    expect(items[1]!.detail).toBe("Its last run ended in an error.");
  });

  it("flags a job with partial failures in amber", async () => {
    count.mockResolvedValue(0);
    jobs.mockResolvedValue([jobRow({ name: "drain", lastStatus: "Warning", lastError: "2 failed: smtp down" })] as never);
    const { counts, items } = await loadAdminAttention(NOW);
    expect(counts.platform).toBe(1);
    expect(items[0]).toMatchObject({
      severity: "amber",
      title: "drain had failures on its last run",
      detail: "Last error: 2 failed: smtp down",
    });
  });

  it("flags a job that stopped running on schedule", async () => {
    count.mockResolvedValue(0);
    jobs.mockResolvedValue([jobRow({ name: "sweep", nextRunAt: new Date(NOW.getTime() - 60 * 60_000) })] as never);
    const { items } = await loadAdminAttention(NOW);
    expect(items[0]).toMatchObject({ severity: "amber", title: "sweep has not run on schedule" });
    expect(items[0]!.detail).toBe("It was due at 2026-07-15 11:00 UTC. The job runner may have stopped.");
  });

  it("does not flag a job that is running right now", async () => {
    count.mockResolvedValue(0);
    jobs.mockResolvedValue([
      jobRow({ lastStatus: "Error", lockedUntil: new Date(NOW.getTime() + 60_000) }),
    ] as never);
    expect((await loadAdminAttention(NOW)).items).toEqual([]);
  });
});
