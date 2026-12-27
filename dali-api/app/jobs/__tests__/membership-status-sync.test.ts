import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("~/lib/db.server");
const currentTermPhase = vi.fn();
const syncAndRecomputeMembershipStatus = vi.fn();
const resolveMembershipStatus = vi.fn();
const writeMembershipStatus = vi.fn();
const getAppEnv = vi.fn();
vi.mock("~/lib/roles", () => ({ currentTermPhase: (...a: unknown[]) => currentTermPhase(...a) }));
vi.mock("~/lib/app-env", () => ({ getAppEnv: () => getAppEnv() }));
vi.mock("~/lib/membership-status.server", () => ({
  syncAndRecomputeMembershipStatus: (...a: unknown[]) => syncAndRecomputeMembershipStatus(...a),
  resolveMembershipStatus: (...a: unknown[]) => resolveMembershipStatus(...a),
  commencementDate: vi.fn(),
  writeMembershipStatus: (...a: unknown[]) => writeMembershipStatus(...a),
}));

import { mockedPrisma } from "~/test-utils/prisma";
import { runMembershipStatusSync } from "../membership-status-sync.server";

const db = mockedPrisma();
const TERM_START = new Date("2026-09-14T00:00:00Z");
const NOW = new Date(2026, 9, 5, 12, 0, 0);

const ctx = (settings: Record<string, number> = {}, now = NOW) => ({ now, lastSuccessAt: null, settings });
const candidateArgs = () =>
  db.user.findMany.mock.calls[0][0] as { where: { OR: Record<string, unknown>[] }; take: number; orderBy: unknown };
