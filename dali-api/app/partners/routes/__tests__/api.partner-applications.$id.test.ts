import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  forbidden: vi.fn(() => new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 })),
}));
vi.mock("~/lib/roles");
vi.mock("~/partners/lib/partner-email.server");
vi.mock("~/partners/lib/partner-application-intent.server", () => ({ runPartnerApplicationIntent: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { isCore, getCoreAccessTermIds } from "~/lib/roles";
import { getPartnerContactEmailThreads } from "~/partners/lib/partner-email.server";
import { runPartnerApplicationIntent } from "~/partners/lib/partner-application-intent.server";
import { action, loader } from "~/partners/routes/api.partner-applications.$id";

const db = prisma as unknown as Record<string, any>;
const APP_ID = "app-1";

function callLoader() {
  const request = new Request(`http://localhost/api/partner-applications/${APP_ID}`);
  return loader({ request, params: { id: APP_ID }, context: {} } as any);
}

const baseApplication = {
  id: APP_ID,
  title: "Gallery kiosk",
  summary: "A kiosk for the gallery.",
  stage: "Interview",
  sowDocId: null,
  sowState: "Draft",
  resultingProjectId: null,
  source: "Form",
  evalRubric: null,
  interviewRating: null,
  nextStep: "Send contract",
  nextStepDueAt: null,
  holdUntil: null,
  fundingType: null,
  feeCents: null,
  legalEntityName: null,
  legalEntityAddress: null,
  paymentSchedule: null,
  contractBindingId: null,
  decisionReason: null,
  rejectReason: null,
  partnerOrg: null,
  applicantContact: { id: "contact-1", name: "Ada Lovelace", email: "ada@acme.com" },
  targetTerms: [],
  domains: [],
  formSubmission: null,
  meetings: [],
  meetingRequests: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  (requireAuth as any).mockResolvedValue({
    ok: true,
    user: { sub: "core-1", type: "member", email: "c@dali" },
  });
  (isCore as any).mockResolvedValue(true);
  (getCoreAccessTermIds as any).mockResolvedValue([]);
  (getPartnerContactEmailThreads as any).mockResolvedValue([]);
  db.partnerApplication.findUnique.mockResolvedValue(baseApplication);
  db.partnerActivity.findMany.mockResolvedValue([]);
  db.user.findMany.mockResolvedValue([]);
  db.coreAssignment.findMany.mockResolvedValue([]);
});

describe("GET /api/partner-applications/:id — guards", () => {
  it("rejects non-Core callers", async () => {
    (isCore as any).mockResolvedValue(false);
    const res = (await callLoader()) as Response;
    expect(res.status).toBe(403);
  });

  it("404s on a missing application", async () => {
    db.partnerApplication.findUnique.mockResolvedValue(null);
    const res = (await callLoader()) as Response;
    expect(res.status).toBe(404);
  });
});

describe("GET /api/partner-applications/:id — payload", () => {
  it("returns the application, empty activity, and email threads", async () => {
    const res = (await callLoader()) as Response;
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.application.id).toBe(APP_ID);
    expect(body.application.nextStep).toBe("Send contract");
    expect(body.formAnswers).toEqual([]);
    expect(body.activities).toEqual([]);
    expect(body.emailThreads).toEqual([]);
    expect(body.coreMembers).toEqual([]);
    expect(getPartnerContactEmailThreads).toHaveBeenCalledWith("contact-1");
  });

  it("returns the active cycle's Core members, name-sorted, for the manual log form", async () => {
    (getCoreAccessTermIds as any).mockResolvedValue(["term-1"]);
    db.coreAssignment.findMany.mockResolvedValue([
      { userId: "u-2", user: { firstName: "Zoe", lastName: "Zhang", daliEmail: "zoe@dali" } },
      { userId: "u-1", user: { firstName: "Ada", lastName: "Lovelace", daliEmail: "ada@dali" } },
    ]);
    const res = (await callLoader()) as Response;
    const body = await res.json();
    expect(body.coreMembers).toEqual([
      { userId: "u-1", name: "Ada Lovelace", photoUrl: null },
      { userId: "u-2", name: "Zoe Zhang", photoUrl: null },
    ]);
  });

  it("loads email threads for the applicant contact", async () => {
    (getPartnerContactEmailThreads as any).mockResolvedValue([
      { indexId: "m1", subject: "Hi", firstAt: "2026-01-01", lastAt: "2026-01-01", messageCount: 1, inbound: 1, outbound: 0 },
    ]);
    const res = (await callLoader()) as Response;
    const body = await res.json();
    expect(body.emailThreads).toHaveLength(1);
    expect(getPartnerContactEmailThreads).toHaveBeenCalledWith("contact-1");
  });

  it("maps a meeting's linked ScheduledMeeting onto startTime/meetingUrl", async () => {
    db.partnerApplication.findUnique.mockResolvedValue({
      ...baseApplication,
      meetings: [
        {
          id: "meet-1",
          scheduledAt: new Date("2026-02-01T12:00:00Z"),
          attendeeUserIds: [],
          notes: null,
          debrief: null,
          outcome: null,
          scheduledMeeting: {
            id: "sm-1",
            selectedAt: new Date("2026-02-01T15:00:00Z"),
            meetingUrl: "https://meet.example/abc",
          },
        },
      ],
    });
    const res = (await callLoader()) as Response;
    const body = await res.json();
    expect(body.application.meetings[0].scheduledMeeting).toEqual({
      id: "sm-1",
      startTime: "2026-02-01T15:00:00.000Z",
      meetingUrl: "https://meet.example/abc",
    });
  });
});

describe("POST /api/partner-applications/:id", () => {
  const post = async () => {
    const body = new FormData();
    body.set("intent", "note");
    const request = new Request(`http://localhost/api/partner-applications/${APP_ID}`, { method: "POST", body });
    const res = (await action({ request, params: { id: APP_ID }, context: {} } as any)) as Response;
    return { status: res.status, body: await res.json() };
  };

  it("answers a refused action with its reason and an error status", async () => {
    vi.mocked(runPartnerApplicationIntent).mockResolvedValue({ error: "Note can't be empty." });
    expect(await post()).toEqual({ status: 400, body: { error: "Note can't be empty." } });
  });

  it("answers a saved action with the application's page", async () => {
    vi.mocked(runPartnerApplicationIntent).mockResolvedValue({ ok: true });
    expect(await post()).toEqual({ status: 200, body: { ok: true, url: `/core/partners/applications/${APP_ID}` } });
    const [form, context] = vi.mocked(runPartnerApplicationIntent).mock.calls[0]!;
    expect(form.get("intent")).toBe("note");
    expect(context).toMatchObject({ applicationId: APP_ID, actorUserId: "core-1" });
  });

  it("says where the action leads", async () => {
    vi.mocked(runPartnerApplicationIntent).mockResolvedValue({ ok: true, redirectTo: "/projects/p1" });
    expect((await post()).body).toEqual({ ok: true, url: "/projects/p1" });
  });

  it("does nothing for someone signed out, or not in Core", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: Response.json({ error: "Unauthorized" }, { status: 401 }) } as never);
    expect((await post()).status).toBe(401);
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "m1" } } as never);
    vi.mocked(isCore).mockResolvedValue(false);
    expect((await post()).status).toBe(403);
    expect(runPartnerApplicationIntent).not.toHaveBeenCalled();
  });
});
