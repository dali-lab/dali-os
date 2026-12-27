import { describe, it, expect, beforeEach, vi } from "vitest";

const tx = { staffingPreference: { deleteMany: vi.fn(), createMany: vi.fn() } };
vi.mock("~/lib/db.server", () => ({
  prisma: {
    staffingCycle: { findUnique: vi.fn() },
    formSubmission: { findMany: vi.fn(), update: vi.fn() },
    domainEligibility: { findMany: vi.fn() },
    projectDomain: { findMany: vi.fn() },
    projectRoleRequest: { findMany: vi.fn(async () => []) },
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  },
}));

import { prisma } from "~/lib/db.server";
import { resyncBidSets } from "~/projects/lib/bid-validation";
import type { ColumnMapping } from "~/projects/lib/slot-roles";
import type { Question } from "~/types";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

const pref = (key: string): Question =>
  ({
    key,
    type: "reference",
    required: true,
    data: { label: key, referenceSource: "projects:active-in-term", referenceTermId: "t27w" },
  }) as Question;
const QUESTIONS = [pref("p1"), pref("p2"), pref("p3")];

const COMPLETE: ColumnMapping = {
  version: 1,
  entries: [
    { role: "project", label: "Project 1", source: "question", questionKey: "p1", order: 0 },
    { role: "project", label: "Project 2", source: "question", questionKey: "p2", order: 1 },
    { role: "project", label: "Project 3", source: "question", questionKey: "p3", order: 2 },
    { role: "hiredRoles", label: "Hired roles", source: "builtin", builtin: "hiredRoles", order: 3 },
    { role: "submitter", label: "Submitted by", source: "builtin", builtin: "submitter", order: 4, hidden: true },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  db.staffingCycle.findUnique.mockResolvedValue({ id: "c1", termId: "t27w", maxPreferencesPerMember: 3 });
  db.formSubmission.findMany.mockResolvedValue([
    { userId: "ada", answers: { p1: "alpha", p2: "beta", p3: "gamma" } },
  ]);
  db.domainEligibility.findMany.mockResolvedValue([{ domainId: "dev", level: "P2" }]);
  db.projectDomain.findMany.mockResolvedValue([
    { projectId: "alpha", domainId: "dev" },
    { projectId: "beta", domainId: "dev" },
    { projectId: "gamma", domainId: "dev" },
  ]);
});

describe("resyncBidSets", () => {
  it("does nothing while the board's columns are incomplete", async () => {
    const partial = { version: 1 as const, entries: COMPLETE.entries.slice(0, 2) };
    expect(await resyncBidSets("c1", partial, QUESTIONS)).toBeNull();
    expect(db.formSubmission.findMany).not.toHaveBeenCalled();
    expect(tx.staffingPreference.deleteMany).not.toHaveBeenCalled();
  });

  it("rebuilds each bidder's ranked set from their stored answers, leaving the answers alone", async () => {
    expect(await resyncBidSets("c1", COMPLETE, QUESTIONS)).toEqual({ synced: 1 });
    expect(db.formSubmission.findMany).toHaveBeenCalledWith({
      where: { staffingCycleId: "c1", slot: "project-bids", userId: { not: null } },
      select: { userId: true, answers: true },
    });
    expect(tx.staffingPreference.deleteMany).toHaveBeenCalledWith({ where: { userId: "ada", staffingCycleId: "c1" } });
    const rows = tx.staffingPreference.createMany.mock.calls[0][0].data;
    expect(rows.map((r: { projectId: string; preferenceRank: number }) => [r.projectId, r.preferenceRank])).toEqual([
      ["alpha", 1],
      ["beta", 2],
      ["gamma", 3],
    ]);
    expect(db.formSubmission.update).not.toHaveBeenCalled();
  });

  it("clears a bidder's set when their answers name no project", async () => {
    db.formSubmission.findMany.mockResolvedValue([{ userId: "ada", answers: {} }]);
    await resyncBidSets("c1", COMPLETE, QUESTIONS);
    expect(tx.staffingPreference.deleteMany).toHaveBeenCalled();
    expect(tx.staffingPreference.createMany).not.toHaveBeenCalled();
  });
});