const hasRolloverClause = () => candidateArgs().where.OR.some((c) => JSON.stringify(c).includes('"lt"'));
const member = (over: Record<string, unknown> = {}) => ({
  id: "u1",
  membershipStatus: "Active",
  membershipStatusComputedAt: new Date("2026-10-01"),
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  currentTermPhase.mockResolvedValue({ state: "in-term", term: { startDate: TERM_START } });
  db.user.findMany.mockResolvedValueOnce([] as never).mockResolvedValueOnce([] as never);
  resolveMembershipStatus.mockReturnValue("Active");
  syncAndRecomputeMembershipStatus.mockResolvedValue(true);
  getAppEnv.mockReturnValue("prod");
  vi.stubEnv("DARTMOUTH_API_KEY", "test-key");
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.unstubAllEnvs());

describe("membership-status-sync candidates", () => {
  it("caps candidates at maxApiPerRun, defaulting to 200", async () => {
    await runMembershipStatusSync(ctx());
    expect(candidateArgs().take).toBe(200);

    vi.mocked(db.user.findMany).mockReset().mockResolvedValue([] as never);
    await runMembershipStatusSync(ctx({ maxApiPerRun: 25 }));
    expect(db.user.findMany.mock.calls[0][0]).toMatchObject({ take: 25 });
  });

  it("re-syncs rows cached before the current term started", async () => {
    await runMembershipStatusSync(ctx());
    expect(candidateArgs().where.OR).toContainEqual({ dartmouthPeopleSyncedAt: { lt: TERM_START } });
  });

  it("uses the last term to start during a break, not the upcoming one", async () => {
    currentTermPhase.mockResolvedValue({
      state: "break",
      previous: { startDate: TERM_START },
      next: { startDate: new Date("2027-01-05T00:00:00Z") },
    });
    await runMembershipStatusSync(ctx());
    const or = candidateArgs().where.OR;
    expect(or).toContainEqual({ dartmouthPeopleSyncedAt: { lt: TERM_START } });
    expect(or).not.toContainEqual({ dartmouthPeopleSyncedAt: { lt: new Date("2027-01-05T00:00:00Z") } });
  });

  it("skips the rollover clause before the first term or with no terms", async () => {
    currentTermPhase.mockResolvedValue({ state: "break", previous: null, next: { startDate: TERM_START } });
    await runMembershipStatusSync(ctx());
    expect(candidateArgs().where.OR).toContainEqual({ dartmouthPeopleSyncedAt: null });
    expect(hasRolloverClause()).toBe(false);

    vi.mocked(db.user.findMany).mockReset().mockResolvedValue([] as never);
    currentTermPhase.mockResolvedValue({ state: "no-terms" });
    await runMembershipStatusSync(ctx());
    expect(hasRolloverClause()).toBe(false);
  });

  it("picks the oldest caches first, never-synced before all", async () => {
    await runMembershipStatusSync(ctx());
    expect(candidateArgs().orderBy).toEqual({ dartmouthPeopleSyncedAt: { sort: "asc", nulls: "first" } });
  });

  it("uses the previous class year as the cutoff before June 15", async () => {
    await runMembershipStatusSync(ctx({}, new Date(2026, 5, 14, 12)));
    expect(candidateArgs().where.OR).toContainEqual(
      expect.objectContaining({ membershipStatus: "Active", classYear: { lte: 2025 } }),
    );
  });

  it("uses the current class year as the cutoff from June 15", async () => {
    await runMembershipStatusSync(ctx({}, new Date(2026, 5, 15, 12)));
    expect(candidateArgs().where.OR).toContainEqual(
      expect.objectContaining({ membershipStatus: "Active", classYear: { lte: 2026 } }),
    );
  });

  it("includes the grad-program backfill clause", async () => {
    await runMembershipStatusSync(ctx());
    expect(candidateArgs().where.OR).toContainEqual({
      membershipStatus: "Alumni",
      dartmouthIsStudent: true,
      dartmouthDepartmentClass: null,
    });
  });

  it("force-syncs every candidate", async () => {
    db.user.findMany.mockReset().mockResolvedValueOnce([{ id: "a" }, { id: "b" }] as never).mockResolvedValueOnce([] as never);
    const result = await runMembershipStatusSync(ctx());
    expect(syncAndRecomputeMembershipStatus).toHaveBeenCalledWith("a", { force: true, swallow: false });
    expect(syncAndRecomputeMembershipStatus).toHaveBeenCalledWith("b", { force: true, swallow: false });
    expect(result).toEqual({ items: 2, failed: 0, errors: [], note: "2 refreshed" });
  });

  it("counts a failed refresh and keeps going", async () => {
    db.user.findMany.mockReset().mockResolvedValueOnce([{ id: "a" }, { id: "b" }] as never).mockResolvedValueOnce([] as never);
    syncAndRecomputeMembershipStatus.mockRejectedValueOnce(new Error("People API 503"));
    const result = await runMembershipStatusSync(ctx());
    expect(syncAndRecomputeMembershipStatus).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ items: 1, failed: 1, errors: ["user a: People API 503"], note: "1 refreshed" });
  });

  it("fails the run when every refresh fails, after the cached recompute", async () => {
    db.user.findMany
      .mockReset()
      .mockResolvedValueOnce([{ id: "a" }, { id: "b" }] as never)
      .mockResolvedValueOnce([member({ membershipStatus: "Active" })] as never);
    syncAndRecomputeMembershipStatus.mockRejectedValue(new Error("People API 503"));
    resolveMembershipStatus.mockReturnValue("Alumni");

    await expect(runMembershipStatusSync(ctx())).rejects.toThrow("Every Dartmouth refresh failed (2)");
    expect(writeMembershipStatus).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1", to: "Alumni" }));
  });

  it("does not fail when there was nothing to refresh", async () => {
    await expect(runMembershipStatusSync(ctx())).resolves.toMatchObject({ failed: 0 });
  });

  it("remembers a member whose refresh failed, so the next runs reach the members behind them", async () => {
    db.user.findMany.mockReset().mockResolvedValueOnce([{ id: "a" }, { id: "b" }] as never).mockResolvedValueOnce([] as never);
    syncAndRecomputeMembershipStatus.mockRejectedValueOnce(new Error("People API 503"));
    await runMembershipStatusSync(ctx());
    expect(db.scheduledJob.updateMany).toHaveBeenCalledWith({
      where: { name: "membership-status-sync" },
      data: { state: { failed: { a: NOW.toISOString() } } },
    });
  });

  it("leaves out members that failed in the last three days and says how many", async () => {
    const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
    db.scheduledJob.findUnique.mockResolvedValue({ state: { failed: { a: daysAgo(1), old: daysAgo(4) } } } as never);
    db.user.findMany.mockReset().mockResolvedValueOnce([{ id: "b" }] as never).mockResolvedValueOnce([] as never);
    const result = await runMembershipStatusSync(ctx());
    expect(candidateArgs().where).toMatchObject({ id: { notIn: ["a"] } });
    expect(result.note).toBe("1 refreshed; 1 skipped after a recent failure");
    expect(db.scheduledJob.updateMany).not.toHaveBeenCalled();
  });

  it("does not write state when every refresh worked", async () => {
    db.user.findMany.mockReset().mockResolvedValueOnce([{ id: "a" }] as never).mockResolvedValueOnce([] as never);
    await runMembershipStatusSync(ctx());
    expect(db.scheduledJob.updateMany).not.toHaveBeenCalled();
  });

  it("does not count a candidate that was skipped as refreshed", async () => {
    db.user.findMany.mockReset().mockResolvedValueOnce([{ id: "a" }] as never).mockResolvedValueOnce([] as never);
    syncAndRecomputeMembershipStatus.mockResolvedValue(false);
    expect(await runMembershipStatusSync(ctx())).toMatchObject({ items: 0, failed: 0 });
  });
});

