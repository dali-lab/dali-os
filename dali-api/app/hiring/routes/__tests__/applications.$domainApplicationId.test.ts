import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn() }));
vi.mock("~/hiring/lib/confidentiality", () => ({ requirePageSignedOrRedirect: vi.fn() }));
vi.mock("~/education/lib/engagement.server", () => ({ getEducationEngagement: vi.fn() }));
vi.mock("~/hiring/lib/prior-applications.server", () => ({ listPriorApplications: vi.fn() }));
vi.mock("~/hiring/lib/email-engagement.server", () => ({ getApplicantEmailEngagement: vi.fn() }));
vi.mock("~/hiring/lib/hiring-events.server", () => ({ getHiringEventEngagement: vi.fn() }));
vi.mock("~/collab/read", () => ({ readDocAsBlocks: vi.fn() }));
vi.mock("~/hiring/lib/anonymization.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/hiring/lib/anonymization.server")>()),
  domainApplicationBlindLabel: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { requirePageSignedOrRedirect } from "~/hiring/lib/confidentiality";
import { getEducationEngagement } from "~/education/lib/engagement.server";
import { listPriorApplications } from "~/hiring/lib/prior-applications.server";
import { getApplicantEmailEngagement } from "~/hiring/lib/email-engagement.server";
import { getHiringEventEngagement } from "~/hiring/lib/hiring-events.server";
import { readDocAsBlocks } from "~/collab/read";
import { domainApplicationBlindLabel } from "~/hiring/lib/anonymization.server";
import { loader } from "~/hiring/routes/applications.$domainApplicationId";

const mockPrisma = prisma as unknown as Record<string, any>;

const DA_ID = "da-1";
const APPLICATION_ID = "app-1";
const CYCLE_ID = "cycle-1";

function baseDa() {
  return {
    id: DA_ID,
    domainId: "domain-1",
    answers: {},
    interviewPrepNote: null,
    domain: { id: "domain-1", name: "Design", displayName: "Design" },
    challengeFormVersion: null,
    application: {
      id: APPLICATION_ID,
      answers: {},
      applicationCycleId: CYCLE_ID,
      applicationFormVersion: null,
      applicationCycle: {
        name: "Fall Cycle",
        applicants: "Students",
        timeline: null,
        hasChallenges: false,
        generalRubricVersion: null,
        domains: [],
      },
      statusUpdates: [{ newStatus: "Submitted", createdAt: new Date("2026-01-01") }],
      user: { id: "u-1", firstName: "Ada", lastName: "Lovelace" },
    },
  };
}

function callLoader() {
  return loader({
    request: new Request(`http://localhost/hiring/applications/${DA_ID}`),
    params: { domainApplicationId: DA_ID },
    context: {},
  } as any);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "viewer-1", type: "user" } } as any);
  vi.mocked(getUserRoles).mockResolvedValue({ isAdmin: true, isCore: true, isDomainLead: false } as any);
  vi.mocked(requirePageSignedOrRedirect).mockResolvedValue(null as never);
  vi.mocked(getEducationEngagement).mockResolvedValue([] as never);
  vi.mocked(listPriorApplications).mockResolvedValue([] as never);
  vi.mocked(getApplicantEmailEngagement).mockResolvedValue(null as never);
  vi.mocked(getHiringEventEngagement).mockResolvedValue([] as never);
  vi.mocked(readDocAsBlocks).mockResolvedValue([]);
  vi.mocked(domainApplicationBlindLabel).mockResolvedValue(null);

  mockPrisma.domainApplication = {
    findUnique: vi.fn().mockResolvedValue(baseDa()),
    findMany: vi.fn().mockResolvedValue([{ id: DA_ID }]),
  };
  mockPrisma.domainLeadAssignment = { findFirst: vi.fn().mockResolvedValue(null) };
  mockPrisma.applicationReview = { findMany: vi.fn().mockResolvedValue([]) };
  mockPrisma.interview = { findMany: vi.fn().mockResolvedValue([]) };
  mockPrisma.decision = { findMany: vi.fn().mockResolvedValue([]) };
  mockPrisma.delibsSession = { findMany: vi.fn().mockResolvedValue([]) };
  mockPrisma.cycleReviewer = { findFirst: vi.fn().mockResolvedValue(null) };
  mockPrisma.application = { findMany: vi.fn().mockResolvedValue([{ id: APPLICATION_ID }]) };
});

