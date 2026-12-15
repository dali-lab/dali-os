import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/lib/offering-manager.server", () => ({ isOfferingManager: vi.fn() }));
vi.mock("~/mentorship/lib/visibility", () => ({ canViewMentorship: vi.fn(), canViewMentorNote: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { isOfferingManager } from "~/lib/offering-manager.server";
import { canViewMentorNote, canViewMentorship } from "~/mentorship/lib/visibility";
import { ACTIVITIES_VISIBILITY } from "../visibility/activities.server";
import { JOURNEYS_VISIBILITY } from "../visibility/journeys.server";
import { MENTORSHIP_VISIBILITY } from "../visibility/mentorship.server";
import { EDUCATION_VISIBILITY } from "../visibility/education.server";
import type { EventRow } from "../types";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const request = new Request("http://x");
const event = (over: Partial<EventRow> = {}): EventRow => ({
  id: "e1", type: "x", entityType: "X", entityId: "ent1", actorId: "actor", actorKind: "member",
  data: {}, occurredAt: new Date(), position: null, ...over,
});
const viewer = { userId: "v1" };

beforeEach(() => {
  vi.resetAllMocks();
  db.activityParticipant = { findUnique: vi.fn() };
  db.onboardingJourneyCollaborator = { findFirst: vi.fn() };
  db.onboardingLabSubmission = { findUnique: vi.fn() };
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isOfferingManager).mockResolvedValue(false);
});

describe("activities visibility", () => {
  it("activities-core admits only Core", async () => {
    expect(await ACTIVITIES_VISIBILITY["activities-core"](event(), viewer, request)).toBe(false);
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await ACTIVITIES_VISIBILITY["activities-core"](event(), viewer, request)).toBe(true);
  });

  it("activities-participant admits Core and participants of that activity", async () => {
    db.activityParticipant.findUnique.mockResolvedValue(null);
    expect(await ACTIVITIES_VISIBILITY["activities-participant"](event(), viewer, request)).toBe(false);
    db.activityParticipant.findUnique.mockResolvedValue({ userId: "v1" });
    expect(await ACTIVITIES_VISIBILITY["activities-participant"](event(), viewer, request)).toBe(true);
    expect(db.activityParticipant.findUnique).toHaveBeenLastCalledWith({
      where: { activityId_userId: { activityId: "ent1", userId: "v1" } },
      select: { userId: true },
    });
    db.activityParticipant.findUnique.mockResolvedValue(null);
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await ACTIVITIES_VISIBILITY["activities-participant"](event(), viewer, request)).toBe(true);
  });
});

describe("journeys visibility", () => {
  it("authors are any collaborator or Core; owners need the Owner role", async () => {
    db.onboardingJourneyCollaborator.findFirst.mockResolvedValue(null);
    expect(await JOURNEYS_VISIBILITY["journeys-authors"](event(), viewer, request)).toBe(false);
    db.onboardingJourneyCollaborator.findFirst.mockResolvedValue({ userId: "v1" });
    expect(await JOURNEYS_VISIBILITY["journeys-authors"](event(), viewer, request)).toBe(true);
    expect(db.onboardingJourneyCollaborator.findFirst).toHaveBeenLastCalledWith({
      where: { journeyId: "ent1", userId: "v1" }, select: { userId: true },
    });
    await JOURNEYS_VISIBILITY["journeys-owners"](event(), viewer, request);
    expect(db.onboardingJourneyCollaborator.findFirst).toHaveBeenLastCalledWith({
      where: { journeyId: "ent1", userId: "v1", role: "Owner" }, select: { userId: true },
    });
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await JOURNEYS_VISIBILITY["journeys-owners"](event(), viewer, request)).toBe(true);
  });

  it("deleted journeys are visible to the actor and Core only", async () => {
    expect(await JOURNEYS_VISIBILITY["journeys-core-or-actor"](event({ actorId: "v1" }), viewer, request)).toBe(true);
    expect(await JOURNEYS_VISIBILITY["journeys-core-or-actor"](event(), viewer, request)).toBe(false);
  });

  it("progress events reach the learner and the journey's authors", async () => {
    db.onboardingJourneyCollaborator.findFirst.mockResolvedValue(null);
    expect(await JOURNEYS_VISIBILITY["journeys-progress"](event({ actorId: "v1" }), viewer, request)).toBe(true);
    expect(await JOURNEYS_VISIBILITY["journeys-progress"](event(), viewer, request)).toBe(false);
    db.onboardingJourneyCollaborator.findFirst.mockResolvedValue({ userId: "v1" });
    expect(await JOURNEYS_VISIBILITY["journeys-progress"](event(), viewer, request)).toBe(true);
  });

  it("lab events reach the learner who submitted and the journey's authors, never strangers", async () => {
    db.onboardingJourneyCollaborator.findFirst.mockResolvedValue(null);
    db.onboardingLabSubmission.findUnique.mockResolvedValue({ userId: "v1", journeyId: "j1" });
    expect(await JOURNEYS_VISIBILITY["journeys-lab"](event(), viewer, request)).toBe(true);
    db.onboardingLabSubmission.findUnique.mockResolvedValue({ userId: "someone", journeyId: "j1" });
    expect(await JOURNEYS_VISIBILITY["journeys-lab"](event(), viewer, request)).toBe(false);
    db.onboardingJourneyCollaborator.findFirst.mockResolvedValue({ userId: "v1" });
    expect(await JOURNEYS_VISIBILITY["journeys-lab"](event(), viewer, request)).toBe(true);
    db.onboardingLabSubmission.findUnique.mockResolvedValue(null);
    expect(await JOURNEYS_VISIBILITY["journeys-lab"](event(), viewer, request)).toBe(false);
  });
});