describe("membership-status-sync without the Dartmouth API key", () => {
  beforeEach(() => vi.stubEnv("DARTMOUTH_API_KEY", ""));

  it("fails the run in prod", async () => {
    await expect(runMembershipStatusSync(ctx())).rejects.toThrow("DARTMOUTH_API_KEY is not set");
    expect(writeMembershipStatus).not.toHaveBeenCalled();
  });

  it.each(["staging", "dev"])("recomputes only on %s and says so", async (env) => {
    getAppEnv.mockReturnValue(env);
    db.user.findMany.mockReset().mockResolvedValueOnce([member({ membershipStatusComputedAt: null })] as never);
    const result = await runMembershipStatusSync(ctx());
    expect(syncAndRecomputeMembershipStatus).not.toHaveBeenCalled();
    expect(result).toEqual({ items: 1, failed: 0, errors: [], note: "Dartmouth API key not set, recompute only; 1 status change(s)" });
  });
});

describe("membership-status-sync recompute", () => {
  it("writes only when the status changed or was never computed", async () => {
    db.user.findMany
      .mockReset()
      .mockResolvedValueOnce([] as never)
      .mockResolvedValueOnce([
        member({ id: "same" }),
        member({ id: "changed", membershipStatus: "Student" }),
        member({ id: "never", membershipStatusComputedAt: null }),
      ] as never);
    const result = await runMembershipStatusSync(ctx());
    expect(writeMembershipStatus).toHaveBeenCalledTimes(2);
    expect(writeMembershipStatus).toHaveBeenCalledWith({ userId: "changed", from: "Student", to: "Active", at: NOW });
    expect(writeMembershipStatus).toHaveBeenCalledWith({ userId: "never", from: "Active", to: "Active", at: NOW });
    expect(result.items).toBe(2);
  });

  it("joins refreshed and changed counts in the note", async () => {
    db.user.findMany
      .mockReset()
      .mockResolvedValueOnce([{ id: "a" }] as never)
      .mockResolvedValueOnce([member({ membershipStatusComputedAt: null })] as never);
    const result = await runMembershipStatusSync(ctx());
    expect(result).toEqual({ items: 2, failed: 0, errors: [], note: "1 refreshed; 1 status change(s)" });
  });

  it("counts a failed status write and keeps going", async () => {
    db.user.findMany
      .mockReset()
      .mockResolvedValueOnce([] as never)
      .mockResolvedValueOnce([member({ id: "x", membershipStatusComputedAt: null }), member({ id: "y", membershipStatusComputedAt: null })] as never);
    writeMembershipStatus.mockRejectedValueOnce(new Error("db down"));
    const result = await runMembershipStatusSync(ctx());
    expect(writeMembershipStatus).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ items: 1, failed: 1, errors: ["status write x: db down"] });
  });

  it("returns no note when there is nothing to report", async () => {
    const result = await runMembershipStatusSync(ctx());
    expect(result).toEqual({ items: 0, failed: 0, errors: [], note: undefined });
    expect(writeMembershipStatus).not.toHaveBeenCalled();
  });
});