describe("applications.$domainApplicationId loader — blind review", () => {
  it("blinds the applicant's name while the application has a label", async () => {
    vi.mocked(domainApplicationBlindLabel).mockResolvedValue("Applicant 1");

    const result: any = await callLoader();

    expect(domainApplicationBlindLabel).toHaveBeenCalledWith({ cycleId: CYCLE_ID, domainApplicationId: DA_ID });
    expect(result.blinded).toBe(true);
    expect(result.applicantName).toBe("Applicant 1");
  });

  it("passes blinded=true through to priorApplications and email engagement calls", async () => {
    vi.mocked(domainApplicationBlindLabel).mockResolvedValue("Applicant 1");
    vi.mocked(getApplicantEmailEngagement).mockResolvedValue({
      totals: { inbound: 0, outbound: 0, firstAt: null, lastAt: null },
      threads: [],
    } as never);

    await callLoader();

    expect(listPriorApplications).toHaveBeenCalledWith(
      expect.objectContaining({ hideOutcomes: true }),
    );
    expect(getApplicantEmailEngagement).toHaveBeenCalledWith("u-1", { blinded: true });
  });

  it("shows the real name when the application has no label", async () => {
    const result: any = await callLoader();

    expect(result.blinded).toBe(false);
    expect(result.applicantName).toBe("Ada Lovelace");
  });
});

describe("applications.$domainApplicationId loader — application events engagement", () => {
  it("fetches the applicant's event attendance", async () => {
    vi.mocked(getHiringEventEngagement).mockResolvedValue([
      {
        eventId: "evt-1",
        title: "Help hour",
        kind: "HelpHour",
        startsAt: new Date("2026-10-14T20:00:00.000Z"),
        endsAt: new Date("2026-10-14T21:00:00.000Z"),
        cycleId: CYCLE_ID,
        cycleName: "Fall Cycle",
      },
    ] as never);

    const result: any = await callLoader();

    expect(getHiringEventEngagement).toHaveBeenCalledWith("u-1");
    expect(result.hiringEventEngagement).toHaveLength(1);
  });
});

describe("applications.$domainApplicationId loader — interview rounds", () => {
  const iv = (id: string, interviewRoundId: string, interviewer: string) => ({
    id,
    startTime: new Date("2026-10-10T14:00:00Z"),
    endTime: new Date("2026-10-10T14:30:00Z"),
    status: "Completed",
    interviewRoundId,
    room: null,
    zoomJoinUrl: null,
    videoUrl: null,
    recommendation: null,
    recommendationNotes: null,
    assignments: [
      {
        id: `a-${id}`,
        role: "InDomain",
        cycleInterviewer: { userId: `u-${interviewer}`, user: { firstName: interviewer, lastName: "" }, domain: { name: "Design" } },
      },
    ],
  });

  it("gives each Interviews round its own section, in timeline order", async () => {
    const da = baseDa();
    da.application.applicationCycle.timeline = [
      { kind: "phase", key: "setup", weeks: [1, 5] },
      { kind: "phase", key: "review", weeks: [6, 6] },
      { kind: "delib", id: "first", label: "First delib", weeks: [6, 6] },
      { kind: "phase", key: "interviews", weeks: [7, 7] },
      { kind: "delib", id: "r3", label: "Delib 3", weeks: [8, 8] },
      { kind: "phase", key: "interviews", id: "iv2", label: "Interviews 2", weeks: [9, 9] },
      { kind: "delib", id: "final", label: "Final delib", weeks: [10, 10] },
      { kind: "phase", key: "decisions", weeks: [11, 11] },
    ] as any;
    mockPrisma.domainApplication.findUnique.mockResolvedValue(da);
    mockPrisma.interview.findMany.mockResolvedValue([iv("i2", "iv2", "Grace"), iv("i1", "interviews", "Alan")]);
    mockPrisma.collabDocumentVersion = { findMany: vi.fn().mockResolvedValue([]) };

    const result: any = await callLoader();

    expect(result.interviewRounds).toEqual([
      { roundId: "interviews", label: "Interviews" },
      { roundId: "iv2", label: "Interviews 2" },
    ]);
    expect(result.interviews.map((i: any) => [i.id, i.interviewRoundId])).toEqual([
      ["i2", "iv2"],
      ["i1", "interviews"],
    ]);
  });

  it("hands the joint notes over as the doc's blocks, with the last snapshot's time", async () => {
    const blocks = [
      { id: "b1", type: "heading", props: { level: 2, isToggleable: true }, content: [{ type: "text", text: "Technical", styles: {} }], children: [] },
    ];
    mockPrisma.domainApplication.findUnique.mockResolvedValue(baseDa());
    mockPrisma.interview.findMany.mockResolvedValue([iv("i1", "interviews", "Alan")]);
    mockPrisma.collabDocumentVersion = {
      findMany: vi.fn().mockResolvedValue([
        { name: "interview:i1:notes", plainText: "Technical", createdAt: new Date("2026-10-10T15:00:00Z") },
      ]),
    };
    vi.mocked(readDocAsBlocks).mockImplementation(async (name: string) => (name === "interview:i1:notes" ? (blocks as any) : []));

    const result: any = await callLoader();

    expect(readDocAsBlocks).toHaveBeenCalledWith("interview:i1:notes");
    expect(result.interviews[0].jointNotes).toEqual({ blocks, updatedAt: "2026-10-10T15:00:00.000Z" });
  });

  it("gives an interview with no notes snapshot empty blocks and no edit time", async () => {
    mockPrisma.domainApplication.findUnique.mockResolvedValue(baseDa());
    mockPrisma.interview.findMany.mockResolvedValue([iv("i1", "interviews", "Alan")]);
    mockPrisma.collabDocumentVersion = { findMany: vi.fn().mockResolvedValue([]) };

    const result: any = await callLoader();

    expect(result.interviews[0].jointNotes).toEqual({ blocks: [], updatedAt: null });
  });
});