describe("mentorship visibility", () => {
  it("area events follow canViewMentorship and term form events are Core only", async () => {
    vi.mocked(canViewMentorship).mockResolvedValue(true);
    expect(await MENTORSHIP_VISIBILITY["mentorship-area"](event(), viewer)).toBe(true);
    expect(canViewMentorship).toHaveBeenCalledWith("v1");
    expect(await MENTORSHIP_VISIBILITY["mentorship-core"](event(), viewer, request)).toBe(false);
  });

  it("note events defer to canViewMentorNote while the note exists", async () => {
    db.mentorNote.findUnique.mockResolvedValue({ mentorId: "m1", pageId: "pg" });
    vi.mocked(canViewMentorNote).mockResolvedValue(false);
    expect(await MENTORSHIP_VISIBILITY["mentorship-note"](event(), viewer, request)).toBe(false);
    expect(canViewMentorNote).toHaveBeenCalledWith("v1", { mentorId: "m1", pageId: "pg" });
    vi.mocked(canViewMentorNote).mockResolvedValue(true);
    expect(await MENTORSHIP_VISIBILITY["mentorship-note"](event(), viewer, request)).toBe(true);
  });

  it("a deleted note is visible to the actor and Core only", async () => {
    db.mentorNote.findUnique.mockResolvedValue(null);
    expect(await MENTORSHIP_VISIBILITY["mentorship-note"](event(), viewer, request)).toBe(false);
    expect(await MENTORSHIP_VISIBILITY["mentorship-note"](event({ actorId: "v1" }), viewer, request)).toBe(true);
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await MENTORSHIP_VISIBILITY["mentorship-note"](event(), viewer, request)).toBe(true);
    expect(canViewMentorNote).not.toHaveBeenCalled();
  });
});

