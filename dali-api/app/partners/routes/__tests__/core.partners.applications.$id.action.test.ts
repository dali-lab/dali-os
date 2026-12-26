import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/partners/lib/partner-application-update.server", () => ({ updatePartnerApplication: vi.fn() }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn(), isLabMemberSession: vi.fn(async () => true) }));
vi.mock("~/lib/roles");
vi.mock("~/projects/lib/project-settings.server", () => ({ updateProjectSettings: vi.fn() }));
vi.mock("~/lib/feature-flags.server");
vi.mock("~/partners/lib/partner-emails.server");
vi.mock("~/partners/lib/partner-application-delete.server", () => ({ deletePartnerApplication: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { updateProjectSettings } from "~/projects/lib/project-settings.server";
import { requireAuth } from "~/lib/auth";
import { isCore, getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import {
  sendMeetingInviteEmail,
  sendTriageNextStepsEmail,
  sendDecisionRejectedEmail,
  sendLearnMoreRequestEmail,
  sendDecisionAcceptedEmail,
} from "~/partners/lib/partner-emails.server";
import { updatePartnerApplication } from "~/partners/lib/partner-application-update.server";
import { deletePartnerApplication } from "~/partners/lib/partner-application-delete.server";
import { action, shouldRevalidate } from "~/partners/routes/core.partners.applications.$id";

const db = prisma as unknown as Record<string, any>;
const APP_ID = "app-1";

function callAction(fields: Record<string, string | string[]>, search = "") {
  const form = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) {
    if (Array.isArray(v)) v.forEach((x) => form.append(k, x));
    else form.append(k, v);
  }
  const request = new Request(`http://localhost/core/partners/applications/${APP_ID}${search}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  return action({ request, params: { id: APP_ID }, context: {} } as any);
}

const applicant = { name: "Ada", email: "ada@acme.com" };
const actor = { actorUserId: "core-1", request: expect.any(Request) };

beforeEach(() => {
  vi.clearAllMocks();
  (requireAuth as any).mockResolvedValue({
    ok: true,
    user: { sub: "core-1", type: "member", email: "c@dali", firstName: "C", lastName: "" },
  });
  (isCore as any).mockResolvedValue(true);
  (getUserRoles as any).mockResolvedValue({ isCore: true });
  (isFeatureEnabled as any).mockResolvedValue(true);
  db.partnerApplication.findUnique.mockResolvedValue({
    stage: "New",
    applicantContactId: "c1",
    applicantContact: applicant,
    title: "Gallery Kiosk",
  });
  db.partnerApplication.update.mockResolvedValue({});
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  vi.mocked(updatePartnerApplication).mockResolvedValue(true);
  db.partnerMeeting.create.mockResolvedValue({});
  db.partnerMeeting.update.mockResolvedValue({});
  db.partnerMeeting.updateMany = vi.fn().mockResolvedValue({ count: 1 });
});

describe("partner application CRM action — guards", () => {
  it("rejects non-Core callers", async () => {
    (isCore as any).mockResolvedValue(false);
    const res = await callAction({ intent: "accept" });
    expect(res).toMatchObject({ error: expect.stringContaining("permission") });
    expect(db.partnerApplication.update).not.toHaveBeenCalled();
  });
});

describe("triage / decision intents", () => {
  it("offer-meeting sets stage Interview and emails the invite", async () => {
    const res = await callAction({ intent: "offer-meeting", when: "Tue 3pm", details: "Zoom" });
    expect(res).toBeInstanceOf(Response);
    // setApplicationStage also stamps `position` on a move — objectContaining
    // so this test doesn't pin that detail.
    expect(db.partnerApplication.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ stage: "Interview" }) }),
    );
    expect(sendMeetingInviteEmail).toHaveBeenCalledWith("ada@acme.com", "Ada", "Tue 3pm", "Zoom", { applicationId: APP_ID, actorUserId: "core-1" });
  });

  it("offer-meeting requires a time", async () => {
    const res = await callAction({ intent: "offer-meeting", when: "" });
    expect(res).toMatchObject({ error: expect.stringContaining("time") });
    expect(sendMeetingInviteEmail).not.toHaveBeenCalled();
  });

  it("send-application emails next steps without changing stage", async () => {
    await callAction({ intent: "send-application" });
    expect(db.partnerApplication.update).not.toHaveBeenCalled();
    expect(sendTriageNextStepsEmail).toHaveBeenCalledWith(
      "ada@acme.com",
      "Ada",
      expect.any(String),
      { applicationId: APP_ID, actorUserId: "core-1" },
    );
  });

  it("reject requires a rejection reason", async () => {
    const res = await callAction({ intent: "reject", reason: "Out of scope" });
    expect(res).toMatchObject({ error: expect.stringContaining("reason") });
    expect(sendDecisionRejectedEmail).not.toHaveBeenCalled();
  });

  it("reject records the reason and emails", async () => {
    await callAction({ intent: "reject", rejectReason: "NotAFit", reason: "Out of scope" });
    expect(db.partnerApplication.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          stage: "Rejected",
          decisionReason: "Out of scope",
          rejectReason: "NotAFit",
        }),
      }),
    );
    expect(sendDecisionRejectedEmail).toHaveBeenCalledWith("ada@acme.com", "Ada", "Out of scope", { applicationId: APP_ID, actorUserId: "core-1" });
  });

  it("learn-more requires what-we-need and stores it without changing stage", async () => {
    const empty = await callAction({ intent: "learn-more", whatWeNeed: "" });
    expect(empty).toMatchObject({ error: expect.any(String) });
    expect(sendLearnMoreRequestEmail).not.toHaveBeenCalled();

    await callAction({ intent: "learn-more", whatWeNeed: "Share user research" });
    expect(updatePartnerApplication).toHaveBeenCalledWith(APP_ID, { decisionReason: "Share user research" }, actor);
    expect(sendLearnMoreRequestEmail).toHaveBeenCalledWith("ada@acme.com", "Ada", "Share user research", { applicationId: APP_ID, actorUserId: "core-1" });
  });

  it("accept sets stage Accepted and emails with the project title", async () => {
    await callAction({ intent: "accept" });
    expect(db.partnerApplication.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ stage: "Accepted" }) }),
    );
    expect(sendDecisionAcceptedEmail).toHaveBeenCalledWith("ada@acme.com", "Ada", "Gallery Kiosk", { applicationId: APP_ID, actorUserId: "core-1" });
  });
});

describe("email logging", () => {
  it("leaves EmailSent logging to the email helper, so each email is logged once", async () => {
    await callAction({ intent: "offer-meeting", when: "Tue 3pm" });
    await callAction({ intent: "send-application" });
    await callAction({ intent: "reject", rejectReason: "NotAFit" });
    await callAction({ intent: "learn-more", whatWeNeed: "x" });
    await callAction({ intent: "accept" });
    const types = db.partnerActivity.create.mock.calls.map((c: any[]) => c[0].data.type);
    expect(types).not.toContain("EmailSent");
  });
});

describe("eval + acceptance intents", () => {
  it("eval builds a rubric blob from valid 1-5 scores + interview rating", async () => {
    await callAction({
      intent: "eval",
      score_feasibility: "4",
      score_impact: "5",
      score_funding: "0", // out of range → dropped
      evalNotes: "Strong team",
      interviewRating: "4",
    });
    const arg = { data: vi.mocked(updatePartnerApplication).mock.calls[0][1] as any };
    expect(arg.data.evalRubric).toMatchObject({
      feasibility: 4,
      impact: 5,
      notes: "Strong team",
      criteriaVersion: expect.any(Number),
    });
    expect(arg.data.evalRubric.funding).toBeUndefined();
    expect(arg.data.interviewRating).toBe(4);
  });

  it("acceptance stores ambiguity rating (clamped) and funding type", async () => {
    await callAction({ intent: "acceptance", ambiguityRating: "9", fundingType: "DALI_GL" });
    const arg = { data: vi.mocked(updatePartnerApplication).mock.calls[0][1] as any };
    expect(arg.data.ambiguityRating).toBe(5); // clamped to 5
    expect(arg.data.fundingType).toBe("DALI_GL");
  });
});

describe("meeting intents", () => {
  it("meeting-create records a PartnerMeeting with attendees", async () => {
    await callAction({
      intent: "meeting-create",
      meetingDate: "2026-09-01T15:00",
      attendeeUserIds: ["u-1", "u-2"],
      meetingNotes: "Kickoff",
    });
    expect(db.partnerMeeting.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          applicationId: APP_ID,
          attendeeUserIds: ["u-1", "u-2"],
          contactId: "c1",
        }),
      }),
    );
  });

  it.each([
    ["2026-07-01T15:00", "2026-07-01T19:00:00.000Z", "July 1, 2026 at 3:00 PM ET"],
    ["2026-12-01T15:00", "2026-12-01T20:00:00.000Z", "December 1, 2026 at 3:00 PM ET"],
  ])("meeting-create reads %s as Eastern time, in the record and the email", async (typed, stored, emailed) => {
    await callAction({ intent: "meeting-create", meetingDate: typed, notifyPartner: "on" });
    expect(db.partnerMeeting.create.mock.calls[0][0].data.scheduledAt.toISOString()).toBe(stored);
    expect(vi.mocked(sendMeetingInviteEmail).mock.calls[0]![2]).toBe(emailed);
  });

  it("meeting-create refuses a date it can't read", async () => {
    const res = await callAction({ intent: "meeting-create", meetingDate: "tomorrow" });
    expect(res).toMatchObject({ error: "Invalid meeting date." });
    expect(db.partnerMeeting.create).not.toHaveBeenCalled();
  });

  it("meeting-create requires a date", async () => {
    const res = await callAction({ intent: "meeting-create", meetingDate: "" });
    expect(res).toMatchObject({ error: expect.stringContaining("date") });
    expect(db.partnerMeeting.create).not.toHaveBeenCalled();
  });

  it("meeting-debrief validates the outcome enum and scopes the update to the application", async () => {
    await callAction({ intent: "meeting-debrief", meetingId: "m-1", debrief: "Good", outcome: "Advance" });
    expect(db.partnerMeeting.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "m-1", applicationId: APP_ID },
        data: { debrief: "Good", outcome: "Advance" },
      }),
    );

    db.partnerMeeting.updateMany.mockClear();
    await callAction({ intent: "meeting-debrief", meetingId: "m-1", debrief: "x", outcome: "Bogus" });
    const arg = db.partnerMeeting.updateMany.mock.calls[0][0];
    expect(arg.data.outcome).toBeUndefined();
  });

  it("meeting-debrief clears the debrief when it is empty", async () => {
    await callAction({ intent: "meeting-debrief", meetingId: "m-1", debrief: "  " });
    expect(db.partnerMeeting.updateMany.mock.calls[0][0].data).toEqual({ debrief: null });
  });

  it("meeting-debrief for a meeting on another application returns an error", async () => {
    db.partnerMeeting.updateMany.mockResolvedValue({ count: 0 });
    const res = await callAction({ intent: "meeting-debrief", meetingId: "m-other", debrief: "x" });
    expect(res).toEqual({ error: "That meeting no longer exists." });
  });
});


describe("details preserve term planning", () => {
  it("only removes deselected terms and preserves existing rows when adding terms", async () => {
    db.partnerApplicationTargetTerm = { deleteMany: vi.fn(), createMany: vi.fn() };
    db.term.findMany.mockResolvedValue([{ id: "retained" }, { id: "added" }]);
    await callAction({ intent: "details", summary: "Updated", targetTermId: ["retained", "added"] });
    expect(updatePartnerApplication).toHaveBeenCalledWith(APP_ID, { summary: "Updated" }, actor, db);
    expect(db.partnerApplicationTargetTerm.deleteMany).toHaveBeenCalledWith({
      where: { applicationId: APP_ID, termId: { notIn: ["retained", "added"] } },
    });
    expect(db.partnerApplicationTargetTerm.createMany).toHaveBeenCalledWith({
      data: [{ applicationId: APP_ID, termId: "retained" }, { applicationId: APP_ID, termId: "added" }],
      skipDuplicates: true,
    });
  });
});

describe("summary intent", () => {
  it("comes back to the tab it was saved on", async () => {
    const res = (await callAction({ intent: "summary", summary: "New" }, "?tab=details")) as Response;
    expect(res.headers.get("location")).toBe(`/core/partners/applications/${APP_ID}?tab=details`);
  });

  it("updates only the summary, leaving target terms untouched", async () => {
    db.partnerApplicationTargetTerm = { deleteMany: vi.fn(), createMany: vi.fn() };
    await callAction({ intent: "summary", summary: "A fresh synopsis" });
    expect(updatePartnerApplication).toHaveBeenCalledWith(APP_ID, { summary: "A fresh synopsis" }, actor);
    expect(db.partnerApplicationTargetTerm.deleteMany).not.toHaveBeenCalled();
    expect(db.partnerApplicationTargetTerm.createMany).not.toHaveBeenCalled();
  });

  it("clears the summary when the submitted value is blank", async () => {
    await callAction({ intent: "summary", summary: "   " });
    expect(updatePartnerApplication).toHaveBeenCalledWith(APP_ID, { summary: null }, actor);
  });
});

describe("icon intent", () => {
  it("saves on the application before promotion", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({ resultingProjectId: null });
    await callAction({ intent: "icon", iconEmoji: "🚀" }).catch(() => undefined);
    expect(updatePartnerApplication).toHaveBeenCalledWith(APP_ID, { iconEmoji: "🚀" }, actor);
  });

  it("saves on the project after promotion", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({ resultingProjectId: "p1" });
    db.project.update.mockResolvedValue({});
    await callAction({ intent: "icon", iconEmoji: "🚀" }).catch(() => undefined);
    expect(updateProjectSettings).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: "p1", isCore: true, patch: { iconEmoji: "🚀" } }),
    );
    expect(updatePartnerApplication).not.toHaveBeenCalled();
  });

  it("clears the icon", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({ resultingProjectId: null });
    await callAction({ intent: "icon" }).catch(() => undefined);
    expect(updatePartnerApplication).toHaveBeenCalledWith(APP_ID, { iconEmoji: null }, actor);
  });
});

describe("pi intent", () => {
  it("sets a Core member as PI", async () => {
    await callAction({ intent: "pi", piUserId: "core-2" }).catch(() => undefined);
    expect(updatePartnerApplication).toHaveBeenCalledWith(APP_ID, { piUserId: "core-2" }, actor);
  });

  it("clears the PI", async () => {
    await callAction({ intent: "pi" }).catch(() => undefined);
    expect(updatePartnerApplication).toHaveBeenCalledWith(APP_ID, { piUserId: null }, actor);
  });

  it("refuses someone outside Core", async () => {
    (isCore as any).mockImplementation(async (id: string) => id === "core-1");
    const res = await callAction({ intent: "pi", piUserId: "member-1" });
    expect(res).toMatchObject({ error: expect.stringContaining("Core") });
    expect(updatePartnerApplication).not.toHaveBeenCalled();
  });
});

describe("promote intent", () => {
  it("creates the project and moves the application's planning note onto it in the same transaction", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({
      id: APP_ID,
      title: "Gallery Kiosk",
      iconEmoji: null,
      piUserId: null,
      summary: null,
      resultingProjectId: null,
      partnerOrgId: "org-1",
      applicantContactId: "c1",
      applicantContact: { name: "Ada" },
      targetTerms: [],
      domains: [],
    });
    const tx = {
      project: { create: vi.fn().mockResolvedValue({ id: "proj-new", name: "Gallery Kiosk", kind: "Standard", status: "Active" }) },
      event: { create: vi.fn() },
      partnerApplication: {
        findUnique: vi.fn().mockResolvedValue({ stage: "Accepted" }),
        update: vi.fn(),
      },
      planningNote: { updateMany: vi.fn() },
    };
    db.$transaction = vi.fn(async (cb: (t: typeof tx) => unknown) => cb(tx));

    const res = (await callAction({ intent: "promote" })) as Response;

    expect(res.headers.get("Location")).toBe("/projects/proj-new");
    expect(tx.planningNote.updateMany).toHaveBeenCalledWith({
      where: { applicationId: APP_ID },
      data: { applicationId: null, projectId: "proj-new" },
    });
  });
});

describe("promote intent for a returning project", () => {
  const returning = {
    id: APP_ID,
    title: "Research Computing",
    iconEmoji: null,
    piUserId: null,
    summary: null,
    resultingProjectId: null,
    continuesProjectId: "proj-old",
    partnerOrgId: "org-1",
    applicantContactId: "c1",
    applicantContact: { name: "Ada" },
    targetTerms: [{ termId: "t27w" }],
    domains: [{ domainId: "eng", expectedMembers: 2 }],
  };

  it("reopens the old project and redirects to it", async () => {
    db.partnerApplication.findUnique.mockResolvedValue(returning);
    const tx = {
      project: { create: vi.fn(), update: vi.fn() },
      projectTerm: { upsert: vi.fn() },
      projectRoleRequest: { count: vi.fn().mockResolvedValue(0), createMany: vi.fn() },
      projectTermStatus: { upsert: vi.fn() },
      projectPartner: { upsert: vi.fn() },
      planningNote: { findUnique: vi.fn().mockResolvedValue(null) },
      partnerApplication: { findUnique: vi.fn().mockResolvedValue({ stage: "Accepted" }), update: vi.fn() },
    };
    db.$transaction = vi.fn(async (cb: (t: typeof tx) => unknown) => cb(tx));

    const res = (await callAction({ intent: "promote" })) as Response;

    expect(res.headers.get("Location")).toBe("/projects/proj-old");
    expect(tx.project.create).not.toHaveBeenCalled();
    expect(tx.projectTerm.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { projectId_termId: { projectId: "proj-old", termId: "t27w" } } }),
    );
    expect(tx.partnerApplication.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ resultingProjectId: "proj-old" }) }),
    );
  });

  it("asks for a target term before reopening", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({ ...returning, targetTerms: [] });
    db.$transaction = vi.fn();
    expect(await callAction({ intent: "promote" })).toEqual({
      error: "Pick at least one target term before reopening the project.",
    });
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe("delete intent", () => {
  it("deletes the application as the caller and sends them back to the board", async () => {
    vi.mocked(deletePartnerApplication).mockResolvedValue({ ok: true, id: APP_ID, title: "Gallery Kiosk" });
    const res = await callAction({ intent: "delete" });
    expect(res).toBeInstanceOf(Response);
    expect((res as Response).headers.get("Location")).toBe("/core/partners");
    expect(deletePartnerApplication).toHaveBeenCalledWith(APP_ID, "core-1", expect.any(Request));
    expect(db.partnerApplication.update).not.toHaveBeenCalled();
  });

  it("returns the refusal for an application that became a project", async () => {
    vi.mocked(deletePartnerApplication).mockResolvedValue({
      ok: false,
      reason: "promoted",
      message: "This application became a project, so it can't be deleted.",
    });
    expect(await callAction({ intent: "delete" })).toEqual({
      error: "This application became a project, so it can't be deleted.",
    });
  });

  it("is refused for a non-Core caller before anything is deleted", async () => {
    (isCore as any).mockResolvedValue(false);
    expect(await callAction({ intent: "delete" })).toMatchObject({ error: expect.stringContaining("permission") });
    expect(deletePartnerApplication).not.toHaveBeenCalled();
  });
});

it("switches tabs without loading the application again, and still reloads after a save", () => {
  const url = (search: string) => new URL(`http://os.test/core/partners/applications/a1${search}`);
  const change = { currentUrl: url(""), nextUrl: url("?tab=evaluation"), defaultShouldRevalidate: true };
  expect(shouldRevalidate(change as never)).toBe(false);
  expect(shouldRevalidate({ ...change, formMethod: "POST" } as never)).toBe(true);
});

describe("where a saved action leaves the Back button", () => {
  it("replaces the page's own history entry", async () => {
    const res = (await callAction({ intent: "summary", summary: "New" }, "?tab=details")) as Response;
    expect(res.headers.get("Location")).toBe(`/core/partners/applications/${APP_ID}?tab=details`);
    expect(res.headers.get("X-Remix-Replace")).toBe("true");
  });
});
