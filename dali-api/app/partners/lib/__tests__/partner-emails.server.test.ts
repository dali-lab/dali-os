import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    featureFlag: { findMany: vi.fn(async () => []) },
    partnerActivity: { findMany: vi.fn() },
    user: { findMany: vi.fn() },
  },
}));
vi.mock("~/partners/lib/partner-activity.server", () => ({ logPartnerActivity: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/partners/lib/partner-notify.server", () => ({ notifyPartnerContact: vi.fn().mockResolvedValue({}) }));
vi.mock("~/lib/outbound.server", () => ({
  enqueueOutbound: vi.fn(async () => ({ id: "om-1", deduped: false })),
  drainNow: vi.fn(async () => {}),
}));
vi.mock("~/lib/app-env", () => ({
  getFrontendUrl: vi.fn(() => "https://os.dali.dartmouth.edu"),
  getAppEnv: vi.fn(() => "prod"),
}));

import { enqueueOutbound } from "~/lib/outbound.server";
import { prisma } from "~/lib/db.server";
import { logPartnerActivity } from "~/partners/lib/partner-activity.server";
import { notifyPartnerContact } from "~/partners/lib/partner-notify.server";
import {
  sendTriageNextStepsEmail,
  sendDecisionAcceptedEmail,
  sendDecisionRejectedEmail,
  sendLearnMoreRequestEmail,
  sendMeetingInviteEmail,
  sendMemberEmailConflictEmail,
  sendContractSentEmail,
  sendSowSharedEmail,
  sendPartnerSurveyEmail,
  sendApplicationReceivedEmail,
  sendMeetingRequestDeclinedEmail,
  sendMeetingInviteEmail as sendInvite,
  listPartnerVisibleEmails,
} from "~/partners/lib/partner-emails.server";

const mockEnqueue = enqueueOutbound as unknown as ReturnType<typeof vi.fn>;
const sent = () => mockEnqueue.mock.calls[0][0];

beforeEach(() => {
  vi.clearAllMocks();
});

describe("partner emails escape interpolated values", () => {
  // Contact names, org names and the free-text blocks an operator types into the
  // triage / reject / learn-more modals were spliced into markup raw. A partner
  // controls their own contact name, so this was reachable.
  it("escapes a contact name", async () => {
    await sendTriageNextStepsEmail("p@x.com", '<img src=x onerror="alert(1)">', "steps");
    expect(sent().bodyHtml).not.toContain("<img src=x");
    expect(sent().bodyHtml).toContain("&lt;img");
  });

  it("escapes an operator-typed next-steps block", async () => {
    await sendTriageNextStepsEmail("p@x.com", "Ada", "<script>alert(1)</script>");
    expect(sent().bodyHtml).not.toContain("<script>");
  });

  it("escapes a project name", async () => {
    await sendDecisionAcceptedEmail("p@x.com", "Ada", "<b>Proj</b> & Co");
    expect(sent().bodyHtml).not.toContain("<b>Proj</b>");
    expect(sent().bodyHtml).toContain("&amp;");
  });

  it("escapes a rejection reason", async () => {
    await sendDecisionRejectedEmail("p@x.com", "Ada", "<i>scope</i>");
    expect(sent().bodyHtml).not.toContain("<i>scope</i>");
  });

  it("escapes the learn-more request", async () => {
    await sendLearnMoreRequestEmail("p@x.com", "Ada", "a < b & c");
    expect(sent().bodyHtml).toContain("&lt;");
    expect(sent().bodyHtml).toContain("&amp;");
  });

  it("escapes a proposed meeting time", async () => {
    await sendMeetingInviteEmail("p@x.com", "Ada", "Tue 2pm <ET>");
    expect(sent().bodyHtml).toContain("&lt;ET&gt;");
  });

  it("escapes a contact name on the contract-sent email", async () => {
    await sendContractSentEmail("p@x.com", '<img src=x onerror="alert(1)">', "https://os.dali.dartmouth.edu/x");
    expect(sent().bodyHtml).not.toContain("<img src=x");
  });

  it("escapes a contact name on the SOW-shared email", async () => {
    await sendSowSharedEmail("p@x.com", "<b>Ada</b>", "app-1");
    expect(sent().bodyHtml).not.toContain("<b>Ada</b>");
  });
});

describe("partner emails keep operator line breaks", () => {
  it("preserves newlines in a typed block without turning them into markup", async () => {
    await sendTriageNextStepsEmail("p@x.com", "Ada", "one\ntwo");
    // pre-wrap rather than <br>, so the text is escaped wholesale and the breaks
    // still render.
    expect(sent().bodyHtml).toContain("white-space:pre-wrap");
    expect(sent().bodyHtml).toContain("one\ntwo");
  });
});

describe("partner emails carry a text part", () => {
  it("ships a non-empty plain-text alternative", async () => {
    await sendTriageNextStepsEmail("p@x.com", "Ada", "steps");
    expect(sent().bodyText).toBeTruthy();
    expect(sent().bodyText).not.toMatch(/<[a-z]/i);
  });

  it("flattens the sign-in link to a readable URL", async () => {
    await sendMemberEmailConflictEmail("p@x.com");
    expect(sent().bodyText).toContain("https://os.dali.dartmouth.edu/login");
  });
});

describe("partner emails route to the Partners identity", () => {
  it("sends as Partners, not the hiring address", async () => {
    await sendDecisionAcceptedEmail("p@x.com", "Ada");
    expect(sent().purpose).toBe("Partners");
  });

  it("falls back to a neutral greeting when there is no name", async () => {
    await sendDecisionAcceptedEmail("p@x.com", null);
    expect(sent().bodyHtml).toContain("Hi there,");
  });
});

describe("sendPartnerSurveyEmail", () => {
  it("links to the survey url and dedupes per ProjectPartner", async () => {
    await sendPartnerSurveyEmail(
      "p@x.com",
      "Ada",
      "Alumni Connect",
      "https://os.dali.dartmouth.edu/partner/survey/pp1",
      "pp1",
    );
    expect(sent().bodyHtml).toContain("https://os.dali.dartmouth.edu/partner/survey/pp1");
    expect(sent().dedupKey).toBe("partner.survey.invite:pp1");
    expect(sent().eventType).toBe("partner.survey_invite");
  });

  it("escapes the project name", async () => {
    await sendPartnerSurveyEmail("p@x.com", "Ada", "<b>Proj</b> & Co", "https://x/survey/pp1", "pp1");
    expect(sent().bodyHtml).not.toContain("<b>Proj</b>");
    expect(sent().bodyHtml).toContain("&amp;");
  });
});

const mockLog = logPartnerActivity as unknown as ReturnType<typeof vi.fn>;
const mockNotify = notifyPartnerContact as unknown as ReturnType<typeof vi.fn>;
const db = prisma as unknown as Record<string, any>;
const ctx = { applicationId: "app-1", actorUserId: "core-1" };

describe("email mirror", () => {
  it("logs one partner-visible EmailSent activity with the plain-text body", async () => {
    await sendTriageNextStepsEmail("p@x.com", "Ada", "Please send a brief.", ctx);
    expect(mockLog).toHaveBeenCalledTimes(1);
    expect(mockLog).toHaveBeenCalledWith(expect.anything(), {
      applicationId: "app-1",
      actorUserId: "core-1",
      type: "EmailSent",
      body: expect.stringContaining("Please send a brief."),
      metadata: { kind: "next-steps", subject: "Next steps on your DALI project inquiry", partnerVisible: true },
    });
    expect(mockLog.mock.calls[0][1].body).not.toContain("<p");
  });

  it.each([
    ["meeting invite", () => sendInvite("p@x.com", "Ada", "Tue 2pm", undefined, ctx), "meeting-invite"],
    ["accepted", () => sendDecisionAcceptedEmail("p@x.com", "Ada", "Kiosk", ctx), "accepted"],
    ["rejected", () => sendDecisionRejectedEmail("p@x.com", "Ada", undefined, ctx), "rejected"],
    ["learn more", () => sendLearnMoreRequestEmail("p@x.com", "Ada", "More?", ctx), "learn-more"],
    ["received", () => sendApplicationReceivedEmail("p@x.com", "Ada", "app-1"), "application-received"],
    ["declined", () => sendMeetingRequestDeclinedEmail("p@x.com", "Ada", null, ctx), "meeting-request-declined"],
    ["contract", () => sendContractSentEmail("p@x.com", "Ada", "https://x/sign", ctx), "contract-sent"],
    ["sow shared", () => sendSowSharedEmail("p@x.com", "Ada", "app-1", "core-1"), "sow-shared"],
  ])("logs the %s email exactly once", async (_name, run, kind) => {
    await run();
    expect(mockLog).toHaveBeenCalledTimes(1);
    expect(mockLog.mock.calls[0][1].metadata).toMatchObject({ kind, partnerVisible: true });
    expect(mockLog.mock.calls[0][1].applicationId).toBe("app-1");
  });

  it("does not log when no application is given", async () => {
    await sendPartnerSurveyEmail("p@x.com", "Ada", "Proj", "https://x/survey/pp1", "pp1");
    expect(mockLog).not.toHaveBeenCalled();
  });

  it("does not log or notify when the outbox deduped the message", async () => {
    mockEnqueue.mockResolvedValueOnce({ id: "om-1", deduped: true });
    await sendApplicationReceivedEmail("p@x.com", "Ada", "app-1");
    expect(mockLog).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("keeps the email sent when mirroring fails", async () => {
    mockLog.mockRejectedValueOnce(new Error("db down"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(sendTriageNextStepsEmail("p@x.com", "Ada", "x", ctx)).resolves.toBeUndefined();
    spy.mockRestore();
  });
});

describe("partner in-app mirror", () => {
  it.each([
    ["sow shared", () => sendSowSharedEmail("p@x.com", "Ada", "app-1"), "partner.sow_shared", "/partner/applications/app-1"],
    ["contract", () => sendContractSentEmail("p@x.com", "Ada", "https://x", ctx), "partner.contract_sent", "/partner/applications/app-1"],
    ["accepted", () => sendDecisionAcceptedEmail("p@x.com", "Ada", "K", ctx), "partner.decision", "/partner/applications/app-1"],
    ["rejected", () => sendDecisionRejectedEmail("p@x.com", "Ada", "r", ctx), "partner.decision", "/partner/applications/app-1"],
    ["learn more", () => sendLearnMoreRequestEmail("p@x.com", "Ada", "q", ctx), "partner.more_info_requested", "/partner/applications/app-1"],
    ["declined", () => sendMeetingRequestDeclinedEmail("p@x.com", "Ada", null, ctx), "partner.meeting_request_declined", "/partner/applications/app-1"],
    ["survey", () => sendPartnerSurveyEmail("p@x.com", "Ada", "P", "https://x", "pp1"), "partner.survey_invite", "/partner/survey/pp1"],
  ])("notifies the contact for %s", async (_n, run, eventType, link) => {
    await run();
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify).toHaveBeenCalledWith(
      expect.objectContaining({ eventType, link, contact: { email: "p@x.com" } }),
    );
  });

  it("does not notify for emails that have no in-app counterpart", async () => {
    await sendTriageNextStepsEmail("p@x.com", "Ada", "x", ctx);
    await sendInvite("p@x.com", "Ada", "Tue", undefined, ctx);
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("falls back to the portal home without an application", async () => {
    await sendMeetingRequestDeclinedEmail("p@x.com", "Ada", null);
    expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({ link: "/partner" }));
  });
});

describe("listPartnerVisibleEmails", () => {
  it("queries only EmailSent rows flagged partnerVisible for the application, newest first", async () => {
    db.partnerActivity.findMany.mockResolvedValue([]);
    await listPartnerVisibleEmails("app-1");
    expect(db.partnerActivity.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          applicationId: "app-1",
          type: "EmailSent",
          metadata: { path: ["partnerVisible"], equals: true },
        },
        orderBy: { createdAt: "desc" },
      }),
    );
  });

  it("maps rows to subject, body, sentAt and the sender's full name", async () => {
    const sentAt = new Date("2026-12-01T15:00:00Z");
    db.partnerActivity.findMany.mockResolvedValue([
      { id: "a1", body: "Hello", metadata: { subject: "Hi", partnerVisible: true }, createdAt: sentAt, actorUserId: "core-1" },
      { id: "a2", body: null, metadata: { partnerVisible: true }, createdAt: sentAt, actorUserId: null },
    ]);
    db.user.findMany.mockResolvedValue([{ id: "core-1", firstName: "Grace", lastName: "Hopper" }]);
    expect(await listPartnerVisibleEmails("app-1")).toEqual([
      { id: "a1", subject: "Hi", body: "Hello", sentAt, fromName: "Grace Hopper" },
      { id: "a2", subject: "", body: "", sentAt, fromName: null },
    ]);
  });

  it("filters in the query, so Core notes and unflagged rows never come back", async () => {
    db.partnerActivity.findMany.mockResolvedValue([]);
    await listPartnerVisibleEmails("app-1");
    const { where } = db.partnerActivity.findMany.mock.calls.at(-1)![0];
    expect(where.type).toBe("EmailSent");
    expect(where.metadata).toEqual({ path: ["partnerVisible"], equals: true });
    expect(where.applicationId).toBe("app-1");
  });
});
