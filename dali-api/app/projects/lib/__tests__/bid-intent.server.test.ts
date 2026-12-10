import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), redirectToPortalUnlessLabMember: vi.fn() }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/roles", () => ({ canManageStaffing: vi.fn(), canViewStaffing: vi.fn() }));
vi.mock("~/projects/lib/term-forms-flag.server", () => ({ termFormsEnabled: vi.fn(), withQuery: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { bidExpectedIds, loadBidderIds, loadTermIntents } from "~/projects/lib/bid-intent.server";
import { loadBidIntentView } from "~/projects/lib/term-forms-ui.server";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

beforeEach(() => {
  vi.resetAllMocks();
});

describe("loadTermIntents", () => {
  it("keeps each member's latest answer for the term", async () => {
    db.intentToWork.findMany.mockResolvedValue([
      { userId: "ada", status: "Returning" },
      { userId: "grace", status: "Unsure" },
      { userId: "ada", status: "Off" },
    ]);
    const out = await loadTermIntents("t27w");
    expect(Object.fromEntries(out)).toEqual({ ada: "no", grace: "unsure" });
    expect(db.intentToWork.findMany).toHaveBeenCalledWith({
      where: { termId: "t27w" },
      select: { userId: true, status: true },
      orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
    });
  });
});

describe("loadBidderIds", () => {
  it("returns signed-in bidders from the bound form and other bid forms", async () => {
    db.formSubmission.findMany.mockResolvedValue([{ userId: "ada" }, { userId: "eve" }]);
    const ids = await loadBidderIds({ cycleId: "c1", otherBidFormIds: ["engs"] });
    expect([...ids]).toEqual(["ada", "eve"]);
    expect(db.formSubmission.findMany).toHaveBeenCalledWith({
      where: {
        userId: { not: null },
        OR: [{ staffingCycleId: "c1", slot: "project-bids" }, { formId: { in: ["engs"] }, staffingCycleId: null }],
      },
      select: { userId: true },
      distinct: ["userId"],
    });
  });
});

describe("bidExpectedIds", () => {
  const intents = new Map([
    ["ada", "yes"],
    ["lin", "unsure"],
    ["ola", "no"],
  ] as const);

  it("adds people who said yes or unsure to the roster, once each", () => {
    expect(bidExpectedIds(["ada", "grace"], new Map(intents))).toEqual(["ada", "grace", "lin"]);
  });

  it("uses intent alone without a roster, and is unknown with neither", () => {
    expect(bidExpectedIds(null, new Map(intents))).toEqual(["ada", "lin"]);
    expect(bidExpectedIds(null, new Map())).toBeNull();
    expect(bidExpectedIds(null, new Map([["ola", "no"]]))).toBeNull();
  });
});

describe("loadBidIntentView", () => {
  it("lists bidders who didn't say yes, with their intent, and the other forms in saved order", async () => {
    db.intentToWork.findMany.mockResolvedValue([
      { userId: "ada", status: "Returning" },
      { userId: "ken", status: "Off" },
    ]);
    db.formSubmission.findMany.mockResolvedValue([{ userId: "ada" }, { userId: "ken" }, { userId: "dhruv" }]);
    db.form.findMany.mockResolvedValue([
      { id: "design", name: "Design bids" },
      { id: "engs", name: "ENGS bids" },
    ]);
    db.user.findMany.mockResolvedValue([
      { id: "ken", firstName: "Ken", lastName: "T", daliEmail: "ken@dali.dev", dartmouthEmail: null },
      { id: "dhruv", firstName: "Dhruv", lastName: "M", daliEmail: null, dartmouthEmail: "d@dartmouth.edu" },
    ]);
    const { view } = await loadBidIntentView({ cycleId: "c1", termId: "t27w", otherBidFormIds: ["engs", "design"] });
    expect(view.hasIntent).toBe(true);
    expect(view.oddBidders).toEqual([
      { userId: "dhruv", name: "Dhruv M", email: "d@dartmouth.edu", intent: "none" },
      { userId: "ken", name: "Ken T", email: "ken@dali.dev", intent: "no" },
    ]);
    expect(view.otherBidForms.map((f) => f.id)).toEqual(["engs", "design"]);
    expect(db.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: ["ken", "dhruv"] } } }));
  });

  it("has no intent, odd bidders or form lookups when nothing applies", async () => {
    db.intentToWork.findMany.mockResolvedValue([]);
    db.formSubmission.findMany.mockResolvedValue([]);
    const { view } = await loadBidIntentView({ cycleId: "c1", termId: "t27w", otherBidFormIds: [] });
    expect(view).toEqual({ hasIntent: false, oddBidders: [], otherBidForms: [] });
    expect(db.form.findMany).not.toHaveBeenCalled();
  });
});
