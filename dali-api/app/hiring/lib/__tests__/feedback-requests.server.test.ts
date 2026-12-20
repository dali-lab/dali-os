import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn().mockResolvedValue({ inApp: 0, emailed: 0, slackDmed: 0 }) }));
vi.mock("~/lib/promotion-notify.server", () => ({ adminRecipientIds: vi.fn() }));
vi.mock("~/lib/roles", () => ({
  activeDomainLeadWhere: vi.fn().mockResolvedValue({ termId: "t1" }),
  getCoreAccessTermIds: vi.fn().mockResolvedValue(["t1"]),
  isCoreCycle: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { adminRecipientIds } from "~/lib/promotion-notify.server";
import { isCoreCycle } from "~/lib/roles";
import {
  listFeedbackRequests,
  markFeedbackAnswered,
  requestFeedback,
} from "~/hiring/lib/feedback-requests.server";

const db = prisma as any;

function rejectedDa(overrides: Record<string, unknown> = {}) {
  return {
    id: "da1",
    domainId: "dev",
    submittedAt: new Date("2026-10-01"),
    closureReason: null,
    domain: { id: "dev", name: "Fullstack Development" },
    application: {
      applicationCycleId: "c1",
      statusUpdates: [{ newStatus: "Submitted" }],
      user: { firstName: "Ada", lastName: "Lovelace" },
    },
    decisions: [{ stage: "Released", type: "Rejected", interviewRoundId: null }],
    interviews: [],
    feedbackRequest: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.domainApplication = { findFirst: vi.fn().mockResolvedValue(rejectedDa()) };
  db.hiringFeedbackRequest = {
    create: vi.fn().mockResolvedValue({ requestedAt: new Date("2026-12-10T15:00:00Z") }),
    findMany: vi.fn().mockResolvedValue([]),
    update: vi.fn(),
  };
  db.domainLeadAssignment = { findMany: vi.fn().mockResolvedValue([{ userId: "lead-1" }, { userId: "lead-1" }]) };
  db.coreAssignment = { findMany: vi.fn().mockResolvedValue([{ userId: "core-1" }, { userId: "lead-1" }]) };
  vi.mocked(adminRecipientIds).mockResolvedValue(["admin-1"]);
  vi.mocked(isCoreCycle).mockResolvedValue(false);
});

describe("requestFeedback", () => {
  it("only looks up the applicant's own selected domain application", async () => {
    db.domainApplication.findFirst.mockResolvedValue(null);
    const result = await requestFeedback("u-ada", "da1");
    expect(result).toEqual({ ok: false, status: 404, error: "Application not found" });
    expect(db.domainApplication.findFirst.mock.calls[0][0].where).toEqual({
      id: "da1",
      selected: true,
      application: { userId: "u-ada" },
    });
    expect(db.hiringFeedbackRequest.create).not.toHaveBeenCalled();
  });

  it.each([
    ["no released decision", { decisions: [{ stage: "Draft", type: "Rejected", interviewRoundId: null }] }],
    ["an accepted role", { decisions: [{ stage: "Released", type: "Accepted", interviewRoundId: null }] }],
    [
      "a later released decision that isn't a rejection",
      {
        decisions: [
          { stage: "Released", type: "Waitlisted", interviewRoundId: null },
          { stage: "Released", type: "Rejected", interviewRoundId: null },
        ],
      },
    ],
    [
      "a withdrawn application",
      {
        application: {
          applicationCycleId: "c1",
          statusUpdates: [{ newStatus: "Submitted" }, { newStatus: "Withdrawn" }],
          user: { firstName: "Ada", lastName: "Lovelace" },
        },
      },
    ],
  ])("refuses %s", async (_label, overrides) => {
    db.domainApplication.findFirst.mockResolvedValue(rejectedDa(overrides));
    const result = await requestFeedback("u-ada", "da1");
    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(db.hiringFeedbackRequest.create).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("allows one request per role", async () => {
    db.domainApplication.findFirst.mockResolvedValue(rejectedDa({ feedbackRequest: { id: "fr1" } }));
    const result = await requestFeedback("u-ada", "da1");
    expect(result).toEqual({ ok: false, status: 409, error: "You've already requested feedback for this role" });
    expect(db.hiringFeedbackRequest.create).not.toHaveBeenCalled();
  });

  it("treats a concurrent duplicate as already requested", async () => {
    db.hiringFeedbackRequest.create.mockRejectedValue(Object.assign(new Error("dup"), { code: "P2002" }));
    const result = await requestFeedback("u-ada", "da1");
    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(notify).not.toHaveBeenCalled();
  });

  it("stores the request and notifies the role's domain leads and the cycle's leads once each", async () => {
    const result = await requestFeedback("u-ada", "da1");

    expect(result).toEqual({ ok: true, requestedAt: "2026-12-10T15:00:00.000Z" });
    expect(db.hiringFeedbackRequest.create).toHaveBeenCalledWith({
      data: { domainApplicationId: "da1" },
      select: { requestedAt: true },
    });
    expect(db.domainLeadAssignment.findMany).toHaveBeenCalledWith({
      where: { domainId: "dev", termId: "t1" },
      select: { userId: true },
    });
    expect(notify).toHaveBeenCalledTimes(1);
    const args = vi.mocked(notify).mock.calls[0][0];
    expect(args.eventType).toBe("hiring.feedback_requested");
    expect(args.message.vars).toEqual({ personName: "Ada Lovelace", itemTitle: "Fullstack Development" });
    expect(args.recipients).toEqual([
      { userId: "lead-1", link: "/hiring/domain-lead?cycle=c1&domain=dev#feedback-requests" },
      { userId: "admin-1", link: "/hiring/lead/cycle/c1?tab=decisions#feedback-requests" },
      { userId: "core-1", link: "/hiring/lead/cycle/c1?tab=decisions#feedback-requests" },
    ]);
  });

  it("notifies only admins on a Lab members cycle", async () => {
    vi.mocked(isCoreCycle).mockResolvedValue(true);
    await requestFeedback("u-ada", "da1");
    expect(db.domainLeadAssignment.findMany).not.toHaveBeenCalled();
    expect(db.coreAssignment.findMany).not.toHaveBeenCalled();
    expect(vi.mocked(notify).mock.calls[0][0].recipients).toEqual([
      { userId: "admin-1", link: "/hiring/lead/cycle/c1?tab=decisions#feedback-requests" },
    ]);
  });

  it("still succeeds when the notification fails", async () => {
    vi.mocked(notify).mockRejectedValueOnce(new Error("down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await requestFeedback("u-ada", "da1");
    expect(result.ok).toBe(true);
    spy.mockRestore();
  });
});

describe("listFeedbackRequests", () => {
  const row = {
    id: "fr1",
    domainApplicationId: "da1",
    requestedAt: new Date("2026-12-10T15:00:00Z"),
    answeredAt: null,
    answeredBy: null,
    domainApplication: {
      domainId: "dev",
      domain: { name: "Fullstack Development" },
      application: { user: { firstName: "Ada", lastName: "Lovelace", dartmouthEmail: null, netId: "f00abc" } },
    },
  };

  it("scopes to the cycle and, when given, one domain", async () => {
    await listFeedbackRequests("c1", "dev");
    expect(db.hiringFeedbackRequest.findMany.mock.calls[0][0].where).toEqual({
      domainApplication: { application: { applicationCycleId: "c1" }, domainId: "dev" },
    });
    await listFeedbackRequests("c1");
    expect(db.hiringFeedbackRequest.findMany.mock.calls[1][0].where).toEqual({
      domainApplication: { application: { applicationCycleId: "c1" } },
    });
  });

  it("maps each request to the applicant, role and dates", async () => {
    db.hiringFeedbackRequest.findMany.mockResolvedValue([
      row,
      {
        ...row,
        id: "fr2",
        answeredAt: new Date("2026-12-12T15:00:00Z"),
        answeredBy: { firstName: "Grace", lastName: "Hopper" },
        domainApplication: {
          ...row.domainApplication,
          application: { user: { firstName: "Alan", lastName: "Turing", dartmouthEmail: "alan@dartmouth.edu", netId: null } },
        },
      },
    ]);
    expect(await listFeedbackRequests("c1")).toEqual([
      {
        id: "fr1",
        domainApplicationId: "da1",
        applicantName: "Ada Lovelace",
        applicantEmail: "f00abc@dartmouth.edu",
        domainId: "dev",
        domainName: "Fullstack Development",
        requestedAt: "2026-12-10T15:00:00.000Z",
        answeredAt: null,
        answeredByName: null,
      },
      expect.objectContaining({
        id: "fr2",
        applicantName: "Alan Turing",
        applicantEmail: "alan@dartmouth.edu",
        answeredAt: "2026-12-12T15:00:00.000Z",
        answeredByName: "Grace Hopper",
      }),
    ]);
  });
});

describe("markFeedbackAnswered", () => {
  it("records who answered and when", async () => {
    await markFeedbackAnswered("fr1", "lead-1");
    const call = db.hiringFeedbackRequest.update.mock.calls[0][0];
    expect(call.where).toEqual({ id: "fr1" });
    expect(call.data.answeredById).toBe("lead-1");
    expect(call.data.answeredAt).toBeInstanceOf(Date);
  });
});
