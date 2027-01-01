import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => {
  const many = () => ({ findMany: vi.fn().mockResolvedValue([]) });
  return {
    prisma: {
      user: many(),
      projectFile: many(),
      educationFormBinding: many(),
      instructorAssignment: many(),
      educationApplication: many(),
      educationSubmission: many(),
      formVersion: { findFirst: vi.fn() },
    },
  };
});
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn().mockResolvedValue({ ok: true }) }));
vi.mock("~/lib/login-next", () => ({ redirectToLogin: vi.fn() }));
vi.mock("~/lib/user-pages.server", () => ({ favoritePageIds: vi.fn().mockResolvedValue([]) }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn().mockResolvedValue(false) }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn() }));
vi.mock("~/collab/export", () => ({ collabDocToHtml: vi.fn() }));
vi.mock("~/calendar/lib/repeat-terms.server", () => ({ repeatTermOptions: vi.fn() }));
vi.mock("~/forms/lib/form-binding.server", () => ({ listBindableForms: vi.fn() }));
vi.mock("~/forms/lib/answer-rows.server", () => ({ formAnswerRows: vi.fn() }));
vi.mock("~/education/lib/access.server", () => ({ requireOfferingManager: vi.fn().mockResolvedValue({ ok: true, auth: { user: { sub: "u1" } } }) }));
vi.mock("~/education/lib/offerings.server", () => ({ getOfferingDetail: vi.fn() }));
vi.mock("~/education/lib/apply.server", () => ({ listApplications: vi.fn().mockResolvedValue([]) }));
vi.mock("~/education/lib/lms.server", () => ({ listMaterialPages: vi.fn(), listWorkspaceDocs: vi.fn() }));
vi.mock("~/education/lib/session-checkin.server", () => ({ isSessionCheckInOpen: vi.fn(() => false) }));
vi.mock("~/education/lib/assignments.server", () => ({ listAssignments: vi.fn() }));
vi.mock("~/education/lib/announcements.server", () => ({ listDiscussion: vi.fn() }));
vi.mock("~/education/lib/discussions.server", () => ({ listThreads: vi.fn(), offeringInstructorIds: vi.fn().mockResolvedValue(new Set()) }));
vi.mock("~/education/lib/education-emails.server", () => ({ listEducationEmails: vi.fn().mockResolvedValue([]) }));
vi.mock("~/education/lib/attendance.server", () => ({ getAttendanceMatrix: vi.fn(), getSessionRoster: vi.fn() }));
vi.mock("~/education/lib/student-notes.server", () => ({ notesForOffering: vi.fn().mockResolvedValue(new Map()) }));
vi.mock("~/education/lib/certificate-templates.server", () => ({ listCertificateTemplates: vi.fn(), getOfferingCertificateBinding: vi.fn() }));
vi.mock("~/education/lib/certificates.server", () => ({ certificateEligibility: vi.fn(), previewCloseOut: vi.fn() }));
vi.mock("~/education/lib/feedback.server", () => ({ listFeedbackResults: vi.fn(), SESSION_FEEDBACK_SLOT: "s", INSTRUCTOR_EXIT_SLOT: "e" }));
vi.mock("~/education/lib/journey-link.server", () => ({
  getJourneyActivity: vi.fn(),
  getOfferingJourney: vi.fn(),
  listPairableJourneys: vi.fn(),
  withCurrentModuleLinks: (sessions: unknown) => sessions,
}));
vi.mock("~/education/lib/ems-booking.server", () => ({ listEmsCancellationReminders: vi.fn(), listOfferingEmsBookings: vi.fn() }));
vi.mock("~/education/lib/session-invite-sync.server", () => ({
  offeringInviteStatus: vi.fn().mockResolvedValue({ upcoming: 1, students: 2, notInvited: 1, sendsFromHere: false }),
}));

import { prisma } from "~/lib/db.server";
import { listAssignments } from "~/education/lib/assignments.server";
import { getAttendanceMatrix } from "~/education/lib/attendance.server";
import { getOfferingDetail } from "~/education/lib/offerings.server";
import { offeringInviteStatus } from "~/education/lib/session-invite-sync.server";
import { loadManageOffering, type ManageOfferingData } from "../manage-offering.server";

const END = new Date("2026-10-01T18:00:00Z");
const load = async () => (await loadManageOffering(new Request("http://x/education/off1"), "off1")) as ManageOfferingData;
const submission = (assignmentId: string, studentId: string, submittedAt: Date | null, gradedAt: Date | null = null) => ({
  assignmentId, studentId, submittedAt, gradedAt, grade: null, score: null,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(END);
  vi.mocked(getOfferingDetail).mockResolvedValue({
    type: "Workshop",
    descriptionDocId: null,
    applicationFormId: null,
    sessions: [{ id: "s1", datetime: new Date("2026-10-01T17:00:00Z"), endsAt: END }],
  } as never);
  vi.mocked(listAssignments).mockResolvedValue([{ id: "w1", title: "Essay", points: null }, { id: "w2", title: "Lab", points: null }] as never);
  vi.mocked(getAttendanceMatrix).mockResolvedValue({
    sessions: [],
    students: ["a1", "a2"].map((applicationId) => ({ applicationId, marks: {} })),
  } as never);
  vi.mocked(prisma.educationApplication.findMany).mockResolvedValue([
    { id: "a1", applicantUserId: "ada" },
    { id: "a2", applicantUserId: "bo" },
  ] as never);
});
afterEach(() => vi.useRealTimers());

describe("loadManageOffering", () => {
  it("counts only submitted work as handed in", async () => {
    vi.mocked(prisma.educationSubmission.findMany).mockResolvedValue([
      submission("w1", "ada", END),
      submission("w1", "bo", null, END),
    ] as never);
    const data = await load();
    expect(data.assignments.map((a) => [a.id, a.handedIn])).toEqual([["w1", 1], ["w2", 0]]);
  });

  it("doesn't load work that was opened but never submitted or graded, so it isn't shown as ungraded", async () => {
    await load();
    expect(vi.mocked(prisma.educationSubmission.findMany).mock.calls.at(-1)![0]!.where).toMatchObject({
      OR: [{ submittedAt: { not: null } }, { gradedAt: { not: null } }],
    });
  });

  it("passes the course's calendar invite status to the page", async () => {
    const data = await load();
    expect(data.calendarInvites).toEqual({ upcoming: 1, students: 2, notInvited: 1, sendsFromHere: false });
    expect(vi.mocked(offeringInviteStatus)).toHaveBeenCalledWith("off1", expect.any(Date));
  });

  it("says a session has ended once late check-in is over", async () => {
    expect((await load()).sessionCheckIn?.ended).toBe(false);
    vi.setSystemTime(new Date(END.getTime() + 24 * 3600_000));
    expect((await load()).sessionCheckIn?.ended).toBe(true);
  });
});