describe("education visibility", () => {
  it("offering events follow isOfferingManager on the entity id", async () => {
    expect(await EDUCATION_VISIBILITY["education-offering-manager"](event(), viewer)).toBe(false);
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    expect(await EDUCATION_VISIBILITY["education-offering-manager"](event(), viewer)).toBe(true);
    expect(isOfferingManager).toHaveBeenLastCalledWith("v1", "ent1");
  });

  it("session events reach managers and Approved students of the session's offering", async () => {
    db.educationSession.findUnique.mockResolvedValue({ offeringId: "off-1" });
    db.educationApplication.findUnique.mockResolvedValue({ status: "Submitted" });
    expect(await EDUCATION_VISIBILITY["education-session-enrolled"](event(), viewer)).toBe(false);
    db.educationApplication.findUnique.mockResolvedValue({ status: "Approved" });
    expect(await EDUCATION_VISIBILITY["education-session-enrolled"](event(), viewer)).toBe(true);
    expect(await EDUCATION_VISIBILITY["education-session-manager"](event(), viewer)).toBe(false);
    db.educationSession.findUnique.mockResolvedValue(null);
    expect(await EDUCATION_VISIBILITY["education-session-enrolled"](event(), viewer)).toBe(false);
  });

  it("application events reach the applicant and the offering's managers", async () => {
    db.educationApplication.findUnique.mockResolvedValue({ applicantUserId: "v1", offeringId: "off-1" });
    expect(await EDUCATION_VISIBILITY["education-application-self"](event(), viewer)).toBe(true);
    db.educationApplication.findUnique.mockResolvedValue({ applicantUserId: "other", offeringId: "off-1" });
    expect(await EDUCATION_VISIBILITY["education-application-self"](event(), viewer)).toBe(false);
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    expect(await EDUCATION_VISIBILITY["education-application-self"](event(), viewer)).toBe(true);
    expect(await EDUCATION_VISIBILITY["education-application-manager"](event(), viewer)).toBe(true);
  });

  it("submission events reach the student and managers of the assignment's offering, session-scoped included", async () => {
    db.educationSubmission.findUnique.mockResolvedValue({
      studentId: "other", assignment: { offeringId: null, session: { offeringId: "off-1" } },
    });
    expect(await EDUCATION_VISIBILITY["education-submission"](event(), viewer)).toBe(false);
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    expect(await EDUCATION_VISIBILITY["education-submission"](event(), viewer)).toBe(true);
    expect(isOfferingManager).toHaveBeenLastCalledWith("v1", "off-1");
    db.educationSubmission.findUnique.mockResolvedValue({ studentId: "v1", assignment: { offeringId: "x", session: null } });
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    expect(await EDUCATION_VISIBILITY["education-submission"](event(), viewer)).toBe(true);
  });

  it("certificates reach the holder, Core and managers", async () => {
    db.educationCertificate.findUnique.mockResolvedValue({ application: { applicantUserId: "other", offeringId: "off-1" } });
    expect(await EDUCATION_VISIBILITY["education-certificate"](event(), viewer, request)).toBe(false);
    db.educationCertificate.findUnique.mockResolvedValue({ application: { applicantUserId: "v1", offeringId: "off-1" } });
    expect(await EDUCATION_VISIBILITY["education-certificate"](event(), viewer, request)).toBe(true);
  });

  it("CE credit events reach the member and Core, and fall back to actor or Core once the credit is gone", async () => {
    db.cECredit.findUnique.mockResolvedValue({ userId: "v1" });
    expect(await EDUCATION_VISIBILITY["education-cecredit"](event(), viewer, request)).toBe(true);
    db.cECredit.findUnique.mockResolvedValue(null);
    expect(await EDUCATION_VISIBILITY["education-cecredit"](event(), viewer, request)).toBe(false);
    expect(await EDUCATION_VISIBILITY["education-cecredit"](event({ actorId: "v1" }), viewer, request)).toBe(true);
  });

  it("a revoked CE credit stays visible to the member it named after the row is gone", async () => {
    db.cECredit.findUnique.mockResolvedValue(null);
    expect(await EDUCATION_VISIBILITY["education-cecredit"](event({ data: { userId: "v1" } }), viewer, request)).toBe(true);
    expect(await EDUCATION_VISIBILITY["education-cecredit"](event({ data: { userId: "other" } }), viewer, request)).toBe(false);
  });

  it("a deleted session is visible to its offering's managers, resolved from the event data", async () => {
    expect(await EDUCATION_VISIBILITY["education-offering-manager-of-data"](event({ data: { offeringId: "off-1" } }), viewer, request)).toBe(false);
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    expect(await EDUCATION_VISIBILITY["education-offering-manager-of-data"](event({ data: { offeringId: "off-1" } }), viewer, request)).toBe(true);
    expect(isOfferingManager).toHaveBeenLastCalledWith("v1", "off-1");
    expect(await EDUCATION_VISIBILITY["education-offering-manager-of-data"](event({ data: {} }), viewer, request)).toBe(false);
  });

  it("deleted rows are visible to the actor and Core only", async () => {
    expect(await EDUCATION_VISIBILITY["education-core-or-actor"](event(), viewer, request)).toBe(false);
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await EDUCATION_VISIBILITY["education-core-or-actor"](event(), viewer, request)).toBe(true);
  });
});
