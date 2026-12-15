import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    $transaction: vi.fn(),
    projectChartString: { findFirst: vi.fn(), update: vi.fn(), create: vi.fn() },
  },
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { ChartStringValidationError, recordProjectChartString } from "~/lib/chart-string.server";

const db = prisma as unknown as {
  $transaction: ReturnType<typeof vi.fn>;
  projectChartString: Record<"findFirst" | "update" | "create", ReturnType<typeof vi.fn>>;
};

const input = { projectId: "p1", termId: "t26f", chartString: "521765.5000.B04373.XXXXX.330", createdById: "u1" };
const request = new Request("http://x");

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.projectChartString.findFirst.mockResolvedValue(null);
  db.projectChartString.create.mockResolvedValue({ id: "cs1", supersedesId: null });
});

describe("recordProjectChartString", () => {
  it("writes the row and emits project.chart_string.set with the audit detail kept out of data", async () => {
    await recordProjectChartString({ ...input, fundingType: "DALI_PTAEO", request });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "project.chart_string.set",
      entityId: "p1",
      actor: { kind: "member", userId: "u1" },
      data: { termId: "t26f", type: expect.any(String), fundingType: "DALI_PTAEO", superseded: false },
      auditMetadata: { chartString: expect.any(String), supersededId: null, warnings: expect.any(Array) },
      request,
    });
  });

  it("deactivates the current row before inserting and flags the event as superseding", async () => {
    db.projectChartString.findFirst.mockResolvedValue({ id: "old" });
    db.projectChartString.create.mockResolvedValue({ id: "cs2", supersedesId: "old" });
    await recordProjectChartString(input);
    expect(db.projectChartString.update).toHaveBeenCalledWith({ where: { id: "old" }, data: { isCurrent: false } });
    expect(db.projectChartString.update.mock.invocationCallOrder[0]!).toBeLessThan(
      db.projectChartString.create.mock.invocationCallOrder[0]!,
    );
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({
      data: { superseded: true },
      auditMetadata: { supersededId: "old" },
    });
  });

  it("rejects an unparseable string without writing or emitting", async () => {
    await expect(recordProjectChartString({ ...input, chartString: "nope" })).rejects.toBeInstanceOf(
      ChartStringValidationError,
    );
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the insert throws", async () => {
    db.projectChartString.create.mockRejectedValueOnce(new Error("db down"));
    await expect(recordProjectChartString(input)).rejects.toThrow("db down");
    expect(emit).not.toHaveBeenCalled();
  });
});
