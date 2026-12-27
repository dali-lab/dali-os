import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("~/lib/db.server");
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
}));
vi.mock("~/lib/roles");
vi.mock("~/signing/lib/activate.server", () => ({ bindVersion: vi.fn(), unbindVersion: vi.fn() }));
vi.mock("~/hiring/lib/cycle-applicants.server", () => ({ changeApplicants: vi.fn() }));
vi.mock("~/hiring/lib/cycle-rosters.server", () => ({ addDomainMentors: vi.fn(), domainMentorIds: vi.fn() }));
vi.mock("~/hiring/lib/hiring-emails.server", () => ({ listHiringEmails: vi.fn() }));
vi.mock("~/hiring/lib/application-form.server", () => ({
  addDomainChallenge: vi.fn(),
  removeDomainChallenge: vi.fn(),
  createCycleApplicationForm: vi.fn(),
}));
vi.mock("~/hiring/lib/cycle-timeline.server", () => ({
  saveCycleTimeline: vi.fn(),
  roundsWithBoards: vi.fn().mockResolvedValue(new Set()),
}));
vi.mock("~/hiring/lib/domain-added-notice", () => ({
  sendDomainAddedNotice: vi.fn(),
  countDomainAddedRecipients: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { bindVersion, unbindVersion } from "~/signing/lib/activate.server";
import { logAuditEvent } from "~/lib/audit";
import { emit, emitMany } from "~/lib/events/emit.server";
import { isAdmin, isCycleAdmin } from "~/lib/roles";
import { changeApplicants } from "~/hiring/lib/cycle-applicants.server";
import { addDomainMentors, domainMentorIds } from "~/hiring/lib/cycle-rosters.server";
import { addDomainChallenge, removeDomainChallenge } from "~/hiring/lib/application-form.server";
import { saveCycleTimeline } from "~/hiring/lib/cycle-timeline.server";
import { sendDomainAddedNotice } from "~/hiring/lib/domain-added-notice";
import { STANDARD_TIMELINE, defaultTimeline } from "~/hiring/lib/cycle-timeline";
import { defaultTimelineFor } from "~/hiring/lib/applicant-groups";
import { action } from "~/hiring/routes/lead.cycle.$id";
import { DECISION_SLICES } from "~/hiring/lib/decision-slices";

const HIRING_LEAD_ID = "hiring-lead-1";
const CYCLE_ID = "cycle-1";
const DOMAIN_ID = "domain-1";
const RV_ID = "rv-1";

const mockPrisma = prisma as unknown as Record<string, any>;

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.user = { findUnique: vi.fn().mockResolvedValue({ id: HIRING_LEAD_ID }) };
  mockPrisma.applicationCycleStatusUpdate = { findFirst: vi.fn(), create: vi.fn().mockResolvedValue({}) };
  mockPrisma.$transaction = vi.fn(async (fn: any) => {
    if (typeof fn === "function") return fn(mockPrisma);
    return Promise.all(fn);
  });
  mockPrisma.domainApplication = { count: vi.fn().mockResolvedValue(0) };
  mockPrisma.rubricVersion = { findUnique: vi.fn() };
  mockPrisma.applicationReview = { count: vi.fn() };
  mockPrisma.domainApplicationCycle = {
    create: vi.fn().mockResolvedValue({}),
    createManyAndReturn: vi.fn().mockImplementation(async ({ data }: any) => data),
    update: vi.fn().mockResolvedValue({}),
    findUnique: vi.fn().mockResolvedValue(null),
    findMany: vi.fn().mockResolvedValue([]),
    deleteMany: vi.fn().mockResolvedValue({}),
  };
  // The action reads the cycle's applicant group before dispatching intents.
  mockPrisma.applicationCycle = {
    update: vi.fn().mockResolvedValue({}),
    findFirst: vi.fn().mockResolvedValue(null),
    findUnique: vi.fn().mockResolvedValue({
      id: CYCLE_ID,
      applicants: "Students",
      statusUpdates: [],
      startTermIds: [],
    }),
  };
  // Every termId write re-floors the cycle's start terms (applyTerm →
  // reflowStartTermsForTermChange), so those two reads have to exist even for
  // the tests that only care about dates.
  mockPrisma.term = {
    findUnique: vi.fn().mockResolvedValue({ startDate: new Date("2026-03-30"), sortKey: 20262 }),
    findMany: vi.fn().mockResolvedValue([
      { id: "t-26s", code: "26S", sortKey: 20262 },
      { id: "t-26f", code: "26F", sortKey: 20264 },
    ]),
  };
  mockPrisma.application = { updateMany: vi.fn().mockResolvedValue({ count: 0 }) };

  vi.mocked(requireAuth).mockResolvedValue({
    ok: true,
    user: { sub: HIRING_LEAD_ID, email: "lead@x.com", type: "user" },
  } as any);
  vi.mocked(isCycleAdmin).mockResolvedValue(true);
});

function makeRequest(form: Record<string, string>) {
  const body = new URLSearchParams(form);
  return new Request(`http://localhost/hiring-lead-admin/cycle/${CYCLE_ID}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
}

function callAction(form: Record<string, string>) {
  return action({
    request: makeRequest(form),
    params: { id: CYCLE_ID },
    context: {},
  } as any);
}

describe("lead.cycle.$id action — hiring lead overrides", () => {
  it("returns 403 when caller is not a hiring lead", async () => {
    vi.mocked(isCycleAdmin).mockResolvedValueOnce(false);
    const res = await callAction({ intent: "hl-set-domain-rubric", domainId: DOMAIN_ID, rubricVersionId: RV_ID });
    expect(res).not.toBeNull();
    expect((res as Response).status).toBe(403);
  });

  describe("hl-set-domain-rubric", () => {
    it("updates the domain's link when no reviews are assigned", async () => {
      mockPrisma.applicationReview.count.mockResolvedValue(0);
      mockPrisma.rubricVersion.findUnique.mockResolvedValue({ id: RV_ID });
      mockPrisma.domainApplicationCycle.findUnique.mockResolvedValue({ rubricVersionId: null });

      await callAction({ intent: "hl-set-domain-rubric", domainId: DOMAIN_ID, rubricVersionId: RV_ID });

      expect(mockPrisma.domainApplicationCycle.update).toHaveBeenCalledWith({
        where: { domainId_applicationCycleId: { domainId: DOMAIN_ID, applicationCycleId: CYCLE_ID } },
        data: { rubricVersionId: RV_ID },
      });
    });

    it("returns 409 and creates no link for a domain that isn't in the cycle", async () => {
      mockPrisma.applicationReview.count.mockResolvedValue(0);
      mockPrisma.rubricVersion.findUnique.mockResolvedValue({ id: RV_ID });
      mockPrisma.domainApplicationCycle.findUnique.mockResolvedValue(null);

      const res = (await callAction({ intent: "hl-set-domain-rubric", domainId: DOMAIN_ID, rubricVersionId: RV_ID })) as Response;

      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "This domain isn't part of this cycle" });
      expect(mockPrisma.domainApplicationCycle.create).not.toHaveBeenCalled();
      expect(mockPrisma.domainApplicationCycle.update).not.toHaveBeenCalled();
      expect(logAuditEvent).not.toHaveBeenCalled();
    });

    it("logs the rubric change with the version before and after", async () => {
      mockPrisma.applicationReview.count.mockResolvedValue(0);
      mockPrisma.rubricVersion.findUnique.mockResolvedValue({ id: RV_ID });
      mockPrisma.domainApplicationCycle.findUnique.mockResolvedValue({ rubricVersionId: "rv-old" });

      await callAction({ intent: "hl-set-domain-rubric", domainId: DOMAIN_ID, rubricVersionId: RV_ID });

      expect(emit).toHaveBeenCalledExactlyOnceWith(mockPrisma, {
        type: "hiring.cycle.domain.updated",
        entityId: DOMAIN_ID,
        actor: { kind: "member", userId: HIRING_LEAD_ID },
        data: { cycleId: CYCLE_ID, domainId: DOMAIN_ID, change: "updated", fields: ["rubricVersionId"] },
        auditMetadata: { before: "rv-old", after: RV_ID },
        request: expect.any(Request),
      });
    });

    it("logs nothing when the rubric is locked by existing reviews", async () => {
      mockPrisma.applicationReview.count.mockResolvedValue(3);
      await callAction({ intent: "hl-set-domain-rubric", domainId: DOMAIN_ID, rubricVersionId: RV_ID });
      expect(emit).not.toHaveBeenCalled();
    });

    it("is a no-op when reviews already exist for this domain", async () => {
      mockPrisma.applicationReview.count.mockResolvedValue(3);

      await callAction({ intent: "hl-set-domain-rubric", domainId: DOMAIN_ID, rubricVersionId: RV_ID });

      expect(mockPrisma.domainApplicationCycle.create).not.toHaveBeenCalled();
    });
  });

  describe("hl-force-mark-ready / hl-force-unmark-ready", () => {
    it("requires confirm=true to flip ready", async () => {
      mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "Draft" });

      await callAction({ intent: "hl-force-mark-ready", domainId: DOMAIN_ID });

      expect(mockPrisma.domainApplicationCycle.create).not.toHaveBeenCalled();
    });

    it("force-marks ready in Draft", async () => {
      mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "Draft" });

      await callAction({ intent: "hl-force-mark-ready", domainId: DOMAIN_ID, confirm: "true" });

      expect(mockPrisma.domainApplicationCycle.create).toHaveBeenCalledWith({
        data: { domainId: DOMAIN_ID, applicationCycleId: CYCLE_ID, isReady: true },
      });
    });

    it("logs one forced ready change through the shared funnel, and none when refused", async () => {
      mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "Draft" });
      await callAction({ intent: "hl-force-mark-ready", domainId: DOMAIN_ID, confirm: "true" });

      expect(emit).toHaveBeenCalledExactlyOnceWith(mockPrisma, {
        type: "hiring.cycle.domain.updated",
        entityId: DOMAIN_ID,
        actor: { kind: "member", userId: HIRING_LEAD_ID },
        data: { cycleId: CYCLE_ID, domainId: DOMAIN_ID, change: "added", fields: ["isReady"] },
        auditMetadata: { ready: true, forced: true },
        request: expect.any(Request),
      });

      vi.mocked(emit).mockClear();
      mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "Open" });
      await callAction({ intent: "hl-force-unmark-ready", domainId: DOMAIN_ID, confirm: "true" });
      expect(emit).not.toHaveBeenCalled();
    });

    it("publishes a staged domain in an Open cycle once its challenge is linked", async () => {
      mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "Open" });
      mockPrisma.applicationCycle.findUnique.mockResolvedValue({ id: CYCLE_ID, applicants: "Students", hasChallenges: true, statusUpdates: [], startTermIds: [] });
      mockPrisma.cycleDomainForm = { count: vi.fn().mockResolvedValue(1) };

      await callAction({ intent: "hl-force-mark-ready", domainId: DOMAIN_ID, confirm: "true" });

      expect(mockPrisma.domainApplicationCycle.create).toHaveBeenCalledWith({
        data: { domainId: DOMAIN_ID, applicationCycleId: CYCLE_ID, isReady: true },
      });
    });

    it("refuses to publish a staged domain with no challenge form", async () => {
      mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "Open" });
      mockPrisma.applicationCycle.findUnique.mockResolvedValue({ id: CYCLE_ID, applicants: "Students", hasChallenges: true, statusUpdates: [], startTermIds: [] });
      mockPrisma.cycleDomainForm = { count: vi.fn().mockResolvedValue(0) };

      const res = (await callAction({ intent: "hl-force-mark-ready", domainId: DOMAIN_ID, confirm: "true" })) as Response;

      expect(res.status).toBe(409);
      expect(mockPrisma.domainApplicationCycle.create).not.toHaveBeenCalled();
    });

    it("never unmarks ready once the cycle is open", async () => {
      mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "Open" });

      const res = (await callAction({ intent: "hl-force-unmark-ready", domainId: DOMAIN_ID, confirm: "true" })) as Response;

      expect(res.status).toBe(409);
      expect(mockPrisma.domainApplicationCycle.create).not.toHaveBeenCalled();
    });

    it("is a no-op once review has started", async () => {
      mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "UnderReview" });

      await callAction({ intent: "hl-force-mark-ready", domainId: DOMAIN_ID, confirm: "true" });

      expect(mockPrisma.domainApplicationCycle.create).not.toHaveBeenCalled();
    });

    it("force-unmarks ready", async () => {
      mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "Draft" });

      await callAction({ intent: "hl-force-unmark-ready", domainId: DOMAIN_ID, confirm: "true" });

      expect(mockPrisma.domainApplicationCycle.create).toHaveBeenCalledWith({
        data: { domainId: DOMAIN_ID, applicationCycleId: CYCLE_ID, isReady: false },
      });
    });
  });

  describe("set-close-date", () => {
    it("stores the picker date and leaves originalCloseDate null when no extension is active", async () => {
      mockPrisma.applicationCycle.findUnique.mockResolvedValue({
        id: CYCLE_ID,
        closeDate: null,
        originalCloseDate: null,
        statusUpdates: [{ newStatus: "Draft" }],
      });

      await callAction({ intent: "set-close-date", closeDate: "2026-06-01" });

      expect(mockPrisma.applicationCycle.update).toHaveBeenCalledTimes(1);
      const updateArgs = mockPrisma.applicationCycle.update.mock.calls[0][0];
      expect(updateArgs.where).toEqual({ id: CYCLE_ID });
      expect(updateArgs.data.originalCloseDate).toBeNull();
      expect(updateArgs.data.closeDate).toBeInstanceOf(Date);
    });

    it("preserves the extension delta when picker is moved while extension is active", async () => {
      // Original: 2099-06-01 23:59:59 EDT, currently extended by 48h. Far
      // future so the past-close guard on Open cycles never trips.
      const oldOriginal = new Date("2099-06-02T03:59:59Z");
      const oldClose = new Date(oldOriginal.getTime() + 48 * 3_600_000);
      mockPrisma.applicationCycle.findUnique.mockResolvedValue({
        id: CYCLE_ID,
        closeDate: oldClose,
        originalCloseDate: oldOriginal,
        statusUpdates: [{ newStatus: "Open" }],
      });

      await callAction({ intent: "set-close-date", closeDate: "2099-06-05" });

      const updateArgs = mockPrisma.applicationCycle.update.mock.calls[0][0];
      // New original is whatever zonedDayEndUtc(2099, 6, 5, "America/New_York") returns;
      // the close should be that + the preserved 48h delta.
      const newOriginal = updateArgs.data.originalCloseDate as Date;
      const newClose = updateArgs.data.closeDate as Date;
      expect(newOriginal).toBeInstanceOf(Date);
      expect(newClose.getTime() - newOriginal.getTime()).toBe(48 * 3_600_000);
    });

    it("clears originalCloseDate even when the close date is being unset", async () => {
      mockPrisma.applicationCycle.findUnique.mockResolvedValue({
        id: CYCLE_ID,
        closeDate: new Date("2026-05-15T23:59:59Z"),
        originalCloseDate: null,
        statusUpdates: [{ newStatus: "Open" }],
      });

      await callAction({ intent: "set-close-date", closeDate: "" });

      expect(mockPrisma.applicationCycle.update).toHaveBeenCalledWith({
        where: { id: CYCLE_ID },
        data: { closeDate: null, originalCloseDate: null },
      });
    });

    it("reopens the cycle when manually setting a future date on a closed cycle", async () => {
      // Cycle that auto-closed (UnderReview materialized). Lead manually
      // re-picks a future date instead of using the Extend button.
      mockPrisma.applicationCycle.findUnique.mockResolvedValue({
        id: CYCLE_ID,
        statusUpdates: [{ newStatus: "UnderReview" }],
      });
      // Pick a date far enough in the future that it's clearly past `Date.now()`
      // regardless of when this test runs.
      const futureYear = new Date().getUTCFullYear() + 1;

      await callAction({ intent: "set-close-date", closeDate: `${futureYear}-06-01` });

      expect(mockPrisma.applicationCycleStatusUpdate.create).toHaveBeenCalledWith({
        data: { applicationCycleId: CYCLE_ID, newStatus: "Open", userId: HIRING_LEAD_ID },
      });
    });

    it("does not reopen on set-close-date when status is already Open", async () => {
      mockPrisma.applicationCycle.findUnique.mockResolvedValue({
        id: CYCLE_ID,
        statusUpdates: [{ newStatus: "Open" }],
      });
      const futureYear = new Date().getUTCFullYear() + 1;

      await callAction({ intent: "set-close-date", closeDate: `${futureYear}-06-01` });

      expect(mockPrisma.applicationCycleStatusUpdate.create).not.toHaveBeenCalled();
    });
  });

  describe("extend-close-date", () => {
    it("anchors originalCloseDate to the current close on the first extension", async () => {
      const closeDate = new Date(Date.now() + 86_400_000); // tomorrow
      mockPrisma.applicationCycle.findUnique.mockResolvedValue({
        id: CYCLE_ID,
        closeDate,
        originalCloseDate: null,
        statusUpdates: [{ newStatus: "Open" }],
      });

      await callAction({ intent: "extend-close-date", amount: "48", unit: "hours" });

      // Set-total semantics: closeDate = original + 48h (where original is
      // the pre-extension close).
      const expectedClose = new Date(closeDate.getTime() + 48 * 3_600_000);
      expect(mockPrisma.applicationCycle.update).toHaveBeenCalledWith({
        where: { id: CYCLE_ID },
        data: { closeDate: expectedClose, originalCloseDate: closeDate },
      });
      expect(mockPrisma.applicationCycleStatusUpdate.create).not.toHaveBeenCalled();
    });

    it("replaces (not stacks) the extension on subsequent calls", async () => {
      // Cycle has original=tomorrow, currently extended by 2 days. Lead saves
      // a new extension of 1 day → final close should be original+1d, not
      // alreadyExtended+1d.
      const original = new Date(Date.now() + 86_400_000);
      const alreadyExtended = new Date(original.getTime() + 2 * 86_400_000);
      mockPrisma.applicationCycle.findUnique.mockResolvedValue({
        id: CYCLE_ID,
        closeDate: alreadyExtended,
        originalCloseDate: original,
        statusUpdates: [{ newStatus: "Open" }],
      });

      await callAction({ intent: "extend-close-date", amount: "1", unit: "days" });

      const expectedClose = new Date(original.getTime() + 86_400_000);
      expect(mockPrisma.applicationCycle.update).toHaveBeenCalledWith({
        where: { id: CYCLE_ID },
        data: { closeDate: expectedClose, originalCloseDate: original },
      });
    });

    it("is idempotent — calling extend(48h) twice ends at original+48h, not original+96h", async () => {
      // Common scenario: lead clicks Save extension twice by accident, or
      // re-saves the same extension after a page reload. The result must be
      // the same as one save.
      const original = new Date(Date.now() + 86_400_000);
      const oldClose = new Date(original.getTime() + 48 * 3_600_000);
      mockPrisma.applicationCycle.findUnique.mockResolvedValue({
        id: CYCLE_ID,
        closeDate: oldClose,
        originalCloseDate: original,
        statusUpdates: [{ newStatus: "Open" }],
      });

      await callAction({ intent: "extend-close-date", amount: "48", unit: "hours" });

      expect(mockPrisma.applicationCycle.update).toHaveBeenCalledWith({
        where: { id: CYCLE_ID },
        data: { closeDate: oldClose, originalCloseDate: original },
      });
    });

    it("reopens the cycle when extending past now after auto-close", async () => {
      // Cycle that auto-closed yesterday. Lead sets a 48h extension from
      // that past close, which lands in the future — applications reopen.
      const closeDateYesterday = new Date(Date.now() - 86_400_000);
      mockPrisma.applicationCycle.findUnique.mockResolvedValue({
        id: CYCLE_ID,
        closeDate: closeDateYesterday,
        originalCloseDate: null,
        statusUpdates: [{ newStatus: "UnderReview" }],
      });

      await callAction({ intent: "extend-close-date", amount: "48", unit: "hours" });

      const expectedClose = new Date(closeDateYesterday.getTime() + 48 * 3_600_000);
      expect(mockPrisma.applicationCycle.update).toHaveBeenCalledWith({
        where: { id: CYCLE_ID },
        data: { closeDate: expectedClose, originalCloseDate: closeDateYesterday },
      });
      expect(mockPrisma.applicationCycleStatusUpdate.create).toHaveBeenCalledWith({
        data: { applicationCycleId: CYCLE_ID, newStatus: "Open", userId: HIRING_LEAD_ID },
      });
    });

    it("does not reopen when the new close date is still in the past", async () => {
      // Lead extends by 1h on a cycle that auto-closed two days ago — the
      // new close is still in the past, no point reopening.
      const longAgo = new Date(Date.now() - 2 * 86_400_000);
      mockPrisma.applicationCycle.findUnique.mockResolvedValue({
        id: CYCLE_ID,
        closeDate: longAgo,
        originalCloseDate: null,
        statusUpdates: [{ newStatus: "UnderReview" }],
      });

      await callAction({ intent: "extend-close-date", amount: "1", unit: "hours" });

      expect(mockPrisma.applicationCycleStatusUpdate.create).not.toHaveBeenCalled();
    });

    it("rejects non-positive amounts without writing", async () => {
      mockPrisma.applicationCycle.findUnique.mockResolvedValue({
        id: CYCLE_ID,
        closeDate: new Date("2026-05-15T23:59:59Z"),
        originalCloseDate: null,
        statusUpdates: [{ newStatus: "Open" }],
      });

      const res = await callAction({ intent: "extend-close-date", amount: "0", unit: "hours" });

      expect((res as Response).status).toBe(400);
      expect(mockPrisma.applicationCycle.update).not.toHaveBeenCalled();
    });

    it("refuses to extend when no close date is set", async () => {
      mockPrisma.applicationCycle.findUnique.mockResolvedValue({
        id: CYCLE_ID,
        closeDate: null,
        originalCloseDate: null,
        statusUpdates: [{ newStatus: "Draft" }],
      });

      const res = await callAction({ intent: "extend-close-date", amount: "48", unit: "hours" });

      expect((res as Response).status).toBe(400);
      expect(mockPrisma.applicationCycle.update).not.toHaveBeenCalled();
    });
  });

  describe("remove-extension", () => {
    it("snaps closeDate back to originalCloseDate and clears the marker", async () => {
      const original = new Date("2026-05-15T23:59:59Z");
      const extended = new Date("2026-05-17T23:59:59Z");
      mockPrisma.applicationCycle.findUnique.mockResolvedValue({
        id: CYCLE_ID,
        closeDate: extended,
        originalCloseDate: original,
      });

      await callAction({ intent: "remove-extension" });

      expect(mockPrisma.applicationCycle.update).toHaveBeenCalledWith({
        where: { id: CYCLE_ID },
        data: { closeDate: original, originalCloseDate: null, extensionNoticeSentAt: null },
      });
    });

    it("no-ops when no extension is active", async () => {
      mockPrisma.applicationCycle.findUnique.mockResolvedValue({
        id: CYCLE_ID,
        closeDate: new Date("2026-05-15T23:59:59Z"),
        originalCloseDate: null,
      });

      await callAction({ intent: "remove-extension" });

      expect(mockPrisma.applicationCycle.update).not.toHaveBeenCalled();
    });
  });

});

describe("lead.cycle.$id action — set-close-date on a live cycle", () => {
  it("rejects a past date while the cycle is Open instead of silently closing it", async () => {
    mockPrisma.applicationCycle.findUnique.mockResolvedValue({
      id: CYCLE_ID,
      applicants: "Students",
      statusUpdates: [{ newStatus: "Open" }],
    });
    const res = (await callAction({ intent: "set-close-date", closeDate: "2020-01-01" })) as Response;
    expect(mockPrisma.applicationCycle.update).not.toHaveBeenCalled();
    expect(res.headers.get("Location")).toContain("notice=deadline-past");
  });
});

describe("lead.cycle.$id action — set-stages", () => {
  it("updates a stage toggle while the cycle is Draft", async () => {
    mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "Draft" });
    await callAction({ intent: "set-stages", stage: "hasChallenges", value: "false" });
    expect(mockPrisma.applicationCycle.update).toHaveBeenCalledWith({
      where: { id: CYCLE_ID },
      data: { hasChallenges: false },
    });
  });

  it("refuses once the cycle has opened", async () => {
    mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus: "Open" });
    const res = (await callAction({ intent: "set-stages", stage: "hasChallenges", value: "true" })) as Response;
    expect(res.status).toBe(409);
    expect(mockPrisma.applicationCycle.update).not.toHaveBeenCalled();
  });

  it("rejects anything but challenges without writing (rounds live on the timeline)", async () => {
    const res = (await callAction({ intent: "set-stages", stage: "hasInterviews", value: "true" })) as Response;
    expect(res.status).toBe(400);
    expect(mockPrisma.applicationCycle.update).not.toHaveBeenCalled();
  });
});

describe("lead.cycle.$id action — set-confidentiality-agreement", () => {
  beforeEach(() => {
    mockPrisma.signingBinding = {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: "bind-new" }),
      update: vi.fn().mockResolvedValue({ id: "bind-1" }),
      delete: vi.fn().mockResolvedValue({}),
    };
    mockPrisma.signingDocumentVersion = {
      findFirst: vi.fn().mockResolvedValue({ documentId: "doc-1" }),
    };
    vi.mocked(logAuditEvent).mockClear();
  });

  it("binds the version to the cycle scope through bindVersion when none exists", async () => {
    await callAction({ intent: "set-confidentiality-agreement", confidentialityAgreementVersionId: "ver-1" });
    expect(bindVersion).toHaveBeenCalledWith({
      documentId: "doc-1",
      versionId: "ver-1",
      scopeKey: `cycle:${CYCLE_ID}`,
      cycleId: CYCLE_ID,
      bindingId: undefined,
      userId: expect.any(String),
      request: expect.any(Request),
    });
  });

  it("only binds a published version of a hiring agreement", async () => {
    await callAction({ intent: "set-confidentiality-agreement", confidentialityAgreementVersionId: "ver-1" });
    expect(mockPrisma.signingDocumentVersion.findFirst).toHaveBeenCalledWith({
      where: {
        id: "ver-1",
        publishedAt: { not: null },
        document: { gateScope: "HiringCycle", archivedAt: null },
      },
      select: { documentId: true },
    });
  });

  it("refuses a draft or a non-hiring agreement version", async () => {
    mockPrisma.signingDocumentVersion.findFirst.mockResolvedValueOnce(null);
    await callAction({ intent: "set-confidentiality-agreement", confidentialityAgreementVersionId: "member-ver" });
    expect(bindVersion).not.toHaveBeenCalled();
  });

  it("rebinds the existing binding in place", async () => {
    mockPrisma.signingBinding.findFirst.mockResolvedValueOnce({ id: "bind-1", documentId: "doc-1", _count: { signatures: 3 } });
    await callAction({ intent: "set-confidentiality-agreement", confidentialityAgreementVersionId: "ver-2" });
    expect(bindVersion).toHaveBeenCalledWith(expect.objectContaining({ bindingId: "bind-1", versionId: "ver-2", documentId: "doc-1" }));
  });

  it("unbinds an unsigned binding when the picker is cleared", async () => {
    mockPrisma.signingBinding.findFirst.mockResolvedValueOnce({ id: "bind-1", documentId: "doc-1", _count: { signatures: 0 } });
    await callAction({ intent: "set-confidentiality-agreement", confidentialityAgreementVersionId: "" });
    expect(unbindVersion).toHaveBeenCalledWith({
      bindingId: "bind-1",
      documentId: "doc-1",
      scopeKey: `cycle:${CYCLE_ID}`,
      userId: expect.any(String),
      request: expect.any(Request),
    });
  });

  it("keeps a signed binding when the picker is cleared", async () => {
    mockPrisma.signingBinding.findFirst.mockResolvedValueOnce({ id: "bind-1", documentId: "doc-1", _count: { signatures: 2 } });
    const res = (await callAction({ intent: "set-confidentiality-agreement", confidentialityAgreementVersionId: "" })) as Response;
    expect(unbindVersion).not.toHaveBeenCalled();
    expect(res.headers.get("Location")).toContain("notice=confidentiality-signed");
  });
});

describe("lead.cycle.$id action — member cycle reviewer pool", () => {
  beforeEach(() => {
    mockPrisma.applicationCycle.findUnique.mockResolvedValue({ id: CYCLE_ID, applicants: "Interns" });
    mockPrisma.domainApplicationCycle = {
      findMany: vi.fn().mockResolvedValue([{ domainId: "d1" }]),
      createManyAndReturn: vi.fn().mockImplementation(async ({ data }: any) => data),
      deleteMany: vi.fn().mockResolvedValue({}),
    };
    mockPrisma.cycleReviewer = {
      findMany: vi.fn().mockResolvedValue([{ userId: "u1" }]),
      createMany: vi.fn().mockResolvedValue({}),
      createManyAndReturn: vi.fn().mockImplementation(async ({ data }: any) =>
        data.map((d: any, i: number) => ({ id: `new-${i}`, ...d })),
      ),
      deleteMany: vi.fn().mockResolvedValue({}),
    };
    mockPrisma.domainApplication = { findFirst: vi.fn().mockResolvedValue(null) };
  });

  it("adds existing pool members to a newly targeted domain", async () => {
    await callAction({ intent: "set-target-domains", domainIds: JSON.stringify(["d1", "d2"]) });
    expect(mockPrisma.domainApplicationCycle.createManyAndReturn).toHaveBeenCalledWith({
      data: [{ applicationCycleId: CYCLE_ID, domainId: "d2" }],
    });
    expect(emitMany).toHaveBeenCalledWith(mockPrisma, [
      expect.objectContaining({
        type: "hiring.cycle.domain.updated",
        entityId: "d2",
        data: { cycleId: CYCLE_ID, domainId: "d2", change: "added", fields: [] },
      }),
    ]);
    expect(mockPrisma.cycleReviewer.createManyAndReturn).toHaveBeenCalledWith({
      data: [{ userId: "u1", applicationCycleId: CYCLE_ID, domainId: "d2" }],
      skipDuplicates: true,
    });
  });

  it("won't drop a domain applicants already picked", async () => {
    mockPrisma.domainApplication.findFirst.mockResolvedValue({ id: "da-1" });
    const res = (await callAction({ intent: "set-target-domains", domainIds: "[]" })) as Response;
    expect(res.status).toBe(409);
    expect(mockPrisma.domainApplicationCycle.deleteMany).not.toHaveBeenCalled();
  });

  it("puts a new pool member on every domain", async () => {
    await callAction({ intent: "add-reviewer-pool", userId: "u2" });
    expect(mockPrisma.cycleReviewer.createManyAndReturn).toHaveBeenCalledWith({
      data: [{ userId: "u2", applicationCycleId: CYCLE_ID, domainId: "d1" }],
      skipDuplicates: true,
    });
  });

  it("only resets to default reviewers on Lab members cycles", async () => {
    const res = (await callAction({ intent: "reset-default-reviewers" })) as Response;
    expect(res.status).toBe(400);
    expect(mockPrisma.cycleReviewer.deleteMany).not.toHaveBeenCalled();
  });

  it("ignores pool intents on Students cycles", async () => {
    mockPrisma.applicationCycle.findUnique.mockResolvedValue({ id: CYCLE_ID, applicants: "Students" });
    await callAction({ intent: "add-reviewer-pool", userId: "u2" });
    expect(mockPrisma.cycleReviewer.createManyAndReturn).not.toHaveBeenCalled();
  });
});

describe("lead.cycle.$id action — set-applicants", () => {
  it("changes the group, passing whether the actor is an Admin", async () => {
    vi.mocked(isAdmin).mockResolvedValue(true);
    vi.mocked(changeApplicants).mockResolvedValue(null);
    const res = (await callAction({ intent: "set-applicants", applicants: "LabMembers" })) as Response;
    expect(changeApplicants).toHaveBeenCalledWith(CYCLE_ID, "LabMembers", true, {
      userId: HIRING_LEAD_ID,
      request: expect.any(Request),
    });
    expect(res.headers.get("Location")).toContain("notice=applicants-changed");
  });

  it("returns 409 once the cycle has opened", async () => {
    vi.mocked(changeApplicants).mockResolvedValue("not-draft");
    const res = (await callAction({ intent: "set-applicants", applicants: "Interns" })) as Response;
    expect(res.status).toBe(409);
  });

  it("returns 403 when a non-admin touches Lab members", async () => {
    vi.mocked(isAdmin).mockResolvedValue(false);
    vi.mocked(changeApplicants).mockResolvedValue("admin-only");
    const res = (await callAction({ intent: "set-applicants", applicants: "LabMembers" })) as Response;
    expect(res.status).toBe(403);
  });

  it("rejects an unknown group without calling the helper", async () => {
    const res = (await callAction({ intent: "set-applicants", applicants: "Everyone" })) as Response;
    expect(res.status).toBe(400);
    expect(changeApplicants).not.toHaveBeenCalled();
  });
});

describe("lead.cycle.$id action — set-timeline", () => {
  const post = (timeline: unknown) => callAction({ intent: "set-timeline", timeline: JSON.stringify(timeline) });
  const status = (newStatus: string) =>
    mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus });

  beforeEach(() => {
    mockPrisma.applicationCycle.findUnique.mockImplementation(({ select }: any) =>
      Promise.resolve(
        select?.timeline ? { timeline: STANDARD_TIMELINE } : { id: CYCLE_ID, applicants: "Students" },
      ),
    );
    vi.mocked(saveCycleTimeline).mockResolvedValue(null);
    status("Draft");
  });

  it("saves a valid timeline", async () => {
    const moved = STANDARD_TIMELINE.map((b) => (b.kind === "phase" && b.key === "decisions" ? { ...b, weeks: [10, 10] } : b));
    const res = (await post(moved)) as Response;
    expect(saveCycleTimeline).toHaveBeenCalledWith(CYCLE_ID, moved, { actorId: HIRING_LEAD_ID, request: expect.any(Request) });
    expect(res.headers.get("Location")).toContain("notice=timeline-saved");
  });

  it("returns 400 with the reason for an invalid timeline", async () => {
    const noRounds = STANDARD_TIMELINE.filter((b) => b.kind !== "delib" && !(b.kind === "phase" && b.key === "interviews"));
    const res = (await post(noRounds)) as Response;
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/delib round/);
    expect(saveCycleTimeline).not.toHaveBeenCalled();
  });

  it("allows moving weeks after the cycle opens", async () => {
    status("Open");
    const moved = STANDARD_TIMELINE.map((b) => (b.kind === "delib" ? { ...b, label: `${b.label}!` } : b));
    await post(moved);
    expect(saveCycleTimeline).toHaveBeenCalled();
  });

  it("returns 409 on adding or removing blocks after the cycle opens", async () => {
    status("Open");
    const withoutInterviews = defaultTimeline({ firstDelib: true, interviews: false });
    const res = (await post(withoutInterviews)) as Response;
    expect(res.status).toBe(409);
    expect(saveCycleTimeline).not.toHaveBeenCalled();
  });

  it("resets to the audience's default", async () => {
    const res = (await callAction({ intent: "set-timeline", reset: "1" })) as Response;
    expect(saveCycleTimeline).toHaveBeenCalledWith(CYCLE_ID, defaultTimelineFor("Students"), {
      actorId: HIRING_LEAD_ID,
      request: expect.any(Request),
    });
    expect(res.headers.get("Location")).toContain("notice=timeline-reset");
  });

  it("passes on the saver's refusal (e.g. dropping a round with a board)", async () => {
    vi.mocked(saveCycleTimeline).mockResolvedValue("First delib already has a board, so it can't be removed.");
    const res = (await post(STANDARD_TIMELINE)) as Response;
    expect(res.status).toBe(400);
  });
});

describe("lead.cycle.$id action — domain challenges", () => {
  it("adds a challenge to the domain in Draft", async () => {
    vi.mocked(addDomainChallenge).mockResolvedValue(null);
    const res = (await callAction({ intent: "create-challenge-form", domainId: DOMAIN_ID })) as Response;
    expect(addDomainChallenge).toHaveBeenCalledWith(CYCLE_ID, DOMAIN_ID, HIRING_LEAD_ID, null, expect.any(Request), false);
    expect(res.status).toBe(302);
  });

  it("links the form the lead picked", async () => {
    vi.mocked(addDomainChallenge).mockResolvedValue(null);
    await callAction({ intent: "create-challenge-form", domainId: DOMAIN_ID, formId: "form-1" });
    expect(addDomainChallenge).toHaveBeenCalledWith(CYCLE_ID, DOMAIN_ID, HIRING_LEAD_ID, "form-1", expect.any(Request), false);
  });

  it("answers a form used elsewhere with the refusal, and passes the move acknowledgement", async () => {
    vi.mocked(addDomainChallenge).mockResolvedValue({ error: "Used elsewhere", status: 409, needsMove: true });
    const res = (await callAction({ intent: "create-challenge-form", domainId: DOMAIN_ID, formId: "form-1" })) as Response;
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Used elsewhere", needsMove: true });
    vi.mocked(addDomainChallenge).mockResolvedValue(null);
    await callAction({ intent: "create-challenge-form", domainId: DOMAIN_ID, formId: "form-1", allowMove: "1" });
    expect(addDomainChallenge).toHaveBeenLastCalledWith(CYCLE_ID, DOMAIN_ID, HIRING_LEAD_ID, "form-1", expect.any(Request), true);
  });

  it("refuses once the cycle has opened", async () => {
    vi.mocked(addDomainChallenge).mockResolvedValue("not-draft");
    const res = (await callAction({ intent: "create-challenge-form", domainId: DOMAIN_ID })) as Response;
    expect(res.status).toBe(409);
  });

  it("removes only links on this cycle, and not once picked", async () => {
    vi.mocked(removeDomainChallenge).mockResolvedValue("in-use");
    const res = (await callAction({ intent: "remove-challenge-form", cdfId: "cdf-1" })) as Response;
    expect(removeDomainChallenge).toHaveBeenCalledWith("cdf-1", CYCLE_ID, {
      actorId: HIRING_LEAD_ID,
      request: expect.any(Request),
    });
    expect(logAuditEvent).not.toHaveBeenCalled();
    expect(res.status).toBe(409);
  });
});

describe("lead.cycle.$id action — add-domain-mentors", () => {
  beforeEach(() => {
    mockPrisma.domainApplicationCycle.findUnique = vi.fn().mockResolvedValue({ domainId: DOMAIN_ID });
  });

  it("adds the domain's mentors to the chosen roster", async () => {
    vi.mocked(addDomainMentors).mockResolvedValue(3);
    const res = (await callAction({ intent: "add-domain-mentors", role: "reviewer", domainId: DOMAIN_ID })) as Response;
    expect(addDomainMentors).toHaveBeenCalledWith(
      CYCLE_ID,
      DOMAIN_ID,
      "reviewer",
      expect.any(Request),
      undefined,
      HIRING_LEAD_ID,
    );
    expect(logAuditEvent).not.toHaveBeenCalled();
    expect(res.headers.get("Location")).toContain("notice=mentors-added");
    expect(res.headers.get("Location")).toContain("added=3");
  });

  it("says when everyone was already there, or there are no mentors", async () => {
    vi.mocked(addDomainMentors).mockResolvedValue(0);
    vi.mocked(domainMentorIds).mockResolvedValueOnce(["u1"]);
    let res = (await callAction({ intent: "add-domain-mentors", role: "interviewer", domainId: DOMAIN_ID })) as Response;
    expect(res.headers.get("Location")).toContain("notice=mentors-already");
    vi.mocked(domainMentorIds).mockResolvedValueOnce([]);
    res = (await callAction({ intent: "add-domain-mentors", role: "interviewer", domainId: DOMAIN_ID })) as Response;
    expect(res.headers.get("Location")).toContain("notice=mentors-none");
  });

  it("rejects a domain that isn't in the cycle", async () => {
    mockPrisma.domainApplicationCycle.findUnique.mockResolvedValue(null);
    const res = (await callAction({ intent: "add-domain-mentors", role: "reviewer", domainId: "elsewhere" })) as Response;
    expect(res.status).toBe(400);
    expect(addDomainMentors).not.toHaveBeenCalled();
  });

  it("rejects an unknown roster", async () => {
    const res = (await callAction({ intent: "add-domain-mentors", role: "judge", domainId: DOMAIN_ID })) as Response;
    expect(res.status).toBe(400);
    expect(addDomainMentors).not.toHaveBeenCalled();
  });
});

// The save-hiring-email action is gone: email copy is edited only in
// Admin -> Email now. It mattered that it left, not just that it moved — the
// action here was gated on isCycleAdmin, so a per-cycle role could rewrite copy
// every cycle shares. The Setup tab shows whether each email is written and links
// out to edit it.

describe("lead.cycle.$id action — set-term", () => {
  beforeEach(() => {
    // 26F starts Monday 2026-09-14 (a UTC-midnight calendar stamp).
    mockPrisma.term = {
      findUnique: vi.fn().mockResolvedValue({ startDate: new Date("2026-09-14T00:00:00Z"), sortKey: 20264 }),
      // Kept alongside findUnique: applyTerm re-floors start terms on every
      // termId write and reads the whole calendar to do it.
      findMany: vi.fn().mockResolvedValue([
        { id: "t-26s", code: "26S", sortKey: 20262 },
        { id: "t-26f", code: "26F", sortKey: 20264 },
      ]),
    };
  });

  it("fills an unset window with Weeks 4 to 5 of the term", async () => {
    mockPrisma.applicationCycle.findUnique
      .mockResolvedValueOnce({ id: CYCLE_ID, applicants: "Students" })
      .mockResolvedValueOnce({ openDate: null, closeDate: null });
    await callAction({ intent: "set-term", termId: "term-26f" });
    const { data } = mockPrisma.applicationCycle.update.mock.calls[0][0];
    expect(data.termId).toBe("term-26f");
    // Week 4 starts Oct 5: midnight EDT is 04:00Z.
    expect((data.openDate as Date).toISOString()).toBe("2026-10-05T04:00:00.000Z");
    // Week 5 ends Sunday Oct 18: 11:59:59 PM EDT.
    expect((data.closeDate as Date).toISOString()).toBe("2026-10-19T03:59:59.000Z");
  });

  it("keeps dates a lead already chose", async () => {
    mockPrisma.applicationCycle.findUnique
      .mockResolvedValueOnce({ id: CYCLE_ID, applicants: "Students" })
      .mockResolvedValueOnce({ openDate: null, closeDate: new Date("2026-10-30T03:59:59Z") });
    await callAction({ intent: "set-term", termId: "term-26f" });
    expect(mockPrisma.applicationCycle.update.mock.calls[0][0].data).toEqual({ termId: "term-26f" });
  });

  it("rejects an unknown term", async () => {
    mockPrisma.term.findUnique.mockResolvedValue(null);
    const res = (await callAction({ intent: "set-term", termId: "nope" })) as Response;
    expect(res.status).toBe(400);
    expect(mockPrisma.applicationCycle.update).not.toHaveBeenCalled();
  });
});

describe("lead.cycle.$id action — set-open-date", () => {
  it("stores the start of that day in Eastern time", async () => {
    await callAction({ intent: "set-open-date", openDate: "2099-06-01" });
    expect(mockPrisma.applicationCycle.update).toHaveBeenCalledWith({
      where: { id: CYCLE_ID },
      data: { openDate: new Date("2099-06-01T04:00:00.000Z") },
    });
  });

  it("clears the open date when empty", async () => {
    await callAction({ intent: "set-open-date", openDate: "" });
    expect(mockPrisma.applicationCycle.update.mock.calls[0][0].data).toEqual({ openDate: null });
  });
});

describe("lead.cycle.$id action — save-term-dates (one Save for the card)", () => {
  // Existing: 26F, opens Oct 5, closes Oct 18 (11:59:59 PM EDT).
  const before = (status: string) => ({
    termId: "term-26f",
    openDate: new Date("2026-10-05T04:00:00Z"),
    closeDate: new Date("2026-10-19T03:59:59Z"),
    originalCloseDate: null,
    statusUpdates: [{ newStatus: status }],
  });
  beforeEach(() => {
    mockPrisma.term = {
      findUnique: vi.fn().mockResolvedValue({ startDate: new Date("2026-09-14T00:00:00Z"), sortKey: 20264 }),
      // Kept alongside findUnique: applyTerm re-floors start terms on every
      // termId write and reads the whole calendar to do it.
      findMany: vi.fn().mockResolvedValue([
        { id: "t-26s", code: "26S", sortKey: 20262 },
        { id: "t-26f", code: "26F", sortKey: 20264 },
      ]),
    };
  });

  const pickClose = (status: string, closeDate: string) => {
    const cycle = { id: CYCLE_ID, applicants: "Students", startTermIds: [], ...before(status) };
    mockPrisma.applicationCycle.findUnique.mockResolvedValue(cycle);
    mockPrisma.applicationCycle.findUniqueOrThrow = vi.fn().mockResolvedValue(cycle);
    return callAction({ intent: "save-term-dates", termId: "term-26f", openDate: "2026-10-05", closeDate, offerRespondBy: "2026-11-20" });
  };

  it("refuses a close date that has passed while applications are open, and saves nothing", async () => {
    const res = (await pickClose("Open", "2020-01-02")) as Response;
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("That close date has passed.");
    expect(mockPrisma.applicationCycle.update).not.toHaveBeenCalled();
  });

  it("says so when a later close date opened applications again", async () => {
    const res = (await pickClose("UnderReview", "2999-01-02")) as Response;
    expect(res.headers.get("Location")).toContain("notice=deadline-set-reopened");
  });

  it("saves only the term when the dates didn't change", async () => {
    mockPrisma.applicationCycle.findUniqueOrThrow = vi.fn().mockResolvedValue(before("Draft"));
    await callAction({ intent: "save-term-dates", termId: "term-27w", openDate: "2026-10-05", closeDate: "2026-10-18" });
    const datas = mockPrisma.applicationCycle.update.mock.calls.map((c: any) => c[0].data);
    expect(datas).toEqual([{ termId: "term-27w" }]);
  });

  it("saves a changed open date with the term", async () => {
    mockPrisma.applicationCycle.findUniqueOrThrow = vi.fn().mockResolvedValue(before("Draft"));
    await callAction({ intent: "save-term-dates", termId: "term-26f", openDate: "2026-10-07", closeDate: "2026-10-18" });
    const datas = mockPrisma.applicationCycle.update.mock.calls.map((c: any) => c[0].data);
    expect(datas).toEqual([{ termId: "term-26f" }, { openDate: new Date("2026-10-07T04:00:00.000Z") }]);
  });

  it("leaves the open date alone once applications have opened", async () => {
    mockPrisma.applicationCycle.findUniqueOrThrow = vi.fn().mockResolvedValue(before("Open"));
    await callAction({ intent: "save-term-dates", termId: "term-26f", openDate: "2026-10-07", closeDate: "2026-10-18" });
    const datas = mockPrisma.applicationCycle.update.mock.calls.map((c: any) => c[0].data);
    expect(datas).toEqual([{ termId: "term-26f" }]);
  });

  function respondByWrites() {
    return mockPrisma.applicationCycle.update.mock.calls
      .map((c: any) => c[0].data)
      .filter((d: any) => "offerRespondBy" in d || "waitlistRespondBy" in d);
  }

  it("saves both respond-by dates as 11:59 PM Eastern on the chosen day", async () => {
    mockPrisma.applicationCycle.findUniqueOrThrow = vi.fn().mockResolvedValue(before("UnderReview"));
    await callAction({
      intent: "save-term-dates",
      termId: "term-26f",
      openDate: "2026-10-05",
      closeDate: "2026-10-18",
      offerRespondBy: "2026-11-06",
      waitlistRespondBy: "2027-01-15",
    });
    expect(respondByWrites()).toEqual([
      {
        // EST on both days (DST ended Nov 1).
        offerRespondBy: new Date("2026-11-07T04:59:59.000Z"),
        waitlistRespondBy: new Date("2027-01-16T04:59:59.000Z"),
      },
    ]);
  });

  it("clears a respond-by date posted empty", async () => {
    mockPrisma.applicationCycle.findUniqueOrThrow = vi.fn().mockResolvedValue(before("UnderReview"));
    await callAction({
      intent: "save-term-dates",
      termId: "term-26f",
      openDate: "2026-10-05",
      closeDate: "2026-10-18",
      offerRespondBy: "",
      waitlistRespondBy: "2027-01-15",
    });
    expect(respondByWrites()).toEqual([
      { offerRespondBy: null, waitlistRespondBy: new Date("2027-01-16T04:59:59.000Z") },
    ]);
  });

  it("leaves the respond-by dates alone when the card didn't render them", async () => {
    mockPrisma.applicationCycle.findUniqueOrThrow = vi.fn().mockResolvedValue(before("UnderReview"));
    await callAction({ intent: "save-term-dates", termId: "term-26f", openDate: "2026-10-05", closeDate: "2026-10-18" });
    expect(respondByWrites()).toEqual([]);
  });
});

// The picker posts a JSON array alongside the term and dates, so one Save
// covers all three. The floor (no start term before the cycle's own term) is
// re-applied server-side, since the control is only as trustworthy as the body.
describe("lead.cycle.$id action — save-term-dates start terms", () => {
  const before = (status: string) => ({
    termId: "t-26s",
    openDate: null,
    closeDate: null,
    originalCloseDate: null,
    statusUpdates: [{ newStatus: status }],
  });

  const HIRES_EXCLUDED = { none: { decisions: { some: { type: "Accepted", stage: "Released" } } } };

  function startTermWrites() {
    return mockPrisma.applicationCycle.update.mock.calls
      .map((c: any) => c[0].data)
      .filter((d: any) => "startTermIds" in d);
  }

  beforeEach(() => {
    mockPrisma.applicationCycle.findUniqueOrThrow = vi.fn().mockResolvedValue(before("Draft"));
    // The cycle's own term is 26S, so 26S and 26F are offerable and 26W is not.
    mockPrisma.term.findUnique.mockResolvedValue({
      startDate: new Date("2026-03-30T00:00:00Z"),
      sortKey: 20262,
    });
    mockPrisma.term.findMany.mockResolvedValue([
      { id: "t-26w", code: "26W", sortKey: 20261 },
      { id: "t-26s", code: "26S", sortKey: 20262 },
      { id: "t-26f", code: "26F", sortKey: 20264 },
    ]);
    mockPrisma.applicationCycle.findUnique.mockResolvedValue({
      id: CYCLE_ID,
      applicants: "Students",
      statusUpdates: [],
      startTermIds: [],
      term: { sortKey: 20262 },
    });
  });

  it("saves the offered terms chronologically, whatever order they arrive in", async () => {
    await callAction({
      intent: "save-term-dates",
      termId: "t-26s",
      startTermIds: JSON.stringify(["t-26f", "t-26s"]),
    });
    expect(startTermWrites()).toEqual([{ startTermIds: ["t-26s", "t-26f"] }]);
  });

  it("drops a start term earlier than the term the cycle runs in", async () => {
    await callAction({
      intent: "save-term-dates",
      termId: "t-26s",
      startTermIds: JSON.stringify(["t-26w", "t-26s"]),
    });
    expect(startTermWrites()).toEqual([{ startTermIds: ["t-26s"] }]);
  });

  it("stores nothing for an unknown term id", async () => {
    await callAction({
      intent: "save-term-dates",
      termId: "t-26s",
      startTermIds: JSON.stringify(["t-nope"]),
    });
    expect(startTermWrites()).toEqual([{ startTermIds: [] }]);
  });

  it("survives a malformed body rather than throwing", async () => {
    await callAction({
      intent: "save-term-dates",
      termId: "t-26s",
      startTermIds: "not json",
    });
    expect(startTermWrites()).toEqual([{ startTermIds: [] }]);
  });

  it("leaves the stored set alone when the field isn't posted at all", async () => {
    // A card rendered without the picker: non-Students, or the flag off. Absent
    // must not read as "clear them".
    await callAction({ intent: "save-term-dates", termId: "t-26s" });
    expect(startTermWrites()).toEqual([]);
  });

  it("clears picks that the cycle no longer offers when its term moves", async () => {
    mockPrisma.applicationCycle.findUnique.mockResolvedValue({
      id: CYCLE_ID,
      applicants: "Students",
      statusUpdates: [],
      startTermIds: ["t-26s", "t-26f"],
      term: { sortKey: 20264 },
    });
    mockPrisma.term.findUnique.mockResolvedValue({
      startDate: new Date("2026-09-14T00:00:00Z"),
      sortKey: 20264,
    });

    await callAction({ intent: "save-term-dates", termId: "t-26f" });

    // 26S fell below the new 26F floor, so it is dropped as an option and any
    // application that had picked it is reset to "no pick".
    expect(startTermWrites()).toEqual([{ startTermIds: ["t-26f"] }]);
    expect(mockPrisma.application.updateMany).toHaveBeenCalledWith({
      where: {
        applicationCycleId: CYCLE_ID,
        startTermId: { not: null },
        NOT: { startTermId: { in: ["t-26f"] } },
        domainApplications: HIRES_EXCLUDED,
      },
      data: { startTermId: null },
    });
  });

  it("clears picks a lead removed from the offered terms, leaving hires alone", async () => {
    await callAction({
      intent: "save-term-dates",
      termId: "t-26s",
      startTermIds: JSON.stringify(["t-26f"]),
    });
    expect(startTermWrites()).toEqual([{ startTermIds: ["t-26f"] }]);
    expect(mockPrisma.application.updateMany).toHaveBeenCalledWith({
      where: {
        applicationCycleId: CYCLE_ID,
        startTermId: { not: null },
        NOT: { startTermId: { in: ["t-26f"] } },
        domainApplications: HIRES_EXCLUDED,
      },
      data: { startTermId: null },
    });
  });

  it("clears every unhired pick when a lead empties the offered terms", async () => {
    await callAction({
      intent: "save-term-dates",
      termId: "t-26s",
      startTermIds: JSON.stringify([]),
    });
    expect(mockPrisma.application.updateMany).toHaveBeenCalledWith({
      where: {
        applicationCycleId: CYCLE_ID,
        startTermId: { not: null },
        domainApplications: HIRES_EXCLUDED,
      },
      data: { startTermId: null },
    });
  });
});

describe("lead.cycle.$id action — add-domain / remove-domain", () => {
  const status = (newStatus: string) =>
    mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus });
  beforeEach(() => {
    mockPrisma.domainApplicationCycle = {
      createManyAndReturn: vi.fn().mockImplementation(async ({ data }: any) => data),
      deleteMany: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue({ isReady: true }),
    };
  });

  it("adds a domain in Draft and, staged, in Open", async () => {
    for (const s of ["Draft", "Open"]) {
      status(s);
      const res = (await callAction({ intent: "add-domain", domainId: DOMAIN_ID })) as Response;
      expect(res.status).toBe(302);
    }
    expect(mockPrisma.domainApplicationCycle.createManyAndReturn).toHaveBeenCalledTimes(2);
    expect(mockPrisma.domainApplicationCycle.createManyAndReturn).toHaveBeenLastCalledWith({
      data: [{ applicationCycleId: CYCLE_ID, domainId: DOMAIN_ID }],
    });
  });

  it("refuses to add a domain once review has started", async () => {
    status("UnderReview");
    const res = (await callAction({ intent: "add-domain", domainId: DOMAIN_ID })) as Response;
    expect(res.status).toBe(409);
    expect(mockPrisma.domainApplicationCycle.createManyAndReturn).not.toHaveBeenCalled();
  });

  it("removes a live domain in Draft only, a staged one while Open too", async () => {
    status("Open");
    let res = (await callAction({ intent: "remove-domain", domainId: DOMAIN_ID })) as Response;
    expect(res.status).toBe(409);
    expect(mockPrisma.domainApplicationCycle.deleteMany).not.toHaveBeenCalled();

    mockPrisma.domainApplicationCycle.findUnique.mockResolvedValue({ isReady: false });
    mockPrisma.domainApplicationCycle.findMany.mockResolvedValue([{ domainId: DOMAIN_ID }]);
    res = (await callAction({ intent: "remove-domain", domainId: DOMAIN_ID })) as Response;
    expect(res.status).toBe(302);
    expect(mockPrisma.domainApplicationCycle.deleteMany).toHaveBeenCalledWith({
      where: { domainId: DOMAIN_ID, applicationCycleId: CYCLE_ID },
    });
  });
});

describe("lead.cycle.$id action — set-domain-close-date", () => {
  const status = (newStatus: string) =>
    mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus });
  beforeEach(() => {
    mockPrisma.domainApplicationCycle = {
      update: vi.fn().mockResolvedValue({}),
      findUnique: vi.fn().mockResolvedValue({ domainId: DOMAIN_ID, closeDate: new Date("2030-01-01T00:00:00Z") }),
    };
  });

  it("sets end-of-day ET for a future date", async () => {
    status("Open");
    const futureYear = new Date().getUTCFullYear() + 1;
    await callAction({ intent: "set-domain-close-date", domainId: DOMAIN_ID, closeDate: `${futureYear}-06-01` });

    expect(mockPrisma.domainApplicationCycle.update).toHaveBeenCalledTimes(1);
    const args = mockPrisma.domainApplicationCycle.update.mock.calls[0][0];
    expect(args.where).toEqual({
      domainId_applicationCycleId: { domainId: DOMAIN_ID, applicationCycleId: CYCLE_ID },
    });
    expect(args.data.closeDate).toBeInstanceOf(Date);
    expect(args.data.closeDate.getTime()).toBeGreaterThan(Date.now());
  });

  it("clears the close date (inherits the cycle's) when posted empty", async () => {
    status("Draft");
    await callAction({ intent: "set-domain-close-date", domainId: DOMAIN_ID, closeDate: "" });

    expect(mockPrisma.domainApplicationCycle.update).toHaveBeenCalledWith({
      where: { domainId_applicationCycleId: { domainId: DOMAIN_ID, applicationCycleId: CYCLE_ID } },
      data: { closeDate: null },
    });
  });

  it("refuses a date that has already passed", async () => {
    status("Draft");
    const res = (await callAction({
      intent: "set-domain-close-date",
      domainId: DOMAIN_ID,
      closeDate: "2020-01-01",
    })) as Response;

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Pick a date that hasn't passed");
    expect(mockPrisma.domainApplicationCycle.update).not.toHaveBeenCalled();
  });

  it("refuses once the cycle is UnderReview", async () => {
    status("UnderReview");
    const futureYear = new Date().getUTCFullYear() + 1;
    const res = (await callAction({
      intent: "set-domain-close-date",
      domainId: DOMAIN_ID,
      closeDate: `${futureYear}-06-01`,
    })) as Response;

    expect(res.status).toBe(409);
    expect(mockPrisma.domainApplicationCycle.update).not.toHaveBeenCalled();
  });

  it("refuses once the cycle is Completed", async () => {
    status("Completed");
    const res = (await callAction({
      intent: "set-domain-close-date",
      domainId: DOMAIN_ID,
      closeDate: "",
    })) as Response;

    expect(res.status).toBe(409);
    expect(mockPrisma.domainApplicationCycle.update).not.toHaveBeenCalled();
  });
});

describe("lead.cycle.$id action — notify-domain-added", () => {
  const status = (newStatus: string) =>
    mockPrisma.applicationCycleStatusUpdate.findFirst.mockResolvedValue({ newStatus });

  beforeEach(() => {
    mockPrisma.domainApplicationCycle = { findUnique: vi.fn() };
    vi.mocked(sendDomainAddedNotice).mockResolvedValue({ sent: 2, alreadySent: 0, skipped: 0 });
  });

  it("does nothing without confirm=true", async () => {
    status("Open");
    mockPrisma.domainApplicationCycle.findUnique.mockResolvedValue({ isReady: true });
    await callAction({ intent: "notify-domain-added", domainId: DOMAIN_ID });
    expect(sendDomainAddedNotice).not.toHaveBeenCalled();
  });

  it("refuses when the cycle isn't Open", async () => {
    status("Draft");
    mockPrisma.domainApplicationCycle.findUnique.mockResolvedValue({ isReady: true });
    const res = (await callAction({
      intent: "notify-domain-added",
      domainId: DOMAIN_ID,
      confirm: "true",
    })) as Response;
    expect(res.status).toBe(409);
    expect(sendDomainAddedNotice).not.toHaveBeenCalled();
  });

  it("refuses when the domain isn't ready", async () => {
    status("Open");
    mockPrisma.domainApplicationCycle.findUnique.mockResolvedValue({ isReady: false });
    const res = (await callAction({
      intent: "notify-domain-added",
      domainId: DOMAIN_ID,
      confirm: "true",
    })) as Response;
    expect(res.status).toBe(409);
    expect(sendDomainAddedNotice).not.toHaveBeenCalled();
  });

  it("refuses when the domain isn't in the cycle at all", async () => {
    status("Open");
    mockPrisma.domainApplicationCycle.findUnique.mockResolvedValue(null);
    const res = (await callAction({
      intent: "notify-domain-added",
      domainId: DOMAIN_ID,
      confirm: "true",
    })) as Response;
    expect(res.status).toBe(409);
    expect(sendDomainAddedNotice).not.toHaveBeenCalled();
  });

  it("calls the sender once the cycle is Open and the domain is ready, with confirm", async () => {
    status("Open");
    mockPrisma.domainApplicationCycle.findUnique.mockResolvedValue({ isReady: true });
    const res = (await callAction({
      intent: "notify-domain-added",
      domainId: DOMAIN_ID,
      confirm: "true",
    })) as Response;
    expect(sendDomainAddedNotice).toHaveBeenCalledWith(CYCLE_ID, DOMAIN_ID, HIRING_LEAD_ID);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toContain("notice=domain-added-notice-sent");
  });

  it("reports when nobody new was sent to (everyone already sent)", async () => {
    status("Open");
    mockPrisma.domainApplicationCycle.findUnique.mockResolvedValue({ isReady: true });
    vi.mocked(sendDomainAddedNotice).mockResolvedValue({ sent: 0, alreadySent: 2, skipped: 0 });
    const res = (await callAction({
      intent: "notify-domain-added",
      domainId: DOMAIN_ID,
      confirm: "true",
    })) as Response;
    expect(res.headers.get("location")).toContain("notice=domain-added-notice-all-sent");
  });

  it("reports when there's no template bound yet", async () => {
    status("Open");
    mockPrisma.domainApplicationCycle.findUnique.mockResolvedValue({ isReady: true });
    vi.mocked(sendDomainAddedNotice).mockResolvedValue({ sent: 0, alreadySent: 0, skipped: 3 });
    const res = (await callAction({
      intent: "notify-domain-added",
      domainId: DOMAIN_ID,
      confirm: "true",
    })) as Response;
    expect(res.headers.get("location")).toContain("notice=domain-added-notice-not-configured");
  });
});

describe("DECISION_SLICES", () => {
  const row = (stage: string, type: string) => ({ id: `${type}-${stage}`, stage, type });

  it("lists invite Finals under both the round's invites and the Decisions tab", () => {
    const invite = row("Final", "InvitedToInterview");
    expect(DECISION_SLICES.invites.include(invite)).toBe(true);
    expect(DECISION_SLICES.outcomes.include(invite)).toBe(true);
  });

  it("lists outcome Finals only on the Decisions tab", () => {
    const accept = row("Final", "Accepted");
    expect(DECISION_SLICES.invites.include(accept)).toBe(false);
    expect(DECISION_SLICES.outcomes.include(accept)).toBe(true);
  });

  it("keeps Drafts out of every release list", () => {
    const draft = row("Draft", "InvitedToInterview");
    expect(DECISION_SLICES.invites.include(draft)).toBe(false);
    expect(DECISION_SLICES.outcomes.include(draft)).toBe(false);
    expect(DECISION_SLICES.finalize.include(draft)).toBe(true);
  });
});