describe("applications.$domainApplicationId loader: where the application stands", () => {
  const released = (type: string, at: string) => ({ id: type, type, stage: "Released", notes: null, waitlistRank: null, interviewRoundId: null, createdAt: new Date(at), madeBy: null });

  it("reads the newest released decision, as the list does", async () => {
    mockPrisma.domainApplication.findUnique.mockResolvedValue({ ...baseDa(), submittedAt: new Date("2026-01-01") });
    mockPrisma.decision.findMany.mockResolvedValue([
      released("InvitedToInterview", "2026-01-05"),
      released("Accepted", "2026-01-20"),
    ]);
    const result: any = await callLoader();
    expect(result.status.label).toBe("Accepted");
  });

  const asReviewer = () => {
    vi.mocked(getUserRoles).mockResolvedValue({ isAdmin: false, isCore: false, isDomainLead: false } as any);
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue({ id: "cr-1" });
  };

  it("keeps an acceptance to another domain from a plain reviewer until their domain is unblinded, and shows it to Core", async () => {
    const da = { ...baseDa(), submittedAt: new Date("2026-01-01"), closureReason: "AcceptedElsewhere" };
    mockPrisma.domainApplication.findUnique.mockResolvedValue(da);
    vi.mocked(domainApplicationBlindLabel).mockResolvedValue("Applicant 1");
    expect(((await callLoader()) as any).status.label).toBe("Accepted elsewhere");
    asReviewer();
    expect(((await callLoader()) as any).status.label).toBe("In review");
    vi.mocked(domainApplicationBlindLabel).mockResolvedValue(null);
    expect(((await callLoader()) as any).status.label).toBe("Accepted elsewhere");
  });

  it("tells a plain reviewer when the applicant withdrew from the domain", async () => {
    asReviewer();
    mockPrisma.domainApplication.findUnique.mockResolvedValue({ ...baseDa(), submittedAt: new Date("2026-01-01"), closureReason: "WithdrawnByApplicant" });
    expect(((await callLoader()) as any).status.label).toBe("Withdrawn");
  });

  it("works out lateness from this domain's own send", async () => {
    const da: any = baseDa();
    da.submittedAt = new Date("2026-01-01");
    da.application.statusUpdates = [{ newStatus: "Submitted", createdAt: new Date("2026-01-09") }];
    da.application.applicationCycle.domains = [{ domainId: "domain-1", closeDate: new Date("2026-01-03") }];
    mockPrisma.domainApplication.findUnique.mockResolvedValue(da);
    expect(((await callLoader()) as any).lateBy).toBeNull();
    da.submittedAt = new Date("2026-01-05");
    expect(((await callLoader()) as any).lateBy).toBe("Late by 2d");
  });

  it("offers the newest open draft to finalize", async () => {
    mockPrisma.domainApplication.findUnique.mockResolvedValue({ ...baseDa(), submittedAt: new Date("2026-01-01"), closureReason: null });
    mockPrisma.decision.findMany.mockResolvedValue([
      { ...released("Rejected", "2026-01-05"), stage: "Draft" },
      { ...released("Accepted", "2026-01-20"), stage: "Draft" },
    ]);
    const result: any = await callLoader();
    expect(result.finalizableDraft).toMatchObject({ type: "Accepted" });
  });

  it("offers a second round's invite draft beside the first round's released invite", async () => {
    mockPrisma.domainApplication.findUnique.mockResolvedValue({ ...baseDa(), submittedAt: new Date("2026-01-01"), closureReason: null });
    mockPrisma.decision.findMany.mockResolvedValue([
      { ...released("InvitedToInterview", "2026-01-05"), interviewRoundId: "interviews" },
      { ...released("InvitedToInterview", "2026-01-20"), id: "second", stage: "Draft", interviewRoundId: "iv2" },
    ]);
    const result: any = await callLoader();
    expect(result.finalizableDraft).toMatchObject({ id: "second" });
  });

  it("does not give away a decision that hasn't been sent", async () => {
    vi.mocked(getUserRoles).mockResolvedValue({ isAdmin: false, isCore: false, isDomainLead: false } as any);
    mockPrisma.cycleReviewer.findFirst.mockResolvedValue({ id: "cr-1" });
    mockPrisma.domainApplication.findUnique.mockResolvedValue({ ...baseDa(), submittedAt: new Date("2026-01-01") });
    mockPrisma.decision.findMany.mockResolvedValue([{ ...released("Rejected", "2026-01-05"), stage: "Final" }]);
    const result: any = await callLoader();
    expect(result.status.label).toBe("In review");
    expect(result.timeline.map((e: { label: string }) => e.label)).not.toContain("Rejected");
  });
});
